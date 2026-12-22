const express = require('express')
const requireDb = require('../middleware/ensureDb')
const metadataController = require('../controllers/metadata.controller')

const router = express.Router()

// Raw body parser MUST be registered before express.json() for multipart/stream payloads
router.post('/bulk_set_stream', express.raw({ type: '*/*', limit: '4mb' }), requireDb, metadataController.bulkSetStream)

router.use(express.json({ limit: '2mb' }))

router.get('/healthz', metadataController.healthz)
router.post('/get', requireDb, metadataController.get)
router.post('/set', requireDb, metadataController.set)
router.post('/bulk_set', requireDb, metadataController.bulkSet)
router.post('/acquireLock', requireDb, metadataController.acquireLock)
router.post('/releaseLock', requireDb, metadataController.releaseLock)

module.exports = router

