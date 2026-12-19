const crypto = require("crypto");
const BN = require("bn.js");
const elliptic = require("elliptic");
const { getDKLSCoeff, getDenormaliseCoeff, DELIMITERS } = require("@toruslabs/tss-client");
const { decodeMsgData, encodeMsgData } = require("@toruslabs/tss-client/dist/lib.cjs/msgEncoding.js");
const { AuthError, parseSessionId, verifyAuthSignatures, signPeerPayload, verifyPeerSignature } = require("./auth");
const { fetchDkgShareForNode } = require("./dkgFetch");

const secp = new elliptic.ec("secp256k1");
const MAX_ACTIVE_SESSIONS = Math.max(10, Number(process.env.MAX_ACTIVE_SESSIONS || 200));
const MAX_QUEUE_PER_SESSION = Math.max(20, Number(process.env.MAX_QUEUE_PER_SESSION || 500));
const SESSION_TTL_MS = Math.max(30000, Number(process.env.SESSION_TTL_MS || 5 * 60 * 1000));
const SESSION_SWEEP_MS = Math.max(10000, Number(process.env.SESSION_SWEEP_MS || 30000));

class AsyncMsgQueue {
  constructor() {
    this.queues = new Map();
    this.waiters = new Map();
  }

  static key(sender, recipient, msgType) {
    return JSON.stringify([sender, recipient, msgType]);
  }

  push(sender, recipient, msgType, msgData) {
    const k = AsyncMsgQueue.key(sender, recipient, msgType);
    const waiterList = this.waiters.get(k);
    if (waiterList && waiterList.length > 0) {
      const waiter = waiterList.shift();
      if (waiterList.length === 0) this.waiters.delete(k);
      clearTimeout(waiter.timer);
      waiter.resolve({ sender, recipient, msg_type: msgType, msg_data: msgData });
      return;
    }
    const q = this.queues.get(k) || [];
    if (q.length >= MAX_QUEUE_PER_SESSION) {
      throw new AuthError(429, `Message queue limit exceeded for ${k}`);
    }
    q.push({ sender, recipient, msg_type: msgType, msg_data: msgData });
    this.queues.set(k, q);
  }

  pop(sender, recipient, msgType, timeoutMs = 45000) {
    const k = AsyncMsgQueue.key(sender, recipient, msgType);
    const q = this.queues.get(k);
    if (q && q.length > 0) {
      const item = q.shift();
      if (q.length === 0) this.queues.delete(k);
      return Promise.resolve(item);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const list = this.waiters.get(k);
        if (list) {
          const idx = list.findIndex((w) => w.resolve === resolve);
          if (idx >= 0) list.splice(idx, 1);
          if (list.length === 0) this.waiters.delete(k);
        }
        reject(new Error(`Timeout waiting for TSS message ${k}`));
      }, timeoutMs);
      const list = this.waiters.get(k) || [];
      list.push({ resolve, reject, timer });
      this.waiters.set(k, list);
    });
  }

  clear() {
    for (const list of this.waiters.values()) {
      for (const w of list) {
        clearTimeout(w.timer);
        w.reject(new Error("TSS session cleaned up"));
      }
    }
    this.waiters.clear();
    this.queues.clear();
  }
}

function lagrangeCoeff(allIndexesRaw, myIndexRaw, targetRaw = 0) {
  const allIndexes = allIndexesRaw.map((i) => new BN(i));
  const myIndex = new BN(myIndexRaw);
  const target = new BN(targetRaw);
  let upper = new BN(1);
  let lower = new BN(1);
  for (let j = 0; j < allIndexes.length; j += 1) {
    if (myIndex.cmp(allIndexes[j]) !== 0) {
      const tempUpper = target.sub(allIndexes[j]).umod(secp.n);
      upper = upper.mul(tempUpper).umod(secp.n);
      const tempLower = myIndex.sub(allIndexes[j]).umod(secp.n);
      lower = lower.mul(tempLower).umod(secp.n);
    }
  }
  return upper.mul(lower.invm(secp.n)).umod(secp.n);
}

function createDklsManager({ config, store, io, dklsLib }) {
  const sessions = new Map();
  const consumedSessions = new Map();

  function sweepExpiredSessions() {
    const now = Date.now();
    for (const [sid, rec] of sessions.entries()) {
      if (now - rec.lastActivityAt > SESSION_TTL_MS) {
        rec.msgQueue.clear();
        freeWasmHandles(rec);
        sessions.delete(sid);
      }
    }
    for (const [sid, exp] of consumedSessions.entries()) {
      if (now > exp) {
        consumedSessions.delete(sid);
      }
    }
  }

  const sweepTimer = setInterval(sweepExpiredSessions, SESSION_SWEEP_MS);
  sweepTimer.unref();

  function ensureSession(session) {
    let rec = sessions.get(session);
    if (!rec) {
      if (sessions.size >= MAX_ACTIVE_SESSIONS) {
        sweepExpiredSessions();
      }
      if (sessions.size >= MAX_ACTIVE_SESSIONS) {
        throw new AuthError(503, `Active DKLS session limit reached (${MAX_ACTIVE_SESSIONS})`);
      }
      const now = Date.now();
      rec = {
        session,
        createdAt: now,
        lastActivityAt: now,
        msgQueue: new AsyncMsgQueue(),
        endpoints: [],
        parties: [],
        playerIndex: -1,
        messageEncoding: "bytes",
        notifyWebsocketId: null,
        signer: null,
        rng: null,
        precomputedValue: null,
        precomputePromise: null,
        ready: false,
        failed: false,
        verifier: null,
        baseVerifierId: null,
      };
      sessions.set(session, rec);
    }
    rec.lastActivityAt = Date.now();
    return rec;
  }

  function freeWasmHandles(rec) {
    if (!rec) return;
    if (rec.rng !== null && rec.rng !== undefined) {
      try {
        dklsLib.random_generator_free(rec.rng);
      } catch (_err) {
        // ignore double free
      }
      rec.rng = null;
    }
    if (rec.signer !== null && rec.signer !== undefined) {
      try {
        dklsLib.threshold_signer_free(rec.signer);
      } catch (_err) {
        // ignore double free
      }
      rec.signer = null;
    }
  }

  const debug = process.env.DEBUG_TSS === "1";
  const dlog = (...args) => {
    if (debug) console.error(`[dkls-node-${config.nodeIndex}]`, ...args);
  };

  // Install global WASM bridge callbacks scoped cleanly by session
  globalThis.js_read_msg = async function jsReadMsg(session, selfIndex, party, msgType) {
    dlog("js_read_msg", selfIndex, "<-", party, msgType);
    if (msgType === "ga1_worker_support") {
      return "unsupported";
    }
    const rec = sessions.get(session);
    if (!rec) {
      throw new Error(`Unknown DKLS session in js_read_msg: ${session}`);
    }
    const mm = await rec.msgQueue.pop(party, selfIndex, msgType);
    dlog("js_read_msg GOT", selfIndex, "<-", party, msgType);
    return mm.msg_data;
  };

  globalThis.js_send_msg = async function jsSendMsg(session, selfIndex, party, msgType, msgData) {
    dlog("js_send_msg", selfIndex, "->", party, msgType);
    if (msgType.indexOf("ga1_data_unprocessed") > -1) {
      throw new Error("ga1_data_unprocessed should not be sent directly");
    }
    const rec = sessions.get(session);
    if (!rec) {
      throw new Error(`Unknown DKLS session in js_send_msg: ${session}`);
    }
    const targetEndpoint = rec.endpoints[party];
    if (!targetEndpoint) {
      throw new Error(`Missing endpoint for party ${party} in session ${session}`);
    }

    if (targetEndpoint.startsWith("websocket:")) {
      const socketId = targetEndpoint.slice("websocket:".length);
      if (rec.messageEncoding === "bytes") {
        const encoded = encodeMsgData(msgType, msgData);
        io.to(socketId).emit("send", {
          session,
          sender: selfIndex,
          recipient: party,
          msg_type: msgType,
          msg_data_encoded: encoded,
        });
      } else {
        io.to(socketId).emit("send", {
          session,
          sender: selfIndex,
          recipient: party,
          msg_type: msgType,
          msg_data: msgData,
        });
      }
      return true;
    }

    const sid = session.split(DELIMITERS.Delimiter4)[1] || "";
    const bodyStr = JSON.stringify({
      session,
      sender: selfIndex,
      recipient: party,
      msg_type: msgType,
      msg_data: msgData,
    });
    const tsSec = Math.floor(Date.now() / 1000);
    const peerSig = signPeerPayload(config.self.privateKeyHex, tsSec, bodyStr);
    const resp = await fetch(`${targetEndpoint}/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-web3-session-id": sid,
        "x-tss-peer-ts": String(tsSec),
        "x-tss-peer-sig": peerSig,
      },
      body: bodyStr,
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Peer /send failed (${resp.status}) at ${targetEndpoint}: ${text}`);
    }
    return true;
  };

  function validateMsgEnvelope(data) {
    if (!data || typeof data.session !== "string" || !data.session.trim()) {
      throw new AuthError(400, "Missing session");
    }
    if (!Number.isInteger(Number(data.sender)) || !Number.isInteger(Number(data.recipient))) {
      throw new AuthError(400, "Invalid sender/recipient");
    }
    if (typeof data.msg_type !== "string" || !data.msg_type || data.msg_type.length > 256) {
      throw new AuthError(400, "Invalid msg_type");
    }
  }

  function handleIncomingSocketMsg(data) {
    validateMsgEnvelope(data);
    const rec = sessions.get(data.session);
    if (!rec) {
      throw new AuthError(404, `Unknown or inactive DKLS session: ${data.session}`);
    }
    rec.lastActivityAt = Date.now();
    let msgData = data.msg_data;
    if (data.msg_data_encoded && rec.messageEncoding === "bytes") {
      msgData = decodeMsgData(data.msg_type, Buffer.from(data.msg_data_encoded));
    }
    rec.msgQueue.push(data.sender, data.recipient, data.msg_type, msgData);
  }

  function handleIncomingHttpSend(body, headers = {}, rawBodyStr = undefined) {
    validateMsgEnvelope(body);
    const tsRaw = headers["x-tss-peer-ts"];
    const sigHex = headers["x-tss-peer-sig"];
    const bodyStr = typeof rawBodyStr === "string" ? rawBodyStr : JSON.stringify(body);
    verifyPeerSignature(tsRaw, bodyStr, sigHex, config.dklsPeerNodesByAddress || config.nodesByAddress);

    const { session, sender, recipient, msg_type: msgType, msg_data: msgData, msg_data_encoded: encoded } = body;
    // Peer signature is already verified; buffer early peer messages arriving before peer finishes fetchDkgShareForNode
    const rec = ensureSession(session);
    const decoded = encoded && rec.messageEncoding === "bytes" ? decodeMsgData(msgType, Buffer.from(encoded)) : msgData;
    rec.msgQueue.push(sender, recipient, msgType, decoded);
  }

  async function handlePrecompute(body) {
    const {
      session,
      endpoints,
      parties,
      player_index: playerIndex,
      threshold,
      pubkey,
      notifyWebsocketId,
      message_encoding: messageEncoding = "bytes",
      participatingServerIndexes,
      clusterSelectedServers,
      dkgPosition: explicitDkgPosition,
      userTSSIndex = 2,
      accountNonceHex,
      signatures,
    } = body || {};

    const parsed = parseSessionId(session);
    if (consumedSessions.has(session)) {
      throw new AuthError(409, `Session ${session} has already been consumed`);
    }
    const verifiedAuth = verifyAuthSignatures({
      signatures,
      expectedVerifier: parsed.verifier,
      expectedBaseVerifierId: parsed.baseVerifierId,
      nodesByAddress: config.nodesByAddress,
      threshold: config.threshold,
    });

    if (!Array.isArray(endpoints) || !Array.isArray(parties) || playerIndex === undefined || !pubkey) {
      throw new AuthError(400, "Missing required DKLS /precompute fields");
    }
    // Reserve session slot immediately after auth so concurrent client/peer messages aren't dropped during fetchDkgShareForNode
    ensureSession(session);

    const selectedServers =
      Array.isArray(participatingServerIndexes) && participatingServerIndexes.length > 0
        ? participatingServerIndexes.map(Number)
        : Array.from({ length: parties.length - 1 }, (_, idx) => idx + 1);

    const clusterSelected =
      Array.isArray(clusterSelectedServers) && clusterSelectedServers.length > 0
        ? clusterSelectedServers.map(Number).sort((a, b) => a - b)
        : [...selectedServers].sort((a, b) => a - b);

    const dkgPosition = Number(
      explicitDkgPosition !== undefined
        ? explicitDkgPosition
        : selectedServers[playerIndex] !== undefined
          ? selectedServers[playerIndex]
          : Number(playerIndex) + 1
    );

    const label = `${parsed.verifier}\u001c${parsed.extendedVerifierId}`;
    const shareRecord = await fetchDkgShareForNode({
      config,
      store,
      verifier: parsed.verifier,
      verifierId: parsed.baseVerifierId,
      extendedVerifierId: parsed.extendedVerifierId,
      label,
      idToken: verifiedAuth.idToken,
    });

    const rawShareBN = new BN(shareRecord.shareHex, "hex").umod(secp.n);
    const parties1 = parties.map((p) => Number(p) + 1);
    const serverParty1 = Number(playerIndex) + 1;
    const denorm = getDenormaliseCoeff(serverParty1, parties1);
    let dklsCoeff;
    if (Array.isArray(clusterSelectedServers) && clusterSelectedServers.length > 0) {
      // Multi-cluster additive Share 1 (F + P + R): two-level Lagrange -> global DKLS shamir
      const clusterLc = lagrangeCoeff(clusterSelected, dkgPosition, 0);
      const masterLc = lagrangeCoeff([1, Number(userTSSIndex)], 1, 0);
      dklsCoeff = denorm.mul(clusterLc).umod(secp.n).mul(masterLc).umod(secp.n);
    } else {
      dklsCoeff = getDKLSCoeff(false, selectedServers, Number(userTSSIndex), dkgPosition);
    }
    let serverShareBN = rawShareBN.mul(dklsCoeff).umod(secp.n);

    if (accountNonceHex) {
      const nonceBN = new BN(String(accountNonceHex).replace(/^0x/i, ""), "hex").umod(secp.n);
      if (!nonceBN.isZero()) {
        serverShareBN = serverShareBN.add(denorm.mul(nonceBN)).umod(secp.n);
      }
    }

    const shareB64 = Buffer.from(serverShareBN.toArray("be", 32)).toString("base64");
    const rec = ensureSession(session);
    rec.endpoints = endpoints;
    rec.parties = parties.map(Number);
    rec.playerIndex = Number(playerIndex);
    rec.messageEncoding = messageEncoding;
    rec.notifyWebsocketId = notifyWebsocketId;
    rec.verifier = parsed.verifier;
    rec.baseVerifierId = parsed.baseVerifierId;
    rec.ready = false;
    rec.failed = false;

    const totalParties = rec.parties.length;
    const thresh = Number(threshold || totalParties);

    // Respond 200 immediately so TSSClient runs setup/precompute concurrently with us
    setImmediate(async () => {
      try {
        dlog("starting threshold_signer", { playerIndex: rec.playerIndex, totalParties, thresh, parties: rec.parties });
        rec.signer = await dklsLib.threshold_signer(
          session,
          rec.playerIndex,
          totalParties,
          thresh,
          shareB64,
          pubkey
        );
        rec.rng = await dklsLib.random_generator(crypto.randomBytes(32).toString("base64"));
        dlog("starting setup", rec.playerIndex);
        await dklsLib.setup(rec.signer, rec.rng);
        dlog("setup done, starting precompute", rec.playerIndex);
        rec.precomputedValue = await dklsLib.precompute(new Uint8Array(rec.parties), rec.signer, rec.rng);
        dlog("precompute done!", rec.playerIndex);
        rec.ready = true;
        if (rec.notifyWebsocketId) {
          io.to(rec.notifyWebsocketId).emit("precompute_complete", {
            session,
            party: rec.playerIndex,
          });
        }
      } catch (err) {
        rec.failed = true;
        console.error(`[tss-node-${config.nodeIndex}] precompute error for ${session}:`, err);
        if (rec.notifyWebsocketId) {
          io.to(rec.notifyWebsocketId).emit("precompute_failed", {
            session,
            party: rec.playerIndex,
            error: err.message,
          });
        }
      }
    });

    return { ok: true, session, party: rec.playerIndex };
  }

  async function handleSign(body) {
    const {
      session,
      msg,
      hash_only: hashOnly = true,
      signatures,
    } = body || {};

    const parsed = parseSessionId(session);
    verifyAuthSignatures({
      signatures,
      expectedVerifier: parsed.verifier,
      expectedBaseVerifierId: parsed.baseVerifierId,
      nodesByAddress: config.nodesByAddress,
      threshold: config.threshold,
    });

    const rec = sessions.get(session);
    if (!rec || !rec.ready || rec.precomputedValue === null) {
      throw new AuthError(409, `Session ${session} is not precomputed or not found on node ${config.nodeIndex}`);
    }

    const sigFrag = await dklsLib.local_sign(msg, Boolean(hashOnly), rec.precomputedValue);
    rec.precomputedValue = null;
    rec.ready = false;
    rec.lastActivityAt = Date.now();
    consumedSessions.set(session, Date.now() + SESSION_TTL_MS);
    return { sig: sigFrag };
  }

  function handleCleanup(body) {
    const { session, signatures } = body || {};
    if (!session) {
      throw new AuthError(400, "Missing session in /cleanup");
    }
    const parsed = parseSessionId(session);
    verifyAuthSignatures({
      signatures,
      expectedVerifier: parsed.verifier,
      expectedBaseVerifierId: parsed.baseVerifierId,
      nodesByAddress: config.nodesByAddress,
      threshold: config.threshold,
    });
    const rec = sessions.get(session);
    if (rec) {
      rec.msgQueue.clear();
      freeWasmHandles(rec);
      sessions.delete(session);
    }
    return { ok: true };
  }

  function shutdown() {
    clearInterval(sweepTimer);
    for (const rec of sessions.values()) {
      rec.msgQueue.clear();
      freeWasmHandles(rec);
    }
    sessions.clear();
  }

  return {
    handleIncomingSocketMsg,
    handleIncomingHttpSend,
    handlePrecompute,
    handleSign,
    handleCleanup,
    shutdown,
    _sessions: sessions,
  };
}

module.exports = {
  createDklsManager,
};
