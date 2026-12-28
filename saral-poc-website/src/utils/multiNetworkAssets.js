import BigNumber from 'bignumber.js'

import { formatTokenAmount, makeCustomTokenId, normalizeNetworkHost } from './customTokens'
import {
  BSC_MAINNET,
  BSC_MAINNET_URL,
  BSC_TESTNET,
  BSC_TESTNET_URL,
  ETH_MAINNET,
  ETH_MAINNET_URL,
  LOCALHOST,
  MAINNET,
  MST_CORAL_TESTNET,
  MST_CORAL_TESTNET_URL,
  MST_MAINNET,
  MST_MAINNET_URL,
  SUPPORTED_NETWORK_TYPES,
} from './enums'
import { getExplorerApiConfig } from './networkExplorer'

const NETWORK_RPC_MAP = {
  [MST_MAINNET]: MST_MAINNET_URL,
  [MST_CORAL_TESTNET]: MST_CORAL_TESTNET_URL,
  [BSC_MAINNET]: BSC_MAINNET_URL,
  [BSC_TESTNET]: BSC_TESTNET_URL,
  [ETH_MAINNET]: ETH_MAINNET_URL,
}

const REQUEST_TIMEOUT_MS = 5000

async function fetchJsonWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal })
    if (!resp.ok) return null
    return await resp.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchNativeWeiBalance(rpcUrl, address) {
  if (!rpcUrl || !address) return '0'
  const data = await fetchJsonWithTimeout(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_getBalance',
      params: [address, 'latest'],
    }),
  })
  if (!data || !data.result) return '0'
  try {
    return new BigNumber(data.result, 16).toFixed(0)
  } catch {
    return '0'
  }
}

async function fetchExplorerTokenList(network, address) {
  const explorer = getExplorerApiConfig(network)
  if (!explorer || !explorer.apiUrl || !address) return []
  const data = await fetchJsonWithTimeout(`${explorer.apiUrl}?module=account&action=tokenlist&address=${encodeURIComponent(address)}`)
  const list = data && Array.isArray(data.result) ? data.result : []
  return list
    .filter((item) => item && item.contractAddress && String(item.type || 'ERC-20').toUpperCase() !== 'ERC-721')
    .map((item) => {
      const decimals = Number(item.decimals) || 18
      const raw = String(item.balance || '0')
      const balanceNum = new BigNumber(raw).dividedBy(new BigNumber(10).pow(decimals))
      return {
        id: `${network.host}:${item.contractAddress.toLowerCase()}`,
        networkHost: network.host,
        networkName: network.networkName,
        networkObj: network,
        rpcUrl: network.rpcUrl,
        tokenAddress: item.contractAddress,
        name: item.name || item.symbol || 'Token',
        symbol: item.symbol || 'TOKEN',
        decimals,
        balance: raw,
        computedBalance: balanceNum.isFinite() ? balanceNum : new BigNumber(0),
        computedBalanceRounded: formatTokenAmount(raw, decimals),
        erc20: true,
        logo: 'eth.svg',
      }
    })
}

export function getVisibleNetworks(supportedNetworks = {}) {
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
    rpcUrl: NETWORK_RPC_MAP[n.host] || (/^https?:\/\//i.test(n.host) ? n.host : ''),
  }))
}

export async function fetchAllNetworkAssets(address, supportedNetworks = {}, vuexTokenData = {}, customTokens = [], customTokenBalances = {}) {
  if (!address) return { nativeItems: [], tokenItems: [] }
  const networks = getVisibleNetworks(supportedNetworks)
  const storeTokens = Array.isArray(vuexTokenData && vuexTokenData[address]) ? vuexTokenData[address] : []
  const safeCustomTokens = Array.isArray(customTokens) ? customTokens : []

  const results = await Promise.all(
    networks.map(async (net) => {
      const normalizedHost = normalizeNetworkHost(net.host)
      const [nativeWei, explorerTokens] = await Promise.all([fetchNativeWeiBalance(net.rpcUrl, address), fetchExplorerTokenList(net, address)])
      const nativeNum = new BigNumber(nativeWei).dividedBy(new BigNumber(10).pow(18))
      const nativeItem = {
        id: `${normalizedHost}:0x`,
        networkHost: normalizedHost,
        networkName: net.networkName,
        networkObj: net,
        rpcUrl: net.rpcUrl,
        tokenAddress: '0x',
        name: net.tickerName || net.networkName,
        symbol: net.ticker || 'ETH',
        decimals: 18,
        balance: nativeWei,
        computedBalance: nativeNum.isFinite() ? nativeNum : new BigNumber(0),
        computedBalanceRounded: formatTokenAmount(nativeWei, 18),
        erc20: false,
        isCustom: false,
        logo: net.logo || 'eth.svg',
      }

      const tokenMap = new Map()
      explorerTokens.forEach((tok) => {
        tokenMap.set(tok.tokenAddress.toLowerCase(), tok)
      })
      storeTokens
        .filter((t) => t && normalizeNetworkHost(t.network) === normalizedHost && t.tokenAddress && t.tokenAddress !== '0x')
        .forEach((t) => {
          const key = t.tokenAddress.toLowerCase()
          if (!tokenMap.has(key)) {
            const decimals = t.decimals === undefined || t.decimals === null ? 18 : Number(t.decimals)
            const raw = String(t.balance || '0')
            const num = new BigNumber(raw).dividedBy(new BigNumber(10).pow(decimals))
            tokenMap.set(key, {
              id: `${normalizedHost}:${key}`,
              networkHost: normalizedHost,
              networkName: net.networkName,
              networkObj: net,
              rpcUrl: net.rpcUrl,
              tokenAddress: t.tokenAddress,
              name: t.name || t.symbol || 'Token',
              symbol: t.symbol || 'TOKEN',
              decimals,
              balance: raw,
              computedBalance: num.isFinite() ? num : new BigNumber(0),
              computedBalanceRounded: formatTokenAmount(raw, decimals),
              erc20: true,
              isCustom: Boolean(t.isCustom),
              logo: t.logo || 'eth-badge.svg',
            })
          }
        })

      safeCustomTokens
        .filter((t) => t && normalizeNetworkHost(t.network) === normalizedHost && t.tokenAddress && t.tokenAddress !== '0x')
        .forEach((t) => {
          const key = t.tokenAddress.toLowerCase()
          const tokenId = t.id || makeCustomTokenId(normalizedHost, key)
          const existing = tokenMap.get(key)
          const decimals = t.decimals === undefined || t.decimals === null ? 18 : Number(t.decimals)
          const liveRaw =
            customTokenBalances && Object.prototype.hasOwnProperty.call(customTokenBalances, tokenId)
              ? String(customTokenBalances[tokenId])
              : undefined
          const raw = liveRaw !== undefined ? liveRaw : (existing && existing.balance) || '0'
          const num = new BigNumber(raw).dividedBy(new BigNumber(10).pow(decimals))
          tokenMap.set(key, {
            id: tokenId,
            networkHost: normalizedHost,
            networkName: net.networkName,
            networkObj: net,
            rpcUrl: net.rpcUrl,
            tokenAddress: t.tokenAddress,
            name: t.name || t.symbol || (existing && existing.name) || 'Token',
            symbol: t.symbol || (existing && existing.symbol) || 'TOKEN',
            decimals,
            balance: raw,
            computedBalance: num.isFinite() ? num : new BigNumber(0),
            computedBalanceRounded: formatTokenAmount(raw, decimals),
            erc20: true,
            isCustom: true,
            customTokenId: tokenId,
            logo: t.logo || (existing && existing.logo) || 'eth-badge.svg',
          })
        })

      return { nativeItem, tokens: [...tokenMap.values()] }
    })
  )

  return {
    nativeItems: results.map((r) => r.nativeItem),
    tokenItems: results.flatMap((r) => r.tokens),
  }
}
