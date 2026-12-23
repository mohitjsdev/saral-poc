import {
  MST_CORAL_TESTNET,
  MST_CORAL_TESTNET_BLOCK_EXPLORER,
  MST_MAINNET,
  MST_MAINNET_BLOCK_EXPLORER,
  MST_MAINNET_TICKER,
  MST_TESTNET,
  MST_TESTNET_TICKER,
} from './enums'

/**
 * Config-driven block-explorer txlist API map for Activity history.
 * Only networks with public Etherscan/Blockscout-compatible endpoints are listed;
 * other networks fall back gracefully to local transaction history.
 */
export const NETWORK_EXPLORER_API = {
  [MST_MAINNET]: {
    apiUrl: `${MST_MAINNET_BLOCK_EXPLORER}/api`,
    ticker: MST_MAINNET_TICKER,
    network: MST_MAINNET,
  },
  [MST_TESTNET]: {
    apiUrl: 'https://testnet.mstscan.com/api',
    ticker: MST_TESTNET_TICKER,
    network: MST_TESTNET,
  },
  [MST_CORAL_TESTNET]: {
    apiUrl: `${MST_CORAL_TESTNET_BLOCK_EXPLORER}/api`,
    ticker: MST_TESTNET_TICKER,
    network: MST_CORAL_TESTNET,
  },
}

export function getExplorerApiConfig(networkOrHost) {
  const isObj = networkOrHost && typeof networkOrHost === 'object'
  const host = isObj ? networkOrHost.host : networkOrHost
  const entry = NETWORK_EXPLORER_API[host]
  if (entry && entry.apiUrl) return entry

  // Dynamic fallback for custom RPC networks (e.g. MST Coral Testnet) that specify a blockExplorer URL
  if (isObj && networkOrHost.blockExplorer) {
    const base = String(networkOrHost.blockExplorer).trim().replace(/\/+$/, '')
    if (/^https?:\/\//i.test(base)) {
      return {
        apiUrl: base.endsWith('/api') ? base : `${base}/api`,
        ticker: networkOrHost.ticker || 'ETH',
        network: host,
      }
    }
  }
  return null
}
