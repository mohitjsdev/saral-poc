const elliptic = require("elliptic");
const { keccak256 } = require("ethereum-cryptography/keccak");

const ec = new elliptic.ec("secp256k1");
const DELIMITER1 = "\u001c";
const DELIMITER2 = "\u0015";
const DELIMITER4 = "\u0017";

const NODE_SIG_MAX_AGE_SEC = Math.max(10, Number(process.env.NODE_SIG_MAX_AGE_SEC || 300));
const PEER_SIG_MAX_AGE_SEC = Math.max(10, Number(process.env.PEER_SIG_MAX_AGE_SEC || 60));

class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseLabel(label) {
  if (!label || typeof label !== "string") {
    throw new AuthError(400, "Missing TSS label");
  }
  const sepIdx = label.indexOf(DELIMITER1);
  if (sepIdx <= 0 || sepIdx === label.length - 1) {
    throw new AuthError(400, `Invalid TSS label format: ${label}`);
  }
  const verifier = label.slice(0, sepIdx);
  const extendedVerifierId = label.slice(sepIdx + 1);
  const baseVerifierId = extendedVerifierId.split(DELIMITER2)[0];
  if (!baseVerifierId) {
    throw new AuthError(400, `Missing base verifierId in TSS label: ${label}`);
  }
  return {
    verifier,
    extendedVerifierId,
    baseVerifierId,
    label,
  };
}

function parseSessionId(session) {
  if (!session || typeof session !== "string") {
    throw new AuthError(400, "Missing TSS session");
  }
  const idx = session.indexOf(DELIMITER4);
  if (idx <= 0) {
    throw new AuthError(400, `Invalid TSS session format: ${session}`);
  }
  const label = session.slice(0, idx);
  return {
    ...parseLabel(label),
    sessionNonce: session.slice(idx + 1),
  };
}

function recoverSignerAddress(dataStr, signatureRaw) {
  if (typeof dataStr !== "string" || typeof signatureRaw !== "string") {
    return null;
  }
  const cleanHex = signatureRaw.replace(/^0x/i, "");
  let sigBuf;
  if (/^[0-9a-fA-F]{130}$/.test(cleanHex)) {
    sigBuf = Buffer.from(cleanHex, "hex");
  } else {
    sigBuf = Buffer.from(signatureRaw, "base64");
  }
  if (sigBuf.length !== 65) {
    return null;
  }
  const r = sigBuf.subarray(0, 32);
  const s = sigBuf.subarray(32, 64);
  let v = sigBuf[64];
  if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) {
    return null;
  }

  const msgHash = Buffer.from(keccak256(Buffer.from(dataStr, "utf8")));
  const pubPoint = ec.recoverPubKey(msgHash, { r, s }, v);
  const pubHex =
    pubPoint.getX().toString(16, 64) + pubPoint.getY().toString(16, 64);
  const addrBytes = keccak256(Buffer.from(pubHex, "hex")).slice(-20);
  return `0x${Buffer.from(addrBytes).toString("hex").toLowerCase()}`;
}

function verifyNodeSigItem(nodeSig, expectedTokenCommit, expectedVerifier, nodesByAddress) {
  if (!nodeSig || typeof nodeSig !== "object") {
    return null;
  }
  const { data, signature, nodepubx, nodepuby } = nodeSig;
  if (typeof data !== "string" || typeof signature !== "string") {
    return null;
  }
  const parts = data.split(DELIMITER1);
  if (parts.length < 6) {
    return null;
  }
  const [, tokenCommitment, , , verifierIdentifier, timeSignedRaw] = parts;
  if (tokenCommitment !== expectedTokenCommit) {
    throw new AuthError(401, "Node signature token commitment mismatch");
  }
  if (verifierIdentifier !== expectedVerifier) {
    throw new AuthError(403, `Node signature verifier mismatch: ${verifierIdentifier}`);
  }
  const timeSigned = Number(timeSignedRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(timeSigned) || timeSigned <= 0 || Math.abs(nowSec - timeSigned) > NODE_SIG_MAX_AGE_SEC) {
    throw new AuthError(401, "Node commitment signature timestamp expired or invalid");
  }

  const recoveredAddr = recoverSignerAddress(data, signature);
  if (!recoveredAddr) {
    throw new AuthError(401, "Malformed node ECDSA signature");
  }
  const registeredNode = nodesByAddress.get(recoveredAddr);
  if (!registeredNode) {
    throw new AuthError(401, `Signature recovered unknown signer ${recoveredAddr}`);
  }
  if (
    nodepubx &&
    registeredNode.publicKey.x.replace(/^0+/, "") !== String(nodepubx).replace(/^0+/, "").toLowerCase()
  ) {
    throw new AuthError(401, "Node signature X coordinate mismatch");
  }
  if (
    nodepuby &&
    registeredNode.publicKey.y.replace(/^0+/, "") !== String(nodepuby).replace(/^0+/, "").toLowerCase()
  ) {
    throw new AuthError(401, "Node signature Y coordinate mismatch");
  }
  return registeredNode.index;
}

function verifyAuthSignatures({
  signatures,
  expectedVerifier,
  expectedBaseVerifierId,
  nodesByAddress,
  threshold = 3,
}) {
  if (!Array.isArray(signatures) || signatures.length === 0) {
    throw new AuthError(401, "Missing auth signatures");
  }

  let verifiedVerifier = null;
  let verifiedVerifierId = null;
  let verifiedIdToken = null;
  const verifiedNodeIndexes = new Set();

  for (const rawSig of signatures) {
    if (typeof rawSig !== "string" || !rawSig.trim()) {
      throw new AuthError(401, "Auth signature entry must be a non-empty JSON string");
    }
    let parsed;
    try {
      parsed = JSON.parse(rawSig);
    } catch (_err) {
      throw new AuthError(401, "Invalid JSON in auth signature");
    }
    if (!parsed || typeof parsed !== "object") {
      throw new AuthError(401, "Malformed auth signature object");
    }

    const { verifier, verifierId, idToken, nodeSigs, data, signature, nodepubx, nodepuby } = parsed;
    if (typeof verifier !== "string" || typeof verifierId !== "string" || typeof idToken !== "string" || !idToken.trim()) {
      throw new AuthError(401, "Auth signature missing verifier, verifierId, or idToken");
    }
    if (verifier !== expectedVerifier || verifierId !== expectedBaseVerifierId) {
      throw new AuthError(
        403,
        `Auth verifier identity mismatch (got ${verifier}/${verifierId}, expected ${expectedVerifier}/${expectedBaseVerifierId})`
      );
    }

    verifiedVerifier = verifier;
    verifiedVerifierId = verifierId;
    verifiedIdToken = idToken.trim();
    const expectedTokenCommit = Buffer.from(
      keccak256(Buffer.from(verifiedIdToken, "utf8"))
    ).toString("hex");

    if (Array.isArray(nodeSigs)) {
      for (const ns of nodeSigs) {
        const idx = verifyNodeSigItem(ns, expectedTokenCommit, verifier, nodesByAddress);
        if (idx) verifiedNodeIndexes.add(idx);
      }
    } else if (data && signature) {
      const idx = verifyNodeSigItem(
        { data, signature, nodepubx, nodepuby },
        expectedTokenCommit,
        verifier,
        nodesByAddress
      );
      if (idx) verifiedNodeIndexes.add(idx);
    } else {
      throw new AuthError(401, "Auth signature missing torus-node commitment signatures");
    }
  }

  if (verifiedNodeIndexes.size < threshold) {
    throw new AuthError(
      403,
      `Insufficient valid torus-node signatures (${verifiedNodeIndexes.size}/${threshold})`
    );
  }

  return {
    verifier: verifiedVerifier,
    verifierId: verifiedVerifierId,
    idToken: verifiedIdToken,
    verifiedNodes: Array.from(verifiedNodeIndexes).sort((a, b) => a - b),
  };
}

function signPeerPayload(privKeyHex, timestampSec, bodyStr) {
  const key = ec.keyFromPrivate(String(privKeyHex).replace(/^0x/i, ""), "hex");
  const payload = `${timestampSec}\u001c${bodyStr}`;
  const msgHash = Buffer.from(keccak256(Buffer.from(payload, "utf8")));
  const sig = key.sign(msgHash, { canonical: true });
  return `${sig.r.toString(16, 64)}${sig.s.toString(16, 64)}${(sig.recoveryParam || 0).toString(16).padStart(2, "0")}`;
}

function verifyPeerSignature(timestampRaw, bodyStr, sigHex, nodesByAddress) {
  const tsSec = Number(timestampRaw);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSec) || tsSec <= 0 || Math.abs(nowSec - tsSec) > PEER_SIG_MAX_AGE_SEC) {
    throw new AuthError(401, "Peer request timestamp expired or invalid");
  }
  if (!sigHex || typeof sigHex !== "string") {
    throw new AuthError(401, "Missing peer request signature");
  }
  const payload = `${tsSec}\u001c${bodyStr}`;
  const recoveredAddr = recoverSignerAddress(payload, sigHex);
  if (!recoveredAddr) {
    throw new AuthError(401, "Malformed peer request signature");
  }
  const registeredNode = nodesByAddress.get(recoveredAddr);
  if (!registeredNode) {
    throw new AuthError(403, `Unauthorized peer signer ${recoveredAddr}`);
  }
  return registeredNode;
}

module.exports = {
  AuthError,
  DELIMITER1,
  DELIMITER2,
  DELIMITER4,
  parseLabel,
  parseSessionId,
  verifyAuthSignatures,
  recoverSignerAddress,
  signPeerPayload,
  verifyPeerSignature,
};
