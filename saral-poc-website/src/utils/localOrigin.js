/**
 * Returns true when running the local cluster UI from a non-loopback host
 * (e.g. a LAN IP or tunneled URL) where backend services are reached via the devServer proxy.
 * @returns {boolean}
 */
export function isNonLoopbackLocalOrigin() {
  if (process.env.VUE_APP_LOCAL_CLUSTER !== 'true') return false
  if (typeof window === 'undefined' || !window.location || !window.location.origin) return false
  const { hostname } = window.location
  return hostname !== '127.0.0.1' && hostname !== 'localhost'
}

/**
 * Resolves a local cluster endpoint for the current browser origin while keeping
 * explicit 127.0.0.1/localhost URLs unchanged during loopback runs.
 * @param {string} proxyPath
 * @param {string} fallback
 * @returns {string}
 */
export function resolveLocalOriginUrl(proxyPath, fallback) {
  if (isNonLoopbackLocalOrigin()) {
    return `${window.location.origin}${proxyPath}`
  }
  return fallback
}
