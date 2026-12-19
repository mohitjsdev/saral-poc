const BN = require("bn.js");
const elliptic = require("elliptic");
const eccrypto = require("@toruslabs/eccrypto");
const { AuthError, parseLabel, verifyAuthSignatures } = require("./auth");
const { fetchDkgShareForNode } = require("./dkgFetch");

const secp = new elliptic.ec("secp256k1");

function getCurve(keyType) {
  if (keyType !== "secp256k1" && keyType !== "ed25519") {
    throw new AuthError(400, `Unsupported key_type: ${keyType}`);
  }
  return new elliptic.ec(keyType);
}

function ecPoint(ecCurve, p) {
  if (!p || (p.x === null && p.y === null)) {
    return ecCurve.curve.g.add(ecCurve.curve.g.neg());
  }
  return ecCurve
    .keyFromPublic({
      x: String(p.x).padStart(64, "0"),
      y: String(p.y).padStart(64, "0"),
    })
    .getPublic();
}

function hexPoint(p) {
  if (p.isInfinity()) {
    return { x: null, y: null };
  }
  return {
    x: p.getX().toString(16, 64),
    y: p.getY().toString(16, 64),
  };
}

function getLagrangeCoeff(allIndexesRaw, myIndexRaw, targetRaw, modulus) {
  const allIndexes = allIndexesRaw.map((i) => new BN(i));
  const myIndex = new BN(myIndexRaw);
  const target = new BN(targetRaw);
  let upper = new BN(1);
  let lower = new BN(1);
  for (let j = 0; j < allIndexes.length; j += 1) {
    if (myIndex.cmp(allIndexes[j]) !== 0) {
      const tempUpper = target.sub(allIndexes[j]).umod(modulus);
      upper = upper.mul(tempUpper).umod(modulus);
      const tempLower = myIndex.sub(allIndexes[j]).umod(modulus);
      lower = lower.mul(tempLower).umod(modulus);
    }
  }
  return upper.mul(lower.invm(modulus)).umod(modulus);
}

function generatePolynomial(degree, yIntercept, modulus) {
  const coeffs = [yIntercept.umod(modulus)];
  const tempEc = secp;
  for (let i = 1; i <= degree; i++) {
    coeffs.push(tempEc.genKeyPair().getPrivate().umod(modulus));
  }
  return coeffs;
}

function getShare(poly, index, modulus) {
  let res = new BN(0);
  const x = new BN(index);
  for (let i = 0; i < poly.length; i++) {
    const term = poly[i].mul(x.pow(new BN(i)).umod(modulus)).umod(modulus);
    res = res.add(term).umod(modulus);
  }
  return res.umod(modulus);
}

async function encryptSecp(pubPointHex, msgBuf) {
  const uncompHex = `04${String(pubPointHex.x).padStart(64, "0")}${String(pubPointHex.y).padStart(64, "0")}`;
  const enc = await eccrypto.encrypt(Buffer.from(uncompHex, "hex"), msgBuf);
  return {
    ciphertext: Buffer.from(enc.ciphertext).toString("hex"),
    ephemPublicKey: Buffer.from(enc.ephemPublicKey).toString("hex"),
    iv: Buffer.from(enc.iv).toString("hex"),
    mac: Buffer.from(enc.mac).toString("hex"),
  };
}

async function decryptSecp(privKeyBuf, encMsg) {
  return eccrypto.decrypt(privKeyBuf, {
    ciphertext: Buffer.from(encMsg.ciphertext, "hex"),
    ephemPublicKey: Buffer.from(encMsg.ephemPublicKey, "hex"),
    iv: Buffer.from(encMsg.iv, "hex"),
    mac: Buffer.from(encMsg.mac, "hex"),
  });
}

async function handleRssRound1(body, { config, store }) {
  const {
    server_set: serverSet,
    server_index: serverIndex,
    old_servers_info: oldServersInfo,
    new_servers_info: newServersInfo,
    cluster_pubkeys: clusterPubkeys,
    cluster_selected: clusterSelected,
    old_user_share_index: oldUserShareIndex,
    user_temp_pubkey: userTempPubkey,
    target_index: targetIndexList,
    auth,
    key_type: keyType = "secp256k1",
  } = body || {};

  const idxNum = Number(serverIndex);
  if (!Number.isInteger(idxNum) || idxNum < 1) {
    throw new AuthError(400, `Invalid server_index: ${serverIndex}`);
  }
  if (serverSet !== "old" && serverSet !== "new") {
    throw new AuthError(400, `Invalid server_set: ${serverSet}`);
  }
  if (!Array.isArray(targetIndexList) || targetIndexList.length === 0) {
    throw new AuthError(400, "target_index must be a non-empty array");
  }
  if (!newServersInfo || !Array.isArray(newServersInfo.pubkeys) || !Array.isArray(newServersInfo.selected)) {
    throw new AuthError(400, "Missing new_servers_info");
  }
  const selfPubkeys =
    (Array.isArray(clusterPubkeys) && clusterPubkeys.length > 0 && clusterPubkeys) ||
    (oldServersInfo && Array.isArray(oldServersInfo.pubkeys) && oldServersInfo.pubkeys.length > 0 && oldServersInfo.pubkeys) ||
    newServersInfo.pubkeys;
  const expectedPub = selfPubkeys[idxNum - 1];
  if (
    expectedPub &&
    String(expectedPub.x || "").replace(/^0+/, "").toLowerCase() !== config.self.publicKey.x.replace(/^0+/, "").toLowerCase()
  ) {
    throw new AuthError(400, `server_index ${idxNum} pubkey does not match node ${config.nodeIndex}`);
  }
  if (!userTempPubkey || !userTempPubkey.x || !userTempPubkey.y) {
    throw new AuthError(400, "Missing user_temp_pubkey");
  }

  const labelInfo = parseLabel(auth && auth.label);
  const verifiedAuth = verifyAuthSignatures({
    signatures: auth && auth.sigs,
    expectedVerifier: labelInfo.verifier,
    expectedBaseVerifierId: labelInfo.baseVerifierId,
    nodesByAddress: config.nodesByAddress,
    threshold: config.threshold,
  });

  const shareRecord = await fetchDkgShareForNode({
    config,
    store,
    verifier: labelInfo.verifier,
    verifierId: labelInfo.baseVerifierId,
    extendedVerifierId: labelInfo.extendedVerifierId,
    label: labelInfo.label,
    idToken: verifiedAuth.idToken,
  });

  const ecCurve = getCurve(keyType);
  const modulus = ecCurve.n;
  const baseShare = new BN(shareRecord.shareHex, "hex").umod(modulus);

  const threshold = Number(newServersInfo.threshold || config.threshold);
  const pubkeys = newServersInfo.pubkeys;
  const selected =
    Array.isArray(clusterSelected) && clusterSelected.length > 0
      ? clusterSelected.map(Number)
      : serverSet === "old" && oldServersInfo && Array.isArray(oldServersInfo.selected)
        ? oldServersInfo.selected
        : newServersInfo.selected;

  if (!selected.includes(idxNum)) {
    throw new AuthError(400, `Server position ${idxNum} (node ${config.nodeIndex}) is not in selected server set [${selected.join(",")}]`);
  }

  const srvLc = getLagrangeCoeff(selected, idxNum, 0, modulus);
  const data = [];

  for (const target of targetIndexList) {
    let yIntercept;
    if (serverSet === "old") {
      if (!oldUserShareIndex) {
        throw new AuthError(400, "Missing old_user_share_index for old server_set");
      }
      const lcUser = getLagrangeCoeff([1, oldUserShareIndex], 1, 0, modulus);
      const lcTarget = getLagrangeCoeff([0, 1], 0, target, modulus);
      yIntercept = baseShare.mul(srvLc).umod(modulus).mul(lcUser).umod(modulus).mul(lcTarget).umod(modulus);
    } else {
      yIntercept = baseShare.mul(srvLc).umod(modulus).mul(new BN(target).umod(modulus)).umod(modulus);
    }

    const masterPoly = generatePolynomial(1, yIntercept, modulus);
    const masterPolyCommits = masterPoly.map((coeff) => hexPoint(ecCurve.g.mul(coeff)));

    const serverY = getShare(masterPoly, 1, modulus);
    const serverPoly = generatePolynomial(threshold - 1, serverY, modulus);
    const serverPolyCommits = serverPoly.map((coeff) => hexPoint(ecCurve.g.mul(coeff)));

    const userShareVal = getShare(masterPoly, 99, modulus);
    const userEnc = await encryptSecp(userTempPubkey, Buffer.from(userShareVal.toString(16, 64), "hex"));

    const serverEncs = [];
    for (let j = 0; j < pubkeys.length; j++) {
      const sVal = getShare(serverPoly, j + 1, modulus);
      const enc = await encryptSecp(pubkeys[j], Buffer.from(sVal.toString(16, 64), "hex"));
      serverEncs.push(enc);
    }

    data.push({
      master_poly_commits: masterPolyCommits,
      server_poly_commits: serverPolyCommits,
      target_encryptions: {
        user_enc: userEnc,
        server_encs: serverEncs,
      },
    });
  }

  await store.recordRss(labelInfo.label, {
    round: 1,
    serverSet,
    keyType,
    targetIndexes: targetIndexList,
  });

  return {
    target_index: targetIndexList,
    data,
  };
}

async function handleRssRound2(body, { config, store }) {
  const {
    server_index: serverIndex,
    target_index: targetIndexList,
    data,
    key_type: keyType = "secp256k1",
  } = body || {};

  const idxNum = Number(serverIndex);
  if (!Number.isInteger(idxNum) || idxNum < 1) {
    throw new AuthError(400, `Invalid server_index in rss_round_2: ${serverIndex}`);
  }
  if (!Array.isArray(targetIndexList) || !Array.isArray(data) || targetIndexList.length !== data.length) {
    throw new AuthError(400, "Inconsistent target_index and data lengths in rss_round_2");
  }

  const ecCurve = getCurve(keyType);
  const modulus = ecCurve.n;
  const privKeyBuf = Buffer.from(config.self.privateKeyHex, "hex");
  const responseData = [];

  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const {
      master_commits: masterCommits,
      server_commits: serverCommits,
      server_encs: serverEncs,
      factor_pubkeys: factorPubkeys,
    } = item || {};

    if (!Array.isArray(masterCommits) || masterCommits.length !== 2) {
      throw new AuthError(400, "master_commits must contain 2 polynomial commitments");
    }
    if (!Array.isArray(serverCommits) || serverCommits.length < 1) {
      throw new AuthError(400, "server_commits must be non-empty");
    }
    if (!Array.isArray(serverEncs) || serverEncs.length === 0) {
      throw new AuthError(400, "server_encs must be non-empty");
    }
    if (!Array.isArray(factorPubkeys) || factorPubkeys.length === 0) {
      throw new AuthError(400, "factor_pubkeys must be non-empty");
    }

    const mcPoints = masterCommits.map((p) => ecPoint(ecCurve, p));
    const scPoints = serverCommits.map((p) => ecPoint(ecCurve, p));
    if (!mcPoints[0].add(mcPoints[1]).eq(scPoints[0])) {
      throw new AuthError(400, "rss_round_2 master_commits inconsistent with server_commits[0]");
    }

    let summedShare = new BN(0);
    for (const enc of serverEncs) {
      let decBuf;
      try {
        decBuf = await decryptSecp(privKeyBuf, enc);
      } catch (err) {
        throw new AuthError(400, `Failed to decrypt server_enc on node ${config.nodeIndex}: ${err.message}`);
      }
      summedShare = summedShare.add(new BN(decBuf)).umod(modulus);
    }

    // Verify summedShare matches Feldman evaluation of server_commits at x = serverIndex (DKG position)
    let expectedCommit = ecCurve.curve.g.add(ecCurve.curve.g.neg());
    const xIdx = new BN(idxNum);
    for (let k = 0; k < scPoints.length; k++) {
      const powX = xIdx.pow(new BN(k)).umod(modulus);
      expectedCommit = expectedCommit.add(scPoints[k].mul(powX));
    }
    if (!ecCurve.g.mul(summedShare).eq(expectedCommit)) {
      throw new AuthError(400, `Summed share fails commitment verification on node ${config.nodeIndex}`);
    }

    const shareBuf = Buffer.from(summedShare.toString(16, 64), "hex");
    const encs = [];
    for (const factorPub of factorPubkeys) {
      encs.push(await encryptSecp(factorPub, shareBuf));
    }
    responseData.push({ encs });
  }

  await store.recordRss(`round2:${Date.now()}`, {
    round: 2,
    keyType,
    targetIndexes: targetIndexList,
    factorCount: data.reduce((n, d) => n + (d.factor_pubkeys ? d.factor_pubkeys.length : 0), 0),
  });

  return {
    target_index: targetIndexList,
    data: responseData,
  };
}

module.exports = {
  handleRssRound1,
  handleRssRound2,
};
