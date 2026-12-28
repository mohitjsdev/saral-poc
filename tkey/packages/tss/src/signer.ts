import { generatePrivate, KeyType, Point } from "@tkey/common-types";
import { bytesToBase64 } from "@toruslabs/metadata-helpers";
import { randomSelection } from "@toruslabs/rss-client";
import { Client as TSSClient, DELIMITERS, generateEndpoints, getDKLSCoeff, getDenormaliseCoeff, setupSockets } from "@toruslabs/tss-client";
import dklsLib, { WasmLib } from "@toruslabs/tss-dkls-lib";
import BN from "bn.js";
import { ec as EC } from "elliptic";
import { io as socketIoClient, Socket } from "socket.io-client";

import { CLUSTER_ORDER, ClusterName, MultiClusterAuthSignatures, MultiClusterSelectedServers } from "./provider";
import type { TKeyTSS } from "./tss";
import { getLagrangeCoeffs, requireCurveOrder } from "./util";

const secp = new EC("secp256k1");
const MULTI_CLUSTER_TIMEOUT_MS = 45000;

let cachedDklsLib: Promise<WasmLib> | null = null;

export async function loadDklsLib(): Promise<WasmLib> {
  if (!cachedDklsLib) {
    cachedDklsLib = dklsLib.load();
  }
  return cachedDklsLib;
}

export interface SignDigestWithTssParams {
  tKey: TKeyTSS;
  factorKey: BN;
  digest32: Uint8Array;
  authSignatures: string[];
  clusterAuthSignatures?: MultiClusterAuthSignatures;
  accountIndex?: number;
  selectedServers?: number[];
  clusterSelectedServers?: MultiClusterSelectedServers;
  sessionNonce?: string;
  socketPath?: string;
  transports?: string[];
  tssNodeEndpoints?: string[];
  tssWSEndpoints?: string[];
}

export interface TssSignatureResult {
  r: BN;
  s: BN;
  recoveryParam: number;
  session: string;
  selectedServers: number[];
  clusterSelectedServers?: Record<ClusterName, number[]>;
}

interface TssClientInternals {
  _precomputeComplete: number[];
  _precomputeFailed: number[];
  precomputed_value: unknown;
  _ready: boolean;
  _signer: number;
  _rng: number;
  _readyResolve: Promise<void> | null;
  msgQueue: {
    pop(key: string, timeoutMs: number): Promise<{ msg_data: unknown }>;
  };
}

class MultiClusterTSSClient extends TSSClient {
  private internals(): TssClientInternals {
    return this as unknown as TssClientInternals;
  }

  override async popMessage(sender: number, recipient: number, msg_type: string) {
    const key = JSON.stringify([sender, recipient, msg_type]);
    const msg = await this.internals().msgQueue.pop(key, MULTI_CLUSTER_TIMEOUT_MS);
    if (!msg) {
      throw new Error(`Timeout waiting for TSS message ${key}`);
    }
    return msg as never;
  }

  precomputeWithPerParty(perPartyParams: Record<string, unknown>[], commonParams: Record<string, unknown> = {}): void {
    this.sockets.forEach((socket, party) => {
      if (socket !== null && socket !== undefined && socket.id === undefined) {
        throw new Error(`socket not connected yet, session: ${this.session}, party: ${party}`);
      }
    });

    const precomputePromises: Promise<Response>[] = [];
    for (let i = 0; i < this.parties.length; i += 1) {
      const party = this.parties[i]!;
      if (party === this.index) continue;
      const partySocket = this.sockets[party]!;
      const endpoint = this.lookupEndpoint(this.session, party);
      const bodyPayload = {
        endpoints: this.endpoints.map((ep, j) => (j === this.index ? `websocket:${partySocket.id}` : ep)),
        session: this.session,
        parties: this.parties,
        player_index: party,
        threshold: this.parties.length,
        pubkey: this.pubKey,
        notifyWebsocketId: partySocket.id,
        sendWebsocket: partySocket.id,
        message_encoding: this._messageEncoding,
        ...commonParams,
        ...(perPartyParams[party] || {}),
      };
      precomputePromises.push(
        fetch(`${endpoint}/precompute`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-web3-session-id": this.sid,
          },
          body: JSON.stringify(bodyPayload),
        }).then(async (resp) => {
          if (resp.status !== 200) {
            const text = await resp.text().catch(() => "");
            throw new Error(`precompute route failed on ${endpoint} (${resp.status}): ${text}`);
          }
          return resp;
        })
      );
    }

    const internals = this.internals();
    const setupPrecompute = async () => {
      this._startPrecomputeTime = Date.now();
      await Promise.all(precomputePromises);
      internals._signer = await this.tssLib.threshold_signer(
        this.session,
        this.index,
        this.parties.length,
        this.parties.length,
        this.share,
        this.pubKey
      );
      const randBytes = generatePrivate();
      internals._rng = await this.tssLib.random_generator(bytesToBase64(randBytes));
      await this.tssLib.setup(internals._signer, internals._rng);
      const precomputeResult = await this.tssLib.precompute(new Uint8Array(this.parties), internals._signer, internals._rng);
      internals.precomputed_value = precomputeResult;
      internals._precomputeComplete.push(this.index);
      this._consumed = false;
      this._endPrecomputeTime = Date.now();
    };

    internals._readyResolve = setupPrecompute().catch((err) => {
      internals._precomputeFailed.push(this.index);
      throw err;
    });
  }

  async readyWithTimeout(timeoutMs = MULTI_CLUSTER_TIMEOUT_MS): Promise<void> {
    const internals = this.internals();
    if (!internals._readyResolve) {
      throw new Error("Precompute needs to be called before ready");
    }
    await internals._readyResolve;

    const deadline = Date.now() + timeoutMs;
    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        if (internals._precomputeFailed.length > 0) {
          clearInterval(timer);
          reject(new Error("Peer precompute failure detected"));
          return;
        }
        const uniqueComplete = new Set(internals._precomputeComplete);
        if (uniqueComplete.size === this.parties.length && internals.precomputed_value != null) {
          clearInterval(timer);
          internals._ready = true;
          resolve();
          return;
        }
        if (Date.now() >= deadline) {
          clearInterval(timer);
          reject(new Error(`Multi-cluster TSS client precompute timed out (${uniqueComplete.size}/${this.parties.length} ready)`));
        }
      }, 20);
    });
  }

  async signWithPerParty(
    msg: string,
    hashOnly: boolean,
    perPartyParams: Record<string, unknown>[]
  ): Promise<{ r: BN; s: BN; recoveryParam: number }> {
    const internals = this.internals();
    if (this._consumed) {
      throw new Error("This instance has already signed a message and cannot be reused");
    }
    if (!internals._ready) {
      throw new Error("client is not ready");
    }
    this._startSignTime = Date.now();

    const sigFragments: string[] = [];
    const fragmentPromises: Promise<string>[] = [];

    for (let i = 0; i < this.parties.length; i += 1) {
      const party = this.parties[i]!;
      if (party === this.index) {
        sigFragments.push(await this.tssLib.local_sign(msg, hashOnly, internals.precomputed_value as never));
      } else {
        const endpoint = this.lookupEndpoint(this.session, party);
        fragmentPromises.push(
          fetch(`${endpoint}/sign`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-web3-session-id": this.sid,
            },
            body: JSON.stringify({
              session: this.session,
              sender: this.index,
              recipient: party,
              msg,
              hash_only: hashOnly,
              original_message: "",
              hash_algo: "keccak256",
              ...(perPartyParams[party] || {}),
            }),
          }).then(async (res) => {
            const json = (await res.json()) as { sig?: string; error?: string };
            if (!res.ok || !json.sig) {
              throw new Error(json.error || `Sign failed on ${endpoint} (${res.status})`);
            }
            return json.sig;
          })
        );
      }
    }

    const peerFragments = await Promise.all(fragmentPromises);
    peerFragments.forEach((f) => sigFragments.push(f));

    const R = await this.tssLib.get_r_from_precompute(internals.precomputed_value as never);
    const sig = await this.tssLib.local_verify(msg, hashOnly, R, sigFragments, this.pubKey);
    this._endSignTime = Date.now();

    const sigBytes = Buffer.from(sig, "base64");
    const r = new BN(sigBytes.subarray(0, 32));
    let s = new BN(sigBytes.subarray(32, 64));
    let recoveryParam = Buffer.from(R, "base64")[63]! % 2;

    if (this._sLessThanHalf) {
      const curveOrder = requireCurveOrder(secp);
      const halfOrder = curveOrder.div(new BN(2));
      if (s.gt(halfOrder)) {
        s = curveOrder.sub(s);
        recoveryParam = (recoveryParam + 1) % 2;
      }
    }

    this._consumed = true;
    internals._ready = false;
    internals._readyResolve = null;

    return { r, s, recoveryParam };
  }

  async cleanupWithPerParty(perPartyParams: Record<string, unknown>[]): Promise<void> {
    const cleanupPromises: Promise<unknown>[] = [];
    for (const party of this.parties) {
      if (party === this.index) continue;
      const endpoint = this.lookupEndpoint(this.session, party);
      if (!endpoint) continue;
      cleanupPromises.push(
        fetch(`${endpoint}/cleanup`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-web3-session-id": this.sid,
          },
          body: JSON.stringify({
            session: this.session,
            ...(perPartyParams[party] || {}),
          }),
        }).catch(() => undefined)
      );
    }
    await Promise.allSettled(cleanupPromises);
    const internals = this as unknown as MultiClusterInternals;
    if (Array.isArray(internals.sockets)) {
      for (const s of internals.sockets) {
        try {
          if (s && typeof (s as Socket).disconnect === "function") (s as Socket).disconnect();
        } catch {
          // ignore disconnect errors
        }
      }
    }
  }
}

async function setupSocketsWithPaths(
  wsTargets: (string | null)[],
  sessionNonce: string,
  defaultSocketPath: string,
  transports: string[]
): Promise<(Socket | null)[]> {
  const sockets = wsTargets.map((target) => {
    if (!target) return null;
    const parsed = new URL(target);
    const basePath = parsed.pathname.replace(/\/$/, "");
    const fullSocketPath = `${basePath}${defaultSocketPath}`;
    return socketIoClient(parsed.origin, {
      path: fullSocketPath,
      query: { sessionId: sessionNonce },
      transports,
      withCredentials: true,
      reconnectionDelayMax: 10000,
      reconnectionAttempts: 5,
    });
  });

  await new Promise<void>((resolve, reject) => {
    const deadline = Date.now() + 15000;
    const check = setInterval(() => {
      const pending = sockets.some((s) => s !== null && !s.connected);
      if (!pending) {
        clearInterval(check);
        resolve();
        return;
      }
      if (Date.now() >= deadline) {
        clearInterval(check);
        sockets.forEach((s) => {
          if (s) s.close();
        });
        reject(new Error("Timed out connecting to multi-cluster TSS WebSockets"));
      }
    }, 50);
  });

  return sockets;
}

export function pointToDklsPubKeyBase64(pubKey: Point): string {
  const xHex = pubKey.x.toString(16).padStart(64, "0");
  const yHex = pubKey.y.toString(16).padStart(64, "0");
  const bytes = new Uint8Array(64);
  const fullHex = xHex + yHex;
  for (let i = 0; i < 64; i += 1) {
    bytes[i] = parseInt(fullHex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytesToBase64(bytes);
}

export function scalarToDklsShareBase64(share: BN): string {
  const arr = new Uint8Array(share.toArray("be", 32));
  return bytesToBase64(arr);
}

/**
 * Signs a 32-byte digest via interactive DKLS23 threshold signing across
 * threshold Torus TSS servers (single cluster 4-party OR 3-cluster F+P+R 10-party)
 * and the user's factor share, without ever reconstructing the TSS private key in memory.
 */
export async function signDigestWithTss(params: SignDigestWithTssParams): Promise<TssSignatureResult> {
  const {
    tKey,
    factorKey,
    digest32,
    authSignatures,
    clusterAuthSignatures,
    accountIndex = 0,
    selectedServers,
    clusterSelectedServers,
    sessionNonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    socketPath = "/tss/socket.io",
    transports = ["websocket", "polling"],
    tssNodeEndpoints: explicitEndpoints,
    tssWSEndpoints: explicitWSEndpoints,
  } = params;

  if (tKey.tssKeyType !== KeyType.secp256k1) {
    throw new Error("DKLS ECDSA signing currently supports secp256k1 TSS keys");
  }
  if (digest32.length !== 32) {
    throw new Error(`Expected 32-byte digest, got ${digest32.length}`);
  }

  const curveOrder = requireCurveOrder(secp);
  const { tssIndex: userTSSIndex, tssShare: rawUserShare } = await tKey.getTSSShare(factorKey, { accountIndex: 0 });
  const accountNonce = tKey.computeAccountNonce(accountIndex);
  const accountNonceHex = accountNonce.isZero() ? "" : accountNonce.toString(16, 64);

  const tssTag = tKey.tssTag;
  const tssNonce = tKey.metadata?.tssNonces?.[tssTag] || 0;
  const verifierNameVerifierId = tKey.serviceProvider.getVerifierNameVerifierId();
  const extendedVerifierId = `${verifierNameVerifierId}${DELIMITERS.Delimiter2}${tssTag}${DELIMITERS.Delimiter3}${tssNonce}`;
  const session = `${extendedVerifierId}${DELIMITERS.Delimiter4}${sessionNonce}`;

  const pubKeyPoint = tKey.getTSSPub(accountIndex);
  const pubKeyBase64 = pointToDklsPubKeyBase64(pubKeyPoint);

  const multiDetails = await tKey.serviceProvider.getMultiClusterTSSDetails();
  if (multiDetails) {
    const chosenByCluster = {} as Record<ClusterName, number[]>;
    const endpoints: (string | null)[] = [];
    const wsTargets: (string | null)[] = [];
    const perPartyPrecompute: Record<string, unknown>[] = [];
    const perPartySign: Record<string, unknown>[] = [];

    for (const cluster of CLUSTER_ORDER) {
      const cDet = multiDetails[cluster];
      const cThreshold = cDet.serverThreshold || Math.ceil(cDet.serverEndpoints.length / 2);
      const explicitForCluster = clusterSelectedServers?.[cluster];
      const chosen = (
        explicitForCluster && explicitForCluster.length >= cThreshold
          ? explicitForCluster.slice(0, cThreshold)
          : randomSelection(
              cDet.serverEndpoints.map((_, i) => i + 1),
              cThreshold
            )
      ).sort((a, b) => a - b);
      chosenByCluster[cluster] = chosen;

      const cAuth = clusterAuthSignatures?.[cluster] || authSignatures;
      for (const dkgPos of chosen) {
        const ep = cDet.serverEndpoints[dkgPos - 1];
        if (!ep) {
          throw new Error(`Missing TSS endpoint for ${cluster} node ${dkgPos}`);
        }
        endpoints.push(ep);
        wsTargets.push(ep);
        perPartyPrecompute.push({
          participatingServerIndexes: chosen,
          clusterSelectedServers: chosen,
          dkgPosition: dkgPos,
          userTSSIndex,
          tssTag,
          tssNonce,
          accountIndex,
          verifierNameVerifierId,
          signatures: cAuth,
          ...(accountNonceHex ? { accountNonceHex } : {}),
        });
        perPartySign.push({ signatures: cAuth });
      }
    }

    // Add browser party as last participant (index 9, 1-based party 10)
    endpoints.push(null);
    wsTargets.push(null);

    const totalParties = endpoints.length;
    const clientIndex = totalParties - 1;
    const partyIndexes = Array.from({ length: totalParties }, (_, i) => i);
    const parties1 = partyIndexes.map((p) => p + 1);
    const userPartyIndex = parties1.length;

    const userAdditiveCoeff = getLagrangeCoeffs(secp, [1, userTSSIndex], userTSSIndex, 0);
    const denormaliseUserCoeff = getDenormaliseCoeff(userPartyIndex, parties1);
    const userCoeff = denormaliseUserCoeff.mul(userAdditiveCoeff).umod(curveOrder);
    const userDklsShare = rawUserShare.mul(userCoeff).add(denormaliseUserCoeff.mul(accountNonce)).umod(curveOrder);
    const shareBase64 = scalarToDklsShareBase64(userDklsShare);

    const tssLib = await loadDklsLib();
    const sockets = await setupSocketsWithPaths(wsTargets, sessionNonce, socketPath, transports);
    const client = new MultiClusterTSSClient(session, clientIndex, partyIndexes, endpoints, sockets, shareBase64, pubKeyBase64, true, tssLib);
    client.log = () => undefined;

    try {
      client.precomputeWithPerParty(perPartyPrecompute);
      await client.readyWithTimeout(MULTI_CLUSTER_TIMEOUT_MS);
      const sig = await client.signWithPerParty(bytesToBase64(digest32), true, perPartySign);
      return {
        r: sig.r,
        s: sig.s,
        recoveryParam: sig.recoveryParam,
        session,
        selectedServers: chosenByCluster.foundation,
        clusterSelectedServers: chosenByCluster,
      };
    } finally {
      await client.cleanupWithPerParty(perPartySign).catch(() => undefined);
    }
  }

  // Single-cluster 4-party fallback (keeps unit tests and legacy callers compatible)
  const nodeDetails = await tKey.serviceProvider.getTSSNodeDetails();
  const baseEndpoints = explicitEndpoints || nodeDetails.serverEndpoints;
  const threshold = nodeDetails.serverThreshold || Math.ceil(baseEndpoints.length / 2);

  const chosenServers = (
    selectedServers && selectedServers.length >= threshold
      ? selectedServers.slice(0, threshold)
      : randomSelection(
          baseEndpoints.map((_, i) => i + 1),
          threshold
        )
  ).sort((a, b) => a - b);

  const userCoeff = getDKLSCoeff(true, chosenServers, userTSSIndex, 0);
  const parties = chosenServers.map((_, idx) => idx + 1).concat([chosenServers.length + 1]);
  const userPartyIndex = parties.length;
  const denormaliseUserCoeff = getDenormaliseCoeff(userPartyIndex, parties);
  const userDklsShare = rawUserShare.mul(userCoeff).add(denormaliseUserCoeff.mul(accountNonce)).umod(curveOrder);

  const totalParties = chosenServers.length + 1;
  const clientIndex = chosenServers.length;
  const { endpoints, tssWSEndpoints, partyIndexes } = generateEndpoints(baseEndpoints, totalParties, clientIndex, chosenServers);

  const wsTargets: string[] = explicitWSEndpoints
    ? chosenServers.map((srvIdx) => explicitWSEndpoints[srvIdx - 1] ?? "").concat([null as unknown as string])
    : tssWSEndpoints;

  const shareBase64 = scalarToDklsShareBase64(userDklsShare);
  const tssLib = await loadDklsLib();
  const sockets = await setupSockets(wsTargets, sessionNonce, socketPath, transports);
  const client = new TSSClient(session, clientIndex, partyIndexes, endpoints, sockets, shareBase64, pubKeyBase64, true, tssLib);
  client.log = () => undefined;

  try {
    client.precompute({
      participatingServerIndexes: chosenServers,
      userTSSIndex,
      tssTag,
      tssNonce,
      accountIndex,
      verifierNameVerifierId,
      signatures: authSignatures,
      ...(accountNonceHex ? { accountNonceHex } : {}),
    });
    await client.ready();
    const sig = await client.sign(bytesToBase64(digest32), true, "", "keccak256", {
      signatures: authSignatures,
    });
    return {
      r: sig.r,
      s: sig.s,
      recoveryParam: sig.recoveryParam,
      session,
      selectedServers: chosenServers,
    };
  } finally {
    await client.cleanup({ signatures: authSignatures }).catch(() => undefined);
  }
}
