const fs = require('fs')
const { Pool } = require('pg')
const { DATABASE_URL, LEGACY_DB_PATH } = require('./env')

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
        CREATE TABLE IF NOT EXISTS partner_apps (
          client_id               TEXT PRIMARY KEY,
          app_name                TEXT NOT NULL,
          allowed_origins         TEXT[] NOT NULL DEFAULT '{}',
          allowed_chains          INTEGER[] NOT NULL DEFAULT '{}',
          allowed_login_providers TEXT[] NOT NULL DEFAULT '{}',
          white_label             JSONB NOT NULL DEFAULT '{}'::jsonb,
          enabled                 BOOLEAN NOT NULL DEFAULT TRUE,
          created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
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
          await client.query('ROLLBACK').catch(() => { })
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

async function ensureDbReady(res = null) {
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

function markDbUnhealthy(prefix, err) {
  dbState.healthy = false
  dbState.error = `${prefix}: ${err.message}`
  return dbState.error
}

async function closeDb() {
  await pool.end().catch(() => { })
}

module.exports = {
  pool,
  dbState,
  initDb,
  ensureDbReady,
  markDbUnhealthy,
  closeDb,
}

