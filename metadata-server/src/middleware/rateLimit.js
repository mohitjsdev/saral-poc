const { RATE_LIMIT_RPM, RATE_WINDOW_MS } = require('../config/env')

const rateBuckets = new Map()

const rateCleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of rateBuckets.entries()) {
    if (now - entry.windowStart >= RATE_WINDOW_MS) {
      rateBuckets.delete(ip)
    }
  }
}, RATE_WINDOW_MS)
rateCleanupTimer.unref()

function rateLimitMiddleware(req, res, next) {
  if (req.path === '/healthz') return next()
  const ip = req.ip || req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  let entry = rateBuckets.get(ip)
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    entry = { windowStart: now, count: 0 }
    rateBuckets.set(ip, entry)
  }
  entry.count += 1
  if (entry.count > RATE_LIMIT_RPM) {
    return res.status(429).json({ error: 'Too many requests' })
  }
  return next()
}

function stopRateLimitCleanup() {
  clearInterval(rateCleanupTimer)
}

module.exports = {
  rateLimitMiddleware,
  stopRateLimitCleanup,
}

