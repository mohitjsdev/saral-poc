import {
  BSC_MAINNET,
  BSC_MAINNET_CODE,
  BSC_MAINNET_TICKER,
  BSC_TESTNET,
  BSC_TESTNET_CODE,
  BSC_TESTNET_TICKER,
  ETH_MAINNET,
  MAINNET_CODE,
  MST_CORAL_TESTNET,
  MST_CORAL_TESTNET_BLOCK_EXPLORER,
  MST_MAINNET,
  MST_MAINNET_BLOCK_EXPLORER,
  MST_MAINNET_TICKER,
  MST_TESTNET_TICKER,
} from './enums'

const MORALIS_CHAIN_MAP = {
  [BSC_MAINNET]: { chain: '0x38', ticker: BSC_MAINNET_TICKER, chainId: BSC_MAINNET_CODE },
  [BSC_TESTNET]: { chain: '0x61', ticker: BSC_TESTNET_TICKER, chainId: BSC_TESTNET_CODE },
  [ETH_MAINNET]: { chain: '0x1', ticker: 'ETH', chainId: MAINNET_CODE },
}

/**
 * Config-driven block-explorer txlist API map for Activity history.
 * MST networks use public keyless Blockscout endpoints.
 * BSC Mainnet, BSC Testnet, and ETH Mainnet use VUE_APP_MORALIS_API_KEY (or VUE_APP_ETHERSCAN_API_KEY fallback).
 */
export const NETWORK_EXPLORER_API = {
  [MST_MAINNET]: {
    provider: 'etherscan_v1',
    apiUrl: `${MST_MAINNET_BLOCK_EXPLORER}/api`,
    ticker: MST_MAINNET_TICKER,
    network: MST_MAINNET,
  },
  [MST_CORAL_TESTNET]: {
    provider: 'etherscan_v1',
    apiUrl: `${MST_CORAL_TESTNET_BLOCK_EXPLORER}/api`,
    ticker: MST_TESTNET_TICKER,
    network: MST_CORAL_TESTNET,
  },
  [BSC_MAINNET]: null,
  [BSC_TESTNET]: null,
  [ETH_MAINNET]: null,
}

export function getExplorerApiConfig(networkOrHost) {
  const isObj = networkOrHost && typeof networkOrHost === 'object'
  const host = isObj ? networkOrHost.host : networkOrHost

  if (Object.prototype.hasOwnProperty.call(NETWORK_EXPLORER_API, host)) {
    const builtIn = NETWORK_EXPLORER_API[host]
    if (builtIn) return builtIn

    const keyed = MORALIS_CHAIN_MAP[host]
    if (keyed) {
      const moralisKey = (process.env.VUE_APP_MORALIS_API_KEY || '').trim()
      if (moralisKey) {
        return {
          provider: 'moralis',
          apiUrl: 'https://deep-index.moralis.io/api/v2.2',
          chain: keyed.chain,
          apiKey: moralisKey,
          ticker: keyed.ticker,
          network: host,
        }
      }
      const etherscanKey = (process.env.VUE_APP_ETHERSCAN_API_KEY || '').trim()
      if (etherscanKey) {
        return {
          provider: 'etherscan_v2',
          apiUrl: 'https://api.etherscan.io/v2/api',
          chainId: keyed.chainId,
          apiKey: etherscanKey,
          ticker: keyed.ticker,
          network: host,
        }
      }
    }
    return null
  }

  // Dynamic fallback for custom RPC networks that specify a blockExplorer URL
  if (isObj && networkOrHost.blockExplorer) {
    const base = String(networkOrHost.blockExplorer).trim().replace(/\/+$/, '')
    if (/^https?:\/\//i.test(base)) {
      return {
        provider: 'etherscan_v1',
        apiUrl: base.endsWith('/api') ? base : `${base}/api`,
        ticker: networkOrHost.ticker || 'ETH',
        network: host,
      }
    }
  }
  return null
}
