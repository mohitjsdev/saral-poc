import { MST_TESTNET, MST_TESTNET_TICKER } from './enums'

/**
 * Config-driven block-explorer txlist API map for Activity history.
 * Only networks with public Etherscan/Blockscout-compatible endpoints are listed;
 * other networks fall back gracefully to local transaction history.
 */
export const NETWORK_EXPLORER_API = {
  [MST_TESTNET]: {
    apiUrl: 'https://testnet.mstscan.com/api',
    ticker: MST_TESTNET_TICKER,
    network: MST_TESTNET,
  },
}

export function getExplorerApiConfig(networkHost) {
  const entry = NETWORK_EXPLORER_API[networkHost]
  if (!entry || !entry.apiUrl) return null
  return entry
}
