const express = require('express')
const corsMiddleware = require('./middleware/cors')
const { rateLimitMiddleware } = require('./middleware/rateLimit')
const metadataRoutes = require('./routes/metadata.routes')
const partnerRoutes = require('./routes/partner.routes')

function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(corsMiddleware)
  app.use(rateLimitMiddleware)
  app.use('/', metadataRoutes)
  app.use('/', partnerRoutes)
  return app
}

module.exports = { createApp }

