const { ensureDbReady } = require('../config/db')

async function requireDb(req, res, next) {
  if (!(await ensureDbReady(res))) return
  return next()
}

module.exports = requireDb

