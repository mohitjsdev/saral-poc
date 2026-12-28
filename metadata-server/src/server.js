const { HOST, PORT, REQUIRE_AUTH } = require('./config/env')
const { initDb, closeDb } = require('./config/db')
const { stopRateLimitCleanup } = require('./middleware/rateLimit')
const { createApp } = require('./app')

const app = createApp()

initDb().catch(() => {
  // Server stays up and serves 503 on /healthz & API routes until DB recovers
})

const server = app.listen(PORT, HOST, () => {
  console.log(`Saral PostgreSQL metadata service listening on http://${HOST}:${PORT} (authRequired=${REQUIRE_AUTH})`)
})

function shutdown() {
  stopRateLimitCleanup()
  server.close(() => {
    closeDb().finally(() => process.exit(0))
  })
}

process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)

