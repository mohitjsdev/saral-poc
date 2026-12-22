const { HOST, PORT, REQUIRE_AUTH } = require('../config/env')
const { dbState, ensureDbReady, markDbUnhealthy } = require('../config/db')
const { verifyLockSignature } = require('../utils/crypto')
const { parseBulkSetStreamBody } = require('../utils/bulkStream')
const metadataService = require('../services/metadata.service')

function sendError(res, err, dbPrefix, includeStatusZero = false) {
  const withStatus = (payload) => (includeStatusZero ? { status: 0, ...payload } : payload)
  if (err.status) {
    return res.status(err.status).json(withStatus({ error: err.message }))
  }
  if (/^Invalid namespace/.test(err.message)) {
    return res.status(400).json(withStatus({ error: err.message }))
  }
  const message = markDbUnhealthy(dbPrefix, err)
  return res.status(503).json(withStatus({ error: message }))
}

function buildUnhealthyHealthPayload() {
  return {
    ok: false,
    engine: 'postgresql',
    host: HOST,
    port: PORT,
    authRequired: REQUIRE_AUTH,
    keys: 0,
    activeLocks: 0,
    loadedFromDisk: dbState.loadedFromDisk,
    dbError: dbState.error,
  }
}

async function healthz(_req, res) {
  if (!(await ensureDbReady(null))) {
    return res.status(503).json(buildUnhealthyHealthPayload())
  }
  try {
    const stats = await metadataService.getHealthStats()
    return res.status(200).json({
      ok: true,
      engine: 'postgresql',
      host: HOST,
      port: PORT,
      authRequired: REQUIRE_AUTH,
      ...stats,
      dbError: null,
    })
  } catch (err) {
    markDbUnhealthy('PostgreSQL health query failed', err)
    return res.status(503).json(buildUnhealthyHealthPayload())
  }
}

async function get(req, res) {
  try {
    const message = await metadataService.getEntry(req.body)
    return res.json({ message })
  } catch (err) {
    return sendError(res, err, 'Failed to read metadata')
  }
}

async function set(req, res) {
  try {
    await metadataService.setEntry(req.body)
    return res.json({ message: 'Success' })
  } catch (err) {
    return sendError(res, err, 'Failed to persist metadata')
  }
}

async function bulkSet(req, res) {
  const shares = req.body && Array.isArray(req.body.shares) ? req.body.shares : []
  try {
    await metadataService.upsertBulkShares(shares)
    return res.json({ message: 'Success' })
  } catch (err) {
    return sendError(res, err, 'Failed to persist bulk metadata')
  }
}

async function bulkSetStream(req, res) {
  let shares = []
  try {
    const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from('')
    shares = parseBulkSetStreamBody(rawBuf, req.headers['content-type'] || '')
  } catch (err) {
    return res.status(400).json({ error: `Invalid bulk_set_stream payload: ${err.message}` })
  }
  try {
    await metadataService.upsertBulkShares(shares)
    return res.json({ message: 'Success' })
  } catch (err) {
    return sendError(res, err, 'Failed to persist bulk_set_stream metadata')
  }
}

async function acquireLock(req, res) {
  const lockKey = String((req.body && req.body.key) || '').trim()
  if (!lockKey) {
    return res.status(400).json({ status: 0, error: 'Missing key' })
  }
  try {
    verifyLockSignature(req.body)
  } catch (err) {
    return res.status(err.status || 401).json({ status: 0, error: err.message })
  }
  try {
    const result = await metadataService.acquireLock(lockKey)
    return res.json(result)
  } catch (err) {
    return sendError(res, err, 'Failed to acquire lock', true)
  }
}

async function releaseLock(req, res) {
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
    const released = await metadataService.releaseLock(lockKey, id)
    if (!released) {
      return res.status(404).json({ status: 0, error: 'Lock not found or lock id mismatch' })
    }
    return res.json({ status: 1 })
  } catch (err) {
    return sendError(res, err, 'Failed to release lock', true)
  }
}

module.exports = {
  healthz,
  get,
  set,
  bulkSet,
  bulkSetStream,
  acquireLock,
  releaseLock,
}

