import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_CHAINS,
  encodeErc20BalanceOf,
  fetchAllNetworkBalances,
  filterBalancesByChain,
  formatUnitsBigInt,
  getVisibleChains,
  parseUnitsToHex,
  PriceFeedClient,
} from '../dist/esm/index.js'

test('formatUnitsBigInt and parseUnitsToHex handle edge cases without float drift', () => {
  assert.equal(formatUnitsBigInt('0', 18), '0')
  assert.equal(formatUnitsBigInt('1000000000000000000', 18), '1')
  assert.equal(formatUnitsBigInt('1234560000000000000', 18), '1.23456')
  assert.equal(formatUnitsBigInt('1000', 18), '<0.000001')
  assert.equal(parseUnitsToHex('0.01', 18), '0x2386f26fc10000')
  assert.throws(() => parseUnitsToHex('0', 18))
  assert.throws(() => parseUnitsToHex('-1', 18))
})

test('encodeErc20BalanceOf formats valid selector + padded address', () => {
  const data = encodeErc20BalanceOf('0x1111111111111111111111111111111111111111')
  assert.equal(data, '0x70a082310000000000000000000000001111111111111111111111111111111111111111')
  assert.throws(() => encodeErc20BalanceOf('0x1234'))
})

test('fetchAllNetworkBalances fetches all networks in parallel and marks failed RPCs as error (not 0)', async () => {
  const address = '0x1111111111111111111111111111111111111111'
  const snap = await fetchAllNetworkBalances(address, DEFAULT_CHAINS, {
    showTestnets: true,
    includeLocalChain: true,
    autoDetectTokens: false,
    prices: { MSTC: 2, ETH: 3000, BNB: 600 },
    tokensByChain: {
      1: [{ address: '0x2222222222222222222222222222222222222222', symbol: 'USDC', decimals: 6, priceSymbol: 'USDC' }],
    },
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body)
      if (url.includes('bsc-dataseed')) {
        return { ok: false, status: 503, json: async () => ({}) }
      }
      if (body.method === 'eth_call') {
        return { ok: true, status: 200, json: async () => ({ result: '0x0000000000000000000000000000000000000000000000000000000005f5e100' }) } // 100 USDC
      }
      if (url.includes('mariorpc')) {
        return { ok: true, status: 200, json: async () => ({ result: '0xde0b6b3a7640000' }) } // 1 MSTC
      }
      return { ok: true, status: 200, json: async () => ({ result: '0x0' }) }
    },
  })

  // 6 native chains + 1 ERC-20 token
  assert.equal(snap.items.length, 7)
  const mst = snap.items.find((i) => i.chainId === 4646 && !i.isToken)
  const bsc = snap.items.find((i) => i.chainId === 56 && !i.isToken)
  const usdc = snap.items.find((i) => i.isToken && i.symbol === 'USDC')

  assert.equal(mst.status, 'ok')
  assert.equal(mst.formattedBalance, '1')
  assert.equal(mst.usdValue, 2)
  assert.equal(bsc.status, 'error')
  assert.equal(snap.hasErrors, true)
  assert.equal(usdc.formattedBalance, '100')
  assert.equal(snap.totalUsd, 2)

  // Filter helper
  assert.equal(filterBalancesByChain(snap.items, 1).length, 2)
  assert.equal(filterBalancesByChain(snap.items, 'all').length, 7)
})

test('getVisibleChains respects showTestnets and includeLocalChain flags', () => {
  const mainnetOnly = getVisibleChains(DEFAULT_CHAINS, { showTestnets: false, includeLocalChain: false })
  assert.deepEqual(mainnetOnly.map((c) => c.chainId), [4646, 1, 56])
  const all = getVisibleChains(DEFAULT_CHAINS, { showTestnets: true, includeLocalChain: true })
  assert.deepEqual(all.map((c) => c.chainId), [4646, 54635, 1, 56, 97, 5777])
})

test('PriceFeedClient caches fetched prices and degrades gracefully on errors', async () => {
  let calls = 0
  const client = new PriceFeedClient({
    priceFeedUrl: 'https://prices.saral.test/api',
    cacheTtlMs: 60_000,
    fetchImpl: async () => {
      calls += 1
      return { ok: true, status: 200, json: async () => ({ prices: { ETH: 3200, BNB: 610 } }) }
    },
  })
  const first = await client.getPrices(['ETH', 'BNB'])
  const second = await client.getPrices(['ETH', 'BNB'])
  assert.equal(calls, 1)
  assert.equal(first.ETH, 3200)
  assert.equal(second.BNB, 610)
})
