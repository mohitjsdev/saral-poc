const path = require('path')

const IS_PROD = process.env.NODE_ENV === 'production'
const HOST = process.env.METADATA_HOST || process.env.HOST || '127.0.0.1'
const PORT = Number(process.env.METADATA_PORT || process.env.PORT || 5051)
const DATABASE_URL = process.env.DATABASE_URL || process.env.METADATA_PG_URL || ''

if (!DATABASE_URL) {
  console.error('FATAL: DATABASE_URL (or METADATA_PG_URL) must be set in metadata-server/.env or environment')
  process.exit(1)
}

const LEGACY_DB_PATH = path.resolve(
  process.env.METADATA_DB_PATH || path.join(__dirname, '../../../.run/metadata-store.json')
)

const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
)

const LOCAL_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/

function isOriginAllowed(origin) {
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  if (!IS_PROD && LOCAL_ORIGIN_RE.test(origin)) return true
  return false
}

module.exports = {
  IS_PROD,
  HOST,
  PORT,
  DATABASE_URL,
  LEGACY_DB_PATH,
  LOCK_TTL_MS: Math.max(1000, Number(process.env.METADATA_LOCK_TTL_MS || 60 * 1000)),
  REQUIRE_AUTH: process.env.METADATA_REQUIRE_AUTH !== 'false',
  SIG_MAX_AGE_SEC: Math.max(10, Number(process.env.METADATA_SIG_MAX_AGE_SEC || 300)),
  RATE_LIMIT_RPM: Math.max(10, Number(process.env.METADATA_RATE_LIMIT_RPM || (IS_PROD ? 120 : 1200))),
  RATE_WINDOW_MS: 60 * 1000,
  NAMESPACE_RE: /^[a-zA-Z0-9_-]{1,32}$/,
  PARTNER_ADMIN_TOKEN: String(process.env.PARTNER_ADMIN_TOKEN || '').trim(),
  PARTNER_APPS_JSON: String(process.env.PARTNER_APPS_JSON || '').trim(),
  ALLOW_LOCAL_PARTNER_ORIGIN: !IS_PROD || process.env.ALLOW_LOCAL_PARTNER_ORIGIN === 'true',
  isOriginAllowed,
}
