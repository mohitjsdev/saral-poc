const { pool } = require('../config/db')
const { ALLOW_LOCAL_PARTNER_ORIGIN, IS_PROD, PARTNER_APPS_JSON } = require('../config/env')
const { createHttpError } = require('../utils/crypto')

const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/
const LOCAL_HOST_RE = /^(127\.0\.0\.1|localhost)$/

function normalizeOrigin(raw, { requireHttps = IS_PROD } = {}) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (trimmed.includes('*')) {
    throw createHttpError(`Wildcard origins are forbidden: ${trimmed}`, 400)
  }
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch (_err) {
    throw createHttpError(`Invalid origin URL: ${trimmed}`, 400)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw createHttpError(`Origin must use http or https: ${trimmed}`, 400)
  }
  if (requireHttps && parsed.protocol !== 'https:' && !(ALLOW_LOCAL_PARTNER_ORIGIN && LOCAL_HOST_RE.test(parsed.hostname))) {
    throw createHttpError(`Production partner origins must use https: ${trimmed}`, 400)
  }
  return parsed.origin
}

function sanitizeWhiteLabel(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const clean = {}
  if (typeof raw.appName === 'string' && raw.appName.trim()) {
    clean.appName = raw.appName.trim().slice(0, 80)
  }
  if (typeof raw.logoUrl === 'string') {
    const logo = raw.logoUrl.trim()
    if (logo.startsWith('https://') || (!IS_PROD && logo.startsWith('http://'))) {
      clean.logoUrl = logo
    }
  }
  if (raw.theme && typeof raw.theme === 'object' && !Array.isArray(raw.theme)) {
    const theme = { isDark: Boolean(raw.theme.isDark) }
    if (raw.theme.colors && typeof raw.theme.colors.torusBrand1 === 'string') {
      const brand = raw.theme.colors.torusBrand1.trim()
      if (/^#[0-9a-fA-F]{3,8}$/.test(brand)) {
        theme.colors = { torusBrand1: brand }
      }
    }
    clean.theme = theme
  }
  return clean
}

function validatePartnerPayload(body = {}) {
  const clientId = String(body.clientId || '').trim()
  if (!CLIENT_ID_RE.test(clientId)) {
    throw createHttpError('clientId must match ^[a-zA-Z0-9_-]{2,64}$', 400)
  }
  const appName = String(body.appName || '').trim().slice(0, 80)
  if (!appName) {
    throw createHttpError('appName is required', 400)
  }
  if (!Array.isArray(body.allowedOrigins) || body.allowedOrigins.length === 0) {
    throw createHttpError('allowedOrigins must be a non-empty array of origins', 400)
  }
  const allowedOrigins = Array.from(new Set(body.allowedOrigins.map((origin) => normalizeOrigin(origin))))
  const allowedChains = Array.isArray(body.allowedChains)
    ? body.allowedChains.map((c) => Number(c)).filter((c) => Number.isInteger(c) && c > 0)
    : []
  const allowedLoginProviders = Array.isArray(body.allowedLoginProviders)
    ? body.allowedLoginProviders.map((p) => String(p).trim()).filter(Boolean)
    : []
  const whiteLabel = sanitizeWhiteLabel(body.whiteLabel)
  const enabled = body.enabled !== false
  return { clientId, appName, allowedOrigins, allowedChains, allowedLoginProviders, whiteLabel, enabled }
}

function parseEnvPartners() {
  if (!PARTNER_APPS_JSON) return []
  try {
    const parsed = JSON.parse(PARTNER_APPS_JSON)
    return Array.isArray(parsed) ? parsed : []
  } catch (_err) {
    return []
  }
}

function isOriginMatch(allowedOrigins, targetOrigin) {
  let normalizedTarget
  try {
    normalizedTarget = normalizeOrigin(targetOrigin, { requireHttps: false })
  } catch (_err) {
    return false
  }
  return allowedOrigins.some((candidate) => {
    try {
      return normalizeOrigin(candidate, { requireHttps: false }) === normalizedTarget
    } catch (_err) {
      return false
    }
  })
}

async function resolvePartner(clientId, origin) {
  const trimmedId = String(clientId || '').trim()
  if (!CLIENT_ID_RE.test(trimmedId)) {
    throw createHttpError('Invalid clientId', 400)
  }
  const normalizedOrigin = normalizeOrigin(origin, { requireHttps: false })
  if (!normalizedOrigin) {
    throw createHttpError('Invalid origin', 400)
  }

  let record = null
  const result = await pool.query(
    `SELECT client_id, app_name, allowed_origins, allowed_chains, allowed_login_providers, white_label, enabled
       FROM partner_apps
      WHERE client_id = $1`,
    [trimmedId]
  )
  if (result.rows[0]) {
    const row = result.rows[0]
    record = {
      clientId: row.client_id,
      appName: row.app_name,
      allowedOrigins: row.allowed_origins || [],
      allowedChains: row.allowed_chains || [],
      allowedLoginProviders: row.allowed_login_providers || [],
      whiteLabel: row.white_label || {},
      enabled: Boolean(row.enabled),
    }
  } else {
    const envMatch = parseEnvPartners().find((entry) => entry && entry.clientId === trimmedId)
    if (envMatch) {
      record = validatePartnerPayload(envMatch)
    }
  }

  if (!record || !record.enabled) {
    return { allowed: false, status: 404, error: 'Partner app not found or disabled' }
  }
  if (!isOriginMatch(record.allowedOrigins, normalizedOrigin)) {
    return { allowed: false, status: 403, error: `Origin ${normalizedOrigin} is not allowed for clientId ${trimmedId}` }
  }
  return {
    allowed: true,
    clientId: record.clientId,
    appName: record.appName,
    allowedChains: record.allowedChains,
    allowedLoginProviders: record.allowedLoginProviders,
    whiteLabel: sanitizeWhiteLabel(record.whiteLabel),
  }
}

async function listPartners() {
  const result = await pool.query(
    `SELECT client_id, app_name, allowed_origins, allowed_chains, allowed_login_providers, white_label, enabled, created_at, updated_at
       FROM partner_apps
      ORDER BY client_id ASC`
  )
  return result.rows.map((row) => ({
    clientId: row.client_id,
    appName: row.app_name,
    allowedOrigins: row.allowed_origins || [],
    allowedChains: row.allowed_chains || [],
    allowedLoginProviders: row.allowed_login_providers || [],
    whiteLabel: row.white_label || {},
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

async function upsertPartner(body) {
  const data = validatePartnerPayload(body)
  await pool.query(
    `INSERT INTO partner_apps (client_id, app_name, allowed_origins, allowed_chains, allowed_login_providers, white_label, enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
     ON CONFLICT (client_id) DO UPDATE SET
       app_name = EXCLUDED.app_name,
       allowed_origins = EXCLUDED.allowed_origins,
       allowed_chains = EXCLUDED.allowed_chains,
       allowed_login_providers = EXCLUDED.allowed_login_providers,
       white_label = EXCLUDED.white_label,
       enabled = EXCLUDED.enabled,
       updated_at = NOW()`,
    [
      data.clientId,
      data.appName,
      data.allowedOrigins,
      data.allowedChains,
      data.allowedLoginProviders,
      JSON.stringify(data.whiteLabel),
      data.enabled,
    ]
  )
  return data
}

async function deletePartner(clientId) {
  const trimmedId = String(clientId || '').trim()
  if (!CLIENT_ID_RE.test(trimmedId)) {
    throw createHttpError('Invalid clientId', 400)
  }
  const result = await pool.query('DELETE FROM partner_apps WHERE client_id = $1', [trimmedId])
  return result.rowCount > 0
}

module.exports = {
  normalizeOrigin,
  sanitizeWhiteLabel,
  validatePartnerPayload,
  isOriginMatch,
  resolvePartner,
  listPartners,
  upsertPartner,
  deletePartner,
}

