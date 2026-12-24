const fs = require('fs')
const path = require('path')
const express = require('express')
const NodePolyfillPlugin = require('node-polyfill-webpack-plugin')
const { IgnorePlugin } = require('webpack')
const serviceWorkerIntegrityPlugin = require('./serviceWorkerIntegrityPlugin')

const version = `v${JSON.parse(fs.readFileSync(path.resolve('./package.json'))).version}`
process.env.VUE_APP_TORUS_BUILD_VERSION = version

const devHost = process.env.VUE_APP_DEV_HOST || '0.0.0.0'
const devPort = Number(process.env.VUE_APP_DEV_PORT) || 3001
const localTxDbPath = path.resolve(process.env.LOCAL_TX_DB_PATH || path.join(__dirname, '../.run/local-transactions.json'))
const localContactsDbPath = path.resolve(process.env.LOCAL_CONTACTS_DB_PATH || path.join(__dirname, '../.run/local-contacts.json'))

function loadLocalJsonArray(dbPath, label) {
  if (!fs.existsSync(dbPath)) return []
  const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8') || '[]')
  if (!Array.isArray(parsed)) {
    throw new TypeError(`Invalid local ${label} database format at ${dbPath}`)
  }
  return parsed
}

function saveLocalJsonArray(dbPath, items) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const tmpPath = `${dbPath}.tmp.${process.pid}`
  fs.writeFileSync(tmpPath, JSON.stringify(items, null, 2), 'utf8')
  fs.renameSync(tmpPath, dbPath)
}

module.exports = {
  devServer: {
    server: process.env.VUE_APP_USE_HTTPS === 'true' ? 'https' : 'http',
    host: devHost,
    port: devPort, // CHANGE YOUR PORT HERE!
    allowedHosts: 'all',
    hot: true,
    client: {
      webSocketURL: 'auto://0.0.0.0:0/ws',
    },
    proxy: {
      '/local-rpc': {
        target: 'http://127.0.0.1:8545',
        changeOrigin: true,
        pathRewrite: { '^/local-rpc': '' },
      },
      '/local-meta': {
        target: 'http://127.0.0.1:5051',
        changeOrigin: true,
        pathRewrite: { '^/local-meta': '' },
      },
      '/local-nodes/1': {
        target: 'http://127.0.0.1:18081',
        changeOrigin: true,
        pathRewrite: { '^/local-nodes/1': '' },
      },
      '/local-nodes/2': {
        target: 'http://127.0.0.1:18082',
        changeOrigin: true,
        pathRewrite: { '^/local-nodes/2': '' },
      },
      '/local-nodes/3': {
        target: 'http://127.0.0.1:18083',
        changeOrigin: true,
        pathRewrite: { '^/local-nodes/3': '' },
      },
      '/local-nodes/4': {
        target: 'http://127.0.0.1:18084',
        changeOrigin: true,
        pathRewrite: { '^/local-nodes/4': '' },
      },
      '/local-nodes/5': {
        target: 'http://127.0.0.1:18085',
        changeOrigin: true,
        pathRewrite: { '^/local-nodes/5': '' },
      },
      '/local-tss/1': {
        target: 'http://127.0.0.1:19011',
        changeOrigin: true,
        ws: true,
        pathRewrite: { '^/local-tss/1': '' },
      },
      '/local-tss/2': {
        target: 'http://127.0.0.1:19012',
        changeOrigin: true,
        ws: true,
        pathRewrite: { '^/local-tss/2': '' },
      },
      '/local-tss/3': {
        target: 'http://127.0.0.1:19013',
        changeOrigin: true,
        ws: true,
        pathRewrite: { '^/local-tss/3': '' },
      },
      '/local-tss/4': {
        target: 'http://127.0.0.1:19014',
        changeOrigin: true,
        ws: true,
        pathRewrite: { '^/local-tss/4': '' },
      },
      '/local-tss/5': {
        target: 'http://127.0.0.1:19015',
        changeOrigin: true,
        ws: true,
        pathRewrite: { '^/local-tss/5': '' },
      },
      '/local-nodes/foundation/1': { target: 'http://127.0.0.1:18081', changeOrigin: true, pathRewrite: { '^/local-nodes/foundation/1': '' } },
      '/local-nodes/foundation/2': { target: 'http://127.0.0.1:18082', changeOrigin: true, pathRewrite: { '^/local-nodes/foundation/2': '' } },
      '/local-nodes/foundation/3': { target: 'http://127.0.0.1:18083', changeOrigin: true, pathRewrite: { '^/local-nodes/foundation/3': '' } },
      '/local-nodes/foundation/4': { target: 'http://127.0.0.1:18084', changeOrigin: true, pathRewrite: { '^/local-nodes/foundation/4': '' } },
      '/local-nodes/foundation/5': { target: 'http://127.0.0.1:18085', changeOrigin: true, pathRewrite: { '^/local-nodes/foundation/5': '' } },
      '/local-nodes/public/1': { target: 'http://127.0.0.1:18181', changeOrigin: true, pathRewrite: { '^/local-nodes/public/1': '' } },
      '/local-nodes/public/2': { target: 'http://127.0.0.1:18182', changeOrigin: true, pathRewrite: { '^/local-nodes/public/2': '' } },
      '/local-nodes/public/3': { target: 'http://127.0.0.1:18183', changeOrigin: true, pathRewrite: { '^/local-nodes/public/3': '' } },
      '/local-nodes/public/4': { target: 'http://127.0.0.1:18184', changeOrigin: true, pathRewrite: { '^/local-nodes/public/4': '' } },
      '/local-nodes/public/5': { target: 'http://127.0.0.1:18185', changeOrigin: true, pathRewrite: { '^/local-nodes/public/5': '' } },
      '/local-nodes/private/1': { target: 'http://127.0.0.1:18281', changeOrigin: true, pathRewrite: { '^/local-nodes/private/1': '' } },
      '/local-nodes/private/2': { target: 'http://127.0.0.1:18282', changeOrigin: true, pathRewrite: { '^/local-nodes/private/2': '' } },
      '/local-nodes/private/3': { target: 'http://127.0.0.1:18283', changeOrigin: true, pathRewrite: { '^/local-nodes/private/3': '' } },
      '/local-nodes/private/4': { target: 'http://127.0.0.1:18284', changeOrigin: true, pathRewrite: { '^/local-nodes/private/4': '' } },
      '/local-nodes/private/5': { target: 'http://127.0.0.1:18285', changeOrigin: true, pathRewrite: { '^/local-nodes/private/5': '' } },
      '/local-tss/foundation/1': { target: 'http://127.0.0.1:19011', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/foundation/1': '' } },
      '/local-tss/foundation/2': { target: 'http://127.0.0.1:19012', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/foundation/2': '' } },
      '/local-tss/foundation/3': { target: 'http://127.0.0.1:19013', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/foundation/3': '' } },
      '/local-tss/foundation/4': { target: 'http://127.0.0.1:19014', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/foundation/4': '' } },
      '/local-tss/foundation/5': { target: 'http://127.0.0.1:19015', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/foundation/5': '' } },
      '/local-tss/public/1': { target: 'http://127.0.0.1:19111', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/public/1': '' } },
      '/local-tss/public/2': { target: 'http://127.0.0.1:19112', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/public/2': '' } },
      '/local-tss/public/3': { target: 'http://127.0.0.1:19113', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/public/3': '' } },
      '/local-tss/public/4': { target: 'http://127.0.0.1:19114', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/public/4': '' } },
      '/local-tss/public/5': { target: 'http://127.0.0.1:19115', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/public/5': '' } },
      '/local-tss/private/1': { target: 'http://127.0.0.1:19211', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/private/1': '' } },
      '/local-tss/private/2': { target: 'http://127.0.0.1:19212', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/private/2': '' } },
      '/local-tss/private/3': { target: 'http://127.0.0.1:19213', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/private/3': '' } },
      '/local-tss/private/4': { target: 'http://127.0.0.1:19214', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/private/4': '' } },
      '/local-tss/private/5': { target: 'http://127.0.0.1:19215', changeOrigin: true, ws: true, pathRewrite: { '^/local-tss/private/5': '' } },
    },
    setupMiddlewares(middlewares, devServer) {
      if (!devServer || !devServer.app) {
        throw new Error('webpack-dev-server app is not defined')
      }
      const { app } = devServer
      app.use('/local-api', express.json({ limit: '1mb' }))
      app.get('/local-allow', (_, res) => {
        res.json({ allow: true })
      })
      app.get('/images/logos/:logoFile', (req, res) => {
        const requested = path.basename(req.params.logoFile || 'eth.svg')
        const candidate = path.resolve(__dirname, 'public/images/logos', requested)
        if (fs.existsSync(candidate)) {
          return res.sendFile(candidate)
        }
        return res.sendFile(path.resolve(__dirname, 'public/images/logos/eth.svg'))
      })
      app.get('/local-api/currency', (req, res) => {
        const cur = (req.query.tsyms || 'USD').toUpperCase()
        res.json({ [cur]: 1 })
      })
      app.get('/local-api/user', (_, res) => {
        res.json({ data: null })
      })
      app.get('/local-api/opensea', (_, res) => {
        res.json({ data: { assets: [] } })
      })
      app.get('/local-api/transaction', (_, res) => {
        try {
          return res.json({ data: loadLocalJsonArray(localTxDbPath, 'transactions') })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.post('/local-api/transaction', (req, res) => {
        try {
          const txs = loadLocalJsonArray(localTxDbPath, 'transactions')
          const payload = { id: txs.length + 1, ...(req.body || {}) }
          const idx = txs.findIndex((x) => x.transaction_hash && x.transaction_hash === payload.transaction_hash)
          if (idx === -1) txs.push(payload)
          else txs[idx] = { ...txs[idx], ...payload }
          saveLocalJsonArray(localTxDbPath, txs)
          return res.json({ data: payload, success: true })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.patch('/local-api/transaction', (req, res) => {
        try {
          const txs = loadLocalJsonArray(localTxDbPath, 'transactions')
          const body = req.body || {}
          const idx = txs.findIndex((x) => (body.id && x.id === body.id) || (body.transaction_hash && x.transaction_hash === body.transaction_hash))
          if (idx !== -1) {
            txs[idx] = { ...txs[idx], ...body }
            saveLocalJsonArray(localTxDbPath, txs)
          }
          return res.json({ data: idx !== -1 ? txs[idx] : {}, success: true })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.get('/local-api/contact', (_, res) => {
        try {
          return res.json({ data: loadLocalJsonArray(localContactsDbPath, 'contacts') })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.post('/local-api/contact', (req, res) => {
        try {
          const body = req.body || {}
          const name = String(body.name || '').trim()
          const contact = String(body.contact || '').trim()
          const verifier = String(body.verifier || '').trim()
          if (!name || !contact || !verifier) {
            return res.status(400).json({ error: 'name, contact, and verifier are required' })
          }
          const contacts = loadLocalJsonArray(localContactsDbPath, 'contacts')
          const contactLower = contact.toLowerCase()
          const verifierLower = verifier.toLowerCase()
          const existing = contacts.find(
            (x) => String(x.contact || '').toLowerCase() === contactLower && String(x.verifier || '').toLowerCase() === verifierLower
          )
          if (existing) {
            return res.json({ data: existing, success: true })
          }
          const maxId = contacts.reduce((max, item) => (Number.isFinite(Number(item.id)) ? Math.max(max, Number(item.id)) : max), 0)
          const entry = { id: maxId + 1, name, contact, verifier }
          contacts.push(entry)
          saveLocalJsonArray(localContactsDbPath, contacts)
          return res.json({ data: entry, success: true })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.delete('/local-api/contact/:id', (req, res) => {
        try {
          const contacts = loadLocalJsonArray(localContactsDbPath, 'contacts')
          const targetId = String(req.params.id || '')
          const removed = contacts.find((x) => String(x.id) === targetId)
          if (!removed) {
            return res.status(404).json({ error: 'Contact not found' })
          }
          const remaining = contacts.filter((x) => String(x.id) !== targetId)
          saveLocalJsonArray(localContactsDbPath, remaining)
          return res.json({ data: { id: removed.id }, success: true })
        } catch (error) {
          return res.status(500).json({ error: error.message })
        }
      })
      app.get(['/local-api/etherscan', '/local-api/billboard', '/local-api/tokenbalances'], (_, res) => {
        res.json({ data: [] })
      })
      app.all('/local-api/*', (_, res) => {
        res.json({ data: {}, success: true })
      })
      return middlewares
    },
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'max-age=3600',
    },
    historyApiFallback: {
      rewrites: [
        { from: /redirect/, to: '/redirect.html' },
        { from: /./, to: '/index.html' },
      ],
    },
    // quiet: true
  },
  css: {
    extract: false,
    loaderOptions: {
      css: {
        esModule: false,
      },
    },
  },
  // Adds support for Edge browser, IE 11 and Safari 9
  transpileDependencies: ['vuetify', 'obs-store'],

  configureWebpack: (config) => {
    config.plugins = config.plugins || []
    config.plugins.push(new NodePolyfillPlugin({ excludeAliases: ['console'] }))
    config.resolve = config.resolve || {}
    config.resolve.fallback = {
      ...(config.resolve.fallback || {}),
      fs: false,
      net: false,
      tls: false,
    }
    if (process.env.NODE_ENV === 'production' && config.optimization && Array.isArray(config.optimization.minimizer)) {
      const firstMinimizer = config.optimization.minimizer[0]
      if (firstMinimizer && firstMinimizer.options) {
        const targetOpts =
          (firstMinimizer.options.minimizer && firstMinimizer.options.minimizer.options) || firstMinimizer.options.terserOptions || {}
        targetOpts.keep_fnames = true
        targetOpts.mangle = typeof targetOpts.mangle === 'object' ? { ...targetOpts.mangle, keep_fnames: true } : { keep_fnames: true }
        const stripConsoleFuncs = ['console.log', 'console.info', 'console.debug', 'console.trace']
        targetOpts.compress =
          typeof targetOpts.compress === 'object'
            ? { ...targetOpts.compress, keep_fnames: true, pure_funcs: stripConsoleFuncs }
            : { keep_fnames: true, pure_funcs: stripConsoleFuncs }
        if (firstMinimizer.options.minimizer) {
          firstMinimizer.options.minimizer.options = targetOpts
        } else {
          firstMinimizer.options.terserOptions = targetOpts
        }
      }
    }
  },
  chainWebpack: (config) => {
    config.resolve.alias.set('bn.js', path.resolve(__dirname, 'node_modules/bn.js'))
    config.resolve.alias.set('lodash', path.resolve(__dirname, 'node_modules/lodash'))
    config.resolve.alias.set('@tkey/common-types', path.resolve(__dirname, '../tkey/packages/common-types'))
    config.resolve.alias.set('@tkey/core', path.resolve(__dirname, '../tkey/packages/core'))
    config.resolve.alias.set('@tkey/storage-layer-torus', path.resolve(__dirname, '../tkey/packages/storage-layer-torus'))
    config.resolve.alias.set('@tkey/web-storage', path.resolve(__dirname, '../tkey/packages/web-storage'))
    config.resolve.alias.set('#', path.resolve(__dirname, 'src/'))
    config.resolve.extensions.add('.vue')

    config.plugin('ignore').use(IgnorePlugin, [{ resourceRegExp: /^\.\/wordlists\/(?!english)/, contextRegExp: /bip39\/src$/ }])

    if (process.env.NODE_ENV === 'production') {
      config.plugin('service-worker-integrity').use(serviceWorkerIntegrityPlugin, ['app.html', 'SERVICE_WORKER_SHA_INTEGRITY', 'service-worker.js'])
    }
  },

  publicPath: process.env.VUE_APP_TORUS_BUILD_ENV === 'production' || process.env.VUE_APP_TORUS_BUILD_ENV === 'binance' ? `/${version}/` : '/',
  integrity: process.env.NODE_ENV === 'production',
  crossorigin: 'anonymous',
  productionSourceMap: true,
  pwa: {
    name: 'Saral',
    themeColor: '#0364ff',
    msTileColor: '#000000',
    appleMobileWebAppCapable: 'yes',
    appleMobileWebAppStatusBarStyle: 'black-translucent',
    workboxPluginMode: 'InjectManifest',
    orientation: 'potrait',
    workboxOptions: {
      swSrc: './public/sw.js',
      swDest: 'service-worker.js',
      maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      exclude: [/^.*images\/logos\/.*$/],
    },
    iconPaths: {
      favicon32: 'img/icons/favicon-32x32.png',
      favicon16: 'img/icons/favicon-16x16.png',
      appleTouchIcon: 'img/icons/apple-touch-icon-180x180.png',
      maskIcon: 'img/icons/safari-pinned-tab.svg',
      msTileImage: 'img/icons/msapplication-icon-144x144.png',
    },
    mainfestPath: getValueForCurrentEnvironment('manifest.json'),
    manifestOptions: {
      name: 'Saral',
      short_name: 'Saral',
      start_url: getValueForCurrentEnvironment('index.html'),
      display: 'standalone',
      theme_color: '#0364ff',
      icons: [
        getAndroidIcon('72x72'),
        getAndroidIcon('96x96'),
        getAndroidIcon('128x128'),
        getAndroidIcon('144x144'),
        getAndroidIcon('152x152'),
        getAndroidIcon('192x192'),
        getAndroidIcon('384x384'),
        getAndroidIcon('512x512'),
      ],
    },
  },
  parallel: !process.env.CIRCLECI,
  pluginOptions: {
    webpackBundleAnalyzer: {
      openAnalyzer: false,
      analyzerMode: 'disabled',
    },
  },
}

function getAndroidIcon(size) {
  return {
    src: getValueForCurrentEnvironment(`img/icons/android-chrome-${size}.png`),
    sizes: size,
    type: 'image/png',
  }
}

function getValueForCurrentEnvironment(value) {
  return process.env.VUE_APP_TORUS_BUILD_ENV === 'production' || process.env.VUE_APP_TORUS_BUILD_ENV === 'binance'
    ? `/${version}/${value}`
    : `/${value}`
}
