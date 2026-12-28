const http = require("http");
const express = require("express");
const cors = require("cors");
const { Server: SocketIOServer } = require("socket.io");
const dklsPkg = require("@toruslabs/tss-dkls-lib");
const { loadConfig } = require("./config");
const { NodeStore } = require("./store");
const { AuthError } = require("./auth");
const { handleRssRound1, handleRssRound2 } = require("./rss");
const { createDklsManager } = require("./dkls");

async function loadDklsWasm() {
  if (typeof dklsPkg.load === "function") {
    return dklsPkg.load();
  }
  return dklsPkg;
}

async function createTssNodeServer(overrides = {}) {
  const config = loadConfig(overrides);
  const store = await NodeStore.open(config.dataDir, config.nodeIndex, { clusterName: config.clusterName });
  const dklsLib = await loadDklsWasm();

  const app = express();
  app.disable("x-powered-by");

  const allowedOriginsSet = new Set(config.allowedOrigins || []);
  const localOriginRe = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
  const isOriginAllowed = (origin) => {
    if (!origin) return true;
    if (allowedOriginsSet.has(origin)) return true;
    if (!config.isProd && localOriginRe.test(origin)) return true;
    return false;
  };

  const corsOptions = {
    origin(origin, callback) {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new AuthError(403, `Origin not allowed: ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "x-web3-session-id", "Authorization", "x-tss-peer-ts", "x-tss-peer-sig"],
  };

  const rateLimitRpm = Math.max(60, Number(process.env.TSS_RATE_LIMIT_RPM || (config.isProd ? 600 : 6000)));
  const rateBuckets = new Map();
  const rateTimer = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of rateBuckets.entries()) {
      if (now - entry.windowStart >= 60000) rateBuckets.delete(ip);
    }
  }, 60000);
  rateTimer.unref();

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (req.path === "/healthz") return next();
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    let entry = rateBuckets.get(ip);
    if (!entry || now - entry.windowStart >= 60000) {
      entry = { windowStart: now, count: 0 };
      rateBuckets.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > rateLimitRpm) {
      return res.status(429).json({ error: "Too many requests", status: 429 });
    }
    return next();
  });

  app.use(cors(corsOptions));
  app.use(
    express.json({
      limit: "4mb",
      verify(req, _res, buf) {
        req.rawBody = buf.toString("utf8");
      },
    })
  );

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    path: "/tss/socket.io",
    cors: corsOptions,
    maxHttpBufferSize: 2 * 1024 * 1024,
  });

  const dklsManager = createDklsManager({ config, store, io, dklsLib });

  io.on("connection", (socket) => {
    socket.on("send_msg", (data, cb) => {
      try {
        dklsManager.handleIncomingSocketMsg(data);
        if (typeof cb === "function") cb({ ok: true });
      } catch (err) {
        if (typeof cb === "function") cb({ ok: false, error: err.message });
      }
    });
  });

  function sendError(res, err) {
    const status = err instanceof AuthError ? err.status : 500;
    if (status >= 500) {
      console.error(`[tss-node-${config.nodeIndex}] error:`, err);
    }
    res.status(status).json({
      error: err.message || "Internal server error",
      status,
    });
  }

  app.get("/healthz", (_req, res) => {
    res.json({
      status: "ok",
      clusterName: config.clusterName,
      torusConfigPrefix: config.torusConfigPrefix,
      nodeIndex: config.nodeIndex,
      port: config.port,
      address: config.self.address,
      publicKey: config.self.publicKey,
      jrpcUrl: config.jrpcUrl,
    });
  });

  app.post("/rss_round_1", async (req, res) => {
    try {
      const result = await handleRssRound1(req.body, { config, store });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/rss_round_2", async (req, res) => {
    try {
      const result = await handleRssRound2(req.body, { config, store });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/precompute", async (req, res) => {
    try {
      const result = await dklsManager.handlePrecompute(req.body);
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/sign", async (req, res) => {
    try {
      const result = await dklsManager.handleSign(req.body);
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/send", (req, res) => {
    try {
      dklsManager.handleIncomingHttpSend(req.body, req.headers, req.rawBody);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/cleanup", (req, res) => {
    try {
      const result = dklsManager.handleCleanup(req.body);
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.use((err, _req, res, _next) => {
    sendError(res, err);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  return {
    config,
    store,
    app,
    server,
    io,
    dklsManager,
    close: async () => {
      clearInterval(rateTimer);
      if (typeof dklsManager.shutdown === "function") dklsManager.shutdown();
      await new Promise((resolve) => io.close(resolve));
      if (server.listening) {
        await new Promise((resolve) => server.close(resolve));
      }
      await store.close();
    },
  };
}

if (require.main === module) {
  createTssNodeServer()
    .then((instance) => {
      const { config, close } = instance;
      console.log(
        `[tss-node-${config.nodeIndex}] listening on http://${config.host}:${config.port} (jrpc=${config.jrpcUrl}, address=${config.self.address})`
      );
      const shutdown = () => {
        close()
          .catch(() => { })
          .finally(() => process.exit(0));
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
    })
    .catch((err) => {
      console.error("[tss-node] fatal startup error:", err);
      process.exit(1);
    });
}

module.exports = {
  createTssNodeServer,
};
