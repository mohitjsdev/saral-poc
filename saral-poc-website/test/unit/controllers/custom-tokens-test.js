import assert from 'assert'
import sinon from 'sinon'

import DetectTokensController from '../../../src/controllers/DetectTokensController'
import NetworkController from '../../../src/controllers/NetworkController'
import {
  decodeAbiStringResult,
  decodeAbiUintResult,
  fetchErc20MetadataAndBalance,
  formatTokenAmount,
  getTokenExplorerUrl,
  loadCustomTokens,
  makeCustomTokenId,
  normalizeNetworkHost,
  parseDecimalsValue,
  removeCustomToken,
  upsertCustomToken,
} from '../../../src/utils/customTokens'
import { BSC_MAINNET, MST_CORAL_TESTNET, MST_MAINNET } from '../../../src/utils/enums'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

function encodeAbiString(text) {
  const hex = Buffer.from(text, 'utf8').toString('hex')
  const offset = '0000000000000000000000000000000000000000000000000000000000000020'
  const len = (hex.length / 2).toString(16).padStart(64, '0')
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64 || 64, '0')
  return `0x${offset}${len}${padded}`
}

function encodeAbiUint(valueHex) {
  return `0x${String(valueHex).replace(/^0x/i, '').padStart(64, '0')}`
}

const WALLET_A = '0x1111111111111111111111111111111111111111'
const WALLET_B = '0x2222222222222222222222222222222222222222'
const TOKEN_1 = '0x000000000000000000000000000000000000dEaD'

async function eoaFakeFetch(_url, opts) {
  const body = JSON.parse(opts.body)
  if (body.method === 'eth_getCode') {
    return { ok: true, json: async () => ({ result: '0x' }) }
  }
  return { ok: true, json: async () => ({ result: '0x' }) }
}

async function validErc20FakeFetch(_url, opts) {
  const body = JSON.parse(opts.body)
  if (body.method === 'eth_getCode') {
    return { ok: true, json: async () => ({ result: '0x60806040' }) }
  }
  const { data } = body.params[0]
  if (data.startsWith('0x70a08231')) {
    return { ok: true, json: async () => ({ result: encodeAbiUint('de0b6b3a7640000') }) }
  }
  if (data === '0x313ce567') {
    return { ok: true, json: async () => ({ result: encodeAbiUint('0') }) }
  }
  if (data === '0x95d89b41') {
    return { ok: true, json: async () => ({ result: encodeAbiString('ZERO') }) }
  }
  if (data === '0x06fdde03') {
    return { ok: true, json: async () => ({ result: encodeAbiString('Zero Decimal Token') }) }
  }
  return { ok: true, json: async () => ({ result: '0x' }) }
}

describe('customTokens utility', () => {
  it('normalizes network hosts and generates unique network:address IDs', () => {
    assert.strictEqual(normalizeNetworkHost('https://rpc.example.com///'), 'https://rpc.example.com')
    assert.strictEqual(normalizeNetworkHost('mst_mainnet'), 'mst_mainnet')
    assert.strictEqual(makeCustomTokenId('https://RPC.example.com/', TOKEN_1), `https://rpc.example.com:${TOKEN_1.toLowerCase()}`)
  })

  it('handles 0 decimals properly and rejects out-of-range decimals', () => {
    assert.strictEqual(parseDecimalsValue(0), 0)
    assert.strictEqual(parseDecimalsValue('0'), 0)
    assert.strictEqual(parseDecimalsValue(18), 18)
    assert.strictEqual(parseDecimalsValue(36), 36)
    assert.strictEqual(parseDecimalsValue(-1), null)
    assert.strictEqual(parseDecimalsValue(37), null)
    assert.strictEqual(parseDecimalsValue(''), null)
    assert.strictEqual(parseDecimalsValue(null), null)
    assert.strictEqual(formatTokenAmount('42', 0), '42')
  })

  it('isolates custom tokens per wallet address, blocks same-network duplicates, and allows cross-network same address', () => {
    const storage = createMemoryStorage()
    const baseToken = {
      network: MST_MAINNET,
      tokenAddress: TOKEN_1,
      name: 'Demo Token',
      symbol: 'DEMO',
      decimals: 18,
    }
    const list1 = upsertCustomToken(WALLET_A, baseToken, storage)
    assert.strictEqual(list1.length, 1)
    assert.strictEqual(loadCustomTokens(WALLET_B, storage).length, 0)

    assert.throws(
      () => upsertCustomToken(WALLET_A, { ...baseToken, tokenAddress: TOKEN_1.toLowerCase() }, storage),
      (err) => err && err.code === 'DUPLICATE_TOKEN'
    )

    // Same contract address on a different network is allowed
    const list2 = upsertCustomToken(WALLET_A, { ...baseToken, network: BSC_MAINNET }, storage)
    assert.strictEqual(list2.length, 2)

    // Remove one token by id
    const afterRemove = removeCustomToken(WALLET_A, list1[0].id, storage)
    assert.strictEqual(afterRemove.length, 1)
    assert.strictEqual(afterRemove[0].network, BSC_MAINNET)
  })

  it('decodes dynamic ABI string and legacy bytes32 string results', () => {
    assert.strictEqual(decodeAbiStringResult(encodeAbiString('Tether USD')), 'Tether USD')
    const mkrHex = Buffer.from('MKR', 'utf8').toString('hex').padEnd(64, '0')
    assert.strictEqual(decodeAbiStringResult(`0x${mkrHex}`), 'MKR')
    assert.strictEqual(decodeAbiUintResult(encodeAbiUint('12')).toNumber(), 18)
  })

  it('builds explorer token URLs for supported networks', () => {
    assert.ok(getTokenExplorerUrl(MST_MAINNET, TOKEN_1).includes('mstscan.com/token/'))
    assert.ok(getTokenExplorerUrl(MST_CORAL_TESTNET, TOKEN_1).includes('coral.mstscan.com/token/'))
  })

  it('rejects EOA addresses with NOT_CONTRACT and fetches ERC-20 metadata & balance', async () => {
    await assert.rejects(
      () => fetchErc20MetadataAndBalance({ rpcUrl: 'https://rpc.test', contractAddress: TOKEN_1, userAddress: WALLET_A, fetchImpl: eoaFakeFetch }),
      (err) => err && err.code === 'NOT_CONTRACT'
    )

    const meta = await fetchErc20MetadataAndBalance({
      rpcUrl: 'https://rpc.test',
      contractAddress: TOKEN_1,
      userAddress: WALLET_A,
      fetchImpl: validErc20FakeFetch,
    })
    assert.strictEqual(meta.symbol, 'ZERO')
    assert.strictEqual(meta.name, 'Zero Decimal Token')
    assert.strictEqual(meta.decimals, 0)
    assert.strictEqual(meta.balance, '1000000000000000000')
    assert.strictEqual(meta.missingMetadata, false)
  })

  it('DetectTokensController preserves custom tokens on non-mainnet networks', async () => {
    const sandbox = sinon.createSandbox()
    try {
      const network = new NetworkController()
      network.initializeProvider({ getAccounts: () => {} })
      network.setProviderType('goerli')
      const controller = new DetectTokensController({ network })
      controller.selectedAddress = WALLET_A
      controller.detectedTokensStore.updateState({
        [WALLET_A]: [
          { tokenAddress: TOKEN_1, symbol: 'DEMO', network: 'goerli', isCustom: true, customTokenId: `goerli:${TOKEN_1.toLowerCase()}` },
          { tokenAddress: WALLET_B, symbol: 'OLD', network: 'mainnet' },
        ],
      })
      await controller.detectNewTokens()
      const saved = controller.detectedTokensStore.getState()[WALLET_A]
      assert.strictEqual(saved.length, 1)
      assert.strictEqual(saved[0].symbol, 'DEMO')
    } finally {
      sandbox.restore()
    }
  })
})
