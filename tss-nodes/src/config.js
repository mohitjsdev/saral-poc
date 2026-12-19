const fs = require("fs");
const path = require("path");
const elliptic = require("elliptic");
const { keccak256 } = require("ethereum-cryptography/keccak");

const ec = new elliptic.ec("secp256k1");

const CLUSTER_DEFAULTS = {
  foundation: { prefix: "local", jrpcBase: 18080, portBase: 19010 },
  public: { prefix: "cat2", jrpcBase: 18180, portBase: 19110 },
  private: { prefix: "cat3", jrpcBase: 18280, portBase: 19210 },
};

function normalizePrivHex(privKeyHex) {
  const normalized = String(privKeyHex || "").trim().replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{1,64}$/.test(normalized)) {
    throw new Error("Invalid private key hex");
  }
  return normalized.padStart(64, "0");
}

function buildNodeInfoFromPub(index, pubXHex, pubYHex, port, jrpcUrl, privateKeyHex = undefined) {
  const x = String(pubXHex).trim().replace(/^0x/i, "").toLowerCase().padStart(64, "0");
  const y = String(pubYHex).trim().replace(/^0x/i, "").toLowerCase().padStart(64, "0");
  const uncompressedHex = `04${x}${y}`;
  const addrBytes = keccak256(Buffer.from(`${x}${y}`, "hex")).slice(-20);
  const address = `0x${Buffer.from(addrBytes).toString("hex").toLowerCase()}`;
  const info = {
    index,
    port,
    jrpcUrl,
    publicKey: { x, y },
    uncompressedHex,
    address,
  };
  if (privateKeyHex !== undefined) {
    info.privateKeyHex = privateKeyHex;
  }
  return info;
}

function privKeyToNodeInfo(index, privKeyHex, port, jrpcUrl, includePrivateKey = true) {
  const normalizedPriv = normalizePrivHex(privKeyHex);
  const keyPair = ec.keyFromPrivate(normalizedPriv, "hex");
  const pub = keyPair.getPublic();
  const x = pub.getX().toString(16, 64).toLowerCase();
  const y = pub.getY().toString(16, 64).toLowerCase();
  return buildNodeInfoFromPub(index, x, y, port, jrpcUrl, includePrivateKey ? normalizedPriv : undefined);
}

function parseAllowedOrigins(raw, isProd) {
  const list = String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length > 0) return list;
  if (!isProd) {
    return ["http://127.0.0.1:3001", "http://localhost:3001"];
  }
  return [];
}

function loadConfig(overrides = {}) {
  const isProd = (overrides.nodeEnv || process.env.NODE_ENV) === "production";
  const clusterName = String(overrides.clusterName || process.env.CLUSTER_NAME || "foundation").toLowerCase();
  const defaults = CLUSTER_DEFAULTS[clusterName] || CLUSTER_DEFAULTS.foundation;
  const torusConfigPrefix = overrides.torusConfigPrefix || process.env.TORUS_CONFIG_PREFIX || defaults.prefix;

  const nodeIndex = Number(overrides.nodeIndex || process.env.NODE_INDEX || 1);
  if (!Number.isInteger(nodeIndex) || nodeIndex < 1 || nodeIndex > 5) {
    throw new Error(`Invalid NODE_INDEX: ${nodeIndex} (must be 1..5)`);
  }

  const host = overrides.host || process.env.HOST || "127.0.0.1";
  const port = Number(overrides.port || process.env.PORT || defaults.portBase + nodeIndex);
  const torusConfigDir =
    overrides.torusConfigDir ||
    process.env.TORUS_CONFIG_DIR ||
    path.resolve(__dirname, "../../saral-node/config");
  const dataDir =
    overrides.dataDir ||
    process.env.DATA_DIR ||
    path.resolve(__dirname, "../../.run/tss-nodes", clusterName === "foundation" ? "" : clusterName);
  const threshold = Number(overrides.threshold || process.env.THRESHOLD || 3);

  const allJrpcEnv = process.env.ALL_TORUS_JRPC_URLS;
  const allJrpcUrls = allJrpcEnv
    ? allJrpcEnv.split(",").map((s) => s.trim()).filter(Boolean)
    : [1, 2, 3, 4, 5].map((i) => `http://127.0.0.1:${defaults.jrpcBase + i}/jrpc`);

  const jrpcUrl =
    overrides.jrpcUrl ||
    process.env.TORUS_JRPC_URL ||
    allJrpcUrls[nodeIndex - 1];

  const allowedOrigins = Array.isArray(overrides.allowedOrigins)
    ? overrides.allowedOrigins
    : parseAllowedOrigins(process.env.ALLOWED_ORIGINS, isProd);

  if (isProd && allowedOrigins.length === 0) {
    throw new Error("FATAL: ALLOWED_ORIGINS must be set when NODE_ENV=production");
  }

  const selfPrivOverride = overrides.selfPrivateKeyHex || process.env.TSS_NODE_PRIVATE_KEY;
  if (isProd && !selfPrivOverride) {
    throw new Error("FATAL: TSS_NODE_PRIVATE_KEY must be set when NODE_ENV=production");
  }

  const peerPubKeysRaw = overrides.peerPublicKeysJson || process.env.PEER_PUBLIC_KEYS_JSON;
  const nodes = [];
  const nodesByAddress = new Map();

  if (peerPubKeysRaw) {
    const peerList = typeof peerPubKeysRaw === "string" ? JSON.parse(peerPubKeysRaw) : peerPubKeysRaw;
    if (!Array.isArray(peerList) || peerList.length < 5) {
      throw new Error("PEER_PUBLIC_KEYS_JSON must contain an array of 5 node public key entries");
    }
    for (let i = 1; i <= 5; i++) {
      const peer = peerList[i - 1];
      const nodePort = defaults.portBase + i;
      const isSelf = i === nodeIndex;
      const nodeInfo = isSelf && selfPrivOverride
        ? privKeyToNodeInfo(i, selfPrivOverride, port, allJrpcUrls[i - 1], true)
        : buildNodeInfoFromPub(
            i,
            peer.x || (peer.publicKey && peer.publicKey.x),
            peer.y || (peer.publicKey && peer.publicKey.y),
            isSelf ? port : nodePort,
            allJrpcUrls[i - 1]
          );
      nodes.push(nodeInfo);
      nodesByAddress.set(nodeInfo.address, nodeInfo);
    }
  } else {
    if (isProd) {
      throw new Error("FATAL: PEER_PUBLIC_KEYS_JSON must be set when NODE_ENV=production");
    }
    for (let i = 1; i <= 5; i++) {
      const cfgPath = path.join(torusConfigDir, `config.${torusConfigPrefix}.${i}.json`);
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      const nodePort = defaults.portBase + i;
      const isSelf = i === nodeIndex;
      // Never retain peer private keys in memory; only self keeps its signing key
      const nodeInfo = privKeyToNodeInfo(
        i,
        isSelf && selfPrivOverride ? selfPrivOverride : cfg.ethprivatekey,
        isSelf ? port : nodePort,
        allJrpcUrls[i - 1],
        isSelf
      );
      nodes.push(nodeInfo);
      nodesByAddress.set(nodeInfo.address, nodeInfo);
    }
  }

  const dklsPeerNodesByAddress = new Map(nodesByAddress);
  if (!isProd && !peerPubKeysRaw) {
    // Allow cross-cluster DKLS peer /send verification using pubkeys-only (no private keys retained)
    for (const [otherCluster, otherDefaults] of Object.entries(CLUSTER_DEFAULTS)) {
      if (otherCluster === clusterName) continue;
      for (let i = 1; i <= 5; i++) {
        const otherCfgPath = path.join(torusConfigDir, `config.${otherDefaults.prefix}.${i}.json`);
        if (!fs.existsSync(otherCfgPath)) continue;
        const otherCfg = JSON.parse(fs.readFileSync(otherCfgPath, "utf8"));
        const otherInfo = privKeyToNodeInfo(
          i,
          otherCfg.ethprivatekey,
          otherDefaults.portBase + i,
          `http://127.0.0.1:${otherDefaults.jrpcBase + i}/jrpc`,
          false
        );
        dklsPeerNodesByAddress.set(otherInfo.address, otherInfo);
      }
    }
  } else if (process.env.ALL_CLUSTER_PEER_PUBKEYS_JSON) {
    const extraPeers = JSON.parse(process.env.ALL_CLUSTER_PEER_PUBKEYS_JSON);
    if (Array.isArray(extraPeers)) {
      for (const peer of extraPeers) {
        const info = buildNodeInfoFromPub(
          Number(peer.index || 1),
          peer.x || (peer.publicKey && peer.publicKey.x),
          peer.y || (peer.publicKey && peer.publicKey.y),
          Number(peer.port || 0),
          String(peer.jrpcUrl || "")
        );
        dklsPeerNodesByAddress.set(info.address, info);
      }
    }
  }

  const self = nodes[nodeIndex - 1];
  return {
    isProd,
    clusterName,
    torusConfigPrefix,
    nodeIndex,
    host,
    port,
    jrpcUrl,
    allJrpcUrls,
    torusConfigDir,
    dataDir,
    threshold,
    allowedOrigins,
    self,
    nodes,
    nodesByAddress,
    dklsPeerNodesByAddress,
  };
}

module.exports = {
  loadConfig,
  privKeyToNodeInfo,
};
