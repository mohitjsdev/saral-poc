#!/usr/bin/env node
'use strict'

const fs = require('fs')
const path = require('path')
const http = require('http')
const puppeteer = require(path.resolve(__dirname, '../saral-poc-website/node_modules/puppeteer'))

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

async function readStorageWallet(page) {
  return page.evaluate(() => {
    const oldKey = sessionStorage.getItem('torus-app')
    const raw = sessionStorage.getItem('saral-poc-app')
    const parsed = raw ? JSON.parse(raw) : null
    return {
      hasOldTorusAppKey: Boolean(oldKey),
      hasSaralPocAppKey: Boolean(raw),
      selectedAddress: parsed?.selectedAddress || '',
      wallet: parsed?.wallet || {},
      postboxEthAddress: parsed?.postboxKey?.ethAddress || '',
    }
  })
}

function assertStrictlySingleTssWallet(storage, label) {
  if (storage.hasOldTorusAppKey) {
    throw new Error(`[${label}] Unexpected legacy sessionStorage key 'torus-app' found`)
  }
  if (!storage.hasSaralPocAppKey) {
    throw new Error(`[${label}] Missing sessionStorage key 'saral-poc-app'`)
  }
  const addrs = Object.keys(storage.wallet)
  if (addrs.length !== 1) {
    throw new Error(`[${label}] Expected strictly 1 TSS wallet account, got ${addrs.length}: ${JSON.stringify(storage.wallet)}`)
  }
  const addr = addrs[0]
  const entry = storage.wallet[addr]
  if (entry.accountType !== 'tss' || !entry.isTss) {
    throw new Error(`[${label}] Expected accountType='tss' and isTss=true, got ${JSON.stringify(entry)}`)
  }
  if (entry.privateKey) {
    throw new Error(`[${label}] SECURITY VIOLATION: TSS wallet has non-empty privateKey`)
  }
  if (storage.selectedAddress.toLowerCase() !== addr.toLowerCase()) {
    throw new Error(`[${label}] selectedAddress (${storage.selectedAddress}) !== TSS address (${addr})`)
  }
  return addr
}

async function performLoginOnOpenPage(page, mode, verifierId, debugLogs, { recoverWithFactorKey = '' } = {}) {
  await page.waitForSelector('.gmt-login-google', { timeout: 30000 })

  let dialogPromptSeen = null
  const dialogHandler = async (dialog) => {
    dialogPromptSeen = dialog.message()
    if (debugLogs) debugLogs.push(`[dialog:${dialog.type()}] ${dialogPromptSeen}`)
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
        return (
          location.pathname.startsWith('/wallet') ||
          Boolean(document.querySelector('#tss-create-dialog')) ||
          Boolean(document.querySelector('#tss-recovery-dialog')) ||
          st.length > 0
        )
      },
      { timeout: 45000 }
    )

    const modalState = await page.evaluate(() => ({
      createOpen: Boolean(document.querySelector('#tss-create-dialog')),
      homeCreateOpen: Boolean(document.querySelector('#home-create-tss-wallet-btn')),
      recoveryOpen: Boolean(document.querySelector('#tss-recovery-dialog')),
      snack: (document.querySelector('.v-snack__content')?.innerText || '').replace(/\bClose\b/g, '').trim(),
    }))
    if (modalState.snack) {
      throw new Error(`Login error snackbar: ${modalState.snack}`)
    }

    if (modalState.homeCreateOpen) {
      const beforeCreate = await readStorageWallet(page)
      if (Object.keys(beforeCreate.wallet).length !== 0 || beforeCreate.selectedAddress !== '') {
        throw new Error(`TSS wallet was auto-created before Create TSS Wallet button click: ${JSON.stringify(beforeCreate)}`)
      }
      await page.waitForSelector('#home-create-tss-wallet-btn', { timeout: 10000 })
      await page.click('#home-create-tss-wallet-btn')
    } else if (modalState.createOpen) {
      const beforeCreate = await readStorageWallet(page)
      if (Object.keys(beforeCreate.wallet).length !== 0 || beforeCreate.selectedAddress !== '') {
        throw new Error(`TSS wallet was auto-created before Create TSS Wallet button click: ${JSON.stringify(beforeCreate)}`)
      }
      await page.waitForSelector('#login-create-tss-wallet-btn', { timeout: 10000 })
      await page.click('#login-create-tss-wallet-btn')
    } else if (modalState.recoveryOpen) {
      if (!recoverWithFactorKey) {
        throw new Error('Unexpected TSS recovery prompt without recoverWithFactorKey')
      }
      await page.waitForSelector('#login-recover-factor-input', { timeout: 10000 })
      await page.type('#login-recover-factor-input', recoverWithFactorKey, { delay: 5 })
      await page.click('#login-recover-submit-btn')
    }

    await page.waitForFunction(
      () => /\/wallet/.test(location.pathname) && /0x[0-9a-fA-F]{40}/.test(document.body.innerHTML || ''),
      { timeout: 45000 }
    )
    await page.waitForTimeout(500)

    const storage = await readStorageWallet(page)
    const walletAddress = assertStrictlySingleTssWallet(storage, `login-${verifierId}`)
    return { clickedLabel: clicked.label, dialogPromptSeen, walletAddress, createdViaButton: modalState.createOpen || modalState.homeCreateOpen }
  } finally {
    page.off('dialog', dialogHandler)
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
    { timeout: 60000 }
  )

  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('.message-modal button')).find((b) => /Continue/i.test(b.innerText || ''))
    if (btn) btn.click()
  })

  await page.waitForSelector('#activity-link', { timeout: 15000 })
  await page.click('#activity-link')
  await page.waitForFunction(() => location.pathname === '/wallet/history', { timeout: 15000 })
  await page.waitForFunction(
    () => {
      const tbl = document.querySelector('.activity-table')
      return tbl && /0\.05/.test(tbl.innerText || '')
    },
    { timeout: 25000 }
  )

  const historyCount = await page.$$eval('.activity-table tbody tr', (rows) => rows.length).catch(() => 1)
  return { balanceBeforeSend, historyCount }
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

    // UI-1: Login pauses at Create TSS Wallet button -> click creates TSS-only wallet
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    const loginRes = await performLoginOnOpenPage(page, 'local-dev', tssVerifierId, debugLogs)
    const tssAddress = loginRes.walletAddress
    if (!loginRes.createdViaButton) {
      throw new Error('Expected fresh login to create TSS wallet via Create TSS Wallet button')
    }

    // Verify AccountMenu & WalletSettings are TSS-only
    await page.waitForSelector('#menu-dropdown-btn', { timeout: 15000 })
    await page.click('#menu-dropdown-btn')
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('.account-menu')).some((el) => el.offsetParent !== null && (el.innerText || '').trim().length > 0),
      { timeout: 10000 }
    )
    const menuCheck = await page.evaluate(() => {
      const visible = Array.from(document.querySelectorAll('.account-menu')).find(
        (el) => el.offsetParent !== null && (el.innerText || '').trim().length > 0
      )
      return {
        text: visible ? visible.innerText : '',
        hasImportBtn: Boolean(document.querySelector('#import-account-btn')),
      }
    })
    if (menuCheck.hasImportBtn || !/TSS Threshold Wallet/i.test(menuCheck.text)) {
      throw new Error(`AccountMenu check failed: ${JSON.stringify(menuCheck)}`)
    }
    await page.click('#menu-dropdown-btn')
    await page.waitForTimeout(300)

    await page.waitForSelector('#settings-link', { timeout: 15000 })
    await page.click('#settings-link')
    await page.waitForFunction(() => location.pathname === '/wallet/settings', { timeout: 15000 })
    await page.waitForFunction(
      (expectedAddr) => {
        const badge = document.querySelector('#tss-status-badge')
        const addr = document.querySelector('#tss-wallet-address')
        return badge && /Active/i.test(badge.innerText || '') && addr && addr.innerText.trim().toLowerCase() === expectedAddr.toLowerCase()
      },
      { timeout: 25000 },
      tssAddress
    )
    const settingsText = await page.evaluate(() => document.body.innerText || '')
    if (/Set Saral Key/i.test(settingsText) || /Switch Default/i.test(settingsText) || !/Threshold Signature Scheme \(DKLS 2\/3\)/i.test(settingsText)) {
      throw new Error('Unexpected Normal-wallet UI elements in WalletSettings')
    }

    // UI-2: Add backup factor (nonce 0->1), refresh shares (nonce 1->2)
    await page.click('#add-tss-factor-btn')
    await page.waitForFunction(
      () => {
        const keyEl = document.querySelector('#tss-new-factor-key')
        const nonceEl = document.querySelector('#tss-nonce-value')
        return keyEl && /^[0-9a-fA-F]{64}$/.test((keyEl.innerText || '').trim()) && nonceEl && nonceEl.innerText.trim() === '1'
      },
      { timeout: 45000 }
    )
    const backupFactorKey = await page.$eval('#tss-new-factor-key', (el) => el.innerText.trim())

    await page.click('#refresh-tss-shares-btn')
    await page.waitForFunction(
      () => {
        const nonceEl = document.querySelector('#tss-nonce-value')
        return nonceEl && nonceEl.innerText.trim() === '2'
      },
      { timeout: 45000 }
    )

    // Reload -> Rehydrate TSS-only
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForFunction(
      (expectedAddr) => {
        const badge = document.querySelector('#tss-status-badge')
        const addr = document.querySelector('#tss-wallet-address')
        const nonce = document.querySelector('#tss-nonce-value')
        return (
          badge &&
          /Active/i.test(badge.innerText || '') &&
          addr &&
          addr.innerText.trim().toLowerCase() === expectedAddr.toLowerCase() &&
          nonce &&
          nonce.innerText.trim() === '2'
        )
      },
      { timeout: 35000 },
      tssAddress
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

    const { historyCount } = await executeEthTransferInUi(page, tssAddress, tssRecipient, '0.05')
    const recipientAfterWei = BigInt(await ganacheRpc('eth_getBalance', [tssRecipient, 'latest']))
    const expectedDeltaWei = BigInt('50000000000000000')
    if (recipientAfterWei - recipientBeforeWei !== expectedDeltaWei) {
      throw new Error(`DKLS UI transfer delta mismatch: got ${recipientAfterWei - recipientBeforeWei}, expected ${expectedDeltaWei}`)
    }

    // UI-4: New-device recovery in fresh incognito context using backupFactorKey
    const recoveryBrowser = await puppeteer.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
    try {
      const recPages = await recoveryBrowser.pages()
      const recPage = recPages[0] || (await recoveryBrowser.newPage())
      const recObs = attachNetworkAndConsoleObservers(recPage, debugLogs)
      await recPage.setViewport({ width: 1280, height: 800 })
      await recPage.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      const recRes = await performLoginOnOpenPage(recPage, 'local-dev', tssVerifierId, debugLogs, { recoverWithFactorKey: backupFactorKey })
      if (recRes.walletAddress.toLowerCase() !== tssAddress.toLowerCase()) {
        throw new Error(`Recovered TSS address mismatch: ${recRes.walletAddress} !== ${tssAddress}`)
      }
      if (recObs.externalRequests.length > 0 || recObs.consoleErrors.length > 0 || recObs.pageErrors.length > 0 || recObs.failedRequests.length > 0) {
        throw new Error(`Recovery UI check had errors/external calls: ${JSON.stringify(recObs)}`)
      }
    } finally {
      await recoveryBrowser.close()
    }

    if (obs.externalRequests.length > 0 || obs.consoleErrors.length > 0 || obs.pageErrors.length > 0 || obs.failedRequests.length > 0) {
      throw new Error(`TSS UI journey had errors/external calls: ${JSON.stringify(obs)}`)
    }

    return {
      tssVerifierId,
      tssAddress,
      tssRecipient,
      rotatedNonce: 2,
      backupFactorKeyGenerated: Boolean(backupFactorKey),
      dklsUiTransferAmountEth: '0.05',
      historyCount,
      newDeviceRecoveryVerified: true,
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

  if (phase === 'post-restart') {
    const savedPath = path.join(RUN_DIR, 'chrome-e2e-state.json')
    const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'))
    const tssVerifierId = saved.tssVerifierId
    const tssAddress = saved.tssAddress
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
      await page.setCacheEnabled(false)
      const obs = attachNetworkAndConsoleObservers(page, debugLogs)
      await page.setViewport({ width: 1280, height: 800 })
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      const res = await performLoginOnOpenPage(page, 'local-dev', tssVerifierId, debugLogs)
      if (res.walletAddress.toLowerCase() !== tssAddress.toLowerCase()) {
        throw new Error(`Post-restart TSS address mismatch: ${res.walletAddress} !== ${tssAddress}`)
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
      if (obs.externalRequests.length > 0 || obs.consoleErrors.length > 0 || obs.pageErrors.length > 0 || obs.failedRequests.length > 0) {
        throw new Error(`Post-restart UI check had errors: ${JSON.stringify(obs)}`)
      }
      console.log(
        JSON.stringify(
          {
            status: 'PASS',
            phase: 'post-restart',
            tssAddress: res.walletAddress,
            historyPersisted: true,
            externalRequestsCount: 0,
            consoleErrorsCount: 0,
          },
          null,
          2
        )
      )
    } finally {
      await tssBrowser.close()
    }
    return
  }

  const tssJourney = await runTssUiJourney(`tssui-${Date.now()}@saral.test`)
  fs.mkdirSync(RUN_DIR, { recursive: true })
  fs.writeFileSync(path.join(RUN_DIR, 'chrome-e2e-state.json'), JSON.stringify(tssJourney, null, 2))
  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        phase: 'full',
        tssJourney,
      },
      null,
      2
    )
  )
}

main().catch((err) => {
  console.error('VERIFY_CHROME_UI_FAILED:', err && err.stack ? err.stack : err)
  process.exit(1)
})
