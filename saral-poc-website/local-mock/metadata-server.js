/* eslint-disable no-console, import/no-extraneous-dependencies */
const crypto = require('crypto')
const express = require('express')
const fs = require('fs')
const path = require('path')
const { Pool } = require('pg')
const { secp256k1 } = require('@noble/curves/secp256k1')
const { keccak_256: keccak256 } = require('@noble/hashes/sha3')

const IS_PROD = process.env.NODE_ENV === 'production'
const HOST = process.env.METADATA_HOST || process.env.HOST || '127.0.0.1'
const PORT = Number(process.env.METADATA_PORT || process.env.PORT || 5051)
const DEFAULT_DEV_DB_URL = 'postgresql://saral:saral_secret@127.0.0.1:5432/saral-poc'
const DATABASE_URL = process.env.DATABASE_URL || process.env.METADATA_PG_URL || (IS_PROD ? '' : DEFAULT_DEV_DB_URL)

if (!DATABASE_URL) {
  console.error('FATAL: DATABASE_URL (or METADATA_PG_URL) must be set when NODE_ENV=production')
  process.exit(1)
}

const LEGACY_DB_PATH = path.resolve(
  process.env.METADATA_DB_PATH || path.join(__dirname, '../../.run/metadata-store.json')
)
const LOCK_TTL_MS = 60 * 1000
const REQUIRE_AUTH = process.env.METADATA_REQUIRE_AUTH !== 'false'
const SIG_MAX_AGE_SEC = Math.max(10, Number(process.env.METADATA_SIG_MAX_AGE_SEC || 300))
const RATE_LIMIT_RPM = Math.max(10, Number(process.env.METADATA_RATE_LIMIT_RPM || (IS_PROD ? 120 : 1200)))
const NAMESPACE_RE = /^[a-zA-Z0-9_-]{1,32}$/
const LOCAL_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/

const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
)

function isOriginAllowed(origin) {
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  if (!IS_PROD && LOCAL_ORIGIN_RE.test(origin)) return true
  return false
}

const rateBuckets = new Map()
const RATE_WINDOW_MS = 60 * 1000
const rateCleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of rateBuckets.entries()) {
    if (now - entry.windowStart >= RATE_WINDOW_MS) {
      rateBuckets.delete(ip)
    }
  }
}, RATE_WINDOW_MS)
rateCleanupTimer.unref()

function rateLimitMiddleware(req, res, next) {
  if (req.path === '/healthz') return next()
  const ip = req.ip || req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  let entry = rateBuckets.get(ip)
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    entry = { windowStart: now, count: 0 }
    rateBuckets.set(ip, entry)
  }
  entry.count += 1
  if (entry.count > RATE_LIMIT_RPM) {
    return res.status(429).json({ error: 'Too many requests' })
  }
  return next()
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`
  }
  const keys = Object.keys(value).sort()
  const pairs = []
  for (const k of keys) {
    const v = value[k]
    if (v !== undefined) {
      pairs.push(`${JSON.stringify(k)}:${stableStringify(v)}`)
    }
  }
  return `{${pairs.join(',')}}`
}

function normalizeHex(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/^0x/i, '')
    .toLowerCase()
    .replace(/^0+/, '')
  return cleaned || '0'
}

function validateNamespace(ns) {
  const resolved = ns ? String(ns).trim() : 'default'
  if (!NAMESPACE_RE.test(resolved)) {
    throw new Error(`Invalid namespace: ${resolved}`)
  }
  return resolved
}

function makeMetadataKey(body = {}) {
  const namespace = validateNamespace(body.namespace)
  return `${namespace}:${normalizeHex(body.pub_key_X)}:${normalizeHex(body.pub_key_Y)}`
}

function decodeSignatureForVerify(sigRaw) {
  let buf
  if (Array.isArray(sigRaw) && sigRaw.length >= 64 && sigRaw.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    buf = Buffer.from(sigRaw)
  } else if (typeof sigRaw === 'string' && sigRaw.trim()) {
    const trimmed = sigRaw.trim()
    const cleanHex = trimmed.replace(/^0x/i, '')
    if (/^[0-9a-fA-F]+$/.test(cleanHex) && cleanHex.length % 2 === 0 && cleanHex.length >= 128) {
      buf = Buffer.from(cleanHex, 'hex')
    } else {
      buf = Buffer.from(trimmed, 'base64')
    }
  } else {
    return null
  }
  if (buf.length === 64 || buf.length === 65) {
    return new Uint8Array(buf.subarray(0, 64))
  }
  // DER-encoded ECDSA signature (used by @tkey/storage-layer-torus v3 & v18 acquireLock/releaseLock)
  if (buf.length >= 68 && buf.length <= 74 && buf[0] === 0x30) {
    try {
      return secp256k1.Signature.fromDER(new Uint8Array(buf)).toCompactRawBytes()
    } catch (_err) {
      return null
    }
  }
  return null
}

function isFreshTimestamp(tsSec) {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return false
  const nowSec = Math.floor(Date.now() / 1000)
  return Math.abs(nowSec - tsSec) <= SIG_MAX_AGE_SEC
}

function verifyMetadataSignature(item) {
  if (!REQUIRE_AUTH) return
  if (!item || typeof item !== 'object') {
    const err = new Error('Invalid metadata item')
    err.status = 400
    throw err
  }
  const { pub_key_X: pubX, pub_key_Y: pubY, set_data: setData, signature } = item
  if (!pubX || !pubY || !setData || typeof setData !== 'object' || !signature) {
    const err = new Error('Missing pub_key_X, pub_key_Y, set_data, or signature')
    err.status = 401
    throw err
  }
  const xClean = String(pubX).trim().replace(/^0x/i, '').toLowerCase()
  const yClean = String(pubY).trim().replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{1,64}$/.test(xClean) || !/^[0-9a-f]{1,64}$/.test(yClean)) {
    const err = new Error('Invalid public key coordinates')
    err.status = 400
    throw err
  }
  const tsRaw = setData.timestamp
  const tsSec = typeof tsRaw === 'number' ? tsRaw : parseInt(String(tsRaw || '').replace(/^0x/i, ''), 16)
  if (!isFreshTimestamp(tsSec)) {
    const err = new Error('Metadata signature timestamp expired or invalid')
    err.status = 401
    throw err
  }
  const sig64 = decodeSignatureForVerify(signature)
  if (!sig64) {
    const err = new Error('Malformed metadata signature')
    err.status = 401
    throw err
  }
  const pubBytes = Buffer.from(`04${xClean.padStart(64, '0')}${yClean.padStart(64, '0')}`, 'hex')
  const msgHash = keccak256(Buffer.from(stableStringify(setData), 'utf8'))
  let ok = false
  try {
    ok = secp256k1.verify(sig64, msgHash, pubBytes, { prehash: false, lowS: false })
  } catch (_err) {
    ok = false
  }
  if (!ok) {
    const err = new Error('Invalid metadata signature')
    err.status = 401
    throw err
  }
}

function verifyLockSignature(body) {
  if (!REQUIRE_AUTH) return
  const { key, data, signature } = body || {}
  if (!key || !data || typeof data !== 'object' || !signature) {
    const err = new Error('Missing key, data, or signature')
    err.status = 401
    throw err
  }
  const keyClean = String(key).trim().replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{66}$|^[0-9a-f]{130}$/.test(keyClean)) {
    const err = new Error('Invalid lock public key')
    err.status = 400
    throw err
  }
  const tsSec = Number(data.timestamp)
  if (!isFreshTimestamp(tsSec)) {
    const err = new Error('Lock signature timestamp expired or invalid')
    err.status = 401
    throw err
  }
  const sig64 = decodeSignatureForVerify(signature)
  if (!sig64) {
    const err = new Error('Malformed lock signature')
    err.status = 401
    throw err
  }
  const pubBytes = Buffer.from(keyClean, 'hex')
  const msgHash = keccak256(Buffer.from(stableStringify(data), 'utf8'))
  let ok = false
  try {
    ok = secp256k1.verify(sig64, msgHash, pubBytes, { prehash: false, lowS: false })
  } catch (_err) {
    ok = false
  }
  if (!ok) {
    const err = new Error('Invalid lock signature')
    err.status = 401
    throw err
  }
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 2500,
  idleTimeoutMillis: 30000,
})

const dbState = {
  initialized: false,
  healthy: false,
  error: 'Metadata PostgreSQL initializing',
  loadedFromDisk: false,
  migratedKeys: 0,
}

let initPromise = null

pool.on('error', (err) => {
  dbState.healthy = false
  dbState.error = `PostgreSQL pool error: ${err.message}`
  console.error(dbState.error)
})

function parseLegacyJsonIfPresent() {
  if (!fs.existsSync(LEGACY_DB_PATH)) return null
  const raw = fs.readFileSync(LEGACY_DB_PATH, 'utf8')
  const parsed = JSON.parse(raw || '{}')
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Metadata store JSON must be an object')
  }
  return Object.entries(parsed).map(([k, v]) => [String(k), String(v)])
}

async function initDb() {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const client = await pool.connect()
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS metadata_entries (
          meta_key   TEXT PRIMARY KEY,
          value      TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS metadata_locks (
          lock_key   TEXT PRIMARY KEY,
          lock_id    TEXT NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_metadata_locks_expires_at
          ON metadata_locks (expires_at);
      `)

      const legacyEntries = parseLegacyJsonIfPresent()
      const countRes = await client.query('SELECT COUNT(*)::int AS cnt FROM metadata_entries')
      const existingCount = countRes.rows[0] ? countRes.rows[0].cnt : 0

      if (existingCount > 0) {
        dbState.loadedFromDisk = true
      } else if (legacyEntries && legacyEntries.length > 0) {
        await client.query('BEGIN')
        try {
          const keys = legacyEntries.map(([k]) => k)
          const vals = legacyEntries.map(([, v]) => v)
          await client.query(
            `INSERT INTO metadata_entries (meta_key, value, updated_at)
             SELECT k, v, NOW() FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
             ON CONFLICT (meta_key) DO NOTHING`,
            [keys, vals]
          )
          await client.query('COMMIT')
          dbState.loadedFromDisk = true
          dbState.migratedKeys = legacyEntries.length
          console.log(`Migrated ${legacyEntries.length} legacy metadata entries into PostgreSQL`)
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {})
          throw err
        }
      }

      dbState.initialized = true
      dbState.healthy = true
      dbState.error = null
    } catch (error) {
      dbState.healthy = false
      dbState.error = `Metadata PostgreSQL error: ${error.message}`
      console.error(dbState.error)
      throw error
    } finally {
      client.release()
      initPromise = null
    }
  })()
  return initPromise
}

async function ensureDbReady(res) {
  if (!dbState.initialized) {
    try {
      await initDb()
    } catch (_err) {
      if (res) {
        res.status(503).json({ error: dbState.error || 'Metadata PostgreSQL unavailable' })
      }
      return false
    }
  }
  if (!dbState.healthy) {
    try {
      await pool.query('SELECT 1')
      dbState.healthy = true
      dbState.error = null
    } catch (err) {
      dbState.healthy = false
      dbState.error = `Metadata PostgreSQL unavailable: ${err.message}`
      if (res) {
        res.status(503).json({ error: dbState.error })
      }
      return false
    }
  }
  return true
}

async function upsertBulkShares(shares = []) {
  const deduped = new Map()
  for (const item of shares) {
    verifyMetadataSignature(item)
    const key = makeMetadataKey(item)
    const raw = item && item.set_data ? item.set_data.data : ''
    const value = raw === undefined || raw === null ? '' : String(raw)
    deduped.set(key, value)
  }
  if (deduped.size === 0) return

  const keys = Array.from(deduped.keys())
  const vals = Array.from(deduped.values())
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `INSERT INTO metadata_entries (meta_key, value, updated_at)
       SELECT k, v, NOW() FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
       ON CONFLICT (meta_key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [keys, vals]
    )
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

function parseBulkSetStreamBody(rawBuf, contentType = '') {
  const boundaryMatch = /boundary=([^;\s"]+|"[^"]+")/i.exec(contentType)
  if (!boundaryMatch) {
    const parsed = JSON.parse(rawBuf.toString('utf8'))
    return Array.isArray(parsed && parsed.shares) ? parsed.shares : Array.isArray(parsed) ? parsed : Object.values(parsed || {})
  }
  const boundary = boundaryMatch[1].replace(/^"|"$/g, '')
  const rawStr = rawBuf.toString('utf8')
  const parts = rawStr.split(`--${boundary}`)
  const items = []
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd === -1) continue
    let body = part.slice(headerEnd + 4)
    if (body.endsWith('\r\n')) body = body.slice(0, -2)
    const trimmed = body.trim()
    if (!trimmed || trimmed === '--') continue
    items.push(JSON.parse(trimmed))
  }
  return items
}

const app = express()
app.disable('x-powered-by')

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  const { origin } = req.headers
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, x-embed-host')
  res.setHeader('Access-Control-Max-Age', '600')
  if (req.method === 'OPTIONS') {
    if (origin && !isOriginAllowed(origin)) {
      return res.sendStatus(403)
    }
    return res.sendStatus(204)
  }
  return next()
})

app.use(rateLimitMiddleware)

app.post('/bulk_set_stream', express.raw({ type: '*/*', limit: '4mb' }), async (req, res) => {
  if (!(await ensureDbReady(res))) return
  let shares = []
  try {
    shares = parseBulkSetStreamBody(Buffer.isBuffer(req.body) ? req.body : Buffer.from(''), req.headers['content-type'] || '')
  } catch (error) {
    return res.status(400).json({ error: `Invalid bulk_set_stream payload: ${error.message}` })
  }
  try {
    await upsertBulkShares(shares)
    return res.json({ message: 'Success' })
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message })
    }
    if (/^Invalid namespace/.test(error.message)) {
      return res.status(400).json({ error: error.message })
    }
    dbState.healthy = false
    dbState.error = `Failed to persist bulk_set_stream metadata: ${error.message}`
    return res.status(503).json({ error: dbState.error })
  }
})

app.use(express.json({ limit: '2mb' }))

app.get('/healthz', async (_, res) => {
  if (!(await ensureDbReady(null))) {
    return res.status(503).json({
      ok: false,
      engine: 'postgresql',
      host: HOST,
      port: PORT,
      authRequired: REQUIRE_AUTH,
      keys: 0,
      activeLocks: 0,
      loadedFromDisk: dbState.loadedFromDisk,
      dbError: dbState.error,
    })
  }
  try {
    await pool.query('DELETE FROM metadata_locks WHERE expires_at <= NOW()')
    const [entriesRes, locksRes] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS cnt FROM metadata_entries'),
      pool.query('SELECT COUNT(*)::int AS cnt FROM metadata_locks WHERE expires_at > NOW()'),
    ])
    const keys = entriesRes.rows[0] ? entriesRes.rows[0].cnt : 0
    const activeLocks = locksRes.rows[0] ? locksRes.rows[0].cnt : 0
    return res.status(200).json({
      ok: true,
      engine: 'postgresql',
      host: HOST,
      port: PORT,
      authRequired: REQUIRE_AUTH,
      keys,
      activeLocks,
      loadedFromDisk: dbState.loadedFromDisk || keys > 0,
      migratedKeys: dbState.migratedKeys,
      dbError: null,
    })
  } catch (err) {
    dbState.healthy = false
    dbState.error = `PostgreSQL health query failed: ${err.message}`
    return res.status(503).json({
      ok: false,
      engine: 'postgresql',
      host: HOST,
      port: PORT,
      authRequired: REQUIRE_AUTH,
      keys: 0,
      activeLocks: 0,
      loadedFromDisk: dbState.loadedFromDisk,
      dbError: dbState.error,
    })
  }
})

app.post('/get', async (req, res) => {
  if (!(await ensureDbReady(res))) return
  let key
  try {
    key = makeMetadataKey(req.body)
  } catch (err) {
    return res.status(400).json({ error: err.message })
  }
  try {
    const result = await pool.query('SELECT value FROM metadata_entries WHERE meta_key = $1', [key])
    const stored = result.rows[0] ? result.rows[0].value : ''
    return res.json({ message: stored || '' })
  } catch (err) {
    dbState.healthy = false
    dbState.error = `Failed to read metadata: ${err.message}`
    return res.status(503).json({ error: dbState.error })
  }
})

app.post('/set', async (req, res) => {
  if (!(await ensureDbReady(res))) return
  let key
  try {
    verifyMetadataSignature(req.body)
    key = makeMetadataKey(req.body)
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message })
  }
  const raw = req.body && req.body.set_data ? req.body.set_data.data : ''
  const value = raw === undefined || raw === null ? '' : String(raw)
  try {
    await pool.query(
      `INSERT INTO metadata_entries (meta_key, value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (meta_key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    )
    return res.json({ message: 'Success' })
  } catch (err) {
    dbState.healthy = false
    dbState.error = `Failed to persist metadata: ${err.message}`
    return res.status(503).json({ error: dbState.error })
  }
})

app.post('/bulk_set', async (req, res) => {
  if (!(await ensureDbReady(res))) return
  const shares = req.body && Array.isArray(req.body.shares) ? req.body.shares : []
  try {
    await upsertBulkShares(shares)
    return res.json({ message: 'Success' })
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message })
    }
    if (/^Invalid namespace/.test(err.message)) {
      return res.status(400).json({ error: err.message })
    }
    dbState.healthy = false
    dbState.error = `Failed to persist bulk metadata: ${err.message}`
    return res.status(503).json({ error: dbState.error })
  }
})

app.post('/acquireLock', async (req, res) => {
  if (!(await ensureDbReady(res))) return
  const lockKey = String((req.body && req.body.key) || '').trim()
  if (!lockKey) {
    return res.status(400).json({ status: 0, error: 'Missing key' })
  }
  try {
    verifyLockSignature(req.body)
  } catch (err) {
    return res.status(err.status || 401).json({ status: 0, error: err.message })
  }
  const id = `pg-lock-${crypto.randomBytes(16).toString('hex')}`
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM metadata_locks WHERE lock_key = $1 AND expires_at <= NOW()', [lockKey])
    const ins = await client.query(
      `INSERT INTO metadata_locks (lock_key, lock_id, expires_at)
       VALUES ($1, $2, NOW() + ($3 || ' milliseconds')::interval)
       ON CONFLICT (lock_key) DO NOTHING
       RETURNING lock_id`,
      [lockKey, id, String(LOCK_TTL_MS)]
    )
    await client.query('COMMIT')
    if (ins.rowCount === 1) {
      return res.json({ status: 1, id })
    }
    return res.json({ status: 0 })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    dbState.healthy = false
    dbState.error = `Failed to acquire lock: ${err.message}`
    return res.status(503).json({ status: 0, error: dbState.error })
  } finally {
    client.release()
  }
})

app.post('/releaseLock', async (req, res) => {
  if (!(await ensureDbReady(res))) return
  const lockKey = String((req.body && req.body.key) || '').trim()
  const id = String((req.body && req.body.id) || '').trim()
  if (!lockKey || !id) {
    return res.status(400).json({ status: 0, error: 'Missing key or lock id' })
  }
  try {
    verifyLockSignature(req.body)
  } catch (err) {
    return res.status(err.status || 401).json({ status: 0, error: err.message })
  }
  try {
    const del = await pool.query('DELETE FROM metadata_locks WHERE lock_key = $1 AND lock_id = $2', [lockKey, id])
    if (del.rowCount === 0) {
      return res.status(404).json({ status: 0, error: 'Lock not found or lock id mismatch' })
    }
    return res.json({ status: 1 })
  } catch (err) {
    dbState.healthy = false
    dbState.error = `Failed to release lock: ${err.message}`
    return res.status(503).json({ status: 0, error: dbState.error })
  }
})

initDb().catch(() => {
  // Server stays up and serves 503 on /healthz & API routes until DB recovers
})

const server = app.listen(PORT, HOST, () => {
  console.log(`Saral PostgreSQL metadata service listening on http://${HOST}:${PORT} (authRequired=${REQUIRE_AUTH})`)
})

function shutdown() {
  clearInterval(rateCleanupTimer)
  server.close(() => {
    pool.end().catch(() => {}).finally(() => process.exit(0))
  })
}

process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
