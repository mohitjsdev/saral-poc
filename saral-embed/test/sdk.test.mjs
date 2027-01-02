import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildEnvelope,
  EIP1193_ERROR_CODES,
  EMBED_MESSAGE_TYPES,
  isValidEnvelope,
  normalizeOrigin,
  ReadOnlyRpcClient,
  SARAL_EMBED_CHANNEL,
  SaralEmbed,
  SaralRpcError,
  toChainIdHex,
  toChainIdNumber,
} from '../dist/esm/index.js'

test('protocol helpers validate channel, type, and requestId strictly', () => {
  const valid = buildEnvelope(EMBED_MESSAGE_TYPES.RPC_REQUEST, 'req-1234', { method: 'personal_sign' })
  assert.equal(isValidEnvelope(valid), true)
  assert.equal(isValidEnvelope({ ...valid, channel: 'wrong' }), false)
  assert.equal(isValidEnvelope({ ...valid, requestId: 'x' }), false)
  assert.equal(isValidEnvelope(null), false)
  assert.equal(valid.channel, SARAL_EMBED_CHANNEL)
})

test('normalizeOrigin keeps exact origin and rejects non-HTTP schemes', () => {
  assert.equal(normalizeOrigin('https://wallet.saral.example/embed/connect?foo=1'), 'https://wallet.saral.example')
  assert.equal(normalizeOrigin('http://127.0.0.1:3001/'), 'http://127.0.0.1:3001')
  assert.equal(normalizeOrigin('javascript:alert(1)'), '')
  assert.equal(normalizeOrigin('not-a-url'), '')
})

test('chainId conversion helpers handle hex and decimal', () => {
  assert.equal(toChainIdHex(4646), '0x1226')
  assert.equal(toChainIdHex('0x1226'), '0x1226')
  assert.equal(toChainIdNumber('0xd56b'), 54635)
  assert.throws(() => toChainIdHex(0))
})

test('SaralEmbed connect, read RPC, approval routing, and disconnect work end-to-end', async () => {
  const events = []
  const popupCalls = []
  const rpcCalls = []

  const saral = new SaralEmbed({
    clientId: 'demo-app',
    walletUrl: 'https://wallet.saral.example',
    chainId: 4646,
    rpcUrls: ['https://rpc.primary.test', 'https://rpc.fallback.test'],
    announceEip6963: false,
    popupRunner: async (opts) => {
      popupCalls.push(opts)
      if (opts.path === '/embed/connect') {
        return { accounts: ['0x1111111111111111111111111111111111111111'], chainId: '0x1226' }
      }
      if (opts.initialMessage?.payload?.method === 'personal_sign') {
        return '0xsignature'
      }
      if (opts.initialMessage?.payload?.method === 'wallet_switchEthereumChain') {
        return null
      }
      return '0xtxhash'
    },
    fetchImpl: async (url, init) => {
      rpcCalls.push({ url, body: JSON.parse(init.body) })
      if (url === 'https://rpc.primary.test') {
        return { ok: false, status: 503, json: async () => ({}) }
      }
      return { ok: true, status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: '0xde0b6b3a7640000' }) }
    },
  })

  saral.provider.on('accountsChanged', (accs) => events.push(['accountsChanged', accs]))
  saral.provider.on('chainChanged', (cid) => events.push(['chainChanged', cid]))
  saral.provider.on('disconnect', () => events.push(['disconnect']))

  // Before connect, approval methods must reject with 4100
  await assert.rejects(
    () => saral.provider.request({ method: 'personal_sign', params: ['0x1234', '0x1111'] }),
    (err) => err instanceof SaralRpcError && err.code === EIP1193_ERROR_CODES.UNAUTHORIZED
  )

  // Unsupported TSS-only methods must reject with 4200
  await assert.rejects(
    () => saral.provider.request({ method: 'eth_decrypt', params: ['0x', '0x'] }),
    (err) => err instanceof SaralRpcError && err.code === EIP1193_ERROR_CODES.UNSUPPORTED_METHOD
  )

  // Connect via popup
  const accounts = await saral.connect()
  assert.deepEqual(accounts, ['0x1111111111111111111111111111111111111111'])
  assert.equal(saral.isConnected(), true)
  assert.equal(await saral.provider.request({ method: 'eth_chainId' }), '0x1226')
  assert.equal(await saral.provider.request({ method: 'net_version' }), '4646')

  // Read-only RPC falls back automatically without opening a popup
  await new Promise((r) => setTimeout(r, 20))
  const popupCountBeforeRead = popupCalls.length
  rpcCalls.length = 0
  const balance = await saral.provider.request({ method: 'eth_getBalance', params: [accounts[0], 'latest'] })
  assert.equal(balance, '0xde0b6b3a7640000')
  assert.equal(popupCalls.length, popupCountBeforeRead)
  assert.equal(rpcCalls.length, 2)

  // Approval method opens /embed/approve
  const sig = await saral.provider.request({ method: 'personal_sign', params: ['0x6869', accounts[0]] })
  assert.equal(sig, '0xsignature')
  assert.equal(popupCalls[popupCalls.length - 1].path, '/embed/approve')

  // Switch chain emits chainChanged
  await saral.switchChain(54635)
  assert.equal(saral.getChainId(), '0xd56b')

  // Disconnect clears accounts and emits events
  saral.disconnect()
  assert.deepEqual(saral.getAccounts(), [])
  assert.equal(events.some(([name]) => name === 'chainChanged'), true)
  assert.equal(events.some(([name]) => name === 'disconnect'), true)
})

test('ReadOnlyRpcClient surfaces JSON-RPC errors directly without retrying bad params', async () => {
  let calls = 0
  const client = new ReadOnlyRpcClient({
    rpcUrls: ['https://rpc1.test', 'https://rpc2.test'],
    fetchImpl: async () => {
      calls += 1
      return { ok: true, status: 200, json: async () => ({ error: { code: -32602, message: 'invalid argument' } }) }
    },
  })
  await assert.rejects(
    () => client.request('eth_call', []),
    (err) => err instanceof SaralRpcError && err.code === -32602
  )
  assert.equal(calls, 1)
})

test('SaralEmbed validates required constructor options', () => {
  assert.throws(() => new SaralEmbed({ clientId: '', walletUrl: 'https://wallet.saral.example' }))
  assert.throws(() => new SaralEmbed({ clientId: 'ok', walletUrl: 'javascript:bad' }))
})

