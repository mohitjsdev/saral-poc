import jwtDecode from 'jwt-decode'

export const DEFAULT_IDLE_TIMEOUT_MIN = 15
export const DEFAULT_SESSION_MAX_MIN = 60
export const DEFAULT_SESSION_WARNING_SEC = 60

export function parsePositiveNumber(raw, fallback) {
  const num = Number(raw)
  if (!Number.isFinite(num) || num <= 0) return fallback
  return num
}

export function clampWarningMs(warningMs, idleTimeoutMs, sessionMaxMs) {
  const safeWarning = parsePositiveNumber(warningMs, DEFAULT_SESSION_WARNING_SEC * 1000)
  const shortestWindow = Math.min(idleTimeoutMs, sessionMaxMs)
  if (!Number.isFinite(shortestWindow) || shortestWindow <= 0) return 0
  return Math.min(safeWarning, Math.floor(shortestWindow / 2))
}

export function computeSessionExpiresAt({ idToken, nowMs = Date.now(), maxDurationMs = DEFAULT_SESSION_MAX_MIN * 60 * 1000 } = {}) {
  const safeMaxMs = parsePositiveNumber(maxDurationMs, DEFAULT_SESSION_MAX_MIN * 60 * 1000)
  let expDeadline = Number.POSITIVE_INFINITY
  let maxDeadline = nowMs + safeMaxMs

  if (typeof idToken === 'string' && idToken.split('.').length === 3) {
    try {
      const claims = jwtDecode(idToken)
      if (claims && typeof claims === 'object') {
        if (typeof claims.exp === 'number' && Number.isFinite(claims.exp) && claims.exp > 0) {
          expDeadline = claims.exp * 1000
        }
        if (typeof claims.iat === 'number' && Number.isFinite(claims.iat) && claims.iat > 0) {
          maxDeadline = claims.iat * 1000 + safeMaxMs
        }
      }
    } catch {
      // Non-standard or malformed token falls back to nowMs + safeMaxMs
    }
  }

  return Math.min(expDeadline, maxDeadline)
}

export function evaluateSessionStatus({
  nowMs = Date.now(),
  sessionExpiresAt = 0,
  lastActivityAt = 0,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MIN * 60 * 1000,
  warningMs = DEFAULT_SESSION_WARNING_SEC * 1000,
} = {}) {
  const safeIdleMs = parsePositiveNumber(idleTimeoutMs, DEFAULT_IDLE_TIMEOUT_MIN * 60 * 1000)
  const hasTokenExpiry = typeof sessionExpiresAt === 'number' && Number.isFinite(sessionExpiresAt) && sessionExpiresAt > 0
  const hasActivity = typeof lastActivityAt === 'number' && Number.isFinite(lastActivityAt) && lastActivityAt > 0

  const tokenRemainingMs = hasTokenExpiry ? sessionExpiresAt - nowMs : Number.POSITIVE_INFINITY
  const idleRemainingMs = hasActivity ? lastActivityAt + safeIdleMs - nowMs : Number.POSITIVE_INFINITY

  if (tokenRemainingMs <= 0) {
    return { expired: true, reason: 'expired', warning: false, warningReason: '', remainingMs: 0 }
  }
  if (idleRemainingMs <= 0) {
    return { expired: true, reason: 'idle', warning: false, warningReason: '', remainingMs: 0 }
  }

  const effectiveWarningMs = clampWarningMs(warningMs, safeIdleMs, hasTokenExpiry ? safeIdleMs * 4 : safeIdleMs)
  if (tokenRemainingMs <= effectiveWarningMs && tokenRemainingMs <= idleRemainingMs) {
    return {
      expired: false,
      reason: '',
      warning: true,
      warningReason: 'expired',
      remainingMs: Math.max(0, tokenRemainingMs),
    }
  }
  if (idleRemainingMs <= effectiveWarningMs) {
    return {
      expired: false,
      reason: '',
      warning: true,
      warningReason: 'idle',
      remainingMs: Math.max(0, idleRemainingMs),
    }
  }

  const remainingMs = Math.min(tokenRemainingMs, idleRemainingMs)
  return {
    expired: false,
    reason: '',
    warning: false,
    warningReason: '',
    remainingMs: Number.isFinite(remainingMs) ? remainingMs : 0,
  }
}

export function formatRemainingTime(ms) {
  const totalSeconds = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes > 0) {
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${seconds}s`
}
