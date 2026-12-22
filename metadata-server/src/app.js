const express = require('express')
const corsMiddleware = require('./middleware/cors')
const { rateLimitMiddleware } = require('./middleware/rateLimit')
const metadataRoutes = require('./routes/metadata.routes')

function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(corsMiddleware)
  app.use(rateLimitMiddleware)
  app.use('/', metadataRoutes)
  return app
}

module.exports = { createApp }

