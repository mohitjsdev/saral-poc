import { KeyType } from "@tkey/common-types";
import { hexPoint } from "@toruslabs/rss-client";
import { getDenormaliseCoeff, getDKLSCoeff, getEc } from "@toruslabs/tss-client";
import dklsLib from "@toruslabs/tss-dkls-lib";
import assert, { deepStrictEqual, equal, fail, rejects } from "assert";
import BN from "bn.js";
import crypto from "crypto";
import { ec as EC } from "elliptic";
import { keccak256 } from "ethereum-cryptography/keccak";
import { describe, it } from "vitest";

import {
  bnToBigInt,
  factorKeyCurve,
  getExtendedVerifierId,
  getLagrangeCoeffs,
  getPubKeyPoint,
  MultiClusterNodeDetails,
  pointToDklsPubKeyBase64,
  requireCurveOrder,
  scalarToDklsShareBase64,
  TKeyTSS,
  toEllipticPoint,
  TSSTorusServiceProvider,
} from "../src";
import { createMockTssInfra, generateIdToken, generateKey, initStorageLayer } from "./helpers";

const TEST_KEY_TYPES = [KeyType.secp256k1, KeyType.ed25519];

describe("TKeyTSS Unit & Protocol Suite (TSS-U1..TSS-U7 + DKLS)", () => {
  TEST_KEY_TYPES.forEach((TSS_KEY_TYPE) => {
    const ecFactor = factorKeyCurve;
    const ecTSS = new EC(TSS_KEY_TYPE);
    const curveOrder = requireCurveOrder(ecTSS);
    const infra = createMockTssInfra(5, 3);
    const manualSync = true;

    describe(`keyType=${TSS_KEY_TYPE}`, () => {
      it("TSS-U1: initializes TSS key and reconstructs matching TSS share from factor key", async () => {
        const postboxKey = ecFactor.genKeyPair().getPrivate();
        const sp = infra.createProvider({
          authConnectionId: "test",
          userId: `u1-${TSS_KEY_TYPE}@torus.test`,
          postboxKey,
          keyType: TSS_KEY_TYPE,
        });
        const storageLayer = initStorageLayer();
        const tb1 = new TKeyTSS({
          serviceProvider: sp,
          storageLayer,
          manualSync,
          tssKeyType: TSS_KEY_TYPE,
        });

        const deviceTSSShare = ecTSS.genKeyPair().getPrivate();
        const deviceTSSIndex = 3;
        const factorKeyPair = ecFactor.genKeyPair();
        const factorKey = factorKeyPair.getPrivate();
        const factorPub = getPubKeyPoint(factorKey, ecFactor);

        await tb1.initialize({ factorPub, deviceTSSShare, deviceTSSIndex });
        const reconstructedKey = await tb1.reconstructKey();
        await tb1.syncLocalMetadataTransitions();

        equal(tb1.secp256k1Key === reconstructedKey.secp256k1Key, true);

        const { tssShare: tss2 } = await tb1.getTSSShare(factorKey);
        const tssCommits = tb1.getTSSCommits();
        const tss2Pub = ecTSS.g.mul(tss2);
        const tssCommitA0 = toEllipticPoint(tssCommits[0]!, ecTSS);
        const tssCommitA1 = toEllipticPoint(tssCommits[1]!, ecTSS);
        const expectedTss2Pub = tssCommitA0.add(tssCommitA1.mul(new BN(deviceTSSIndex)));
        equal(tss2Pub.eq(expectedTss2Pub), true);
      });

      it("TSS-U2: reconstructs TSS public key and derives accountIndex > 0 public keys", async () => {
        const postboxKey = ecFactor.genKeyPair().getPrivate();
        const userId = `u2-${TSS_KEY_TYPE}@torus.test`;
        const sp = infra.createProvider({
          authConnectionId: "test",
          userId,
          postboxKey,
          keyType: TSS_KEY_TYPE,
        });
        const dkg = infra.getOrCreateDkgKey(getExtendedVerifierId(userId, "default", 0), TSS_KEY_TYPE);
        const tss1 = dkg.secret;

        const deviceTSSShare = ecTSS.genKeyPair().getPrivate();
        const deviceTSSIndex = 2;
        const storageLayer = initStorageLayer();
        const tb1 = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync, tssKeyType: TSS_KEY_TYPE });

        const factorKeyPair = ecFactor.genKeyPair();
        const factorKey = factorKeyPair.getPrivate();
        const factorPub = getPubKeyPoint(factorKey, ecFactor);

        await tb1.initialize({ factorPub, deviceTSSShare, deviceTSSIndex });
        const reconstructedKey = await tb1.reconstructKey();
        await tb1.syncLocalMetadataTransitions();
        if (tb1.secp256k1Key !== reconstructedKey.secp256k1Key) fail("key reconstruction failed");

        const { tssShare: tss2 } = await tb1.getTSSShare(factorKey);
        const tssCommits = tb1.getTSSCommits();
        const tssPrivKey = getLagrangeCoeffs(ecTSS, [1, deviceTSSIndex], 1)
          .mul(tss1)
          .add(getLagrangeCoeffs(ecTSS, [1, deviceTSSIndex], deviceTSSIndex).mul(tss2))
          .umod(curveOrder);

        const tssPubKey = ecTSS.g.mul(tssPrivKey);
        equal(tssPubKey.eq(toEllipticPoint(tssCommits[0]!, ecTSS)), true);
        equal(toEllipticPoint(tb1.getTSSPub(), ecTSS).eq(tssPubKey), true);

        if (tb1.tssKeyType !== KeyType.ed25519) {
          const accountIndex = 3;
          const nonce = tb1.computeAccountNonce(accountIndex);
          const tss1Account = tss1.add(nonce).umod(curveOrder);
          const { tssShare: tss2Account } = await tb1.getTSSShare(factorKey, { accountIndex });
          const c1 = getLagrangeCoeffs(ecTSS, [1, deviceTSSIndex], 1);
          const c2 = getLagrangeCoeffs(ecTSS, [1, deviceTSSIndex], deviceTSSIndex);
          const tssAccountPriv = c1.mul(tss1Account).add(c2.mul(tss2Account)).umod(curveOrder);
          const tssAccountPub = ecTSS.g.mul(tssAccountPriv);
          equal(toEllipticPoint(tb1.getTSSPub(accountIndex), ecTSS).eq(tssAccountPub), true);
        }
      });

      it("TSS-U3 & TSS-U4: supports factor add/refresh/delete and rejects deleted factors", async () => {
        const postboxKey = ecFactor.genKeyPair().getPrivate();
        const sp = infra.createProvider({
          authConnectionId: "test",
          userId: `u3-${TSS_KEY_TYPE}@torus.test`,
          postboxKey,
          keyType: TSS_KEY_TYPE,
        });
        const storageLayer = initStorageLayer();
        const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync, tssKeyType: TSS_KEY_TYPE });

        const factorKey = ecFactor.genKeyPair().getPrivate();
        const factorPub = getPubKeyPoint(factorKey, ecFactor);
        const deviceTSSIndex = 2;
        await tb.initialize({ factorPub, deviceTSSShare: ecTSS.genKeyPair().getPrivate(), deviceTSSIndex });
        await tb.reconstructKey();
        await tb.syncLocalMetadataTransitions();

        const originalPub = tb.getTSSPub();

        const sameIdxFactorKey = ecFactor.genKeyPair().getPrivate();
        const sameIdxFactorPub = getPubKeyPoint(sameIdxFactorKey, ecFactor);
        await tb.addFactorPub({
          authSignatures: ["mock-sig"],
          existingFactorKey: factorKey,
          newFactorPub: sameIdxFactorPub,
          newTSSIndex: deviceTSSIndex,
        });
        await tb.syncLocalMetadataTransitions();
        const shareSame = await tb.getTSSShare(sameIdxFactorKey);
        equal(shareSame.tssIndex, deviceTSSIndex);

        const newIdxFactorKey = ecFactor.genKeyPair().getPrivate();
        const newIdxFactorPub = getPubKeyPoint(newIdxFactorKey, ecFactor);
        await tb.addFactorPub({
          authSignatures: ["mock-sig"],
          existingFactorKey: factorKey,
          newFactorPub: newIdxFactorPub,
          newTSSIndex: 3,
          refreshShares: true,
        });
        await tb.syncLocalMetadataTransitions();
        equal(tb.getTSSPub().equals(originalPub), true);
        equal(tb.metadata?.tssNonces?.[tb.tssTag], 1);
        const shareNew = await tb.getTSSShare(newIdxFactorKey);
        equal(shareNew.tssIndex, 3);

        await tb.deleteFactorPub({
          factorKey,
          deleteFactorPub: sameIdxFactorPub,
          authSignatures: ["mock-sig"],
        });
        await tb.syncLocalMetadataTransitions();
        await rejects(tb.getTSSShare(sameIdxFactorKey));

        await tb.deleteFactorPub({
          factorKey,
          deleteFactorPub: newIdxFactorPub,
          authSignatures: ["mock-sig"],
        });
        await tb.syncLocalMetadataTransitions();
        await rejects(tb.getTSSShare(newIdxFactorKey));
        await tb.getTSSShare(factorKey);
      });

      it("TSS-U5: imports existing key and exports matching scalar/seed", async () => {
        const postboxKey = ecFactor.genKeyPair().getPrivate();
        const sp = infra.createProvider({
          authConnectionId: "test",
          userId: `u5-${TSS_KEY_TYPE}@torus.test`,
          postboxKey,
          keyType: TSS_KEY_TYPE,
        });
        const storageLayer = initStorageLayer();
        const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync, tssKeyType: TSS_KEY_TYPE });

        const factorKey = ecFactor.genKeyPair().getPrivate();
        const factorPub = getPubKeyPoint(factorKey, ecFactor);
        const imported = generateKey(TSS_KEY_TYPE);

        await tb.initialize({ skipTssInit: true });
        await tb.reconstructKey();
        await tb.importTssKey(
          { tag: "imported", importKey: imported.raw, factorPub, newTSSIndex: 2 },
          { authSignatures: ["mock-sig"] }
        );
        await tb.syncLocalMetadataTransitions();

        const expectedPub = ecTSS.g.mul(imported.scalar);
        equal(toEllipticPoint(tb.getTSSPub(), ecTSS).eq(expectedPub), true);

        const exportedKey = await tb._UNSAFE_exportTssKey({
          factorKey,
          authSignatures: ["mock-sig"],
        });
        assert(exportedKey.eq(imported.scalar));

        if (TSS_KEY_TYPE === KeyType.ed25519) {
          const seed = await tb._UNSAFE_exportTssEd25519Seed({
            factorKey,
            authSignatures: ["mock-sig"],
          });
          deepStrictEqual(new Uint8Array(seed), new Uint8Array(imported.raw));
        } else {
          const exportedIdx2 = await tb._UNSAFE_exportTssKey({
            factorKey,
            authSignatures: ["mock-sig"],
            accountIndex: 2,
          });
          equal(toEllipticPoint(tb.getTSSPub(2), ecTSS).eq(ecTSS.g.mul(exportedIdx2)), true);
        }
      });

      it("TSS-U6: serializes and deserializes TKeyTSS and TSSTorusServiceProvider", async () => {
        const postboxKey = ecFactor.genKeyPair().getPrivate();
        const userId = `u6-${TSS_KEY_TYPE}@torus.test`;
        const sp = infra.createProvider({
          authConnectionId: "test",
          userId,
          postboxKey,
          keyType: TSS_KEY_TYPE,
        });
        const storageLayer = initStorageLayer();
        const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync, tssKeyType: TSS_KEY_TYPE });

        const factorKey = ecFactor.genKeyPair().getPrivate();
        const factorPub = getPubKeyPoint(factorKey, ecFactor);
        await tb.initialize({ factorPub, deviceTSSShare: ecTSS.genKeyPair().getPrivate(), deviceTSSIndex: 2 });
        await tb.reconstructKey();
        await tb.syncLocalMetadataTransitions();

        const serializedTb = JSON.stringify(tb, (_k, v) => (typeof v === "bigint" ? v.toString(16) : v));
        const serializedSp = JSON.stringify(tb.serviceProvider);
        const restoredSp = TSSTorusServiceProvider.fromJSON(JSON.parse(serializedSp));
        restoredSp.getRSSNodeDetails = sp.getRSSNodeDetails;
        restoredSp.getTSSPubKey = sp.getTSSPubKey;

        const restoredTb = await TKeyTSS.fromJSON(JSON.parse(serializedTb), {
          serviceProvider: restoredSp,
          storageLayer,
          manualSync,
          tssKeyType: TSS_KEY_TYPE,
        });
        await restoredTb.reconstructKey();
        const { tssShare } = await restoredTb.getTSSShare(factorKey);
        assert(tssShare.gt(new BN(0)));
        equal(bnToBigInt(tssShare) > 0n, true);
      });
    });
  });

  it("TSS-U7: rejects tampered RSS commitments during refresh", async () => {
    const ecTSS = new EC("secp256k1");
    const infra = createMockTssInfra(5, 3);
    const sp = infra.createProvider({
      authConnectionId: "test",
      userId: "u7-tamper@torus.test",
      postboxKey: ecTSS.genKeyPair().getPrivate(),
      keyType: KeyType.secp256k1,
    });
    const origGetRss = sp.getRSSNodeDetails.bind(sp);
    sp.getRSSNodeDetails = async () => {
      const details = await origGetRss();
      const tamperedNodes = (details.serverEndpoints as unknown as any[]).map((node) => ({
        ...node,
        async post(path: string, body: any) {
          const res = await node.post(path, body);
          if (path === "/rss_round_1") {
            res.data[0].master_poly_commits[0] = hexPoint(ecTSS.g.mul(new BN(42)));
          }
          return res;
        },
      }));
      return { ...details, serverEndpoints: tamperedNodes as unknown as string[] };
    };

    const storageLayer = initStorageLayer();
    const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: true, tssKeyType: KeyType.secp256k1 });
    const factorKey = factorKeyCurve.genKeyPair().getPrivate();
    const factorPub = getPubKeyPoint(factorKey, factorKeyCurve);
    await tb.initialize({ factorPub, deviceTSSShare: ecTSS.genKeyPair().getPrivate(), deviceTSSIndex: 2 });
    await tb.reconstructKey();
    await tb.syncLocalMetadataTransitions();

    const newFactorPub = getPubKeyPoint(factorKeyCurve.genKeyPair().getPrivate(), factorKeyCurve);
    await rejects(
      tb.addFactorPub({
        authSignatures: ["mock-sig"],
        existingFactorKey: factorKey,
        newFactorPub,
        newTSSIndex: 3,
        refreshShares: true,
      }),
      /inconsistent with tssPubKey/
    );
  });

  it("TSS-DKLS: signs 32-byte digest with 3-of-5 server shares + user factor without full-key reconstruction", async () => {
    const secp = getEc();
    const curveOrder = requireCurveOrder(secp);
    const infra = createMockTssInfra(5, 3);
    const userId = "dkls-unit@torus.test";
    const sp = infra.createProvider({
      authConnectionId: "test",
      userId,
      postboxKey: secp.genKeyPair().getPrivate(),
      keyType: KeyType.secp256k1,
    });
    const storageLayer = initStorageLayer();
    const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: true, tssKeyType: KeyType.secp256k1 });

    const factorKey = factorKeyCurve.genKeyPair().getPrivate();
    const factorPub = getPubKeyPoint(factorKey, factorKeyCurve);
    await tb.initialize({ factorPub, deviceTSSShare: secp.genKeyPair().getPrivate(), deviceTSSIndex: 2 });
    await tb.reconstructKey();
    await tb.syncLocalMetadataTransitions();

    const { tssShare: userShare, tssIndex: userTSSIndex } = await tb.getTSSShare(factorKey);
    const dkg = infra.getOrCreateDkgKey(getExtendedVerifierId(userId, "default", 0), KeyType.secp256k1);
    const { generatePolynomial, getShare } = await import("@toruslabs/rss-client");
    const serverPoly = generatePolynomial(2, dkg.secret, () => secp.genKeyPair().getPrivate());

    const selectedServers = [1, 2, 4];
    const userDklsShare = userShare.mul(getDKLSCoeff(true, selectedServers, userTSSIndex, 0)).umod(curveOrder);
    const serverDklsShares = selectedServers.map((idx) =>
      getShare(serverPoly, idx, curveOrder).mul(getDKLSCoeff(false, selectedServers, userTSSIndex, idx)).umod(curveOrder)
    );
    const allShares = [...serverDklsShares, userDklsShare];
    const pubB64 = pointToDklsPubKeyBase64(tb.getTSSPub());

    const queues = new Map<string, { items: string[]; waiters: Array<(val: string) => void> }>();
    const push = (sender: number, recipient: number, msgType: string, msgData: string) => {
      const k = `${sender}:${recipient}:${msgType}`;
      const q = queues.get(k) || { items: [], waiters: [] };
      queues.set(k, q);
      if (q.waiters.length > 0) q.waiters.shift()!(msgData);
      else q.items.push(msgData);
    };
    const pop = (sender: number, recipient: number, msgType: string) => {
      const k = `${sender}:${recipient}:${msgType}`;
      const q = queues.get(k) || { items: [], waiters: [] };
      queues.set(k, q);
      if (q.items.length > 0) return Promise.resolve(q.items.shift()!);
      return new Promise<string>((resolve) => q.waiters.push(resolve));
    };

    const g = globalThis as Record<string, any>;
    g.js_read_msg = async (_s: string, self: number, party: number, msgType: string) =>
      msgType === "ga1_worker_support" ? "unsupported" : pop(party, self, msgType);
    g.js_send_msg = async (_s: string, self: number, party: number, msgType: string, msgData: string) =>
      push(self, party, msgType, msgData);

    const lib = await dklsLib.load();
    const session = `dkls-unit-${Date.now()}`;
    const signers = allShares.map((s, idx) =>
      lib.threshold_signer(session, idx, 4, 4, scalarToDklsShareBase64(s), pubB64)
    );
    const rngs = allShares.map(() => lib.random_generator(crypto.randomBytes(32).toString("base64")));
    try {
      await Promise.all(signers.map((sg, i) => lib.setup(sg, rngs[i]!)));
      const precomputes = await Promise.all(signers.map((sg, i) => lib.precompute(new Uint8Array([0, 1, 2, 3]), sg, rngs[i]!)));
      const digest = Buffer.from(keccak256(Buffer.from("verify dkls unit")));
      const digestB64 = digest.toString("base64");
      const frags = precomputes.map((p) => lib.local_sign(digestB64, true, p));
      const R = lib.get_r_from_precompute(precomputes[3]!);
      const sigB64 = lib.local_verify(digestB64, true, R, frags, pubB64);
      const sigHex = Buffer.from(sigB64, "base64").toString("hex");
      const rBN = new BN(sigHex.slice(0, 64), 16);
      let sBN = new BN(sigHex.slice(64), 16);
      let rec = Buffer.from(R, "base64")[63]! % 2;
      const halfN = curveOrder.div(new BN(2));
      if (sBN.gt(halfN)) {
        sBN = curveOrder.sub(sBN);
        rec = (rec + 1) % 2;
      }
      const recovered = secp.recoverPubKey(digest, { r: rBN, s: sBN }, rec);
      equal(recovered.eq(toEllipticPoint(tb.getTSSPub(), secp)), true);
    } finally {
      signers.forEach((sg, i) => {
        lib.threshold_signer_free(sg);
        lib.random_generator_free(rngs[i]!);
      });
    }
  });

  it("TSS-U8: initializes TSS onto existing TKey metadata without privateKeyUnavailable error", async () => {
    const ecTSS = new EC("secp256k1");
    const infra = createMockTssInfra(5, 3);
    const sp = infra.createProvider({
      authConnectionId: "test",
      userId: "u8-existing-meta@torus.test",
      postboxKey: factorKeyCurve.genKeyPair().getPrivate(),
      keyType: KeyType.secp256k1,
    });
    const storageLayer = initStorageLayer();

    const pre = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: false, tssKeyType: KeyType.secp256k1 });
    await pre.initialize({ skipTssInit: true });
    await pre.reconstructKey();
    const shareStores = pre.getAllShareStoresForLatestPolynomial();
    const deviceShare = shareStores.find((s) => s.share.shareIndex !== 1n)!;

    const resumed = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: true, tssKeyType: KeyType.secp256k1 });
    const factorKey = factorKeyCurve.genKeyPair().getPrivate();
    const factorPub = getPubKeyPoint(factorKey, factorKeyCurve);
    await rejects(resumed.initialize({ withShare: deviceShare, factorPub, deviceTSSIndex: 2 }), /reconstruct key/i);

    const resumed2 = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: true, tssKeyType: KeyType.secp256k1 });
    resumed2.inputShareStore(deviceShare);
    await resumed2.initialize({ factorPub, deviceTSSIndex: 2 });
    await resumed2.reconstructKey();
    await resumed2.syncLocalMetadataTransitions();

    const { tssShare, tssIndex } = await resumed2.getTSSShare(factorKey);
    equal(tssIndex, 2);
    assert(tssShare.gt(new BN(0)));
    assert(ecTSS.g.mul(resumed2.getTSSPub().x ? tssShare : new BN(1)).getX());
  });

  it("TSS-3C: Share 1 = F + P + R across 3 clusters (init, RSS add/delete factor, import, 10-party DKLS)", async () => {
    const secp = new EC("secp256k1");
    const curveOrder = requireCurveOrder(secp);
    const infraF = createMockTssInfra(5, 3);
    const infraP = createMockTssInfra(5, 3);
    const infraR = createMockTssInfra(5, 3);

    const makeClusterDetails = (infra: ReturnType<typeof createMockTssInfra>) => ({
      torusNodeEndpoints: infra.nodes as unknown as string[],
      torusNodeSSSEndpoints: infra.nodes as unknown as string[],
      torusNodeRSSEndpoints: infra.nodes as unknown as string[],
      torusNodeTSSEndpoints: infra.nodes as unknown as string[],
      torusNodePub: infra.pubKeys.map((p) => ({ X: p.x || "", Y: p.y || "" })),
      torusIndexes: [1, 2, 3, 4, 5],
    });

    const multiDetails: MultiClusterNodeDetails = {
      foundation: makeClusterDetails(infraF),
      public: makeClusterDetails(infraP),
      private: makeClusterDetails(infraR),
    };

    const mapInfraByPub = new Map<string, ReturnType<typeof createMockTssInfra>>([
      [infraF.pubKeys[0]!.x || "", infraF],
      [infraP.pubKeys[0]!.x || "", infraP],
      [infraR.pubKeys[0]!.x || "", infraR],
    ]);

    const userId = "tss-3cluster-unit@torus.test";
    const sp = new TSSTorusServiceProvider({
      postboxKey: secp.genKeyPair().getPrivate().toString(16, 64),
      customAuthArgs: {
        network: "sapphire_devnet",
        web3AuthClientId: "test-local",
        baseUrl: "http://localhost:3000",
        keyType: KeyType.secp256k1,
      },
      authConnectionId: "test",
      userId,
      multiClusterNodeDetails: multiDetails,
    });
    sp.customAuthInstance = {
      nodeDetailManager: {
        getNodeDetails: async () => multiDetails.foundation,
        getMultiClusterNodeDetails: async () => multiDetails,
      },
      torus: {
        async getPublicAddress(_eps: unknown, nodePubs: Array<{ X: string }>, params: { extendedVerifierId?: string; verifierId: string }) {
          const targetInfra = mapInfraByPub.get((nodePubs[0]?.X || "").replace(/^0+/, "").padStart(64, "0")) || mapInfraByPub.get(nodePubs[0]?.X || "")!;
          const extId = params.extendedVerifierId || params.verifierId;
          const entry = targetInfra.getOrCreateDkgKey(extId, KeyType.secp256k1);
          return {
            finalKeyData: { X: entry.pubHex.x || "", Y: entry.pubHex.y || "" },
            oAuthKeyData: { X: entry.pubHex.x || "", Y: entry.pubHex.y || "" },
            nodesData: { nodeIndexes: [1, 2, 3, 4, 5] },
          };
        },
      },
    } as never;

    const storageLayer = initStorageLayer();
    const tb = new TKeyTSS({ serviceProvider: sp, storageLayer, manualSync: true, tssKeyType: KeyType.secp256k1 });
    const factor1 = factorKeyCurve.genKeyPair().getPrivate();
    const factor1Pub = getPubKeyPoint(factor1, factorKeyCurve);
    const deviceShare = secp.genKeyPair().getPrivate();

    await tb.initialize({ factorPub: factor1Pub, deviceTSSShare: deviceShare, deviceTSSIndex: 2 });
    await tb.reconstructKey();
    await tb.syncLocalMetadataTransitions();

    // Verify Share1 PubKey == F + P + R
    const clusterRes = await sp.getClusterTSSPubKeys("default", 0);
    assert(clusterRes);
    const expectedSum = toEllipticPoint(clusterRes.clusterPubKeys.foundation, secp)
      .add(toEllipticPoint(clusterRes.clusterPubKeys.public, secp))
      .add(toEllipticPoint(clusterRes.clusterPubKeys.private, secp));
    equal(toEllipticPoint(clusterRes.combinedPubKey, secp).eq(expectedSum), true);

    const initialWalletPub = toEllipticPoint(tb.getTSSPub(), secp);

    // Run 3-cluster RSS: add factor #3 then delete factor #2
    const factor2 = factorKeyCurve.genKeyPair().getPrivate();
    const factor2Pub = getPubKeyPoint(factor2, factorKeyCurve);
    const sig1 = generateIdToken(userId);
    await tb.addFactorPub({
      existingFactorKey: factor1,
      newFactorPub: factor2Pub,
      newTSSIndex: 3,
      selectedServers: [1, 2, 3],
      authSignatures: [sig1],
      clusterSelectedServers: { foundation: [1, 2, 3], public: [2, 3, 5], private: [1, 4, 5] },
      clusterAuthSignatures: { foundation: [sig1], public: [sig1], private: [sig1] },
      refreshShares: true,
    });
    equal(toEllipticPoint(tb.getTSSPub(), secp).eq(initialWalletPub), true);
    equal(tb.metadata?.tssNonces?.default, 1);

    await tb.deleteFactorPub({
      factorKey: factor2,
      deleteFactorPub: factor1Pub,
      selectedServers: [1, 2, 3],
      authSignatures: [sig1],
      clusterSelectedServers: { foundation: [1, 3, 5], public: [1, 2, 4], private: [2, 3, 4] },
      clusterAuthSignatures: { foundation: [sig1], public: [sig1], private: [sig1] },
    });
    equal(toEllipticPoint(tb.getTSSPub(), secp).eq(initialWalletPub), true);
    equal(tb.metadata?.tssNonces?.default, 2);
    await rejects(tb.getTSSShare(factor1));

    // Verify 10-party DKLS23 threshold signing across 3 clusters (3F + 3P + 3R + 1 User)
    const { tssShare: userShare, tssIndex: userTSSIndex } = await tb.getTSSShare(factor2);
    const extId2 = getExtendedVerifierId(userId, "default", 2);
    const { generatePolynomial, getShare } = await import("@toruslabs/rss-client");

    const clusterSel: Record<"foundation" | "public" | "private", { infra: ReturnType<typeof createMockTssInfra>; sel: number[] }> = {
      foundation: { infra: infraF, sel: [1, 3, 5] },
      public: { infra: infraP, sel: [1, 2, 4] },
      private: { infra: infraR, sel: [2, 3, 5] },
    };

    const parties1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const masterLc = getLagrangeCoeffs(secp, [1, userTSSIndex], 1, 0);
    const allShares: BN[] = [];
    let party1 = 1;
    for (const key of ["foundation", "public", "private"] as const) {
      const { infra: cInfra, sel } = clusterSel[key];
      const dkg = cInfra.getOrCreateDkgKey(extId2, KeyType.secp256k1);
      const poly = generatePolynomial(2, dkg.secret, () => secp.genKeyPair().getPrivate());
      for (const pos of sel) {
        const raw = getShare(poly, pos, curveOrder);
        const clusterLc = getLagrangeCoeffs(secp, sel, pos, 0);
        const denorm = getDenormaliseCoeff(party1, parties1);
        const coeff = denorm.mul(clusterLc).umod(curveOrder).mul(masterLc).umod(curveOrder);
        allShares.push(raw.mul(coeff).umod(curveOrder));
        party1 += 1;
      }
    }
    const userDenorm = getDenormaliseCoeff(10, parties1);
    const userCoeff = userDenorm.mul(getLagrangeCoeffs(secp, [1, userTSSIndex], userTSSIndex, 0)).umod(curveOrder);
    allShares.push(userShare.mul(userCoeff).umod(curveOrder));

    const pubB64 = pointToDklsPubKeyBase64(tb.getTSSPub());
    const queues = new Map<string, { items: string[]; waiters: Array<(val: string) => void> }>();
    const push = (sender: number, recipient: number, msgType: string, msgData: string) => {
      const k = `${sender}:${recipient}:${msgType}`;
      const q = queues.get(k) || { items: [], waiters: [] };
      queues.set(k, q);
      if (q.waiters.length > 0) q.waiters.shift()!(msgData);
      else q.items.push(msgData);
    };
    const pop = (sender: number, recipient: number, msgType: string) => {
      const k = `${sender}:${recipient}:${msgType}`;
      const q = queues.get(k) || { items: [], waiters: [] };
      queues.set(k, q);
      if (q.items.length > 0) return Promise.resolve(q.items.shift()!);
      return new Promise<string>((resolve) => q.waiters.push(resolve));
    };

    const g = globalThis as Record<string, any>;
    g.js_read_msg = async (_s: string, self: number, party: number, msgType: string) =>
      msgType === "ga1_worker_support" ? "unsupported" : pop(party, self, msgType);
    g.js_send_msg = async (_s: string, self: number, party: number, msgType: string, msgData: string) =>
      push(self, party, msgType, msgData);

    const lib = await dklsLib.load();
    const session = `dkls-3c-${Date.now()}`;
    const signers = allShares.map((s, idx) => lib.threshold_signer(session, idx, 10, 10, scalarToDklsShareBase64(s), pubB64));
    const rngs = allShares.map(() => lib.random_generator(crypto.randomBytes(32).toString("base64")));
    try {
      await Promise.all(signers.map((sg, i) => lib.setup(sg, rngs[i]!)));
      const precomputes = await Promise.all(
        signers.map((sg, i) => lib.precompute(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), sg, rngs[i]!))
      );
      const digest = Buffer.from(keccak256(Buffer.from("verify 10-party dkls F+P+R")));
      const digestB64 = digest.toString("base64");
      const frags = precomputes.map((p) => lib.local_sign(digestB64, true, p));
      const R = lib.get_r_from_precompute(precomputes[9]!);
      const sigB64 = lib.local_verify(digestB64, true, R, frags, pubB64);
      const sigHex = Buffer.from(sigB64, "base64").toString("hex");
      const rBN = new BN(sigHex.slice(0, 64), 16);
      let sBN = new BN(sigHex.slice(64), 16);
      let rec = Buffer.from(R, "base64")[63]! % 2;
      const halfN = curveOrder.div(new BN(2));
      if (sBN.gt(halfN)) {
        sBN = curveOrder.sub(sBN);
        rec = (rec + 1) % 2;
      }
      const recovered = secp.recoverPubKey(digest, { r: rBN, s: sBN }, rec);
      equal(recovered.eq(initialWalletPub), true);
    } finally {
      signers.forEach((sg, i) => {
        lib.threshold_signer_free(sg);
        lib.random_generator_free(rngs[i]!);
      });
    }
  }, 30000);
});
