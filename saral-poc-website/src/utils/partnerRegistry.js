import config from '../config'
import { isLoopbackOrigin, isValidPartnerOrigin, normalizeOrigin, sanitizeWhiteLabel } from './embedProtocol'

const RESOLVE_TIMEOUT_MS = 3500

async function fetchWithTimeout(url, options = {}, timeoutMs = RESOLVE_TIMEOUT_MS) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    return await fetch(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    })
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export default async function resolvePartnerApp({ clientId, origin }) {
  const normalizedOrigin = normalizeOrigin(origin)
  if (!normalizedOrigin) {
    return { allowed: false, reason: 'Invalid partner origin URL' }
  }

  const registryUrl = (config.partnerRegistryUrl || '').replace(/\/+$/, '')
  const trimmedClientId = String(clientId || '').trim()
  const isLocalDev = Boolean(config.localCluster) && isLoopbackOrigin(window.location.origin) && isLoopbackOrigin(normalizedOrigin)

  if (registryUrl && trimmedClientId) {
    try {
      const url = new URL(`${registryUrl}/partners/resolve`)
      url.searchParams.set('clientId', trimmedClientId)
      url.searchParams.set('origin', normalizedOrigin)
      const response = await fetchWithTimeout(url.toString(), { method: 'GET', credentials: 'omit' })
      if (response.ok) {
        const data = await response.json()
        if (data && data.allowed) {
          return {
            allowed: true,
            clientId: data.clientId || trimmedClientId,
            appName: data.appName || normalizedOrigin,
            allowedChains: Array.isArray(data.allowedChains) ? data.allowedChains : [],
            allowedLoginProviders: Array.isArray(data.allowedLoginProviders) ? data.allowedLoginProviders : [],
            whiteLabel: sanitizeWhiteLabel(data.whiteLabel),
          }
        }
        return { allowed: false, reason: data?.error || 'Partner origin is not authorized' }
      }
      if (response.status === 403) {
        const body = await response.json().catch(() => ({}))
        return { allowed: false, reason: body?.error || 'Partner origin is not authorized for this clientId' }
      }
      if (response.status === 404 && !isLocalDev) {
        const body = await response.json().catch(() => ({}))
        return { allowed: false, reason: body?.error || 'Partner clientId or origin is not registered' }
      }
    } catch {
      // Fall through to env/local-dev allowlist check only when allowed below
    }
  }

  const envAllowed = isValidPartnerOrigin(normalizedOrigin, config.allowedEmbedOrigins, {
    allowLocalhost: isLocalDev,
  })
  if (envAllowed) {
    return {
      allowed: true,
      clientId: trimmedClientId || 'local-dev',
      appName: new URL(normalizedOrigin).host,
      allowedChains: [],
      allowedLoginProviders: [],
      whiteLabel: {},
    }
  }

  return {
    allowed: false,
    reason: `Origin ${normalizedOrigin} is not authorized to embed Saral Wallet`,
  }
}
