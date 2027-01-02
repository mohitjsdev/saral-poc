import { SaralChainConfig, SaralTokenConfig } from './chains.js'

export interface DiscoveredToken extends SaralTokenConfig {
  rawBalance: string
  source: 'explorer' | 'popular' | 'custom' | 'config'
}

export const DEFAULT_POPULAR_TOKENS_BY_CHAIN: Record<number, SaralTokenConfig[]> = {
  // Ethereum Mainnet
  1: [
    { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether USD', decimals: 6, priceSymbol: 'USDT' },
    { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6, priceSymbol: 'USDC' },
    { address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', symbol: 'DAI', name: 'Dai Stablecoin', decimals: 18, priceSymbol: 'DAI' },
    { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18, priceSymbol: 'ETH' },
    { address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', symbol: 'WBTC', name: 'Wrapped Bitcoin', decimals: 8, priceSymbol: 'WBTC' },
  ],
  // BNB Smart Chain Mainnet
  56: [
    { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18, priceSymbol: 'USDT' },
    { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18, priceSymbol: 'USDC' },
    { address: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', symbol: 'BUSD', name: 'BUSD Token', decimals: 18, priceSymbol: 'BUSD' },
    { address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18, priceSymbol: 'BNB' },
    { address: '0x1AF3F329e8BE154074D8769D1FFa4eE058B1DBc3', symbol: 'DAI', name: 'Dai Token', decimals: 18, priceSymbol: 'DAI' },
  ],
}

export const ERC20_SELECTORS = {
  balanceOf: '0x70a08231',
  decimals: '0x313ce567',
  symbol: '0x95d89b41',
  name: '0x06fdde03',
  transfer: '0xa9059cbb',
} as const

export function encodeErc20Transfer(recipient: string, amountRaw: bigint | string): string {
  const cleanAddr = recipient.replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(cleanAddr)) {
    throw new Error('Invalid recipient 0x address for token transfer.')
  }
  const amount = typeof amountRaw === 'bigint' ? amountRaw : BigInt(amountRaw)
  if (amount <= 0n) {
    throw new Error('Token transfer amount must be greater than zero.')
  }
  return `${ERC20_SELECTORS.transfer}${cleanAddr.padStart(64, '0')}${amount.toString(16).padStart(64, '0')}`
}

export function decodeAbiString(hex: string): string {
  if (!hex || typeof hex !== 'string' || hex === '0x') return ''
  const clean = hex.replace(/^0x/i, '')
  if (clean.length < 64) return ''

  const bytesFromHex = (h: string): Uint8Array => {
    const out = new Uint8Array(Math.floor(h.length / 2))
    for (let i = 0; i < out.length; i += 1) {
      out[i] = Number.parseInt(h.slice(i * 2, i * 2 + 2), 16)
    }
    return out
  }

  // Standard dynamic ABI string: offset (32B) + length (32B) + data
  if (clean.length >= 128) {
    try {
      const offsetBytes = Number(BigInt(`0x${clean.slice(0, 64)}`))
      if (offsetBytes === 32) {
        const lenBytes = Number(BigInt(`0x${clean.slice(64, 128)}`))
        if (lenBytes >= 0 && 128 + lenBytes * 2 <= clean.length) {
          const raw = bytesFromHex(clean.slice(128, 128 + lenBytes * 2))
          return new TextDecoder().decode(raw).replace(/\0+$/g, '').trim()
        }
      }
    } catch {
      // fall through to bytes32 decoding
    }
  }

  // Legacy bytes32 return value (e.g. MKR)
  if (clean.length === 64) {
    const raw = bytesFromHex(clean)
    const end = raw.indexOf(0)
    const sliced = end === -1 ? raw : raw.subarray(0, end)
    return new TextDecoder().decode(sliced).trim()
  }

  return ''
}

export function decodeAbiUint(hex: string): bigint {
  if (!hex || typeof hex !== 'string' || hex === '0x') return 0n
  try {
    return BigInt(hex)
  } catch {
    return 0n
  }
}

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs: number, fetchImpl: typeof fetch): Promise<unknown> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const resp = await fetchImpl(url, {
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    })
    if (!resp.ok) return null
    return await resp.json()
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function discoverExplorerTokens(
  chain: SaralChainConfig,
  ownerAddress: string,
  { timeoutMs = 5000, fetchImpl = globalThis.fetch.bind(globalThis) }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<DiscoveredToken[]> {
  if (!chain.explorerApiUrl || !ownerAddress) return []
  const base = chain.explorerApiUrl.replace(/\/+$/, '')
  const url = `${base}?module=account&action=tokenlist&address=${encodeURIComponent(ownerAddress)}`
  const json = (await fetchJsonWithTimeout(url, { method: 'GET' }, timeoutMs, fetchImpl)) as { result?: unknown } | null
  const list = json && Array.isArray(json.result) ? json.result : []
  const out: DiscoveredToken[] = []

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const tokenType = String(rec.type || 'ERC-20').toUpperCase()
    if (tokenType === 'ERC-721' || tokenType === 'ERC-1155') continue
    const addr = String(rec.contractAddress || '').trim()
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) continue
    const decimalsRaw = Number(rec.decimals)
    const decimals = Number.isInteger(decimalsRaw) && decimalsRaw >= 0 && decimalsRaw <= 36 ? decimalsRaw : 18
    const symbol = String(rec.symbol || 'TOKEN').trim().slice(0, 24)
    const name = String(rec.name || symbol).trim().slice(0, 64)
    let rawBalance = '0'
    try {
      rawBalance = BigInt(String(rec.balance || '0')).toString()
    } catch {
      rawBalance = '0'
    }
    out.push({
      address: addr,
      symbol,
      name,
      decimals,
      priceSymbol: chain.isTestnet ? undefined : symbol,
      rawBalance,
      source: 'explorer',
    })
  }
  return out
}

async function ethCall(
  rpcUrls: string[],
  to: string,
  data: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<string> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] })
  let lastError = 'RPC call failed'
  for (const url of rpcUrls) {
    if (!/^https?:\/\//.test(url)) continue
    const json = (await fetchJsonWithTimeout(
      url,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body },
      timeoutMs,
      fetchImpl
    )) as { result?: string; error?: { message?: string } } | null
    if (!json) continue
    if (json.error) {
      lastError = json.error.message || 'Contract call reverted'
      continue
    }
    if (typeof json.result === 'string') return json.result
  }
  throw new Error(lastError)
}

export async function fetchTokenMetadata(
  rpcUrls: string[],
  tokenAddress: string,
  ownerAddress?: string,
  { timeoutMs = 5000, fetchImpl = globalThis.fetch.bind(globalThis) }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<SaralTokenConfig & { rawBalance: string }> {
  const cleanAddr = tokenAddress.trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(cleanAddr)) {
    throw new Error('Enter a valid ERC-20 contract address (0x...).')
  }
  const [symbolHex, decimalsHex, nameHex, balanceHex] = await Promise.all([
    ethCall(rpcUrls, cleanAddr, ERC20_SELECTORS.symbol, timeoutMs, fetchImpl),
    ethCall(rpcUrls, cleanAddr, ERC20_SELECTORS.decimals, timeoutMs, fetchImpl),
    ethCall(rpcUrls, cleanAddr, ERC20_SELECTORS.name, timeoutMs, fetchImpl).catch(() => '0x'),
    ownerAddress && /^0x[0-9a-fA-F]{40}$/.test(ownerAddress)
      ? ethCall(
          rpcUrls,
          cleanAddr,
          `${ERC20_SELECTORS.balanceOf}${ownerAddress.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`,
          timeoutMs,
          fetchImpl
        ).catch(() => '0x0')
      : Promise.resolve('0x0'),
  ])

  const symbol = decodeAbiString(symbolHex)
  if (!symbol) {
    throw new Error('Contract does not look like a standard ERC-20 token.')
  }
  const decimalsNum = Number(decodeAbiUint(decimalsHex))
  const decimals = Number.isInteger(decimalsNum) && decimalsNum >= 0 && decimalsNum <= 36 ? decimalsNum : 18
  const name = decodeAbiString(nameHex) || symbol
  const rawBalance = decodeAbiUint(balanceHex).toString()

  return {
    address: cleanAddr,
    symbol: symbol.slice(0, 24),
    name: name.slice(0, 64),
    decimals,
    priceSymbol: symbol.slice(0, 24),
    rawBalance,
  }
}

export function loadCustomTokens(storageKey = 'saral_embed_custom_tokens_v1'): Record<number, SaralTokenConfig[]> {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<number, SaralTokenConfig[]>) : {}
  } catch {
    return {}
  }
}

export function saveCustomTokens(tokensByChain: Record<number, SaralTokenConfig[]>, storageKey = 'saral_embed_custom_tokens_v1'): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(tokensByChain))
  } catch {
    // ignore storage quota errors
  }
}

