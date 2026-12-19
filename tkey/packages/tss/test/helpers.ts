import { IStorageLayer, KeyType, Point } from "@tkey/common-types";
import { MockStorageLayer, TorusStorageLayer } from "@tkey/storage-layer-torus";
import { getEd25519ExtendedPublicKey as getEd25519KeyPairFromSeed } from "@toruslabs/metadata-helpers";
import { decrypt, encrypt, generatePolynomial, getLagrangeCoeff, getShare, hexPoint, IMockServer, PointHex } from "@toruslabs/rss-client";
import BN from "bn.js";
import { ec as EC } from "elliptic";
import { KJUR } from "jsrsasign";

import { requireCurveOrder, TSSTorusServiceProvider } from "../src";

const { METADATA } = process.env;

export function initStorageLayer(): IStorageLayer {
  return !METADATA || METADATA === "mocked" ? new MockStorageLayer() : new TorusStorageLayer({ hostUrl: METADATA });
}

export function generateIdToken(email: string): string {
  const privKey = `-----BEGIN PRIVATE KEY-----\nMEECAQAwEwYHKoZIzj0CAQYIKoZIzj0DAQcEJzAlAgEBBCCD7oLrcKae+jVZPGx52Cb/lKhdKxpXjl9eGNa1MlY57A==\n-----END PRIVATE KEY-----`;
  const alg = "ES256";
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: "torus-key-test",
    aud: "torus-key-test",
    name: email,
    email,
    scope: "email",
    iat,
    eat: iat + 120,
  };
  return KJUR.jws.JWS.sign(alg, { alg }, payload, privKey);
}

export interface MockRssNode extends IMockServer {
  index: number;
  pubHex: PointHex;
}

export interface MockTssInfra {
  nodes: MockRssNode[];
  pubKeys: PointHex[];
  getOrCreateDkgKey: (extendedVerifierId: string, keyType?: KeyType) => { secret: BN; pubHex: PointHex };
  createProvider: (opts: { authConnectionId: string; userId: string; postboxKey: BN; keyType: KeyType }) => TSSTorusServiceProvider;
}

export function createMockTssInfra(nodeCount = 5, threshold = 3): MockTssInfra {
  const secp = new EC("secp256k1");
  const nodeKeyPairs = Array.from({ length: nodeCount }, () => secp.genKeyPair());
  const pubKeys = nodeKeyPairs.map((kp) => hexPoint(kp.getPublic()));
  const dkgKeys = new Map<string, { secret: BN; poly: BN[]; curve: EC; pubHex: PointHex }>();

  function getOrCreateDkgKey(extendedVerifierId: string, keyType: KeyType = KeyType.secp256k1) {
    const mapKey = `${keyType}:${extendedVerifierId}`;
    const existing = dkgKeys.get(mapKey);
    if (existing) return existing;

    const curve = new EC(keyType);
    const secret = curve.genKeyPair().getPrivate();
    const poly = generatePolynomial(threshold - 1, secret, () => curve.genKeyPair().getPrivate());
    const pubHex = hexPoint(curve.g.mul(secret));
    const entry = { secret, poly, curve, pubHex };
    dkgKeys.set(mapKey, entry);
    return entry;
  }

  const nodes: MockRssNode[] = nodeKeyPairs.map((kp, i) => {
    const srvIndex = i + 1;
    const pubHex = pubKeys[i]!;
    const privBuf = Buffer.from(kp.getPrivate().toArray("be", 32));
    return {
      index: srvIndex,
      pubHex,
      async get() {
        return pubHex;
      },
      async post(path: string, rawBody?: unknown) {
        const body = rawBody as Record<string, any>;
        const curve = new EC(body.key_type);
        const curveOrder = requireCurveOrder(curve);
        if (path === "/rss_round_1") {
          const isOld = body.server_set === "old";
          const label: string = body.auth.label;
          const splitIdx = label.indexOf("\u001c");
          const extendedVerifierId = splitIdx >= 0 ? label.slice(splitIdx + 1) : label;
          const dkgEntry = getOrCreateDkgKey(extendedVerifierId, body.key_type);
          const baseShare = getShare(dkgEntry.poly, srvIndex, curveOrder);
          const info = isOld ? body.old_servers_info : body.new_servers_info;
          const selected = Array.isArray(body.cluster_selected) ? body.cluster_selected : info.selected;
          const srvLc = getLagrangeCoeff(selected, srvIndex, 0, curveOrder);

          const data = await Promise.all(
            (body.target_index as number[]).map(async (target) => {
              let yIntercept: BN;
              if (isOld) {
                const masterLc = getLagrangeCoeff([1, body.old_user_share_index], 1, 0, curveOrder);
                const targetLc = getLagrangeCoeff([0, 1], 0, target, curveOrder);
                yIntercept = baseShare.mul(srvLc).umod(curveOrder).mul(masterLc).umod(curveOrder).mul(targetLc).umod(curveOrder);
              } else {
                yIntercept = baseShare.mul(srvLc).umod(curveOrder).mul(new BN(target)).umod(curveOrder);
              }

              const m = generatePolynomial(1, yIntercept, () => curve.genKeyPair().getPrivate());
              const targetThreshold = body.new_servers_info?.threshold || info.threshold;
              const s = generatePolynomial(targetThreshold - 1, getShare(m, 1, curveOrder), () => curve.genKeyPair().getPrivate());
              const userPub = Buffer.from(`04${body.user_temp_pubkey.x.padStart(64, "0")}${body.user_temp_pubkey.y.padStart(64, "0")}`, "hex");
              const user_enc = await encrypt(userPub, Buffer.from(getShare(m, 99, curveOrder).toArray("be", 32)));
              const targetPubkeys = (body.new_servers_info?.pubkeys || info.pubkeys) as PointHex[];
              const server_encs = await Promise.all(
                targetPubkeys.map((pk, j) => {
                  const pkBuf = Buffer.from(`04${(pk.x || "").padStart(64, "0")}${(pk.y || "").padStart(64, "0")}`, "hex");
                  return encrypt(pkBuf, Buffer.from(getShare(s, j + 1, curveOrder).toArray("be", 32)));
                })
              );

              return {
                master_poly_commits: m.map((c) => hexPoint(curve.g.mul(c))),
                server_poly_commits: s.map((c) => hexPoint(curve.g.mul(c))),
                target_encryptions: { user_enc, server_encs },
              };
            })
          );
          return { target_index: body.target_index, data };
        }

        if (path === "/rss_round_2") {
          const data = await Promise.all(
            (body.data as any[]).map(async (item) => {
              const decs = await Promise.all((item.server_encs as any[]).map((enc) => decrypt(privBuf, enc)));
              const sum = decs.reduce((acc, b) => acc.add(new BN(b)).umod(curveOrder), new BN(0));
              const encs = await Promise.all(
                (item.factor_pubkeys as PointHex[]).map((fp) => {
                  const fpBuf = Buffer.from(`04${(fp.x || "").padStart(64, "0")}${(fp.y || "").padStart(64, "0")}`, "hex");
                  return encrypt(fpBuf, Buffer.from(sum.toArray("be", 32)));
                })
              );
              return { encs };
            })
          );
          return { target_index: body.target_index, data };
        }

        throw new Error(`Unsupported mock RSS path: ${path}`);
      },
    };
  });

  function createProvider(opts: { authConnectionId: string; userId: string; postboxKey: BN; keyType: KeyType }): TSSTorusServiceProvider {
    const sp = new TSSTorusServiceProvider({
      postboxKey: opts.postboxKey.toString(16, 64),
      customAuthArgs: {
        network: "sapphire_devnet",
        web3AuthClientId: "test-local",
        baseUrl: "http://localhost:3000",
        keyType: opts.keyType,
      },
    });
    sp.authConnectionId = opts.authConnectionId;
    sp.userId = opts.userId;

    sp.getRSSNodeDetails = async () => ({
      serverEndpoints: nodes as unknown as string[],
      serverPubKeys: pubKeys,
      serverThreshold: threshold,
    });

    sp.getTSSPubKey = async (tssTag: string, tssNonce: number) => {
      const extId = `${opts.userId}\u0015${tssTag}\u0016${tssNonce}`;
      const { pubHex } = getOrCreateDkgKey(extId, opts.keyType);
      return {
        pubKey: new Point(BigInt(`0x${pubHex.x}`), BigInt(`0x${pubHex.y}`)),
        nodeIndexes: [1, 2, 3, 4, 5],
      };
    };

    return sp;
  }

  return {
    nodes,
    pubKeys,
    getOrCreateDkgKey,
    createProvider,
  };
}

export function generateKey(keyType: KeyType): {
  raw: Uint8Array;
  scalar: BN;
} {
  if (keyType === KeyType.secp256k1) {
    const curve = new EC("secp256k1");
    const scalar = curve.genKeyPair().getPrivate();
    return {
      raw: new Uint8Array(scalar.toArray("be", 32)),
      scalar,
    };
  }
  if (keyType === KeyType.ed25519) {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const { scalar } = getEd25519KeyPairFromSeed(raw);
    return {
      raw,
      scalar: new BN(scalar.toString(16), 16),
    };
  }
  throw new Error("unsupported key type");
}
