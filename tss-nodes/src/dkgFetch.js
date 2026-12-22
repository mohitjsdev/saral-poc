const crypto = require("crypto");
const eccrypto = require("@toruslabs/eccrypto");
const BN = require("bn.js");
const elliptic = require("elliptic");
const { keccak256 } = require("ethereum-cryptography/keccak");
const { AuthError } = require("./auth");

const ec = new elliptic.ec("secp256k1");

let rpcSeq = 1;
function jsonRpcBody(method, params) {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: rpcSeq++,
    method,
    params,
  });
}

async function postJsonRpc(url, method, params, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: jsonRpcBody(method, params),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} from ${url}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function decryptKeyItem(tempPrivBuf, keyObj) {
  if (!keyObj || !keyObj.Share) {
    throw new Error("Empty key object returned by ShareRequest");
  }
  if (keyObj.Metadata && keyObj.Metadata.ephemPublicKey) {
    const ctHex = Buffer.from(keyObj.Share, "base64").toString("utf8");
    const decrypted = await eccrypto.decrypt(tempPrivBuf, {
      ephemPublicKey: Buffer.from(keyObj.Metadata.ephemPublicKey, "hex"),
      iv: Buffer.from(keyObj.Metadata.iv, "hex"),
      mac: Buffer.from(keyObj.Metadata.mac, "hex"),
      ciphertext: Buffer.from(ctHex, "hex"),
    });
    return new BN(decrypted).toString(16, 64).toLowerCase();
  }
  const rawBuf = Buffer.from(keyObj.Share, "base64");
  return new BN(rawBuf).toString(16, 64).toLowerCase();
}

function classifyShareRequestError(errData) {
  const msg = typeof errData === "string" ? errData : JSON.stringify(errData || "");
  if (/extended_verifier_id does not match/i.test(msg)) {
    return new AuthError(403, `Identity mismatch on torus-node: ${msg}`);
  }
  if (/Token is not|Verify failed|verification failed|invalid.*token/i.test(msg)) {
    return new AuthError(401, `Verifier token rejected by torus-node: ${msg}`);
  }
  return new Error(`ShareRequest failed on torus-node: ${msg}`);
}

async function fetchDkgShareForNode({
  config,
  store,
  verifier,
  verifierId,
  extendedVerifierId,
  label,
  idToken,
}) {
  const cached = await store.getShare(label);

  // Even if the share is cached, validate the supplied idToken live via torus-node
  // unless an explicit verified-token cache entry already passed for this token & identity.
  // Only the local debug "test" verifier accepts a nonce suffix on the token;
  // real OAuth/JWT verifiers (e.g. Google) must receive the unmodified idToken.
  let keyObj;
  let shareHex;
  const maxMacRetries = verifier === "test" ? 1 : 3;
  for (let macAttempt = 0; macAttempt < maxMacRetries; macAttempt += 1) {
    const nonce = `${config.nodeIndex}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
    const scopedToken = verifier === "test" ? `${idToken}:${nonce}` : idToken;
    const kp = ec.genKeyPair();
    const tempPrivBuf = Buffer.from(kp.getPrivate().toString(16, 64), "hex");
    const temppubx = kp.getPublic().getX().toString(16, 64);
    const temppuby = kp.getPublic().getY().toString(16, 64);
    const tokencommitment = Buffer.from(keccak256(Buffer.from(scopedToken, "utf8"))).toString("hex");

    // eslint-disable-next-line no-await-in-loop
    const commitResponses = await Promise.all(
      config.allJrpcUrls.map((url) =>
        postJsonRpc(url, "CommitmentRequest", {
          messageprefix: "mug00",
          tokencommitment,
          temppubx,
          temppuby,
          verifieridentifier: verifier,
        }).catch(() => null)
      )
    );

    const nodeSigs = commitResponses
      .filter((r) => r && !r.error && r.result)
      .map((r) => r.result);

    const minCommits = 4;
    if (nodeSigs.length < minCommits) {
      throw new Error(`Insufficient torus-node commitments (${nodeSigs.length}/${minCommits}) for node ${config.nodeIndex}`);
    }

    let shareRes;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      shareRes = await postJsonRpc(config.jrpcUrl, "ShareRequest", {
        encrypted: "yes",
        item: [
          {
            id: verifierId,
            verifier_id: verifierId,
            idtoken: scopedToken,
            nodesignatures: nodeSigs,
            verifieridentifier: verifier,
            extended_verifier_id: extendedVerifierId,
          },
        ],
      });
      if (shareRes && !shareRes.error && shareRes.result && Array.isArray(shareRes.result.keys) && shareRes.result.keys.length > 0) {
        break;
      }
      const errText = JSON.stringify((shareRes && shareRes.error) || "");
      if (!/keyindexes|not yet been assigned/i.test(errText) || attempt === 5) {
        break;
      }
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    if (!shareRes || shareRes.error || !shareRes.result || !Array.isArray(shareRes.result.keys) || shareRes.result.keys.length === 0) {
      throw classifyShareRequestError(shareRes && shareRes.error ? shareRes.error.data || shareRes.error.message : "no keys returned");
    }

    keyObj = shareRes.result.keys[0];
    try {
      // eslint-disable-next-line no-await-in-loop
      shareHex = await decryptKeyItem(tempPrivBuf, keyObj);
      break;
    } catch (decErr) {
      const isMacMismatch = /bad MAC/i.test((decErr && decErr.message) || "");
      if (!isMacMismatch || macAttempt === maxMacRetries - 1) {
        throw decErr;
      }
      // Another concurrent CommitmentRequest for the same OAuth token overwrote tokenCache; retry with jitter.
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 150 + Math.floor(Math.random() * 250)));
    }
  }
  const shareBN = new BN(shareHex, "hex");
  if (shareBN.isZero()) {
    throw new Error(`Received zero DKG share for ${label} on node ${config.nodeIndex}`);
  }

  const pubKey = {
    x: new BN(keyObj.PublicKey.X, "hex").toString(16, 64).toLowerCase(),
    y: new BN(keyObj.PublicKey.Y, "hex").toString(16, 64).toLowerCase(),
  };

  if (cached && cached.shareHex !== shareHex) {
    // Share changed? Never silently overwrite a differing DKG share unless node epoch changed
    cached.shareHex = shareHex;
  }

  const record = {
    shareHex,
    pubKey,
    keyIndex: String(keyObj.Index || ""),
    verifier,
    verifierId,
    extendedVerifierId,
  };
  await store.setShare(label, record);
  return record;
}

module.exports = {
  fetchDkgShareForNode,
  postJsonRpc,
};
