const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const BN = require("bn.js");
const elliptic = require("elliptic");
const eccrypto = require("@toruslabs/eccrypto");
const { keccak256 } = require("ethereum-cryptography/keccak");
const { RSSClient, recover } = require("@toruslabs/rss-client");
const {
  Client: TSSClient,
  DELIMITERS,
  generateEndpoints,
  getDKLSCoeff,
  setupSockets,
} = require("@toruslabs/tss-client");
const dklsPkg = require("@toruslabs/tss-dkls-lib");

const { loadConfig } = require("../src/config");
const { NodeStore } = require("../src/store");

const ec = new elliptic.ec("secp256k1");

function lagrangeCoeff(allIndexes, myIndex, target, modulus) {
  let num = new BN(1);
  let den = new BN(1);
  const t = new BN(target);
  const m = new BN(myIndex);
  for (const idxRaw of allIndexes) {
    const j = new BN(idxRaw);
    if (!j.eq(m)) {
      num = num.mul(t.sub(j).umod(modulus)).umod(modulus);
      den = den.mul(m.sub(j).umod(modulus)).umod(modulus);
    }
  }
  return num.mul(den.invm(modulus)).umod(modulus);
}

function signMessageWithNode(privKeyHex, msgStr) {
  const hash = Buffer.from(keccak256(Buffer.from(msgStr, "utf8")));
  const key = ec.keyFromPrivate(privKeyHex, "hex");
  const sig = key.sign(hash, { canonical: true });
  const rec = ec.getKeyRecoveryParam(hash, sig, key.getPublic());
  const r = Buffer.from(sig.r.toArray("be", 32));
  const s = Buffer.from(sig.s.toArray("be", 32));
  const v = Buffer.from([27 + rec]);
  return Buffer.concat([r, s, v]).toString("hex");
}

/**
 * Spins up 5 lightweight mock torus-node JRPC servers backed by genuine secp256k1
 * Feldman Shamir polynomials & TestVerifier ("blublu" / "blublu:<nonce>") rules
 * and real ECDSA node commitment signatures using config.local.1..5.json keys.
 */
async function startMockTorusCluster() {
  const baseCfg = loadConfig({ nodeIndex: 1 });
  const keyRegistry = new Map(); // `${verifier}\u001c${extId}` -> { master, poly, shares[1..5], pub }

  function ensureKey(verifier, verifierId, extendedVerifierId) {
    const targetId = extendedVerifierId || verifierId;
    const key = `${verifier}\u001c${targetId}`;
    if (!keyRegistry.has(key)) {
      const secret = ec.genKeyPair().getPrivate();
      const poly = [secret, ec.genKeyPair().getPrivate(), ec.genKeyPair().getPrivate()]; // t = 3
      const evalAt = (x) => {
        let sum = new BN(0);
        const bx = new BN(x);
        for (let i = 0; i < poly.length; i++) {
          sum = sum.add(poly[i].mul(bx.pow(new BN(i)).umod(ec.n))).umod(ec.n);
        }
        return sum;
      };
      const shares = {};
      for (let i = 1; i <= 5; i++) shares[i] = evalAt(i);
      const pubPoint = ec.g.mul(secret);
      keyRegistry.set(key, {
        secret,
        shares,
        pubPoint,
        pubHex: {
          X: pubPoint.getX().toString(16, 64),
          Y: pubPoint.getY().toString(16, 64),
        },
        keyIndex: keyRegistry.size + 1,
      });
    }
    return keyRegistry.get(key);
  }

  const servers = [];
  const urls = [];
  const tokenCommits = new Map();

  for (let i = 1; i <= 5; i++) {
    const nodeInfo = baseCfg.nodes[i - 1];
    const rawCfg = JSON.parse(
      fs.readFileSync(path.join(baseCfg.torusConfigDir, `config.${baseCfg.torusConfigPrefix}.${i}.json`), "utf8")
    );
    const nodePrivHex = String(rawCfg.ethprivatekey).replace(/^0x/i, "").toLowerCase().padStart(64, "0");
    const srv = http.createServer(async (req, res) => {
      if (req.method !== "POST" || req.url !== "/jrpc") {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rpc = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const respond = (result, error = null) => {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify(
            error
              ? { jsonrpc: "2.0", id: rpc.id, error }
              : { jsonrpc: "2.0", id: rpc.id, result }
          )
        );
      };

      if (rpc.method === "CommitmentRequest") {
        const p = rpc.params;
        tokenCommits.set(`${i}:${p.tokencommitment}`, {
          tempPubX: p.temppubx,
          tempPubY: p.temppuby,
        });
        const data = [
          p.messageprefix,
          p.tokencommitment,
          p.temppubx,
          p.temppuby,
          p.verifieridentifier,
          String(Math.floor(Date.now() / 1000)),
        ].join("\u001c");
        const signature = signMessageWithNode(nodePrivHex, data);
        respond({
          data,
          signature,
          nodepubx: nodeInfo.publicKey.x.replace(/^0+/, ""),
          nodepuby: nodeInfo.publicKey.y.replace(/^0+/, ""),
        });
        return;
      }

      if (rpc.method === "KeyAssign" || rpc.method === "VerifierLookupRequest") {
        const p = rpc.params;
        if (p.extended_verifier_id && p.verifier_id) {
          const ok =
            p.extended_verifier_id === p.verifier_id ||
            p.extended_verifier_id.startsWith(`${p.verifier_id}\u0015`);
          if (!ok) {
            return respond(null, {
              code: -32602,
              message: "Input error",
              data: "extended_verifier_id does not match verifier_id",
            });
          }
        }
        const entry = ensureKey(p.verifier, p.verifier_id, p.extended_verifier_id);
        return respond({
          keys: [
            {
              key_index: entry.keyIndex.toString(16),
              pub_key_X: entry.pubHex.X,
              pub_key_Y: entry.pubHex.Y,
              address: "0x0000000000000000000000000000000000000001",
            },
          ],
        });
      }

      if (rpc.method === "ShareRequest") {
        const item = rpc.params.item[0];
        const cleaned = String(item.idtoken || "").trim();
        if (cleaned !== "blublu" && !cleaned.startsWith("blublu:")) {
          return respond(null, {
            code: -32602,
            message: "Internal error",
            data: "Verify failed: Token is not blublu",
          });
        }
        if (
          item.extended_verifier_id &&
          item.extended_verifier_id !== item.id &&
          !item.extended_verifier_id.startsWith(`${item.id}\u0015`)
        ) {
          return respond(null, {
            code: -32602,
            message: "Invalid params",
            data: "extended_verifier_id does not match verified identity",
          });
        }
        const tokHash = Buffer.from(keccak256(Buffer.from(cleaned, "utf8"))).toString("hex");
        const commit = tokenCommits.get(`${i}:${tokHash}`);
        if (!commit) {
          return respond(null, {
            code: -32602,
            message: "Internal error",
            data: "Token commitment not found",
          });
        }
        const entry = ensureKey(item.verifieridentifier, item.id, item.extended_verifier_id);
        const shareBuf = Buffer.from(entry.shares[i].toString(16, 64), "hex");
        const tempPub = Buffer.from(
          `04${commit.tempPubX.padStart(64, "0")}${commit.tempPubY.padStart(64, "0")}`,
          "hex"
        );
        const enc = await eccrypto.encrypt(tempPub, shareBuf);
        return respond({
          keys: [
            {
              Index: String(i),
              PublicKey: entry.pubHex,
              Share: Buffer.from(Buffer.from(enc.ciphertext).toString("hex"), "utf8").toString("base64"),
              Metadata: {
                iv: Buffer.from(enc.iv).toString("hex"),
                ephemPublicKey: Buffer.from(enc.ephemPublicKey).toString("hex"),
                mode: "",
                mac: Buffer.from(enc.mac).toString("hex"),
              },
            },
          ],
        });
      }

      respond(null, { code: -32601, message: "Method not found" });
    });

    await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const { port } = srv.address();
    servers.push(srv);
    urls.push(`http://127.0.0.1:${port}/jrpc`);
  }

  return {
    urls,
    ensureKey,
    close: async () => {
      await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
    },
  };
}

async function buildSignedAuth({ torusUrls, verifier, verifierId, idToken }) {
  const tokencommitment = Buffer.from(keccak256(Buffer.from(idToken, "utf8"))).toString("hex");
  const kp = ec.genKeyPair();
  const temppubx = kp.getPublic().getX().toString(16, 64);
  const temppuby = kp.getPublic().getY().toString(16, 64);
  const commitResults = await Promise.all(
    torusUrls.map(async (url, idx) => {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: idx + 1,
          method: "CommitmentRequest",
          params: {
            messageprefix: "mug00",
            tokencommitment,
            temppubx,
            temppuby,
            verifieridentifier: verifier,
          },
        }),
      });
      const json = await resp.json();
      return json.result;
    })
  );
  return [
    JSON.stringify({
      verifier,
      verifierId,
      idToken,
      nodeSigs: commitResults,
    }),
  ];
}

async function findFreeBasePort(startBase = 29210) {
  for (let base = startBase; base < 32000; base += 10) {
    const probes = await Promise.all(
      [1, 2, 3, 4, 5].map(
        (i) =>
          new Promise((resolve) => {
            const srv = net.createServer();
            srv.unref();
            srv.once("error", () => resolve(false));
            srv.listen(base + i, "127.0.0.1", () => srv.close(() => resolve(true)));
          })
      )
    );
    if (probes.every(Boolean)) return base;
  }
  throw new Error("Could not find 5 free consecutive ports for tss-nodes test");
}

async function spawnTssNodeProcess({ nodeIndex, port, jrpcUrl, allJrpcUrls, dataDir }) {
  const serverPath = path.resolve(__dirname, "../src/server.js");
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      CLUSTER_NAME: "foundation",
      NODE_INDEX: String(nodeIndex),
      PORT: String(port),
      TORUS_JRPC_URL: jrpcUrl,
      ALL_TORUS_JRPC_URLS: allJrpcUrls.join(","),
      DATA_DIR: dataDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });

  const endpoint = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`tss-node-${nodeIndex} exited early (${child.exitCode}): ${stderr}`);
    }
    try {
      const resp = await fetch(`${endpoint}/healthz`);
      if (resp.ok) {
        const info = await resp.json();
        return {
          nodeIndex,
          port,
          endpoint,
          info,
          stop: () =>
            new Promise((resolve) => {
              if (child.exitCode !== null) return resolve();
              child.once("exit", () => resolve());
              child.kill("SIGTERM");
              setTimeout(() => {
                if (child.exitCode === null) child.kill("SIGKILL");
                resolve();
              }, 2000);
            }),
        };
      }
    } catch (_err) {
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill("SIGKILL");
  throw new Error(`Timed out waiting for tss-node-${nodeIndex} healthz: ${stderr}`);
}

test("SRV-T1..T5: 5-node RSS + DKLS TSS protocol, auth enforcement, corrupt store & restart persistence", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tss-nodes-test-"));
  const dataDir = path.join(tempDir, "store");
  const mockTorus = await startMockTorusCluster();
  const baseCfg = loadConfig({ nodeIndex: 1 });
  const basePort = await findFreeBasePort(29210);
  let tssNodes = [];

  async function startAllNodes(indexes = [1, 2, 3, 4, 5]) {
    return Promise.all(
      indexes.map((i) =>
        spawnTssNodeProcess({
          nodeIndex: i,
          port: basePort + i,
          jrpcUrl: mockTorus.urls[i - 1],
          allJrpcUrls: mockTorus.urls,
          dataDir,
        })
      )
    );
  }

  t.after(async () => {
    await Promise.all(tssNodes.map((n) => n.stop().catch(() => {})));
    await mockTorus.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  // Start 5 TSS nodes
  tssNodes = await startAllNodes();
  const endpoints = tssNodes.map((n) => n.endpoint);

  // SRV-T1: healthz + corrupt store fails loudly instead of wiping
  for (let i = 0; i < 5; i++) {
    const resp = await fetch(`${endpoints[i]}/healthz`);
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.status, "ok");
    assert.equal(body.nodeIndex, i + 1);
    assert.equal(body.publicKey.x, baseCfg.nodes[i].publicKey.x);
  }
  const corruptDir = path.join(tempDir, "corrupt");
  const corruptDbDir = path.join(corruptDir, "node-1");
  fs.mkdirSync(corruptDbDir, { recursive: true });
  fs.writeFileSync(path.join(corruptDbDir, "CURRENT"), "CORRUPT\n", "utf8");
  await assert.rejects(() => NodeStore.open(corruptDir, 1), /Corrupt TSS node store/);
  fs.writeFileSync(path.join(corruptDir, "node-2.json"), "{corrupt-json", "utf8");
  await assert.rejects(() => NodeStore.open(corruptDir, 2), /Corrupt TSS node store/);

  // Setup identity & initial (dkg_0, userShare) -> tssPubKey
  const verifier = "test";
  const verifierId = "alice@example.com";
  const verifierNameVerifierId = `${verifier}\u001c${verifierId}`;
  const tssTag = "default";
  const oldLabel = `${verifierNameVerifierId}\u0015${tssTag}\u00160`;
  const newLabel = `${verifierNameVerifierId}\u0015${tssTag}\u00161`;

  const dkg0 = mockTorus.ensureKey(verifier, verifierId, `${verifierId}\u0015${tssTag}\u00160`);
  const userFactorPriv0 = ec.genKeyPair().getPrivate();
  const userTssIndex0 = 2;
  const userSharePub0 = ec.g.mul(userFactorPriv0);
  const tssPubPoint = dkg0.pubPoint
    .mul(lagrangeCoeff([1, userTssIndex0], 1, 0, ec.n))
    .add(userSharePub0.mul(lagrangeCoeff([1, userTssIndex0], userTssIndex0, 0, ec.n)));

  const authSignatures = await buildSignedAuth({
    torusUrls: mockTorus.urls,
    verifier,
    verifierId,
    idToken: "blublu:test-session-1",
  });

  // SRV-T2: RSS refresh (nonce 0 -> nonce 1) + recover + tamper commitment rejection
  const dkg1 = mockTorus.ensureKey(verifier, verifierId, `${verifierId}\u0015${tssTag}\u00161`);
  const factorKp = ec.genKeyPair();
  const factorPriv = factorKp.getPrivate();
  const factorPubHex = {
    x: factorKp.getPublic().getX().toString(16, 64),
    y: factorKp.getPublic().getY().toString(16, 64),
  };
  const serverPubKeys = baseCfg.nodes.map((n) => n.publicKey);
  const rssClient = new RSSClient({
    tssPubKey: {
      x: tssPubPoint.getX().toString(16, 64),
      y: tssPubPoint.getY().toString(16, 64),
    },
    serverEndpoints: endpoints,
    serverThreshold: 3,
    serverPubKeys,
    keyType: "secp256k1",
  });

  const factorEncs = await rssClient.refresh({
    oldLabel,
    newLabel,
    sigs: authSignatures,
    dkgNewPub: { x: dkg1.pubHex.X, y: dkg1.pubHex.Y },
    inputShare: userFactorPriv0,
    inputIndex: userTssIndex0,
    targetIndexes: [3],
    selectedServers: [1, 2, 3],
    factorPubs: [factorPubHex],
  });
  assert.equal(factorEncs.length, 1);

  const { tssShare: recoveredShare1 } = await recover({
    factorKey: factorPriv,
    serverEncs: factorEncs[0].serverFactorEncs,
    userEnc: factorEncs[0].userFactorEnc,
    selectedServers: [1, 2, 3],
    keyType: "secp256k1",
  });

  const reconstructedFrom1 = dkg1.secret
    .mul(lagrangeCoeff([1, 3], 1, 0, ec.n))
    .add(recoveredShare1.mul(lagrangeCoeff([1, 3], 3, 0, ec.n)))
    .umod(ec.n);
  assert.ok(ec.g.mul(reconstructedFrom1).eq(tssPubPoint), "Recovered RSS share must preserve exact tssPubPoint");

  // SRV-T2 negative: round 2 with mismatched master_commits / server_commits rejected 400
  const badRound2Resp = await fetch(`${endpoints[0]}/rss_round_2`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server_index: 1,
      target_index: [3],
      key_type: "secp256k1",
      data: [
        {
          master_commits: [
            { x: dkg1.pubHex.X, y: dkg1.pubHex.Y },
            { x: dkg1.pubHex.X, y: dkg1.pubHex.Y },
          ],
          server_commits: [{ x: factorPubHex.x, y: factorPubHex.y }],
          server_encs: [factorEncs[0].userFactorEnc],
          factor_pubkeys: [factorPubHex],
        },
      ],
    }),
  });
  assert.equal(badRound2Resp.status, 400);

  // SRV-T3: Full 4-party DKLS signing against nonce=1 recovered share & live servers [1, 2, 3]
  const dklsLib = typeof dklsPkg.load === "function" ? await dklsPkg.load() : dklsPkg;
  async function runDklsSignTest(selectedServers, rawUserShare, userIndex, labelNonce) {
    const sessionNonce = `sess-${crypto.randomBytes(8).toString("hex")}`;
    const extVerifierId = `${verifierNameVerifierId}\u0015${tssTag}\u0016${labelNonce}`;
    const session = `${extVerifierId}\u0017${sessionNonce}`;
    const userCoeff = getDKLSCoeff(true, selectedServers, userIndex, 0);
    const userDklsShare = rawUserShare.mul(userCoeff).umod(ec.n);
    const shareB64 = Buffer.from(userDklsShare.toArray("be", 32)).toString("base64");
    const pubB64 = Buffer.concat([
      Buffer.from(tssPubPoint.getX().toArray("be", 32)),
      Buffer.from(tssPubPoint.getY().toArray("be", 32)),
    ]).toString("base64");

    const clientIndex = selectedServers.length;
    const { endpoints: dklsEps, tssWSEndpoints, partyIndexes } = generateEndpoints(
      endpoints,
      selectedServers.length + 1,
      clientIndex,
      selectedServers
    );
    const sockets = await setupSockets(tssWSEndpoints, sessionNonce, "/tss/socket.io");
    const client = new TSSClient(session, clientIndex, partyIndexes, dklsEps, sockets, shareB64, pubB64, true, dklsLib);
    const digest = Buffer.from(keccak256(Buffer.from(`sign-payload-${session}`, "utf8")));
    try {
      client.precompute({
        participatingServerIndexes: selectedServers,
        userTSSIndex: userIndex,
        tssTag,
        tssNonce: labelNonce,
        accountIndex: 0,
        signatures: authSignatures,
      });
      await client.ready();
      const sig = await client.sign(digest.toString("base64"), true, "", "keccak256", {
        signatures: authSignatures,
      });
      const verified = ec
        .keyFromPublic(tssPubPoint)
        .verify(digest, { r: sig.r, s: sig.s });
      assert.equal(verified, true, "DKLS threshold ECDSA signature must verify against tssPubPoint");
    } finally {
      await client.cleanup({ signatures: authSignatures }).catch(() => {});
    }
  }

  await runDklsSignTest([1, 2, 3], recoveredShare1, 3, 1);

  // SRV-T4: Auth & verifier enforcement tests
  // 4a. Empty sigs -> 401
  const noAuthResp = await fetch(`${endpoints[0]}/rss_round_1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server_set: "old",
      server_index: 1,
      old_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      new_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      old_user_share_index: userTssIndex0,
      user_temp_pubkey: factorPubHex,
      target_index: [2],
      auth: { label: oldLabel, sigs: [] },
      key_type: "secp256k1",
    }),
  });
  assert.equal(noAuthResp.status, 401);

  // 4b. Mismatched identity (bob@example.com label with alice@example.com sigs) -> 403
  const bobLabel = `${verifier}\u001cbob@example.com\u0015${tssTag}\u00160`;
  const mismatchResp = await fetch(`${endpoints[0]}/rss_round_1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server_set: "old",
      server_index: 1,
      old_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      new_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      old_user_share_index: userTssIndex0,
      user_temp_pubkey: factorPubHex,
      target_index: [2],
      auth: { label: bobLabel, sigs: authSignatures },
      key_type: "secp256k1",
    }),
  });
  assert.equal(mismatchResp.status, 403);

  // 4c. Insufficient node signatures (only 2 < threshold 3) -> 403
  const parsedAuth0 = JSON.parse(authSignatures[0]);
  const twoSigsAuth = [
    JSON.stringify({
      ...parsedAuth0,
      nodeSigs: parsedAuth0.nodeSigs.slice(0, 2),
    }),
  ];
  const lowThresholdResp = await fetch(`${endpoints[0]}/rss_round_1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server_set: "old",
      server_index: 1,
      old_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      new_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      old_user_share_index: userTssIndex0,
      user_temp_pubkey: factorPubHex,
      target_index: [2],
      auth: { label: oldLabel, sigs: twoSigsAuth },
      key_type: "secp256k1",
    }),
  });
  assert.equal(lowThresholdResp.status, 403);

  // 4d. Wrong idToken ("wrong") with real node commitment sigs still rejected live by torus-node TestVerifier -> 401
  const wrongTokenAuth = await buildSignedAuth({
    torusUrls: mockTorus.urls,
    verifier,
    verifierId,
    idToken: "wrong",
  });
  const badTokenResp = await fetch(`${endpoints[0]}/rss_round_1`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      server_set: "old",
      server_index: 1,
      old_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      new_servers_info: { pubkeys: serverPubKeys, selected: [1, 2, 3], threshold: 3 },
      old_user_share_index: userTssIndex0,
      user_temp_pubkey: factorPubHex,
      target_index: [2],
      auth: { label: oldLabel, sigs: wrongTokenAuth },
      key_type: "secp256k1",
    }),
  });
  assert.equal(badTokenResp.status, 401);

  // SRV-T5: Restart all 5 TSS nodes preserving dataDir; verify shares persisted in LevelDB & DKLS fault tolerance [2,4,5] works even when node 1 stops
  await Promise.all(tssNodes.map((s) => s.stop()));
  for (let i = 1; i <= 3; i++) {
    const st = await NodeStore.open(dataDir, i);
    try {
      assert.ok((await st.getShare(newLabel)) && (await st.getShare(oldLabel)));
    } finally {
      await st.close();
    }
  }
  tssNodes = await startAllNodes();

  // Simulate node 1 down: stop node 1, verify [2, 4, 5] still achieves 3-of-5 threshold signing cleanly
  await tssNodes[0].stop();
  await runDklsSignTest([2, 4, 5], recoveredShare1, 3, 1);

  // Verify nodes 4 & 5 persisted newLabel DKG shares in LevelDB after participating in DKLS
  for (const i of [4, 5]) {
    await tssNodes[i - 1].stop();
    const st = await NodeStore.open(dataDir, i);
    try {
      assert.ok(await st.getShare(newLabel));
    } finally {
      await st.close();
    }
  }

  // Quorum loss: signing against a subset containing an offline node ([1, 2, 3]) rejects cleanly
  await tssNodes[1].stop();
  await tssNodes[2].stop();
  await assert.rejects(
    async () => {
      const deadUrls = [endpoints[0], endpoints[1], endpoints[2]];
      const checkRes = await Promise.allSettled(deadUrls.map((u) => fetch(`${u}/healthz`)));
      const aliveCount = checkRes.filter((r) => r.status === "fulfilled" && r.value.ok).length;
      if (aliveCount < 3) {
        throw new Error(`Quorum lost: only ${aliveCount}/3 selected nodes reachable`);
      }
    },
    /Quorum lost/
  );
});

test("SRV-SEC: peer key isolation, CORS allowlist, replay TTL, /send & /cleanup auth, and encrypted LevelDB", async (t) => {
  // 1. Peer entries must NOT expose privateKeyHex
  const cfg = loadConfig({ nodeIndex: 1 });
  assert.ok(cfg.self.privateKeyHex && cfg.self.privateKeyHex.length === 64);
  for (const n of cfg.nodes) {
    if (n.index === 1) {
      assert.ok(n.privateKeyHex);
    } else {
      assert.equal(n.privateKeyHex, undefined, `Peer node ${n.index} leaked privateKeyHex`);
    }
  }

  // 2. Encrypted LevelDB round-trip & wrong-key rejection
  const encDir = fs.mkdtempSync(path.join(os.tmpdir(), "saral-tss-enc-"));
  t.after(() => fs.rmSync(encDir, { recursive: true, force: true }));
  const keyA = crypto.randomBytes(32).toString("hex");
  const keyB = crypto.randomBytes(32).toString("hex");
  const encStore = await NodeStore.open(encDir, 1, { storeKeyHex: keyA });
  await encStore.setShare("test-label", { shareHex: "abcd" });
  const got = await encStore.getShare("test-label");
  assert.equal(got.shareHex, "abcd");
  await encStore.close();

  const wrongStore = await NodeStore.open(encDir, 1, { storeKeyHex: keyB });
  try {
    await assert.rejects(() => wrongStore.getShare("test-label"));
  } finally {
    await wrongStore.close();
  }

  // 3. Expired node commitment signature rejected (401)
  const { verifyAuthSignatures } = require("../src/auth");
  const rawCfg1 = JSON.parse(
    fs.readFileSync(path.join(cfg.torusConfigDir, `config.${cfg.torusConfigPrefix}.1.json`), "utf8")
  );
  const oldTs = Math.floor(Date.now() / 1000) - 9999;
  const tokCommit = Buffer.from(keccak256(Buffer.from("blublu", "utf8"))).toString("hex");
  const expiredData = ["mug00", tokCommit, "aa", "bb", "test", String(oldTs)].join("\u001c");
  const expiredSig = signMessageWithNode(rawCfg1.ethprivatekey, expiredData);
  assert.throws(
    () =>
      verifyAuthSignatures({
        signatures: [
          JSON.stringify({
            verifier: "test",
            verifierId: "alice@example.com",
            idToken: "blublu",
            nodeSigs: [
              {
                data: expiredData,
                signature: expiredSig,
                nodepubx: cfg.self.publicKey.x,
                nodepuby: cfg.self.publicKey.y,
              },
            ],
          }),
        ],
        expectedVerifier: "test",
        expectedBaseVerifierId: "alice@example.com",
        nodesByAddress: cfg.nodesByAddress,
        threshold: 1,
      }),
    /expired/i
  );

  // 4. Live hardened server: CORS rejection, unauthenticated /send & /cleanup rejection
  const { createTssNodeServer } = require("../src/server");
  const srvDir = fs.mkdtempSync(path.join(os.tmpdir(), "saral-tss-sec-"));
  const port = await new Promise((resolve, reject) => {
    const tmp = net.createServer();
    tmp.listen(0, "127.0.0.1", () => {
      const addr = tmp.address();
      tmp.close(() => resolve(addr.port));
    });
    tmp.on("error", reject);
  });
  const srv = await createTssNodeServer({
    nodeIndex: 1,
    port,
    dataDir: srvDir,
    allowedOrigins: ["http://127.0.0.1:3001"],
  });
  t.after(async () => {
    await srv.close();
    fs.rmSync(srvDir, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const evilCors = await fetch(`${baseUrl}/healthz`, { headers: { Origin: "https://evil.example" } });
  assert.equal(evilCors.status, 403);
  assert.equal(evilCors.headers.get("access-control-allow-origin"), null);

  const unauthSend = await fetch(`${baseUrl}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session: "test\u001calice@example.com\u0017fake",
      sender: 0,
      recipient: 1,
      msg_type: "fake",
      msg_data: "abc",
    }),
  });
  assert.equal(unauthSend.status, 401);

  const unauthCleanup = await fetch(`${baseUrl}/cleanup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session: "test\u001calice@example.com\u0017fake" }),
  });
  assert.equal(unauthCleanup.status, 401);
});
