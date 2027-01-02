export const SARAL_EMBED_CHANNEL = 'saral-embed:v1'

export const EIP1193_ERROR_CODES = {
  USER_REJECTED: 4001,
  UNAUTHORIZED: 4100,
  UNSUPPORTED_METHOD: 4200,
  DISCONNECTED: 4900,
  CHAIN_DISCONNECTED: 4901,
  UNRECOGNIZED_CHAIN: 4902,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
}

export const UNSUPPORTED_TSS_METHODS = new Set(['eth_decrypt', 'eth_getEncryptionPublicKey', 'eth_exportPrivateKey'])

export const EMBED_MESSAGE_TYPES = {
  READY: 'READY',
  CONNECT_REQUEST: 'CONNECT_REQUEST',
  CONNECT_RESULT: 'CONNECT_RESULT',
  RPC_REQUEST: 'RPC_REQUEST',
  RPC_RESULT: 'RPC_RESULT',
  ERROR: 'ERROR',
}

export function isEmbeddedFrame() {
  if (typeof window === 'undefined') return false
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

export function normalizeOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return ''
  try {
    const parsed = new URL(rawOrigin.trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return parsed.origin
  } catch {
    return ''
  }
}

export function isLoopbackOrigin(origin) {
  const normalized = normalizeOrigin(origin)
  if (!normalized) return false
  try {
    const parsed = new URL(normalized)
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'
  } catch {
    return false
  }
}

export function isValidPartnerOrigin(origin, allowedOrigins = [], { allowLocalhost = false } = {}) {
  const normalized = normalizeOrigin(origin)
  if (!normalized) return false
  if (Array.isArray(allowedOrigins) && allowedOrigins.some((entry) => normalizeOrigin(entry) === normalized)) {
    return true
  }
  if (allowLocalhost && isLoopbackOrigin(normalized)) {
    return true
  }
  return false
}

export function isValidEmbedMessage(data) {
  if (!data || typeof data !== 'object') return false
  if (data.channel !== SARAL_EMBED_CHANNEL) return false
  if (typeof data.type !== 'string' || !data.type) return false
  if (typeof data.requestId !== 'string' || data.requestId.length < 4 || data.requestId.length > 128) return false
  return true
}

export function buildEmbedEnvelope({ type, requestId, payload, error }) {
  const envelope = {
    channel: SARAL_EMBED_CHANNEL,
    type,
    requestId,
    timestamp: Date.now(),
  }
  if (payload !== undefined) envelope.payload = payload
  if (error !== undefined) envelope.error = error
  return envelope
}

export function postEmbedMessage(targetWindow, targetOrigin, envelope) {
  if (!targetWindow || typeof targetWindow.postMessage !== 'function') return false
  const safeOrigin = normalizeOrigin(targetOrigin)
  if (!safeOrigin) return false
  targetWindow.postMessage(envelope, safeOrigin)
  return true
}

export function createEip1193Error(code, message, data) {
  const error = { code, message: String(message || 'Embed request failed') }
  if (data !== undefined) error.data = data
  return error
}

export function sanitizeWhiteLabel(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const clean = {}
  if (typeof raw.appName === 'string' && raw.appName.trim()) {
    clean.appName = raw.appName.trim().slice(0, 80)
  }
  if (typeof raw.logoUrl === 'string') {
    const logo = raw.logoUrl.trim()
    if (logo.startsWith('https://') || logo.startsWith('http://')) {
      clean.logoLight = logo
      clean.logoDark = logo
    }
  }
  if (raw.theme && typeof raw.theme === 'object') {
    const colors = {}
    if (raw.theme.colors && typeof raw.theme.colors === 'object') {
      const brand = raw.theme.colors.torusBrand1
      if (typeof brand === 'string' && /^#[\dA-Fa-f]{3,8}$/.test(brand.trim())) {
        colors.torusBrand1 = brand.trim()
      }
    }
    clean.theme = {
      isDark: Boolean(raw.theme.isDark),
      ...(Object.keys(colors).length > 0 ? { colors } : {}),
    }
  }
  return clean
}
