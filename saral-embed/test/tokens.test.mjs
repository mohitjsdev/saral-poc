import assert from 'node:assert/strict'
import test from 'node:test'

import {
  decodeAbiString,
  decodeAbiUint,
  DEFAULT_CHAINS,
  discoverExplorerTokens,
  encodeErc20Transfer,
  fetchAllNetworkBalances,
  fetchTokenMetadata,
} from '../dist/esm/index.js'

function encodeAbiString(text) {
  const bytes = Buffer.from(text, 'utf8')
  const offset = (32).toString(16).padStart(64, '0')
  const len = bytes.length.toString(16).padStart(64, '0')
  const body = bytes.toString('hex').padEnd(Math.ceil(bytes.length / 32) * 64, '0')
  return `0x${offset}${len}${body}`
}

test('decodeAbiString decodes dynamic ABI string and legacy bytes32', () => {
  assert.equal(decodeAbiString(encodeAbiString('USDC')), 'USDC')
  assert.equal(decodeAbiString(encodeAbiString('Tether USD')), 'Tether USD')
  const bytes32Mkr = '0x' + Buffer.from('MKR', 'utf8').toString('hex').padEnd(64, '0')
  assert.equal(decodeAbiString(bytes32Mkr), 'MKR')
  assert.equal(decodeAbiUint('0x06'), 6n)
})

test('encodeErc20Transfer encodes selector, recipient, and amount', () => {
  const encoded = encodeErc20Transfer('0x1111111111111111111111111111111111111111', 1_000_000n)
  assert.equal(
    encoded,
    '0xa9059cbb' +
      '0000000000000000000000001111111111111111111111111111111111111111' +
      '00000000000000000000000000000000000000000000000000000000000f4240'
  )
  assert.throws(() => encodeErc20Transfer('0xbad', 100n))
  assert.throws(() => encodeErc20Transfer('0x1111111111111111111111111111111111111111', 0n))
})

test('discoverExplorerTokens parses ERC-20 tokens and skips ERC-721/1155 NFTs', async () => {
  const tokens = await discoverExplorerTokens(DEFAULT_CHAINS[4646], '0x1111111111111111111111111111111111111111', {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        result: [
          {
            type: 'ERC-20',
            contractAddress: '0x3333333333333333333333333333333333333333',
            symbol: 'SMST',
            name: 'Saral MST Token',
            decimals: '18',
            balance: '2500000000000000000',
          },
          {
            type: 'ERC-721',
            contractAddress: '0x4444444444444444444444444444444444444444',
            symbol: 'NFT',
            name: 'Cool NFT',
            decimals: '0',
            balance: '1',
          },
        ],
      }),
    }),
  })
  assert.equal(tokens.length, 1)
  assert.equal(tokens[0].symbol, 'SMST')
  assert.equal(tokens[0].rawBalance, '2500000000000000000')
})

test('fetchAllNetworkBalances auto-detects explorer + non-zero popular tokens and hides zero popular tokens', async () => {
  const address = '0x1111111111111111111111111111111111111111'
  const snap = await fetchAllNetworkBalances(address, DEFAULT_CHAINS, {
    showTestnets: false,
    includeLocalChain: false,
    autoDetectTokens: true,
    fetchImpl: async (url, init) => {
      if (String(url).includes('mstscan.com/api')) {
        return {
          ok: true,
          json: async () => ({
            result: [
              {
                type: 'ERC-20',
                contractAddress: '0x5555555555555555555555555555555555555555',
                symbol: 'WMST',
                name: 'Wrapped MST',
                decimals: '18',
                balance: '3000000000000000000',
              },
            ],
          }),
        }
      }
      const body = JSON.parse(init.body)
      if (body.method === 'eth_call') {
        const to = String(body.params[0].to).toLowerCase()
        // Only return non-zero balance for ETH USDT
        if (to === '0xdac17f958d2ee523a2206206994597c13d831ec7') {
          return { ok: true, json: async () => ({ result: '0x0000000000000000000000000000000000000000000000000000000000989680' }) } // 10 USDT
        }
        return { ok: true, json: async () => ({ result: '0x0' }) }
      }
      return { ok: true, json: async () => ({ result: '0x0' }) }
    },
  })

  const symbols = snap.items.map((i) => `${i.chainId}:${i.symbol}`)
  assert.equal(symbols.includes('4646:WMST'), true)
  assert.equal(symbols.includes('1:USDT'), true)
  assert.equal(symbols.includes('1:DAI'), false) // hidden because balance == 0
  assert.equal(snap.items.find((i) => i.symbol === 'USDT').formattedBalance, '10')
  assert.equal(snap.items.find((i) => i.symbol === 'WMST').formattedBalance, '3')
})

test('fetchTokenMetadata auto-reads symbol, decimals, name, and balanceOf', async () => {
  const meta = await fetchTokenMetadata(['https://rpc.test'], '0x6666666666666666666666666666666666666666', '0x1111111111111111111111111111111111111111', {
    fetchImpl: async (_url, init) => {
      const data = JSON.parse(init.body).params[0].data
      if (data === '0x95d89b41') return { ok: true, json: async () => ({ result: encodeAbiString('SRT') }) }
      if (data === '0x313ce567') return { ok: true, json: async () => ({ result: '0x12' }) }
      if (data === '0x06fdde03') return { ok: true, json: async () => ({ result: encodeAbiString('Saral Reward Token') }) }
      return { ok: true, json: async () => ({ result: '0xde0b6b3a7640000' }) }
    },
  })
  assert.equal(meta.symbol, 'SRT')
  assert.equal(meta.decimals, 18)
  assert.equal(meta.name, 'Saral Reward Token')
  assert.equal(meta.rawBalance, '1000000000000000000')
})

