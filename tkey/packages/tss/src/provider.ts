import { Point, StringifiedType, TorusServiceProviderArgs } from "@tkey/common-types";
import { TorusServiceProvider } from "@tkey/service-provider-torus";
import { CustomAuthLoginParams, TorusLoginResponse } from "@toruslabs/customauth";
import { PointHex } from "@toruslabs/rss-client";
import { ec as EC } from "elliptic";

import { fromEllipticPoint, getExtendedVerifierId, toEllipticPoint } from "./util";

const secp = new EC("secp256k1");

export type ClusterName = "foundation" | "public" | "private";
export const CLUSTER_ORDER: ClusterName[] = ["foundation", "public", "private"];

export interface LocalTSSNodeDetails {
  torusNodeEndpoints: string[];
  torusNodeSSSEndpoints?: string[];
  torusNodeRSSEndpoints: string[];
  torusNodeTSSEndpoints?: string[];
  torusNodePub: { X: string; Y: string }[];
  torusIndexes: number[];
}

export type MultiClusterNodeDetails = Record<ClusterName, LocalTSSNodeDetails>;

export interface ClusterNodeDetailsFormatted {
  serverEndpoints: string[];
  serverPubKeys: PointHex[];
  serverThreshold: number;
  serverIndexes: number[];
}

export type MultiClusterFormattedDetails = Record<ClusterName, ClusterNodeDetailsFormatted>;
export type MultiClusterAuthSignatures = Partial<Record<ClusterName, string[]>>;
export type MultiClusterSelectedServers = Partial<Record<ClusterName, number[]>>;

export interface TSSTorusServiceProviderArgs extends TorusServiceProviderArgs {
  localNodeDetails?: LocalTSSNodeDetails | (() => Promise<LocalTSSNodeDetails>);
  multiClusterNodeDetails?: MultiClusterNodeDetails | (() => Promise<MultiClusterNodeDetails>);
  authConnectionId?: string;
  userId?: string;
}

export class TSSTorusServiceProvider extends TorusServiceProvider {
  authConnectionId?: string;

  userId?: string;

  localNodeDetails?: LocalTSSNodeDetails | (() => Promise<LocalTSSNodeDetails>);

  multiClusterNodeDetails?: MultiClusterNodeDetails | (() => Promise<MultiClusterNodeDetails>);

  constructor(args: TSSTorusServiceProviderArgs) {
    super(args);
    this.localNodeDetails = args.localNodeDetails;
    this.multiClusterNodeDetails = args.multiClusterNodeDetails;
    if (args.authConnectionId) this.authConnectionId = args.authConnectionId;
    if (args.userId) this.userId = args.userId;
  }

  static fromJSON(value: StringifiedType): TSSTorusServiceProvider {
    const { enableLogging, postboxKey, customAuthArgs, authConnectionId, userId } = value;
    const normalizedPostbox = typeof postboxKey === "bigint" ? postboxKey.toString(16) : postboxKey;
    const serviceProvider = new TSSTorusServiceProvider({
      enableLogging,
      postboxKey: normalizedPostbox,
      customAuthArgs,
    });

    serviceProvider.userId = userId;
    serviceProvider.authConnectionId = authConnectionId;

    return serviceProvider;
  }

  toJSON(): StringifiedType {
    return {
      enableLogging: this.enableLogging,
      postboxKey: this.postboxKey ? this.postboxKey.toString(16) : undefined,
      customAuthArgs: this.customAuthArgs,
      authConnectionId: this.authConnectionId,
      userId: this.userId,
    };
  }

  async _resolveMultiClusterNodeDetails(): Promise<MultiClusterNodeDetails | null> {
    if (typeof this.multiClusterNodeDetails === "function") {
      return this.multiClusterNodeDetails();
    }
    if (this.multiClusterNodeDetails) {
      return this.multiClusterNodeDetails;
    }
    const mgr = this.customAuthInstance?.nodeDetailManager as
      | { getMultiClusterNodeDetails?: () => Promise<MultiClusterNodeDetails | null> }
      | undefined;
    if (mgr && typeof mgr.getMultiClusterNodeDetails === "function") {
      return mgr.getMultiClusterNodeDetails();
    }
    return null;
  }

  async _resolveNodeDetails(): Promise<LocalTSSNodeDetails> {
    if (typeof this.localNodeDetails === "function") {
      return this.localNodeDetails();
    }
    if (this.localNodeDetails) {
      return this.localNodeDetails;
    }
    const multi = await this._resolveMultiClusterNodeDetails();
    if (multi) {
      return multi.foundation;
    }
    if (!this.userId) throw new Error("no userId, not logged in");
    if (!this.authConnectionId) throw new Error("no authConnectionId, not logged in");

    const details = await this.customAuthInstance.nodeDetailManager.getNodeDetails({
      verifier: this.authConnectionId,
      verifierId: this.userId,
    });
    return details as LocalTSSNodeDetails;
  }

  private _formatClusterDetails(details: LocalTSSNodeDetails, useTSS: boolean): ClusterNodeDetailsFormatted {
    const endpoints = useTSS ? details.torusNodeTSSEndpoints || details.torusNodeRSSEndpoints : details.torusNodeRSSEndpoints;
    return {
      serverEndpoints: endpoints,
      serverPubKeys: details.torusNodePub.map((key) => ({
        x: key.X.padStart(64, "0"),
        y: key.Y.padStart(64, "0"),
      })),
      serverThreshold: Math.ceil(endpoints.length / 2),
      serverIndexes: details.torusIndexes,
    };
  }

  async getMultiClusterRSSDetails(): Promise<MultiClusterFormattedDetails | null> {
    const multi = await this._resolveMultiClusterNodeDetails();
    if (!multi) return null;
    return {
      foundation: this._formatClusterDetails(multi.foundation, false),
      public: this._formatClusterDetails(multi.public, false),
      private: this._formatClusterDetails(multi.private, false),
    };
  }

  async getMultiClusterTSSDetails(): Promise<MultiClusterFormattedDetails | null> {
    const multi = await this._resolveMultiClusterNodeDetails();
    if (!multi) return null;
    return {
      foundation: this._formatClusterDetails(multi.foundation, true),
      public: this._formatClusterDetails(multi.public, true),
      private: this._formatClusterDetails(multi.private, true),
    };
  }

  async getRSSNodeDetails(): Promise<{ serverEndpoints: string[]; serverPubKeys: PointHex[]; serverThreshold: number }> {
    if (!this.userId) throw new Error("no userId, not logged in");
    if (!this.authConnectionId) throw new Error("no authConnectionId, not logged in");

    const details = await this._resolveNodeDetails();
    const formatted = this._formatClusterDetails(details, false);
    return {
      serverEndpoints: formatted.serverEndpoints,
      serverPubKeys: formatted.serverPubKeys,
      serverThreshold: formatted.serverThreshold,
    };
  }

  async getTSSNodeDetails(): Promise<{ serverEndpoints: string[]; serverPubKeys: PointHex[]; serverThreshold: number; serverIndexes: number[] }> {
    if (!this.userId) throw new Error("no userId, not logged in");
    if (!this.authConnectionId) throw new Error("no authConnectionId, not logged in");

    const details = await this._resolveNodeDetails();
    return this._formatClusterDetails(details, true);
  }

  async getClusterTSSPubKeys(
    tssTag: string,
    tssNonce: number
  ): Promise<{
    combinedPubKey: Point;
    clusterPubKeys: Record<ClusterName, Point>;
    nodeIndexes: Record<ClusterName, number[]>;
  } | null> {
    if (!this.authConnectionId || !this.userId) throw new Error("verifier userinfo not found, not logged in yet");

    const multi = await this._resolveMultiClusterNodeDetails();
    if (!multi) return null;

    const extId = getExtendedVerifierId(this.userId, tssTag, tssNonce);
    const results = await Promise.all(
      CLUSTER_ORDER.map(async (cluster) => {
        const nodeDetails = multi[cluster];
        const endpoints = nodeDetails.torusNodeSSSEndpoints || nodeDetails.torusNodeEndpoints;
        const tssServerPub = await this.customAuthInstance.torus.getPublicAddress(endpoints, nodeDetails.torusNodePub, {
          verifier: this.authConnectionId as string,
          verifierId: this.userId as string,
          extendedVerifierId: extId,
        });
        const pt = new Point(BigInt(`0x${tssServerPub.finalKeyData.X}`), BigInt(`0x${tssServerPub.finalKeyData.Y}`));
        return {
          cluster,
          pubKey: pt,
          nodeIndexes: tssServerPub.nodesData.nodeIndexes || [],
        };
      })
    );

    const clusterPubKeys = {} as Record<ClusterName, Point>;
    const nodeIndexes = {} as Record<ClusterName, number[]>;
    let sumPoint = toEllipticPoint(results[0]!.pubKey, secp);
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i]!;
      clusterPubKeys[r.cluster] = r.pubKey;
      nodeIndexes[r.cluster] = r.nodeIndexes;
      if (i > 0) {
        sumPoint = sumPoint.add(toEllipticPoint(r.pubKey, secp));
      }
    }

    return {
      combinedPubKey: fromEllipticPoint(sumPoint),
      clusterPubKeys,
      nodeIndexes,
    };
  }

  async getTSSPubKey(
    tssTag: string,
    tssNonce: number
  ): Promise<{
    pubKey: Point;
    nodeIndexes?: number[];
  }> {
    if (!this.authConnectionId || !this.userId) throw new Error("verifier userinfo not found, not logged in yet");

    const multiRes = await this.getClusterTSSPubKeys(tssTag, tssNonce);
    if (multiRes) {
      return {
        pubKey: multiRes.combinedPubKey,
        nodeIndexes: multiRes.nodeIndexes.foundation,
      };
    }

    const nodeDetails = await this._resolveNodeDetails();
    const endpoints = nodeDetails.torusNodeSSSEndpoints || nodeDetails.torusNodeEndpoints;
    const tssServerPub = await this.customAuthInstance.torus.getPublicAddress(endpoints, nodeDetails.torusNodePub, {
      verifier: this.authConnectionId,
      verifierId: this.userId,
      extendedVerifierId: getExtendedVerifierId(this.userId, tssTag, tssNonce),
    });

    return {
      pubKey: new Point(BigInt(`0x${tssServerPub.finalKeyData.X}`), BigInt(`0x${tssServerPub.finalKeyData.Y}`)),
      nodeIndexes: tssServerPub.nodesData.nodeIndexes || [],
    };
  }

  getVerifierNameVerifierId(): string {
    return `${this.authConnectionId}\u001c${this.userId}`;
  }

  async triggerLogin(params: CustomAuthLoginParams): Promise<TorusLoginResponse | null> {
    const obj = await super.triggerLogin(params);

    if (obj?.userInfo) {
      const { authConnectionId, userId } = obj.userInfo;
      this.authConnectionId = authConnectionId;
      this.userId = userId;
    }

    return obj;
  }
}
