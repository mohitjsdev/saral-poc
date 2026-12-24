const crypto = require('crypto')
const { pool, dbState } = require('../config/db')
const { LOCK_TTL_MS } = require('../config/env')
const { makeMetadataKey, verifyMetadataSignature } = require('../utils/crypto')

function normalizeValue(setData) {
  const raw = setData ? setData.data : ''
  return raw === undefined || raw === null ? '' : String(raw)
}

async function getHealthStats() {
  await pool.query('DELETE FROM metadata_locks WHERE expires_at <= NOW()')
  const [entriesRes, locksRes] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS cnt FROM metadata_entries'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM metadata_locks WHERE expires_at > NOW()'),
  ])
  const keys = entriesRes.rows[0] ? entriesRes.rows[0].cnt : 0
  const activeLocks = locksRes.rows[0] ? locksRes.rows[0].cnt : 0
  return {
    keys,
    activeLocks,
    loadedFromDisk: dbState.loadedFromDisk || keys > 0,
    migratedKeys: dbState.migratedKeys,
  }
}

async function getEntry(body) {
  const key = makeMetadataKey(body)
  const result = await pool.query('SELECT value FROM metadata_entries WHERE meta_key = $1', [key])
  return result.rows[0] ? result.rows[0].value || '' : ''
}

async function setEntry(body) {
  verifyMetadataSignature(body)
  const key = makeMetadataKey(body)
  const value = normalizeValue(body && body.set_data)
  await pool.query(
    `INSERT INTO metadata_entries (meta_key, value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (meta_key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  )
}

async function upsertBulkShares(shares = []) {
  const deduped = new Map()
  for (const item of shares) {
    verifyMetadataSignature(item)
    const key = makeMetadataKey(item)
    deduped.set(key, normalizeValue(item && item.set_data))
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
    await client.query('ROLLBACK').catch(() => { })
    throw err
  } finally {
    client.release()
  }
}

async function acquireLock(lockKey) {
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
    return ins.rowCount === 1 ? { status: 1, id } : { status: 0 }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => { })
    throw err
  } finally {
    client.release()
  }
}

async function releaseLock(lockKey, id) {
  const del = await pool.query('DELETE FROM metadata_locks WHERE lock_key = $1 AND lock_id = $2', [lockKey, id])
  return del.rowCount > 0
}

module.exports = {
  getHealthStats,
  getEntry,
  setEntry,
  upsertBulkShares,
  acquireLock,
  releaseLock,
}

