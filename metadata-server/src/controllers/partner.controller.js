const crypto = require('crypto')
const { PARTNER_ADMIN_TOKEN } = require('../config/env')
const { markDbUnhealthy } = require('../config/db')
const partnerService = require('../services/partner.service')

function sendPartnerError(res, err, dbPrefix) {
  if (err && err.status) {
    return res.status(err.status).json({ error: err.message })
  }
  const message = markDbUnhealthy(dbPrefix, err)
  return res.status(503).json({ error: message })
}

function requireAdminToken(req, res, next) {
  if (!PARTNER_ADMIN_TOKEN) {
    return res.status(503).json({ error: 'PARTNER_ADMIN_TOKEN is not configured' })
  }
  const authHeader = String(req.headers.authorization || '')
  const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  const expectedBuf = Buffer.from(PARTNER_ADMIN_TOKEN, 'utf8')
  const providedBuf = Buffer.from(provided, 'utf8')
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  return next()
}

async function resolve(req, res) {
  try {
    const clientId = String(req.query.clientId || '').trim()
    const origin = String(req.query.origin || '').trim()
    if (!clientId || !origin) {
      return res.status(400).json({ allowed: false, error: 'clientId and origin query parameters are required' })
    }
    const result = await partnerService.resolvePartner(clientId, origin)
    if (!result.allowed) {
      return res.status(result.status || 403).json({ allowed: false, error: result.error })
    }
    return res.json(result)
  } catch (err) {
    return sendPartnerError(res, err, 'Failed to resolve partner app')
  }
}

async function list(_req, res) {
  try {
    const partners = await partnerService.listPartners()
    return res.json({ partners })
  } catch (err) {
    return sendPartnerError(res, err, 'Failed to list partner apps')
  }
}

async function upsert(req, res) {
  try {
    const partner = await partnerService.upsertPartner(req.body)
    return res.status(200).json({ partner })
  } catch (err) {
    return sendPartnerError(res, err, 'Failed to upsert partner app')
  }
}

async function remove(req, res) {
  try {
    const deleted = await partnerService.deletePartner(req.params.clientId)
    if (!deleted) {
      return res.status(404).json({ error: 'Partner app not found' })
    }
    return res.json({ deleted: true, clientId: req.params.clientId })
  } catch (err) {
    return sendPartnerError(res, err, 'Failed to delete partner app')
  }
}

module.exports = {
  requireAdminToken,
  resolve,
  list,
  upsert,
  remove,
}

