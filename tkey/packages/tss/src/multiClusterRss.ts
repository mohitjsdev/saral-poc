import { decrypt, encrypt, EncryptedMessage, KeyType } from "@tkey/common-types";
import { post } from "@toruslabs/http-helpers";
import { ecPoint, generatePolynomial, getLagrangeCoeff, getShare, hexPoint, IMockServer, PointHex } from "@toruslabs/rss-client";
import BN from "bn.js";
import { ec as EC } from "elliptic";

import { CLUSTER_ORDER, ClusterName } from "./provider";
import { requireCurveOrder } from "./util";

export interface ClusterRssConfig {
  serverEndpoints: (string | IMockServer)[];
  serverPubKeys: PointHex[];
  serverThreshold: number;
  selectedServers: number[];
  authSignatures: string[];
}

export type MultiClusterRssTargets = Record<ClusterName, ClusterRssConfig>;

interface Round1ServerResponse {
  target_index: number[];
  data: Array<{
    master_poly_commits: PointHex[];
    server_poly_commits: PointHex[];
    target_encryptions: {
      user_enc: EncryptedMessage;
      server_encs: EncryptedMessage[];
    };
  }>;
}

interface Round2ServerResponse {
  target_index: number[];
  data: Array<{
    encs: EncryptedMessage[];
  }>;
}

function postEndpoint<T>(endpoint: string | IMockServer, routePath: string, data: Record<string, unknown>): Promise<T> {
  if (typeof endpoint === "string") {
    return post<T>(`${endpoint}${routePath}`, data);
  }
  return endpoint.post(routePath, data) as Promise<T>;
}

function sec1BytesFromHexPoint(pt: PointHex): Uint8Array {
  const x = (pt.x || "").padStart(64, "0");
  const y = (pt.y || "").padStart(64, "0");
  return Uint8Array.from(Buffer.from(`04${x}${y}`, "hex"));
}

function bnToBytes32Be(n: BN): Uint8Array {
  return Uint8Array.from(n.toArray("be", 32));
}

async function buildFrontendContributor(opts: {
  ecCurve: EC;
  modulus: BN;
  tempPubHex: PointHex;
  round2PubKeys: PointHex[];
  round2Threshold: number;
  targetIndexes: number[];
  interceptFn: (target: number) => BN;
}): Promise<Round1ServerResponse> {
  const { ecCurve, modulus, tempPubHex, round2PubKeys, round2Threshold, targetIndexes, interceptFn } = opts;
  const generateRandomScalar = () => ecCurve.genKeyPair().getPrivate();
  const data: Round1ServerResponse["data"] = [];

  for (let i = 0; i < targetIndexes.length; i += 1) {
    const target = targetIndexes[i]!;
    const yIntercept = interceptFn(target).umod(modulus);
    const masterPoly = generatePolynomial(1, yIntercept, generateRandomScalar);
    const masterCommits = masterPoly.map((coeff) => hexPoint(ecCurve.g.mul(coeff)));

    const serverY = getShare(masterPoly, 1, modulus);
    const serverPoly = generatePolynomial(round2Threshold - 1, serverY, generateRandomScalar);
    const serverCommits = serverPoly.map((coeff) => hexPoint(ecCurve.g.mul(coeff)));

    const userShareVal = getShare(masterPoly, 99, modulus);
    const userEnc = await encrypt(sec1BytesFromHexPoint(tempPubHex), bnToBytes32Be(userShareVal));

    const serverEncs: EncryptedMessage[] = [];
    for (let j = 0; j < round2PubKeys.length; j += 1) {
      const sVal = getShare(serverPoly, j + 1, modulus);
      serverEncs.push(await encrypt(sec1BytesFromHexPoint(round2PubKeys[j]!), bnToBytes32Be(sVal)));
    }

    data.push({
      master_poly_commits: masterCommits,
      server_poly_commits: serverCommits,
      target_encryptions: {
        user_enc: userEnc,
        server_encs: serverEncs,
      },
    });
  }

  return { target_index: targetIndexes, data };
}

async function finalizeMultiClusterRound2(opts: {
  ecCurve: EC;
  modulus: BN;
  keyType: KeyType;
  tssPubKey: PointHex;
  dkgNewPub: PointHex;
  tempPrivKey: BN;
  factorPubs: PointHex[];
  targetIndexes: number[];
  round1Responses: Round1ServerResponse[];
  round2Cluster: ClusterRssConfig;
}): Promise<Array<{ targetIndex: number; factorPub: PointHex; serverFactorEncs: (EncryptedMessage | undefined)[]; userFactorEnc: EncryptedMessage }>> {
  const { ecCurve, modulus, keyType, tssPubKey, dkgNewPub, tempPrivKey, factorPubs, targetIndexes, round1Responses, round2Cluster } = opts;

  const expectedTssPoint = ecPoint(ecCurve, tssPubKey);
  const sums = targetIndexes.map((_, i) => {
    let sumMaster: ReturnType<typeof ecPoint>[] = [];
    let sumServer: ReturnType<typeof ecPoint>[] = [];
    for (let j = 0; j < round1Responses.length; j += 1) {
      const item = round1Responses[j]!.data[i]!;
      if (item.master_poly_commits.length !== 2) {
        throw new Error("incorrect number of coeffs for master poly commits");
      }
      if (item.server_poly_commits.length !== round2Cluster.serverThreshold) {
        throw new Error("incorrect number of coeffs for server poly commits");
      }
      if (sumMaster.length === 0) {
        sumMaster = item.master_poly_commits.map((p) => ecPoint(ecCurve, p));
        sumServer = item.server_poly_commits.map((p) => ecPoint(ecCurve, p));
      } else {
        sumMaster = sumMaster.map((c, k) => ecPoint(ecCurve, item.master_poly_commits[k]!).add(c));
        sumServer = sumServer.map((c, k) => ecPoint(ecCurve, item.server_poly_commits[k]!).add(c));
      }
    }
    return { mc: sumMaster, sc: sumServer };
  });

  targetIndexes.forEach((target, i) => {
    const { mc, sc } = sums[i]!;
    const temp1 = ecPoint(ecCurve, dkgNewPub).mul(getLagrangeCoeff([1, target], 1, 0, modulus));
    const temp2 = mc[0]!.mul(getLagrangeCoeff([1, target], target, 0, modulus));
    if (!temp1.add(temp2).eq(expectedTssPoint)) {
      throw new Error("master poly commits inconsistent with tssPubKey");
    }
    if (!mc[0]!.add(mc[1]!).eq(sc[0]!)) {
      throw new Error("server poly commits inconsistent with master poly commits");
    }
  });

  const tempPrivBytes = bnToBytes32Be(tempPrivKey);
  const userShares: BN[] = [];
  for (let i = 0; i < targetIndexes.length; i += 1) {
    const userEncs = round1Responses.map((r) => r.data[i]!.target_encryptions.user_enc);
    const userDecs = await Promise.all(userEncs.map((encMsg) => decrypt(tempPrivBytes, encMsg)));
    const userShare = userDecs.map((d) => new BN(d)).reduce((acc, d) => acc.add(d).umod(modulus), new BN(0));
    const { mc } = sums[i]!;
    const gU = ecCurve.g.mul(userShare);
    const expectedGU = mc[0]!.add(mc[1]!.mul(new BN(99)));
    if (!gU.eq(expectedGU)) {
      throw new Error("decrypted user shares inconsistent with poly commits");
    }
    userShares.push(userShare);
  }

  const userFactorEncs = await Promise.all(
    userShares.map((userShare, i) => encrypt(sec1BytesFromHexPoint(factorPubs[i]!), bnToBytes32Be(userShare)))
  );

  // Rearrange server_encs across ALL Round-1 contributors for each Round-2 node
  const serverEncsPerTarget = targetIndexes.map((_, i) => {
    const received = round1Responses.map((r) => r.data[i]!.target_encryptions.server_encs);
    const perNode: EncryptedMessage[][] = [];
    for (let j = 0; j < round2Cluster.serverEndpoints.length; j += 1) {
      const col: EncryptedMessage[] = [];
      for (let k = 0; k < round1Responses.length; k += 1) {
        col.push(received[k]![j]!);
      }
      perNode.push(col);
    }
    return perNode;
  });

  const round2Responses = await Promise.all(
    round2Cluster.serverEndpoints.map((ep, idx) => {
      const serverIndex = idx + 1;
      const data = targetIndexes.map((_, i) => {
        const { mc, sc } = sums[i]!;
        return {
          master_commits: mc.map(hexPoint),
          server_commits: sc.map(hexPoint),
          server_encs: serverEncsPerTarget[i]![idx]!,
          factor_pubkeys: [factorPubs[i]!],
        };
      });
      return postEndpoint<Round2ServerResponse>(ep, "/rss_round_2", {
        round_name: "rss_round_2",
        server_index: serverIndex,
        target_index: targetIndexes,
        data,
        key_type: keyType,
      }).catch(() => null);
    })
  );

  if (round2Responses.filter(Boolean).length < round2Cluster.serverThreshold) {
    throw new Error("not enough servers responded in multi-cluster rss_round_2");
  }

  return targetIndexes.map((targetIndex, i) => ({
    targetIndex,
    factorPub: factorPubs[i]!,
    serverFactorEncs: round2Responses.map((resp) => (resp ? resp.data[i]?.encs[0] : undefined)),
    userFactorEnc: userFactorEncs[i]!,
  }));
}

export async function multiClusterRefresh(opts: {
  clusters: MultiClusterRssTargets;
  round2ClusterKey?: ClusterName;
  tssPubKey: PointHex;
  dkgNewPub: PointHex;
  keyType: KeyType;
  targetIndexes: number[];
  inputIndex: number;
  inputShare: BN;
  oldLabel: string;
  newLabel: string;
  factorPubs: PointHex[];
}) {
  const {
    clusters,
    round2ClusterKey = "foundation",
    tssPubKey,
    dkgNewPub,
    keyType,
    targetIndexes,
    inputIndex,
    inputShare,
    oldLabel,
    newLabel,
    factorPubs,
  } = opts;
  if (factorPubs.length !== targetIndexes.length) {
    throw new Error("inconsistent factorPubs and targetIndexes lengths");
  }

  const ecCurve = new EC(keyType);
  const modulus = requireCurveOrder(ecCurve);
  const kp = new EC("secp256k1").genKeyPair();
  const tempPrivKey = kp.getPrivate();
  const tempPubHex = hexPoint(kp.getPublic());

  const round2Cluster = clusters[round2ClusterKey];
  const round2ServersInfo = {
    pubkeys: round2Cluster.serverPubKeys,
    selected: round2Cluster.selectedServers,
    threshold: round2Cluster.serverThreshold,
  };

  // Run clusters in parallel (separate Go tokenCaches), but serialize requests within each cluster
  // so real OAuth tokens (which cannot carry a random nonce suffix) never overwrite each other's
  // ephemeral CommitmentRequest pubkey mid-flight.
  const clusterPromises = CLUSTER_ORDER.map(async (clusterName): Promise<Round1ServerResponse[]> => {
    const cluster = clusters[clusterName];
    const clusterServersInfo = {
      pubkeys: cluster.serverPubKeys,
      selected: cluster.selectedServers,
      threshold: cluster.serverThreshold,
    };
    const results: Round1ServerResponse[] = [];
    for (const ind of cluster.selectedServers) {
      const serverEndpoint = cluster.serverEndpoints[ind - 1]!;
      // eslint-disable-next-line no-await-in-loop
      results.push(
        await postEndpoint<Round1ServerResponse>(serverEndpoint, "/rss_round_1", {
          round_name: "rss_round_1",
          server_set: "old",
          server_index: ind,
          old_servers_info: clusterServersInfo,
          new_servers_info: round2ServersInfo,
          cluster_pubkeys: cluster.serverPubKeys,
          cluster_selected: cluster.selectedServers,
          old_user_share_index: inputIndex,
          user_temp_pubkey: tempPubHex,
          target_index: targetIndexes,
          auth: {
            label: oldLabel,
            sigs: cluster.authSignatures,
          },
          key_type: keyType,
        })
      );
      // eslint-disable-next-line no-await-in-loop
      results.push(
        await postEndpoint<Round1ServerResponse>(serverEndpoint, "/rss_round_1", {
          round_name: "rss_round_1",
          server_set: "new",
          server_index: ind,
          old_servers_info: clusterServersInfo,
          new_servers_info: round2ServersInfo,
          cluster_pubkeys: cluster.serverPubKeys,
          cluster_selected: cluster.selectedServers,
          old_user_share_index: inputIndex,
          user_temp_pubkey: tempPubHex,
          target_index: targetIndexes,
          auth: {
            label: newLabel,
            sigs: cluster.authSignatures,
          },
          key_type: keyType,
        })
      );
    }
    return results;
  });

  const userMasterLc = getLagrangeCoeff([1, inputIndex], inputIndex, 0, modulus);
  const frontendPromise = buildFrontendContributor({
    ecCurve,
    modulus,
    tempPubHex,
    round2PubKeys: round2Cluster.serverPubKeys,
    round2Threshold: round2Cluster.serverThreshold,
    targetIndexes,
    interceptFn: (target) => {
      const targetLc = getLagrangeCoeff([0, 1], 0, target, modulus);
      return userMasterLc.mul(targetLc).umod(modulus).mul(inputShare).umod(modulus);
    },
  });

  const [clusterResults, frontendResp] = await Promise.all([Promise.all(clusterPromises), frontendPromise]);
  const round1Responses = [...clusterResults.flat(), frontendResp];
  return finalizeMultiClusterRound2({
    ecCurve,
    modulus,
    keyType,
    tssPubKey,
    dkgNewPub,
    tempPrivKey,
    factorPubs,
    targetIndexes,
    round1Responses,
    round2Cluster,
  });
}

export async function multiClusterImport(opts: {
  clusters: MultiClusterRssTargets;
  round2ClusterKey?: ClusterName;
  tssPubKey: PointHex;
  dkgNewPub: PointHex;
  keyType: KeyType;
  importKey: BN;
  targetIndexes: number[];
  newLabel: string;
  factorPubs: PointHex[];
}) {
  const { clusters, round2ClusterKey = "foundation", tssPubKey, dkgNewPub, keyType, importKey, targetIndexes, newLabel, factorPubs } = opts;
  if (factorPubs.length !== targetIndexes.length) {
    throw new Error("inconsistent factorPubs and targetIndexes lengths");
  }

  const ecCurve = new EC(keyType);
  const modulus = requireCurveOrder(ecCurve);
  const kp = new EC("secp256k1").genKeyPair();
  const tempPrivKey = kp.getPrivate();
  const tempPubHex = hexPoint(kp.getPublic());

  const round2Cluster = clusters[round2ClusterKey];
  const round2ServersInfo = {
    pubkeys: round2Cluster.serverPubKeys,
    selected: round2Cluster.selectedServers,
    threshold: round2Cluster.serverThreshold,
  };

  const clusterPromises = CLUSTER_ORDER.map(async (clusterName): Promise<Round1ServerResponse[]> => {
    const cluster = clusters[clusterName];
    const results: Round1ServerResponse[] = [];
    for (const ind of cluster.selectedServers) {
      const serverEndpoint = cluster.serverEndpoints[ind - 1]!;
      // eslint-disable-next-line no-await-in-loop
      results.push(
        await postEndpoint<Round1ServerResponse>(serverEndpoint, "/rss_round_1", {
          round_name: "rss_round_1",
          server_set: "new",
          server_index: ind,
          new_servers_info: round2ServersInfo,
          cluster_pubkeys: cluster.serverPubKeys,
          cluster_selected: cluster.selectedServers,
          user_temp_pubkey: tempPubHex,
          target_index: targetIndexes,
          auth: {
            label: newLabel,
            sigs: cluster.authSignatures,
          },
          key_type: keyType,
        })
      );
    }
    return results;
  });

  const frontendPromise = buildFrontendContributor({
    ecCurve,
    modulus,
    tempPubHex,
    round2PubKeys: round2Cluster.serverPubKeys,
    round2Threshold: round2Cluster.serverThreshold,
    targetIndexes,
    interceptFn: (target) => {
      const targetLc = getLagrangeCoeff([0, 1], 0, target, modulus);
      return targetLc.mul(importKey).umod(modulus);
    },
  });

  const [clusterResults, frontendResp] = await Promise.all([Promise.all(clusterPromises), frontendPromise]);
  const round1Responses = [...clusterResults.flat(), frontendResp];
  return finalizeMultiClusterRound2({
    ecCurve,
    modulus,
    keyType,
    tssPubKey,
    dkgNewPub,
    tempPrivKey,
    factorPubs,
    targetIndexes,
    round1Responses,
    round2Cluster,
  });
}

