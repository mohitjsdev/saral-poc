import BigNumber from 'bignumber.js'
import { isAddress, toChecksumAddress } from 'web3-utils'

import {
  BSC_MAINNET,
  BSC_MAINNET_BLOCK_EXPLORER,
  BSC_MAINNET_URL,
  BSC_TESTNET,
  BSC_TESTNET_BLOCK_EXPLORER,
  BSC_TESTNET_URL,
  ETH_MAINNET,
  ETH_MAINNET_BLOCK_EXPLORER,
  ETH_MAINNET_URL,
  LOCALHOST,
  MAINNET,
  MST_CORAL_TESTNET,
  MST_CORAL_TESTNET_BLOCK_EXPLORER,
  MST_CORAL_TESTNET_URL,
  MST_MAINNET,
  MST_MAINNET_BLOCK_EXPLORER,
  MST_MAINNET_URL,
  SUPPORTED_NETWORK_TYPES,
} from './enums'
import { storageAvailable } from './utils'

export const CUSTOM_TOKEN_STORAGE_PREFIX = 'saral_custom_tokens_v1'
export const DEFAULT_RPC_TIMEOUT_MS = 6000
export const MAX_TOKEN_SYMBOL_LENGTH = 16
export const MAX_TOKEN_NAME_LENGTH = 64
export const MAX_TOKEN_DECIMALS = 36

const NETWORK_RPC_MAP = {
  [MST_MAINNET]: MST_MAINNET_URL,
  [MST_CORAL_TESTNET]: MST_CORAL_TESTNET_URL,
  [BSC_MAINNET]: BSC_MAINNET_URL,
  [BSC_TESTNET]: BSC_TESTNET_URL,
  [ETH_MAINNET]: ETH_MAINNET_URL,
}

const NETWORK_EXPLORER_MAP = {
  [MST_MAINNET]: MST_MAINNET_BLOCK_EXPLORER,
  [MST_CORAL_TESTNET]: MST_CORAL_TESTNET_BLOCK_EXPLORER,
  [BSC_MAINNET]: BSC_MAINNET_BLOCK_EXPLORER,
  [BSC_TESTNET]: BSC_TESTNET_BLOCK_EXPLORER,
  [ETH_MAINNET]: ETH_MAINNET_BLOCK_EXPLORER,
}

// ERC-20 function selectors (keccak256 first 4 bytes)
const SELECTOR_NAME = '0x06fdde03'
const SELECTOR_SYMBOL = '0x95d89b41'
const SELECTOR_DECIMALS = '0x313ce567'
const SELECTOR_BALANCE_OF = '0x70a08231'

export function normalizeNetworkHost(host) {
  const raw = String(host || '').trim()
  if (!raw) return ''
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : raw
}

export function makeCustomTokenId(networkHost, tokenAddress) {
  return `${normalizeNetworkHost(networkHost).toLowerCase()}:${String(tokenAddress || '').toLowerCase()}`
}

export function getCustomTokenStorageKey(walletAddress) {
  const cleaned = String(walletAddress || '')
    .trim()
    .toLowerCase()
  return `${CUSTOM_TOKEN_STORAGE_PREFIX}:${cleaned}`
}

export function sanitizeTokenText(value, maxLength) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, '') // eslint-disable-line no-control-regex
    .trim()
    .slice(0, maxLength)
}

export function parseDecimalsValue(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  if (!Number.isInteger(num) || num < 0 || num > MAX_TOKEN_DECIMALS) return null
  return num
}

export function formatTokenAmount(rawBalance, decimals = 18) {
  const safeDecimals = parseDecimalsValue(decimals) ?? 18
  const num = new BigNumber(rawBalance || '0').dividedBy(new BigNumber(10).pow(safeDecimals))
  if (!num.isFinite() || num.isZero()) return '0'
  if (num.lt(0.0001)) return num.toPrecision(3)
  return num.decimalPlaces(6, BigNumber.ROUND_DOWN).toString(10)
}

function getStorage() {
  if (storageAvailable('localStorage')) return window.localStorage
  return null
}

function normalizeStoredToken(raw) {
  if (!raw || typeof raw !== 'object') return null
  const network = normalizeNetworkHost(raw.network || raw.networkHost)
  const rawAddr = String(raw.tokenAddress || '').trim()
  if (!network || !isAddress(rawAddr)) return null
  const tokenAddress = toChecksumAddress(rawAddr)
  const decimals = parseDecimalsValue(raw.decimals)
  const symbol = sanitizeTokenText(raw.symbol, MAX_TOKEN_SYMBOL_LENGTH)
  if (!symbol || decimals === null) return null
  const name = sanitizeTokenText(raw.name, MAX_TOKEN_NAME_LENGTH) || symbol
  const id = makeCustomTokenId(network, tokenAddress)
  return {
    id,
    network,
    chainId: raw.chainId || (SUPPORTED_NETWORK_TYPES[network] && SUPPORTED_NETWORK_TYPES[network].chainId) || '',
    tokenAddress,
    name,
    symbol,
    decimals,
    logo: typeof raw.logo === 'string' && raw.logo.trim() ? raw.logo.trim() : 'eth-badge.svg',
    isCustom: true,
    addedAt: Number.isFinite(Number(raw.addedAt)) ? Number(raw.addedAt) : Date.now(),
  }
}

export function loadCustomTokens(walletAddress, storage = getStorage()) {
  if (!walletAddress || !storage) return []
  try {
    const raw = storage.getItem(getCustomTokenStorageKey(walletAddress))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set()
    const normalized = []
    parsed.forEach((item) => {
      const clean = normalizeStoredToken(item)
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id)
        normalized.push(clean)
      }
    })
    return normalized
  } catch {
    return []
  }
}

export function saveCustomTokens(walletAddress, tokens, storage = getStorage()) {
  if (!walletAddress || !storage) return []
  const seen = new Set()
  const normalized = []
  ;(Array.isArray(tokens) ? tokens : []).forEach((item) => {
    const clean = normalizeStoredToken(item)
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id)
      normalized.push(clean)
    }
  })
  storage.setItem(getCustomTokenStorageKey(walletAddress), JSON.stringify(normalized))
  return normalized
}

export function upsertCustomToken(walletAddress, tokenInput, storage = getStorage()) {
  const clean = normalizeStoredToken(tokenInput)
  if (!clean) {
    const err = new Error('Invalid custom token data')
    err.code = 'INVALID_TOKEN'
    throw err
  }
  const existing = loadCustomTokens(walletAddress, storage)
  if (existing.some((item) => item.id === clean.id)) {
    const err = new Error('This token already exists on the selected network')
    err.code = 'DUPLICATE_TOKEN'
    throw err
  }
  return saveCustomTokens(walletAddress, [...existing, clean], storage)
}

export function removeCustomToken(walletAddress, tokenId, storage = getStorage()) {
  const targetId = String(tokenId || '').toLowerCase()
  const existing = loadCustomTokens(walletAddress, storage)
  const filtered = existing.filter((item) => item.id !== targetId)
  return saveCustomTokens(walletAddress, filtered, storage)
}

export function resolveRpcUrlForNetwork(networkOrHost, supportedNetworks = {}) {
  const isObj = networkOrHost && typeof networkOrHost === 'object'
  const host = normalizeNetworkHost(isObj ? networkOrHost.host : networkOrHost)
  if (!host) return ''
  if (NETWORK_RPC_MAP[host]) return NETWORK_RPC_MAP[host]
  if (isObj && networkOrHost.rpcUrl && /^https?:\/\//i.test(networkOrHost.rpcUrl)) {
    return networkOrHost.rpcUrl
  }
  const known = supportedNetworks && supportedNetworks[host]
  if (known && known.rpcUrl && /^https?:\/\//i.test(known.rpcUrl)) {
    return known.rpcUrl
  }
  if (/^https?:\/\//i.test(host)) return host
  return ''
}

export function getSelectableNetworks(supportedNetworks = {}) {
  const builtIn = [
    SUPPORTED_NETWORK_TYPES[MST_MAINNET],
    SUPPORTED_NETWORK_TYPES[MST_CORAL_TESTNET],
    SUPPORTED_NETWORK_TYPES[BSC_MAINNET],
    SUPPORTED_NETWORK_TYPES[BSC_TESTNET],
    SUPPORTED_NETWORK_TYPES[ETH_MAINNET],
  ].filter(Boolean)
  const custom = Object.values(supportedNetworks || {}).filter(
    (n) => n && n.host && n.host !== MAINNET && n.host !== LOCALHOST && !SUPPORTED_NETWORK_TYPES[n.host] && /^https?:\/\//i.test(n.host)
  )
  return [...builtIn, ...custom].map((n) => ({
    ...n,
    host: normalizeNetworkHost(n.host),
    rpcUrl: resolveRpcUrlForNetwork(n, supportedNetworks),
  }))
}

export function getTokenExplorerUrl(networkOrHost, tokenAddress, supportedNetworks = {}) {
  if (!tokenAddress || !isAddress(tokenAddress)) return ''
  const isObj = networkOrHost && typeof networkOrHost === 'object'
  const host = normalizeNetworkHost(isObj ? networkOrHost.host : networkOrHost)
  const base =
    NETWORK_EXPLORER_MAP[host] ||
    (isObj && networkOrHost.blockExplorer) ||
    (supportedNetworks && supportedNetworks[host] && supportedNetworks[host].blockExplorer) ||
    ''
  if (!base || !/^https?:\/\//i.test(base)) return ''
  return `${String(base).trim().replace(/\/+$/, '')}/token/${toChecksumAddress(tokenAddress)}`
}

export function decodeAbiStringResult(hexData) {
  if (typeof hexData !== 'string') return ''
  const clean = hexData.trim().replace(/^0x/i, '')
  if (!clean || clean.length < 64 || !/^[\dA-Fa-f]+$/.test(clean)) return ''

  try {
    // Dynamic ABI string: offset (32 bytes) + length (32 bytes) + UTF-8 bytes
    if (clean.length >= 128) {
      const offset = Number.parseInt(clean.slice(0, 64), 16)
      if (offset === 32) {
        const length = Number.parseInt(clean.slice(64, 128), 16)
        const strStart = 128
        const strEnd = strStart + length * 2
        if (length >= 0 && length <= 256 && strEnd <= clean.length) {
          const strHex = clean.slice(strStart, strEnd)
          return Buffer.from(strHex, 'hex').toString('utf8').replace(/\0/g, '').trim()
        }
      }
    }

    // Legacy non-standard bytes32 return (e.g. MKR)
    if (clean.length === 64) {
      const raw = Buffer.from(clean, 'hex')
      const zeroIdx = raw.indexOf(0)
      const slice = zeroIdx >= 0 ? raw.subarray(0, zeroIdx) : raw
      const decoded = slice.toString('utf8').trim()
      if (/^[\u0020-\u007E]+$/.test(decoded)) return decoded
    }
  } catch {
    return ''
  }
  return ''
}

export function decodeAbiUintResult(hexData) {
  if (typeof hexData !== 'string') return null
  const clean = hexData.trim().replace(/^0x/i, '')
  if (!clean || clean.length < 64 || !/^[\dA-Fa-f]+$/.test(clean)) return null
  try {
    return new BigNumber(clean.slice(0, 64), 16)
  } catch {
    return null
  }
}

export function encodeBalanceOfCall(userAddress) {
  const clean = String(userAddress || '')
    .trim()
    .replace(/^0x/i, '')
    .toLowerCase()
  return `${SELECTOR_BALANCE_OF}${clean.padStart(64, '0')}`
}

async function rpcCall(rpcUrl, method, params, timeoutMs = DEFAULT_RPC_TIMEOUT_MS, fetchImpl = fetch) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const resp = await fetchImpl(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      ...(controller ? { signal: controller.signal } : {}),
    })
    if (!resp.ok) {
      const err = new Error(`RPC HTTP ${resp.status}`)
      err.code = 'RPC_ERROR'
      throw err
    }
    const json = await resp.json()
    if (json && json.error) {
      const err = new Error(json.error.message || 'RPC call reverted')
      err.code = 'RPC_CALL_ERROR'
      throw err
    }
    return json ? json.result : null
  } catch (error) {
    if (error && error.name === 'AbortError') {
      const timeoutErr = new Error('RPC request timed out')
      timeoutErr.code = 'RPC_ERROR'
      throw timeoutErr
    }
    if (error && error.code) throw error
    const netErr = new Error(error?.message || 'Network request failed')
    netErr.code = 'RPC_ERROR'
    throw netErr
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function ethCallOptional(rpcUrl, to, data, timeoutMs, fetchImpl) {
  try {
    return await rpcCall(rpcUrl, 'eth_call', [{ to, data }, 'latest'], timeoutMs, fetchImpl)
  } catch (error) {
    if (error && error.code === 'RPC_ERROR') throw error
    return null
  }
}

export async function fetchErc20MetadataAndBalance({ rpcUrl, contractAddress, userAddress, timeoutMs = DEFAULT_RPC_TIMEOUT_MS, fetchImpl = fetch }) {
  if (!isAddress(String(contractAddress || '').trim())) {
    const err = new Error('Invalid contract address')
    err.code = 'INVALID_ADDRESS'
    throw err
  }
  if (!rpcUrl || !/^https?:\/\//i.test(rpcUrl)) {
    const err = new Error('RPC URL unavailable for selected network')
    err.code = 'RPC_ERROR'
    throw err
  }

  const checksumAddress = toChecksumAddress(String(contractAddress).trim())
  const code = await rpcCall(rpcUrl, 'eth_getCode', [checksumAddress, 'latest'], timeoutMs, fetchImpl)
  if (!code || code === '0x' || code === '0x0') {
    const err = new Error('No contract deployed at this address on the selected network')
    err.code = 'NOT_CONTRACT'
    throw err
  }

  const hasUserAddress = isAddress(String(userAddress || '').trim())
  const balanceCallData = hasUserAddress ? encodeBalanceOfCall(userAddress) : null

  const [balanceHex, decimalsHex, symbolHex, nameHex] = await Promise.all([
    balanceCallData ? ethCallOptional(rpcUrl, checksumAddress, balanceCallData, timeoutMs, fetchImpl) : Promise.resolve('0x0'),
    ethCallOptional(rpcUrl, checksumAddress, SELECTOR_DECIMALS, timeoutMs, fetchImpl),
    ethCallOptional(rpcUrl, checksumAddress, SELECTOR_SYMBOL, timeoutMs, fetchImpl),
    ethCallOptional(rpcUrl, checksumAddress, SELECTOR_NAME, timeoutMs, fetchImpl),
  ])

  const parsedBalance = balanceHex ? decodeAbiUintResult(balanceHex) : null
  if (hasUserAddress && parsedBalance === null) {
    const err = new Error('Contract does not implement ERC-20 balanceOf')
    err.code = 'NOT_ERC20'
    throw err
  }

  const parsedDecimalsBn = decimalsHex ? decodeAbiUintResult(decimalsHex) : null
  const decimals = parsedDecimalsBn !== null ? parseDecimalsValue(parsedDecimalsBn.toNumber()) : null
  const symbol = sanitizeTokenText(decodeAbiStringResult(symbolHex), MAX_TOKEN_SYMBOL_LENGTH)
  const name = sanitizeTokenText(decodeAbiStringResult(nameHex), MAX_TOKEN_NAME_LENGTH)
  const rawBalance = parsedBalance ? parsedBalance.toFixed(0) : '0'

  return {
    tokenAddress: checksumAddress,
    symbol,
    name,
    decimals,
    balance: rawBalance,
    computedBalance: decimals !== null ? new BigNumber(rawBalance).dividedBy(new BigNumber(10).pow(decimals)) : new BigNumber(0),
    computedBalanceRounded: formatTokenAmount(rawBalance, decimals ?? 18),
    missingMetadata: !symbol || decimals === null,
  }
}

export async function fetchCustomTokenBalancesForAddress({
  customTokens = [],
  userAddress,
  supportedNetworks = {},
  timeoutMs = DEFAULT_RPC_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  if (!userAddress || !isAddress(userAddress) || !Array.isArray(customTokens) || customTokens.length === 0) {
    return {}
  }

  const settled = await Promise.allSettled(
    customTokens.map(async (token) => {
      const rpcUrl = resolveRpcUrlForNetwork(token.network, supportedNetworks)
      if (!rpcUrl) return null
      const balanceHex = await rpcCall(
        rpcUrl,
        'eth_call',
        [{ to: token.tokenAddress, data: encodeBalanceOfCall(userAddress) }, 'latest'],
        timeoutMs,
        fetchImpl
      )
      const parsed = decodeAbiUintResult(balanceHex)
      if (parsed === null) return null
      const rawBalance = parsed.toFixed(0)
      return {
        id: token.id,
        balance: rawBalance,
        updatedAt: Date.now(),
      }
    })
  )

  const balancesMap = {}
  settled.forEach((entry) => {
    if (entry.status === 'fulfilled' && entry.value && entry.value.id) {
      balancesMap[entry.value.id] = entry.value.balance
    }
  })
  return balancesMap
}
