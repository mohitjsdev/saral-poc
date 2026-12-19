const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Level } = require("level");

const META_SCHEMA_KEY = "__meta__:schema";
const DKG_PREFIX = "dkg:";
const RSS_PREFIX = "rss:";
const ENC_ALGO = "aes-256-gcm";

function isNotFoundError(err) {
  return Boolean(err && (err.code === "LEVEL_NOT_FOUND" || err.notFound));
}

function resolveStoreKey(explicitKey) {
  const isProd = process.env.NODE_ENV === "production";
  const raw = explicitKey !== undefined ? explicitKey : process.env.TSS_STORE_KEY;
  if (!raw || !String(raw).trim()) {
    if (isProd) {
      throw new Error("FATAL: TSS_STORE_KEY (64 hex chars / 32 bytes) must be set when NODE_ENV=production");
    }
    return null;
  }
  const clean = String(raw).trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("Invalid TSS_STORE_KEY: must be 64 hex characters (32 bytes)");
  }
  return Buffer.from(clean, "hex");
}

function encryptRecord(keyBuf, value) {
  if (!keyBuf) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ENC_ALGO, keyBuf, iv);
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    __enc: ENC_ALGO,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ciphertext.toString("base64"),
  };
}

function decryptRecord(keyBuf, stored) {
  if (!stored || typeof stored !== "object" || stored.__enc !== ENC_ALGO) {
    if (keyBuf && stored !== null && stored !== undefined) {
      throw new Error("Unencrypted TSS store record encountered while TSS_STORE_KEY is enabled");
    }
    return stored;
  }
  if (!keyBuf) {
    throw new Error("Encrypted TSS store record encountered without TSS_STORE_KEY");
  }
  const iv = Buffer.from(stored.iv, "base64");
  const tag = Buffer.from(stored.tag, "base64");
  const ct = Buffer.from(stored.ct, "base64");
  const decipher = crypto.createDecipheriv(ENC_ALGO, keyBuf, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  return JSON.parse(plaintext);
}

class NodeStore {
  constructor(dataDir, nodeIndex, { clusterName = "foundation", storeKeyHex } = {}) {
    this.dataDir = dataDir;
    this.nodeIndex = Number(nodeIndex);
    this.clusterName = clusterName;
    this.storeKey = resolveStoreKey(storeKeyHex);
    this.dbPath = path.join(dataDir, `node-${this.nodeIndex}`);
    this.legacyFilePath = path.join(dataDir, `node-${this.nodeIndex}.json`);
    this.db = null;
    this.closed = false;
  }

  static async open(dataDir, nodeIndex, opts = {}) {
    const store = new NodeStore(dataDir, nodeIndex, opts);
    await store._init();
    return store;
  }

  async _getOptional(key) {
    try {
      const val = await this.db.get(key);
      return decryptRecord(this.storeKey, val);
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async _init() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = new Level(this.dbPath, { valueEncoding: "json" });
    try {
      await this.db.open();
      const metaRaw = await this.db.get(META_SCHEMA_KEY).catch((err) => {
        if (isNotFoundError(err)) return null;
        throw err;
      });
      if (!metaRaw) {
        await this._initFreshOrMigrate();
        return;
      }
      if (typeof metaRaw !== "object" || metaRaw.version !== 1 || Number(metaRaw.nodeIndex) !== this.nodeIndex) {
        throw new Error(`Invalid TSS node store schema at ${this.dbPath}`);
      }
    } catch (err) {
      await this.close().catch(() => {});
      if (/^Corrupt TSS node store|^Invalid TSS node store schema/.test(err.message)) {
        throw err;
      }
      throw new Error(`Corrupt TSS node store at ${this.dbPath}: ${err.message}`);
    }
  }

  async _initFreshOrMigrate() {
    const ops = [];
    if (fs.existsSync(this.legacyFilePath)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.legacyFilePath, "utf8"));
      } catch (err) {
        throw new Error(`Corrupt TSS node store at ${this.legacyFilePath}: ${err.message}`);
      }
      if (!parsed || typeof parsed !== "object" || parsed.version !== 1 || !parsed.dkgShares || !parsed.rssRecords) {
        throw new Error(`Invalid TSS node store schema at ${this.legacyFilePath}`);
      }
      for (const [label, record] of Object.entries(parsed.dkgShares)) {
        ops.push({ type: "put", key: `${DKG_PREFIX}${label}`, value: encryptRecord(this.storeKey, record) });
      }
      for (const [label, record] of Object.entries(parsed.rssRecords)) {
        ops.push({ type: "put", key: `${RSS_PREFIX}${label}`, value: encryptRecord(this.storeKey, record) });
      }
    }
    ops.push({
      type: "put",
      key: META_SCHEMA_KEY,
      value: {
        version: 1,
        nodeIndex: this.nodeIndex,
        clusterName: this.clusterName,
        encrypted: Boolean(this.storeKey),
        createdAt: new Date().toISOString(),
      },
    });
    await this.db.batch(ops);
  }

  async getShare(label) {
    return this._getOptional(`${DKG_PREFIX}${label}`);
  }

  async setShare(label, record) {
    const value = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    await this.db.put(`${DKG_PREFIX}${label}`, encryptRecord(this.storeKey, value));
  }

  async recordRss(label, details) {
    const value = {
      ...details,
      updatedAt: new Date().toISOString(),
    };
    await this.db.put(`${RSS_PREFIX}${label}`, encryptRecord(this.storeKey, value));
  }

  async getRssRecord(label) {
    return this._getOptional(`${RSS_PREFIX}${label}`);
  }

  async close() {
    if (this.db && !this.closed) {
      this.closed = true;
      await this.db.close();
    }
  }
}

module.exports = {
  NodeStore,
};
