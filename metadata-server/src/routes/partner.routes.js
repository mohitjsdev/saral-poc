const express = require('express')
const requireDb = require('../middleware/ensureDb')
const partnerController = require('../controllers/partner.controller')

const router = express.Router()

router.use(express.json({ limit: '128kb' }))

router.get('/partners/resolve', requireDb, partnerController.resolve)

router.get('/admin/partners', partnerController.requireAdminToken, requireDb, partnerController.list)
router.post('/admin/partners', partnerController.requireAdminToken, requireDb, partnerController.upsert)
router.delete('/admin/partners/:clientId', partnerController.requireAdminToken, requireDb, partnerController.remove)

module.exports = router

