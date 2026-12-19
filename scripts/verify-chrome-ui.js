#!/usr/bin/env node
'use strict'

const fs = require('fs')
const path = require('path')
const http = require('http')
const puppeteer = require(path.resolve(__dirname, '../saral-website/node_modules/puppeteer'))

const BASE_URL = 'http://127.0.0.1:3001'
const GANACHE_URL = 'http://127.0.0.1:8545'
const CHROME_PATH = process.env.CHROME_BIN || '/usr/bin/google-chrome'
const RUN_DIR = path.resolve(__dirname, '../.run')
const TSS_PROFILE_DIR = path.join(RUN_DIR, 'chrome-tss-profile')

function isLocalUrl(url) {
  if (!url) return true
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:') || url.startsWith('chrome-extension:')) {
    return true
  }
  try {
    const parsed = new URL(url)
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'
  } catch (e) {
    return false
  }
}

function ganacheRpc(method, params = []) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params })
    const u = new URL(GANACHE_URL)
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 10000,
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data)
            if (parsed.error) return reject(new Error(parsed.error.message || JSON.stringify(parsed.error)))
            return resolve(parsed.result)
          } catch (err) {
            return reject(err)
          }
        })
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

async function waitForReceipt(txHash) {
  for (let i = 0; i < 30; i += 1) {
    const receipt = await ganacheRpc('eth_getTransactionReceipt', [txHash])
    if (receipt && receipt.blockNumber) return receipt
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Timed out waiting for receipt of ${txHash}`)
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, { timeout: 10000 }, (res) => {
        let data = ''
        res.on('data', (c) => {
          data += c
        })
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(data) })
          } catch (err) {
            reject(err)
          }
        })
      })
      .on('error', reject)
  })
}

function attachNetworkAndConsoleObservers(page, debugLogs) {
  const externalRequests = []
  const consoleErrors = []
  const pageErrors = []
  const failedRequests = []

  page.on('request', (req) => {
    const url = req.url()
    if (!isLocalUrl(url)) {
      externalRequests.push({ method: req.method(), url, type: req.resourceType() })
    }
  })
  page.on('console', (msg) => {
    const argTexts = (msg.args() || [])
      .map((a) => (a && a._remoteObject && (a._remoteObject.description || a._remoteObject.value)) || '')
      .filter(Boolean)
    const rendered = argTexts.length > 0 && msg.text().includes('JSHandle@') ? `${msg.text()} :: ${argTexts.join(' | ')}` : msg.text()
    if (debugLogs) debugLogs.push(`[console:${msg.type()}] ${rendered}`)
    if (msg.type() === 'error') {
      consoleErrors.push(rendered)
    }
  })
  page.on('pageerror', (err) => {
    const m = err.message || String(err)
    if (debugLogs) debugLogs.push(`[pageerror] ${m}`)
    pageErrors.push(m)
  })
  page.on('requestfailed', (req) => {
    const url = req.url()
    const failure = req.failure() ? req.failure().errorText : 'unknown'
    if (debugLogs) debugLogs.push(`[netfail:${failure}] ${url}`)
    if (failure !== 'net::ERR_ABORTED') {
      failedRequests.push({ url, failure })
    }
  })

  return { externalRequests, consoleErrors, pageErrors, failedRequests }
}

async function performLoginOnOpenPage(page, mode, verifierId, debugLogs) {
  await page.waitForSelector('.gmt-login-google', { timeout: 30000 })

  let dialogPromptSeen = null
  const dialogHandler = async (dialog) => {
    dialogPromptSeen = dialog.message()
    debugLogs.push(`[dialog:${dialog.type()}] ${dialogPromptSeen}`)
    await dialog.accept(verifierId)
  }
  page.on('dialog', dialogHandler)

  try {
    const clicked = await page.evaluate((targetMode) => {
      if (targetMode === 'google') {
        const btn = document.querySelector('.gmt-login-google')
        if (!btn) return { ok: false, reason: 'missing .gmt-login-google' }
        btn.click()
        return { ok: true, label: btn.innerText.trim() || 'gmt-login-google' }
      }
      if (targetMode === 'local-dev') {
        const candidates = Array.from(document.querySelectorAll('button, a, .v-btn'))
        const btn = candidates.find((el) => /Local Dev Login/i.test(el.innerText || ''))
        if (!btn) {
          return {
            ok: false,
            reason: 'missing Local Dev Login button',
            buttons: candidates.map((el) => (el.innerText || '').trim()).filter(Boolean),
          }
        }
        btn.click()
        return { ok: true, label: btn.innerText.trim() }
      }
      return { ok: false, reason: 'unknown mode' }
    }, mode)

    if (!clicked.ok) {
      throw new Error(`Login click failed (${mode}): ${JSON.stringify(clicked)}`)
    }

    await page.waitForFunction(
      () => {
        const s = document.querySelector('.v-snack__content')
        const st = s ? s.innerText.replace(/\bClose\b/g, '').trim() : ''
        return (location.pathname !== '/' && location.pathname !== '/logout') || st.length > 0
      },
      { timeout: 30000 }
    )
    await page.waitForTimeout(500)

    const stateAfterLogin = await page.evaluate(() => {
      const s = document.querySelector('.v-snack__content')
      const st = s ? s.innerText.replace(/\bClose\b/g, '').trim() : ''
      return { pathname: location.pathname, href: location.href, snackText: st }
    })

    if (stateAfterLogin.pathname === '/' || stateAfterLogin.pathname === '/logout' || stateAfterLogin.snackText.length > 0) {
      throw new Error(`Login failed on ${stateAfterLogin.pathname}: ${JSON.stringify(stateAfterLogin)}`)
    }

    if (page.url().includes('/tkey')) {
      throw new Error(`Unexpected /tkey route after login: ${page.url()}`)
    }

    await page.waitForFunction(
      () => /\/wallet/.test(location.pathname) && /0x[0-9a-fA-F]{40}/.test(document.body.innerHTML || ''),
      { timeout: 25000 }
    )

    const walletAddress = await page.evaluate(() => {
      const matches = (document.body.innerHTML || '').match(/0x[0-9a-fA-F]{40}/g) || []
      return matches.find((a) => !/^0x0+$/.test(a)) || ''
    })
    if (!/^0x[0-9a-fA-F]{40}$/.test(walletAddress)) {
      throw new Error(`Could not detect Torus wallet 0x address on ${page.url()}`)
    }

    return { clickedLabel: clicked.label, dialogPromptSeen, walletAddress }
  } finally {
    page.off('dialog', dialogHandler)
  }
}

async function runSingleIncognitoLogin(browser, mode, verifierId, clearBrowserStorageFirst = false) {
  const context = await browser.createIncognitoBrowserContext()
  const debugLogs = []
  const page = await context.newPage()
  const obs = attachNetworkAndConsoleObservers(page, debugLogs)
  await page.setViewport({ width: 1280, height: 800 })

  try {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    if (clearBrowserStorageFirst) {
      await page.evaluate(async () => {
        localStorage.clear()
        sessionStorage.clear()
        if (indexedDB && typeof indexedDB.databases === 'function') {
          const dbs = await indexedDB.databases()
          for (const db of dbs) {
            if (db.name) indexedDB.deleteDatabase(db.name)
          }
        }
      })
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 25000 })
    }
    const loginRes = await performLoginOnOpenPage(page, mode, verifierId, debugLogs)
    if (obs.externalRequests.length > 0 || obs.consoleErrors.length > 0 || obs.pageErrors.length > 0 || obs.failedRequests.length > 0) {
      throw new Error(`Login ${mode} (${verifierId}) had errors/external calls: ${JSON.stringify(obs)}`)
    }
    return loginRes
  } finally {
    await context.close().catch(() => {})
  }
}

async function executeEthTransferInUi(page, walletAddress, recipient, amountStr) {
  await page.waitForSelector('#transfer-link', { timeout: 15000 })
  await page.click('#transfer-link')
  await page.waitForFunction(() => location.pathname === '/wallet/transfer', { timeout: 15000 })

  await page.waitForFunction(
    () => {
      const el = document.querySelector('#account-balance')
      return el && parseFloat((el.innerText || '0').trim()) >= 0.5
    },
    { timeout: 30000 }
  )
  const balanceBeforeSend = await page.$eval('#account-balance', (el) => el.innerText.trim())

  await page.waitForSelector('#recipient-address', { timeout: 10000 })
  await page.click('#recipient-address')
  await page.type('#recipient-address', recipient, { delay: 10 })
  await page.keyboard.press('Tab')
  await page.waitForTimeout(300)

  const verifierText = await page
    .$eval('#recipient-verifier', (el) => (el.closest('.v-select') ? el.closest('.v-select').innerText : el.innerText || ''))
    .catch(() => '')
  if (!/ETH/i.test(verifierText)) {
    const selBox = await page.$('.recipient-verifier-container .v-input__slot')
    if (selBox) {
      await selBox.click()
      await page.waitForTimeout(250)
      await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('.v-menu__content .v-list-item'))
        const ethItem = items.find((el) => /ETH/i.test(el.innerText || ''))
        if (ethItem) ethItem.click()
      })
    }
  }

  await page.waitForSelector('#you-send', { timeout: 10000 })
  await page.click('#you-send', { clickCount: 3 })
  await page.type('#you-send', amountStr, { delay: 10 })
  await page.keyboard.press('Tab')
  await page.waitForTimeout(400)

  await page.waitForFunction(
    () => {
      const btn = document.querySelector('#wallet-transfer-submit')
      return btn && !btn.disabled && !btn.classList.contains('v-btn--disabled')
    },
    { timeout: 15000 }
  )
  await page.click('#wallet-transfer-submit')

  await page.waitForSelector('#confirm-transfer-btn', { timeout: 15000 })
  await page.click('#confirm-transfer-btn')

  await page.waitForFunction(
    () => {
      const modal = document.querySelector('.message-modal')
      if (!modal) return false
      const img = modal.querySelector('img[alt="success"], img[src*="status-success"]')
      return Boolean(img) || /Continue/i.test(modal.innerText || '')
    },
    { timeout: 45000 }
  )

  const continued = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.message-modal button')).find((b) => /Continue/i.test(b.innerText || ''))
    if (btn) {
      btn.click()
      return true
    }
    return false
  })
  if (!continued) {
    await page.click('#activity-link')
  }
  await page.waitForFunction(() => location.pathname === '/wallet/history', { timeout: 15000 })
  await page.waitForFunction(
    (expected) => {
      const tbl = document.querySelector('.activity-table')
      return tbl && tbl.innerText.includes(expected)
    },
    { timeout: 25000 },
    amountStr
  )

  const localTxResp = await httpGetJson(`${BASE_URL}/local-api/transaction?network=localhost&publicAddress=${walletAddress}`)
  if (localTxResp.status !== 200 || !Array.isArray(localTxResp.json.data) || localTxResp.json.data.length === 0) {
    throw new Error(`Expected persisted tx in /local-api/transaction for ${walletAddress}, got: ${JSON.stringify(localTxResp)}`)
  }
  return { balanceBeforeSend, historyCount: localTxResp.json.data.length }
}

async function runFullUiJourney(browser, verifierId) {
  const context = await browser.createIncognitoBrowserContext()
  const debugLogs = []
  const page = await context.newPage()
  const obs = attachNetworkAndConsoleObservers(page, debugLogs)
  await page.setViewport({ width: 1280, height: 800 })

  try {
    // 1. Login via Local Dev Login
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    const login1 = await performLoginOnOpenPage(page, 'local-dev', verifierId, debugLogs)
    const walletAddress = login1.walletAddress

    // Assert no unexpected top-level navbar TSS link was added (TSS lives cleanly in Settings)
    const hasTssTab = await page.evaluate(() => Boolean(document.querySelector('#tss-link')))
    if (hasTssTab) {
      throw new Error('Unexpected #tss-link tab present in Navbar')
    }

    // 2. Fund address with 2.0 ETH via Ganache RPC & send 0.05 ETH
    const accounts = await ganacheRpc('eth_accounts', [])
    const funder = accounts[0]
    const recipient = accounts[1]
    const recipientBeforeWei = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
    const fundTxHash = await ganacheRpc('eth_sendTransaction', [
      {
        from: funder,
        to: walletAddress,
        value: '0x1bc16d674ec80000', // 2.0 ETH
        gas: '0x5208',
      },
    ])
    await waitForReceipt(fundTxHash)

    const { balanceBeforeSend, historyCount } = await executeEthTransferInUi(page, walletAddress, recipient, '0.05')

    const recipientAfterWei = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
    const expectedDeltaWei = BigInt('50000000000000000') // 0.05 ETH
    if (recipientAfterWei - recipientBeforeWei !== expectedDeltaWei) {
      throw new Error(`Ganache Torus transfer delta mismatch: got ${recipientAfterWei - recipientBeforeWei}, expected ${expectedDeltaWei}`)
    }

    // 4. Logout & clear browser storage -> Re-login cleanly -> verify identical address & persisted history
    await page.waitForSelector('#menu-dropdown-btn', { timeout: 10000 })
    await page.click('#menu-dropdown-btn')
    await page.waitForSelector('.account-menu button', { timeout: 10000 })
    const loggedOut = await page.evaluate(() => {
      const btn =
        Array.from(document.querySelectorAll('.account-menu button')).find((b) => /log\s*out/i.test(b.innerText || '') && b.offsetParent !== null) ||
        Array.from(document.querySelectorAll('.account-menu button')).find((b) => /log\s*out/i.test(b.innerText || ''))
      if (!btn) return false
      btn.click()
      return true
    })
    if (!loggedOut) {
      throw new Error('Could not find Log out button in .account-menu')
    }
    await page.waitForFunction(
      () => (location.pathname === '/' && Boolean(document.querySelector('.gmt-login-google'))) || (location.pathname === '/logout' && Boolean(document.querySelector('.logout-btn'))),
      { timeout: 20000 }
    )
    if (page.url().includes('/logout')) {
      await page.click('.logout-btn')
      await page.waitForFunction(() => location.pathname === '/' && Boolean(document.querySelector('.gmt-login-google')), { timeout: 20000 })
    }

    // Explicitly wipe browser storage before second login to verify server/node DKG determinism
    await page.evaluate(async () => {
      localStorage.clear()
      sessionStorage.clear()
      if (indexedDB && typeof indexedDB.databases === 'function') {
        const dbs = await indexedDB.databases()
        for (const db of dbs) {
          if (db.name) indexedDB.deleteDatabase(db.name)
        }
      }
    })

    const login2 = await performLoginOnOpenPage(page, 'local-dev', verifierId, debugLogs)
    if (login2.walletAddress.toLowerCase() !== walletAddress.toLowerCase()) {
      throw new Error(`Wallet address changed after logout + browser storage clear: ${login2.walletAddress} !== ${walletAddress}`)
    }

    await page.waitForSelector('#activity-link', { timeout: 10000 })
    await page.click('#activity-link')
    await page.waitForFunction(() => location.pathname === '/wallet/history', { timeout: 15000 })
    await page.waitForFunction(
      () => {
        const tbl = document.querySelector('.activity-table')
        return tbl && /0\.05/.test(tbl.innerText || '')
      },
      { timeout: 20000 }
    )

    if (obs.externalRequests.length > 0) {
      throw new Error(`Detected external network requests during UI E2E: ${JSON.stringify(obs.externalRequests)}`)
    }
    if (obs.consoleErrors.length > 0 || obs.pageErrors.length > 0) {
      throw new Error(`Console/page errors during UI E2E: console=${JSON.stringify(obs.consoleErrors)} page=${JSON.stringify(obs.pageErrors)}`)
    }
    if (obs.failedRequests.length > 0) {
      throw new Error(`Failed local HTTP requests during UI E2E: ${JSON.stringify(obs.failedRequests)}`)
    }

    const result = {
      verifierId,
      walletAddress,
      balanceBeforeSend,
      transferRecipient: recipient,
      transferAmountEth: '0.05',
      historyCount,
      clearedBrowserStorageSameAddress: true,
      logoutReloginHistoryPersisted: true,
      externalRequestsCount: obs.externalRequests.length,
      consoleErrorsCount: obs.consoleErrors.length,
      pageErrorsCount: obs.pageErrors.length,
      failedRequestsCount: obs.failedRequests.length,
    }
    fs.mkdirSync(RUN_DIR, { recursive: true })
    fs.writeFileSync(path.join(RUN_DIR, 'chrome-e2e-state.json'), JSON.stringify(result, null, 2))
    return result
  } finally {
    await context.close().catch(() => {})
  }
}

async function runTssUiJourney(tssVerifierId) {
  if (fs.existsSync(TSS_PROFILE_DIR)) {
    fs.rmSync(TSS_PROFILE_DIR, { recursive: true, force: true })
  }
  fs.mkdirSync(TSS_PROFILE_DIR, { recursive: true })
  const tssBrowser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    userDataDir: TSS_PROFILE_DIR,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  })
  const debugLogs = []
  try {
    const pages = await tssBrowser.pages()
    const page = pages[0] || (await tssBrowser.newPage())
    const obs = attachNetworkAndConsoleObservers(page, debugLogs)
    await page.setViewport({ width: 1280, height: 800 })

    // UI-1: Login and create TSS wallet via Settings
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 25000 })
    const loginRes = await performLoginOnOpenPage(page, 'local-dev', tssVerifierId, debugLogs)
    const normalAddress = loginRes.walletAddress

    await page.waitForSelector('#settings-link', { timeout: 15000 })
    await page.click('#settings-link')
    await page.waitForFunction(() => location.pathname === '/wallet/settings', { timeout: 15000 })
    await page.waitForSelector('#create-tss-wallet-btn', { timeout: 15000 })
    await page.click('#create-tss-wallet-btn')

    await page.waitForFunction(
      () => {
        const err = document.querySelector('#tss-alert-error')
        if (err && (err.innerText || '').trim()) return true
        const badge = document.querySelector('#tss-status-badge')
        const addr = document.querySelector('#tss-wallet-address')
        return badge && /Active/i.test(badge.innerText || '') && addr && /^0x[0-9a-fA-F]{40}$/.test((addr.innerText || '').trim())
      },
      { timeout: 35000 }
    )
    const createAlertErr = await page.evaluate(() => {
      const err = document.querySelector('#tss-alert-error')
      return err ? (err.innerText || '').trim() : ''
    })
    if (createAlertErr) {
      throw new Error(`UI-1 Create TSS Wallet showed error alert: ${createAlertErr}`)
    }
    const tssAddress = await page.$eval('#tss-wallet-address', (el) => el.innerText.trim())
    if (tssAddress.toLowerCase() === normalAddress.toLowerCase()) {
      throw new Error(`TSS address should differ from Normal postbox address (${tssAddress})`)
    }

    // UI-2: Factor rotation (add backup factor nonce 0->1, delete backup factor nonce 1->2)
    const initFactors = await page.$$eval('.tss-factor-item', (els) => els.length)
    const initNonce = await page.$eval('#tss-nonce-value', (el) => el.innerText.trim())
    if (initFactors !== 1 || initNonce !== '0') {
      throw new Error(`Unexpected initial TSS factors=${initFactors} nonce=${initNonce}`)
    }

    await page.click('#add-tss-factor-btn')
    await page.waitForFunction(
      () => {
        const keyEl = document.querySelector('#tss-new-factor-key')
        const nonceEl = document.querySelector('#tss-nonce-value')
        return keyEl && /^[0-9a-fA-F]{64}$/.test((keyEl.innerText || '').trim()) && nonceEl && nonceEl.innerText.trim() === '1'
      },
      { timeout: 35000 }
    )
    const backupFactorKey = await page.$eval('#tss-new-factor-key', (el) => el.innerText.trim())

    await page.waitForSelector('.tss-delete-factor-btn', { timeout: 15000 })
    await page.click('.tss-delete-factor-btn')
    await page.waitForFunction(
      () => {
        const nonceEl = document.querySelector('#tss-nonce-value')
        const items = document.querySelectorAll('.tss-factor-item')
        return nonceEl && nonceEl.innerText.trim() === '2' && items.length === 1
      },
      { timeout: 35000 }
    )

    // UI-3: DKLS threshold ETH transfer from TSS wallet on Ganache
    const accounts = await ganacheRpc('eth_accounts', [])
    const funder = accounts[0]
    const tssRecipient = accounts[3]
    const recipientBeforeWei = BigInt(await ganacheRpc('eth_getBalance', [tssRecipient, 'latest']))
    await waitForReceipt(
      await ganacheRpc('eth_sendTransaction', [
        { from: funder, to: tssAddress, value: '0x1bc16d674ec80000', gas: '0x5208' }, // 2.0 ETH
      ])
    )

    await executeEthTransferInUi(page, tssAddress, tssRecipient, '0.05')
    const recipientAfterWei = BigInt(await ganacheRpc('eth_getBalance', [tssRecipient, 'latest']))
    const expectedDeltaWei = BigInt('50000000000000000') // 0.05 ETH
    if (recipientAfterWei - recipientBeforeWei !== expectedDeltaWei) {
      throw new Error(`DKLS UI transfer delta mismatch: got ${recipientAfterWei - recipientBeforeWei}, expected ${expectedDeltaWei}`)
    }

    // Confirm no raw privateKey stored in browser localStorage/sessionStorage for tssAddress
    const leakedKey = await page.evaluate((addr) => {
      for (const store of [localStorage, sessionStorage]) {
        const raw = store.getItem('vuex') || ''
        if (raw.includes(addr)) {
          try {
            const parsed = JSON.parse(raw)
            const entry = parsed.wallet && parsed.wallet[addr]
            if (entry && entry.privateKey && entry.privateKey.length > 0) return entry.privateKey
          } catch (e) {
            return ''
          }
        }
      }
      return ''
    }, tssAddress)
    if (leakedKey) {
      throw new Error(`SECURITY VIOLATION: found reconstructed privateKey in storage for TSS address ${tssAddress}`)
    }

    if (obs.externalRequests.length > 0 || obs.consoleErrors.length > 0 || obs.pageErrors.length > 0 || obs.failedRequests.length > 0) {
      throw new Error(`TSS UI journey had errors/external calls: ${JSON.stringify(obs)}`)
    }

    return {
      tssVerifierId,
      normalAddress,
      tssAddress,
      tssRecipient,
      rotatedNonce: 2,
      backupFactorKeyGenerated: Boolean(backupFactorKey),
      dklsUiTransferAmountEth: '0.05',
      privateKeyReconstructedInBrowser: false,
      externalRequestsCount: obs.externalRequests.length,
      consoleErrorsCount: obs.consoleErrors.length,
    }
  } finally {
    await tssBrowser.close()
  }
}

async function main() {
  const modeArg = process.argv.find((a) => a.startsWith('--phase='))
  const phase = modeArg ? modeArg.split('=')[1] : 'full'

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  })

  try {
    if (phase === 'post-restart') {
      const savedPath = path.join(RUN_DIR, 'chrome-e2e-state.json')
      const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'))
      const context = await browser.createIncognitoBrowserContext()
      const debugLogs = []
      const page = await context.newPage()
      const obs = attachNetworkAndConsoleObservers(page, debugLogs)
      await page.setViewport({ width: 1280, height: 800 })
      try {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 25000 })
        const loginRes = await performLoginOnOpenPage(page, 'local-dev', saved.verifierId, debugLogs)
        if (loginRes.walletAddress.toLowerCase() !== saved.walletAddress.toLowerCase()) {
          throw new Error(`Post-restart wallet address mismatch: ${loginRes.walletAddress} !== ${saved.walletAddress}`)
        }
        await page.click('#activity-link')
        await page.waitForFunction(() => location.pathname === '/wallet/history', { timeout: 15000 })
        await page.waitForFunction(
          () => {
            const tbl = document.querySelector('.activity-table')
            return tbl && /0\.05/.test(tbl.innerText || '')
          },
          { timeout: 20000 }
        )
        if (obs.externalRequests.length > 0 || obs.consoleErrors.length > 0 || obs.pageErrors.length > 0) {
          throw new Error(`Post-restart UI check observed errors/external calls: ${JSON.stringify(obs)}`)
        }
        console.log(
          JSON.stringify(
            {
              status: 'PASS',
              phase: 'post-restart',
              walletAddress: loginRes.walletAddress,
              tssAddress: saved.tss ? saved.tss.tssAddress : null,
              historyPersisted: true,
              externalRequestsCount: 0,
              consoleErrorsCount: 0,
            },
            null,
            2
          )
        )
      } finally {
        await context.close().catch(() => {})
      }

      if (saved.tss && saved.tss.tssAddress && fs.existsSync(TSS_PROFILE_DIR)) {
        const tssBrowser = await puppeteer.launch({
          executablePath: CHROME_PATH,
          headless: true,
          userDataDir: TSS_PROFILE_DIR,
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        })
        const tssLogs = []
        try {
          const pages = await tssBrowser.pages()
          const tssPage = pages[0] || (await tssBrowser.newPage())
          await tssPage.setCacheEnabled(false)
          const tssObs = attachNetworkAndConsoleObservers(tssPage, tssLogs)
          await tssPage.setViewport({ width: 1280, height: 800 })
          await tssPage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 25000 })
          await performLoginOnOpenPage(tssPage, 'local-dev', saved.tss.tssVerifierId, tssLogs)
          await tssPage.click('#settings-link')
          await tssPage.waitForFunction(
            (expectedAddr) => {
              const badge = document.querySelector('#tss-status-badge')
              const addrEl = document.querySelector('#tss-wallet-address')
              return (
                badge &&
                /Active/i.test(badge.innerText || '') &&
                addrEl &&
                addrEl.innerText.trim().toLowerCase() === expectedAddr.toLowerCase()
              )
            },
            { timeout: 30000 },
            saved.tss.tssAddress
          )
          await tssPage.click('#activity-link')
          try {
            await tssPage.waitForFunction(
              () => {
                const tbl = document.querySelector('.activity-table')
                return tbl && /0\.05/.test(tbl.innerText || '')
              },
              { timeout: 20000 }
            )
          } catch (histErr) {
            const diag = await tssPage.evaluate(() => {
              const app = document.querySelector('#app') && document.querySelector('#app').__vue__
              const st = app && app.$store ? app.$store.state : {}
              const tbl = document.querySelector('.activity-table')
              return {
                path: location.pathname,
                selectedAddress: st.selectedAddress,
                walletKeys: Object.keys(st.wallet || {}),
                pastTransactions: st.pastTransactions,
                transactions: st.transactions,
                networkType: st.networkType,
                tableText: tbl ? tbl.innerText : null,
              }
            })
            throw new Error(`${histErr.message} | DIAG=${JSON.stringify(diag)}`)
          }
          if (tssObs.externalRequests.length > 0 || tssObs.consoleErrors.length > 0 || tssObs.pageErrors.length > 0) {
            throw new Error(`Post-restart TSS UI check had errors: ${JSON.stringify(tssObs)}`)
          }
        } finally {
          await tssBrowser.close()
        }
      }
      return
    }

    // Run 10 consecutive logins for same user across Google + Local Dev buttons & browser storage clears
    const consecutiveAddresses = []
    for (let i = 0; i < 10; i += 1) {
      const mode = i % 2 === 0 ? 'google' : 'local-dev'
      const clearStorage = i === 5
      // eslint-disable-next-line no-await-in-loop
      const res = await runSingleIncognitoLogin(browser, mode, 'localuser@torus.test', clearStorage)
      consecutiveAddresses.push(res.walletAddress)
    }
    const uniquePrimary = Array.from(new Set(consecutiveAddresses.map((a) => a.toLowerCase())))
    if (uniquePrimary.length !== 1) {
      throw new Error(`10 consecutive logins produced multiple addresses: ${JSON.stringify(consecutiveAddresses)}`)
    }

    // Verify a distinct email gets a distinct wallet address
    const secondUserRes = await runSingleIncognitoLogin(browser, 'local-dev', 'seconduser@torus.test', false)
    if (secondUserRes.walletAddress.toLowerCase() === uniquePrimary[0]) {
      throw new Error(`Different user received identical address: ${secondUserRes.walletAddress}`)
    }

    const journey = await runFullUiJourney(browser, 'localuser@torus.test')
    const tssJourney = await runTssUiJourney(`tssui-${Date.now()}@torus.test`)
    const combinedState = { ...journey, tss: tssJourney }
    fs.writeFileSync(path.join(RUN_DIR, 'chrome-e2e-state.json'), JSON.stringify(combinedState, null, 2))
    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          phase: 'full',
          consecutiveLoginsCount: consecutiveAddresses.length,
          primaryAddress: consecutiveAddresses[0],
          secondUserAddress: secondUserRes.walletAddress,
          journey,
          tssJourney,
        },
        null,
        2
      )
    )
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error('VERIFY_CHROME_UI_FAILED:', err && err.stack ? err.stack : err)
  process.exit(1)
})
