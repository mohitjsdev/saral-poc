import { SaralChainConfig, SaralTokenConfig, toChainIdHex } from './chains.js'
import { DEFAULT_POPULAR_TOKENS_BY_CHAIN, discoverExplorerTokens } from './tokens.js'

export type BalanceStatus = 'ok' | 'error'

export interface NetworkBalanceItem {
  id: string
  chainId: number
  chainIdHex: string
  chainName: string
  shortName: string
  color: string
  isTestnet: boolean
  isLocal: boolean
  isToken: boolean
  tokenAddress?: string
  tokenSource?: 'explorer' | 'popular' | 'custom' | 'config'
  symbol: string
  name: string
  decimals: number
  priceSymbol?: string
  rawBalance: string
  formattedBalance: string
  status: BalanceStatus
  error?: string
  usdPrice?: number | null
  usdValue?: number | null
  explorerUrl?: string
}

export interface AllBalancesSnapshot {
  address: string
  items: NetworkBalanceItem[]
  totalUsd: number | null
  updatedAt: number
  hasErrors: boolean
}

export interface FetchAllBalancesOptions {
  showTestnets?: boolean
  includeLocalChain?: boolean
  autoDetectTokens?: boolean
  tokensByChain?: Record<number, SaralTokenConfig[]>
  customTokensByChain?: Record<number, SaralTokenConfig[]>
  timeoutMs?: number
  fetchImpl?: typeof fetch
  prices?: Record<string, number>
}

const DEFAULT_TIMEOUT_MS = 5000
const ORDERED_DEFAULT_IDS = [4646, 54635, 1, 56, 97, 5777]

export function formatUnitsBigInt(rawWei: string | bigint, decimals = 18, maxFractionDigits = 6): string {
  let value: bigint
  try {
    value = typeof rawWei === 'bigint' ? rawWei : BigInt(rawWei || '0')
  } catch {
    return '0'
  }
  if (value <= 0n) return '0'
  const safeDecimals = Math.max(0, Math.min(36, Math.floor(decimals)))
  const base = 10n ** BigInt(safeDecimals)
  const whole = value / base
  const frac = value % base
  if (frac === 0n) return whole.toString()
  const fracPadded = frac.toString().padStart(safeDecimals, '0')
  const trimmed = fracPadded.slice(0, maxFractionDigits).replace(/0+$/, '')
  if (!trimmed) return whole > 0n ? whole.toString() : '<0.000001'
  return `${whole}.${trimmed}`
}

export function parseUnitsToHex(amountStr: string, decimals = 18): string {
  const cleaned = String(amountStr || '').trim()
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error('Enter a valid positive amount.')
  }
  const [wholePart, fracPart = ''] = cleaned.split('.')
  if (fracPart.length > decimals) {
    throw new Error(`Amount cannot have more than ${decimals} decimal places.`)
  }
  const base = 10n ** BigInt(decimals)
  const whole = BigInt(wholePart || '0') * base
  const frac = fracPart ? BigInt(fracPart.padEnd(decimals, '0')) : 0n
  const total = whole + frac
  if (total <= 0n) {
    throw new Error('Amount must be greater than zero.')
  }
  return `0x${total.toString(16)}`
}

export function encodeErc20BalanceOf(ownerAddress: string): string {
  const clean = ownerAddress.replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(clean)) {
    throw new Error(`Invalid address for balanceOf: ${ownerAddress}`)
  }
  return `0x70a08231${clean.padStart(64, '0')}`
}

async function rpcCallWithTimeout(
  rpcUrls: string[],
  method: string,
  params: unknown[],
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<string> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  let lastError: unknown = new Error('No RPC URL configured')
  for (const url of rpcUrls) {
    if (!/^https?:\/\//.test(url)) continue
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        ...(controller ? { signal: controller.signal } : {}),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const json = (await response.json()) as { result?: string; error?: { message?: string } }
      if (json.error) throw new Error(json.error.message || 'RPC error')
      if (typeof json.result !== 'string') throw new Error('Invalid RPC result')
      return json.result
    } catch (err) {
      lastError = err
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('RPC unavailable')
}

export function getVisibleChains(
  chains: Record<number, SaralChainConfig>,
  { showTestnets = true, includeLocalChain = false }: { showTestnets?: boolean; includeLocalChain?: boolean } = {}
): SaralChainConfig[] {
  const list = Object.values(chains).filter((chain) => {
    if (chain.isLocal && !includeLocalChain) return false
    if (chain.isTestnet && !chain.isLocal && !showTestnets) return false
    return Array.isArray(chain.rpcUrls) && chain.rpcUrls.length > 0
  })
  return list.sort((a, b) => {
    const ai = ORDERED_DEFAULT_IDS.indexOf(a.chainId)
    const bi = ORDERED_DEFAULT_IDS.indexOf(b.chainId)
    if (ai !== -1 && bi !== -1) return ai - bi
    if (ai !== -1) return -1
    if (bi !== -1) return 1
    return a.chainId - b.chainId
  })
}

function computeUsd(rawBalance: string, decimals: number, priceSymbol: string | undefined, isTestnet: boolean, prices?: Record<string, number>) {
  if (isTestnet || !priceSymbol || !prices) {
    return { usdPrice: null, usdValue: null }
  }
  const price = prices[priceSymbol.toUpperCase()]
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
    return { usdPrice: null, usdValue: null }
  }
  try {
    const wei = BigInt(rawBalance || '0')
    const scaled = Number(wei) / 10 ** decimals
    const usdValue = Number.isFinite(scaled) ? scaled * price : 0
    return { usdPrice: price, usdValue }
  } catch {
    return { usdPrice: price, usdValue: null }
  }
}

export async function fetchAllNetworkBalances(
  address: string,
  chains: Record<number, SaralChainConfig>,
  options: FetchAllBalancesOptions = {}
): Promise<AllBalancesSnapshot> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const autoDetectTokens = options.autoDetectTokens !== false
  const visibleChains = getVisibleChains(chains, {
    showTestnets: options.showTestnets ?? true,
    includeLocalChain: options.includeLocalChain ?? false,
  })

  if (!address) {
    return { address: '', items: [], totalUsd: null, updatedAt: Date.now(), hasErrors: false }
  }

  const perChainResults = await Promise.all(
    visibleChains.map(async (chain): Promise<NetworkBalanceItem[]> => {
      const chainIdHex = toChainIdHex(chain.chainId)
      const isTestnet = Boolean(chain.isTestnet)
      const isLocal = Boolean(chain.isLocal)
      const color = chain.color || '#0b5cd6'
      const shortName = chain.shortName || chain.nativeCurrency.symbol.slice(0, 4).toUpperCase()
      const explorerUrl = chain.blockExplorerUrls?.[0]

      const nativePromise = (async (): Promise<NetworkBalanceItem> => {
        try {
          const hex = await rpcCallWithTimeout(chain.rpcUrls, 'eth_getBalance', [address, 'latest'], timeoutMs, fetchImpl)
          const raw = BigInt(hex || '0x0').toString()
          const formatted = formatUnitsBigInt(raw, chain.nativeCurrency.decimals)
          const { usdPrice, usdValue } = computeUsd(raw, chain.nativeCurrency.decimals, chain.priceSymbol, isTestnet, options.prices)
          return {
            id: `${chain.chainId}:native`,
            chainId: chain.chainId,
            chainIdHex,
            chainName: chain.chainName,
            shortName,
            color,
            isTestnet,
            isLocal,
            isToken: false,
            symbol: chain.nativeCurrency.symbol,
            name: chain.nativeCurrency.name,
            decimals: chain.nativeCurrency.decimals,
            priceSymbol: chain.priceSymbol,
            rawBalance: raw,
            formattedBalance: formatted,
            status: 'ok',
            usdPrice,
            usdValue,
            explorerUrl,
          }
        } catch (err) {
          return {
            id: `${chain.chainId}:native`,
            chainId: chain.chainId,
            chainIdHex,
            chainName: chain.chainName,
            shortName,
            color,
            isTestnet,
            isLocal,
            isToken: false,
            symbol: chain.nativeCurrency.symbol,
            name: chain.nativeCurrency.name,
            decimals: chain.nativeCurrency.decimals,
            priceSymbol: chain.priceSymbol,
            rawBalance: '0',
            formattedBalance: '0',
            status: 'error',
            error: err instanceof Error ? err.message : 'RPC unavailable',
            usdPrice: null,
            usdValue: null,
            explorerUrl,
          }
        }
      })()

      // Gather deduplicated token candidates: explorer auto-discovery + config + custom + popular
      const explorerPromise =
        autoDetectTokens && chain.explorerApiUrl
          ? discoverExplorerTokens(chain, address, { timeoutMs, fetchImpl })
          : Promise.resolve([])

      const [nativeItem, explorerTokens] = await Promise.all([nativePromise, explorerPromise])
      const tokenMap = new Map<string, NetworkBalanceItem>()

      for (const tok of explorerTokens) {
        const key = tok.address.toLowerCase()
        const { usdPrice, usdValue } = computeUsd(tok.rawBalance, tok.decimals, tok.priceSymbol, isTestnet, options.prices)
        tokenMap.set(key, {
          id: `${chain.chainId}:${key}`,
          chainId: chain.chainId,
          chainIdHex,
          chainName: chain.chainName,
          shortName: tok.symbol.slice(0, 4).toUpperCase(),
          color,
          isTestnet,
          isLocal,
          isToken: true,
          tokenAddress: tok.address,
          tokenSource: 'explorer',
          symbol: tok.symbol,
          name: tok.name || tok.symbol,
          decimals: tok.decimals,
          priceSymbol: tok.priceSymbol,
          rawBalance: tok.rawBalance,
          formattedBalance: formatUnitsBigInt(tok.rawBalance, tok.decimals),
          status: 'ok',
          usdPrice,
          usdValue,
          explorerUrl,
        })
      }

      const explicitCandidates: Array<{ token: SaralTokenConfig; source: 'config' | 'custom' | 'popular' }> = [
        ...(options.tokensByChain?.[chain.chainId] || []).map((token) => ({ token, source: 'config' as const })),
        ...(options.customTokensByChain?.[chain.chainId] || []).map((token) => ({ token, source: 'custom' as const })),
        ...(autoDetectTokens ? (DEFAULT_POPULAR_TOKENS_BY_CHAIN[chain.chainId] || []).map((token) => ({ token, source: 'popular' as const })) : []),
      ]

      const seenLower = new Set<string>(tokenMap.keys())
      const rpcTokenTasks: Promise<NetworkBalanceItem | null>[] = []

      for (const { token, source } of explicitCandidates) {
        const key = token.address.toLowerCase()
        if (seenLower.has(key)) continue
        seenLower.add(key)

        rpcTokenTasks.push(
          (async (): Promise<NetworkBalanceItem | null> => {
            try {
              const data = encodeErc20BalanceOf(address)
              const hex = await rpcCallWithTimeout(chain.rpcUrls, 'eth_call', [{ to: token.address, data }, 'latest'], timeoutMs, fetchImpl)
              const rawBig = hex && hex !== '0x' ? BigInt(hex) : 0n
              // Hide zero-balance auto-scanned popular tokens so the list stays crisp; keep config/custom tokens always visible
              if (source === 'popular' && rawBig <= 0n) return null
              const raw = rawBig.toString()
              const { usdPrice, usdValue } = computeUsd(raw, token.decimals, token.priceSymbol || token.symbol, isTestnet, options.prices)
              return {
                id: `${chain.chainId}:${key}`,
                chainId: chain.chainId,
                chainIdHex,
                chainName: chain.chainName,
                shortName: token.symbol.slice(0, 4).toUpperCase(),
                color,
                isTestnet,
                isLocal,
                isToken: true,
                tokenAddress: token.address,
                tokenSource: source,
                symbol: token.symbol,
                name: token.name || token.symbol,
                decimals: token.decimals,
                priceSymbol: token.priceSymbol || token.symbol,
                rawBalance: raw,
                formattedBalance: formatUnitsBigInt(raw, token.decimals),
                status: 'ok',
                usdPrice,
                usdValue,
                explorerUrl,
              }
            } catch (err) {
              if (source === 'popular') return null
              return {
                id: `${chain.chainId}:${key}`,
                chainId: chain.chainId,
                chainIdHex,
                chainName: chain.chainName,
                shortName: token.symbol.slice(0, 4).toUpperCase(),
                color,
                isTestnet,
                isLocal,
                isToken: true,
                tokenAddress: token.address,
                tokenSource: source,
                symbol: token.symbol,
                name: token.name || token.symbol,
                decimals: token.decimals,
                priceSymbol: token.priceSymbol || token.symbol,
                rawBalance: '0',
                formattedBalance: '0',
                status: 'error',
                error: err instanceof Error ? err.message : 'Token RPC error',
                usdPrice: null,
                usdValue: null,
                explorerUrl,
              }
            }
          })()
        )
      }

      const settledTokens = await Promise.allSettled(rpcTokenTasks)
      for (const entry of settledTokens) {
        if (entry.status === 'fulfilled' && entry.value) {
          tokenMap.set(entry.value.tokenAddress!.toLowerCase(), entry.value)
        }
      }

      return [nativeItem, ...tokenMap.values()]
    })
  )

  const items = perChainResults.flat()
  const pricedItems = items.filter((item) => typeof item.usdValue === 'number' && Number.isFinite(item.usdValue))
  const totalUsd = pricedItems.length > 0 ? pricedItems.reduce((sum, item) => sum + (item.usdValue ?? 0), 0) : null
  const hasErrors = items.some((item) => item.status === 'error')

  return {
    address,
    items,
    totalUsd,
    updatedAt: Date.now(),
    hasErrors,
  }
}

export function filterBalancesByChain(items: NetworkBalanceItem[], chainFilter: number | 'all'): NetworkBalanceItem[] {
  if (chainFilter === 'all') return items
  return items.filter((item) => item.chainId === chainFilter)
}
