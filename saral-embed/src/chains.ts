export interface SaralChainConfig {
  chainId: number
  chainName: string
  shortName?: string
  color?: string
  isTestnet?: boolean
  isLocal?: boolean
  priceSymbol?: string
  explorerApiUrl?: string
  rpcUrls: string[]
  blockExplorerUrls?: string[]
  nativeCurrency: {
    name: string
    symbol: string
    decimals: number
  }
}

export interface SaralTokenConfig {
  address: string
  symbol: string
  name?: string
  decimals: number
  logoUrl?: string
  priceSymbol?: string
}

export const DEFAULT_CHAINS: Record<number, SaralChainConfig> = {
  4646: {
    chainId: 4646,
    chainName: 'MST Mainnet',
    shortName: 'MST',
    color: '#0b5cd6',
    isTestnet: false,
    priceSymbol: 'MSTC',
    explorerApiUrl: 'https://mstscan.com/api',
    rpcUrls: ['https://mariorpc.mstblockchain.com'],
    blockExplorerUrls: ['https://mstscan.com'],
    nativeCurrency: { name: 'MST Mainnet Coin', symbol: 'MSTC', decimals: 18 },
  },
  54635: {
    chainId: 54635,
    chainName: 'MST Coral Testnet',
    shortName: 'COR',
    color: '#0ea5e9',
    isTestnet: true,
    explorerApiUrl: 'https://coral.mstscan.com/api',
    rpcUrls: ['https://coralrpc.mstblockchain.com'],
    blockExplorerUrls: ['https://coral.mstscan.com'],
    nativeCurrency: { name: 'MST Coral Testnet Coin', symbol: 'tMSTC', decimals: 18 },
  },
  1: {
    chainId: 1,
    chainName: 'Ethereum',
    shortName: 'ETH',
    color: '#627eea',
    isTestnet: false,
    priceSymbol: 'ETH',
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
    nativeCurrency: { name: 'Ethereum', symbol: 'ETH', decimals: 18 },
  },
  56: {
    chainId: 56,
    chainName: 'BNB Smart Chain',
    shortName: 'BNB',
    color: '#f0b90b',
    isTestnet: false,
    priceSymbol: 'BNB',
    rpcUrls: ['https://bsc-dataseed.bnbchain.org'],
    blockExplorerUrls: ['https://bscscan.com'],
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  },
  97: {
    chainId: 97,
    chainName: 'BSC Testnet',
    shortName: 'tBNB',
    color: '#d97706',
    isTestnet: true,
    rpcUrls: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'],
    blockExplorerUrls: ['https://testnet.bscscan.com'],
    nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 },
  },
  5777: {
    chainId: 5777,
    chainName: 'Local Ganache',
    shortName: 'LOC',
    color: '#64748b',
    isTestnet: true,
    isLocal: true,
    rpcUrls: ['http://127.0.0.1:8545'],
    nativeCurrency: { name: 'Ethereum', symbol: 'ETH', decimals: 18 },
  },
}

export function toChainIdHex(chainId: number | string): string {
  if (typeof chainId === 'string') {
    const trimmed = chainId.trim()
    if (trimmed.startsWith('0x') || trimmed.startsWith('0X')) {
      const parsed = Number.parseInt(trimmed, 16)
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid hex chainId: ${chainId}`)
      }
      return `0x${parsed.toString(16)}`
    }
    const parsed = Number.parseInt(trimmed, 10)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error(`Invalid chainId: ${chainId}`)
    }
    return `0x${parsed.toString(16)}`
  }
  if (!Number.isFinite(chainId) || chainId <= 0) {
    throw new Error(`Invalid chainId: ${chainId}`)
  }
  return `0x${Math.floor(chainId).toString(16)}`
}

export function toChainIdNumber(chainId: number | string): number {
  return Number.parseInt(toChainIdHex(chainId), 16)
}
