import { AllBalancesSnapshot, fetchAllNetworkBalances, getVisibleChains } from './balances.js'
import { DEFAULT_CHAINS, SaralChainConfig, SaralTokenConfig, toChainIdHex, toChainIdNumber } from './chains.js'
import { announceEip6963Provider, EIP6963ProviderInfo } from './eip6963.js'
import { EIP1193_ERROR_CODES, SaralRpcError } from './errors.js'
import { runPopupRequest } from './popup.js'
import { PriceFeedClient } from './prices.js'
import { APPROVAL_REQUIRED_METHODS, createRequestId, EMBED_MESSAGE_TYPES, normalizeOrigin, UNSUPPORTED_TSS_METHODS } from './protocol.js'
import { RequestArguments, SaralProvider } from './provider.js'
import { ReadOnlyRpcClient } from './rpc.js'
import { fetchTokenMetadata, loadCustomTokens, saveCustomTokens } from './tokens.js'
import { SaralWalletWidget, SessionActivityItem, WidgetPillPosition } from './widget.js'

export interface SaralUserInfo {
  name: string
  email: string
  profileImage: string
  typeOfLogin: string
}

export interface ConnectResult {
  accounts: string[]
  chainId: string
  userInfo?: SaralUserInfo
}

export interface SaralEmbedOptions {
  clientId: string
  walletUrl: string
  chainId?: number | string
  rpcUrls?: string[]
  chains?: Record<number, SaralChainConfig>
  tokensByChain?: Record<number, SaralTokenConfig[]>
  autoDetectTokens?: boolean
  showWidget?: boolean
  autoOpenPanelOnConnect?: boolean
  showTestnets?: boolean
  includeLocalChain?: boolean
  priceFeedUrl?: string
  theme?: 'dark' | 'light'
  accentColor?: string
  appName?: string
  pillPosition?: WidgetPillPosition
  showFloatingPill?: boolean
  announceEip6963?: boolean
  eip6963Info?: Partial<EIP6963ProviderInfo>
  requestTimeoutMs?: number
  refreshCooldownMs?: number
  popupRunner?: typeof runPopupRequest
  fetchImpl?: typeof fetch
  windowObj?: Window
}

export class SaralEmbed {
  public readonly provider: SaralProvider
  private readonly clientId: string
  private readonly walletOrigin: string
  private readonly chains: Record<number, SaralChainConfig>
  private readonly customRpcUrlsByChain = new Map<number, string[]>()
  private readonly tokensByChain?: Record<number, SaralTokenConfig[]>
  private readonly customTokensByChain: Record<number, SaralTokenConfig[]>
  private readonly autoDetectTokens: boolean
  private readonly showWidget: boolean
  private readonly autoOpenPanelOnConnect: boolean
  private readonly showTestnets: boolean
  private readonly includeLocalChain: boolean
  private readonly refreshCooldownMs: number
  private readonly rpcClient: ReadOnlyRpcClient
  private readonly priceClient: PriceFeedClient
  private readonly popupRunner: typeof runPopupRequest
  private readonly fetchImpl?: typeof fetch
  private readonly requestTimeoutMs: number
  private readonly windowObj?: Window
  private readonly widget: SaralWalletWidget | null
  private stopEip6963: () => void = () => {}

  private accounts: string[] = []
  private currentChainIdHex: string
  private cachedUserInfo: SaralUserInfo | null = null
  private cachedSnapshot: AllBalancesSnapshot | null = null
  private lastRefreshAt = 0
  private refreshInFlight: Promise<AllBalancesSnapshot> | null = null
  private activities: SessionActivityItem[] = []

  constructor(options: SaralEmbedOptions) {
    if (!options || !options.clientId || !options.clientId.trim()) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.INVALID_PARAMS, 'SaralEmbed requires a non-empty clientId.')
    }
    const normalizedWalletOrigin = normalizeOrigin(options.walletUrl)
    if (!normalizedWalletOrigin) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.INVALID_PARAMS, `SaralEmbed received invalid walletUrl: ${options.walletUrl}`)
    }

    this.clientId = options.clientId.trim()
    this.walletOrigin = normalizedWalletOrigin
    this.chains = { ...DEFAULT_CHAINS, ...(options.chains || {}) }
    this.tokensByChain = options.tokensByChain
    this.customTokensByChain = loadCustomTokens()
    this.autoDetectTokens = options.autoDetectTokens !== false
    this.showWidget = options.showWidget !== false
    this.autoOpenPanelOnConnect = options.autoOpenPanelOnConnect !== false
    this.showTestnets = options.showTestnets !== false
    this.includeLocalChain = Boolean(options.includeLocalChain)
    this.refreshCooldownMs = options.refreshCooldownMs ?? 3000
    this.popupRunner = options.popupRunner ?? runPopupRequest
    this.fetchImpl = options.fetchImpl
    this.requestTimeoutMs = options.requestTimeoutMs ?? 180_000
    this.windowObj = options.windowObj

    const initialChainNum = options.chainId !== undefined ? toChainIdNumber(options.chainId) : 4646
    this.currentChainIdHex = toChainIdHex(initialChainNum)
    if (options.rpcUrls && options.rpcUrls.length > 0) {
      this.customRpcUrlsByChain.set(initialChainNum, [...options.rpcUrls])
    }
    const initialRpcUrls = options.rpcUrls ?? this.chains[initialChainNum]?.rpcUrls ?? []

    this.rpcClient = new ReadOnlyRpcClient({
      rpcUrls: initialRpcUrls,
      fetchImpl: options.fetchImpl,
    })

    this.priceClient = new PriceFeedClient({
      priceFeedUrl: options.priceFeedUrl,
      fetchImpl: options.fetchImpl,
    })

    this.provider = new SaralProvider((args) => this.handleRpcRequest(args))

    this.widget = this.showWidget
      ? new SaralWalletWidget({
          theme: options.theme ?? 'dark',
          accentColor: options.accentColor,
          appName: options.appName,
          pillPosition: options.pillPosition ?? 'top-right',
          showFloatingPill: options.showFloatingPill !== false,
          windowObj: options.windowObj,
          callbacks: {
            onRefresh: (force) => this.refreshBalances(force).then(() => {}),
            onSwitchChain: (chainId) => this.switchChain(chainId),
            onSendTransaction: async ({ chainId, to, valueHex, data }) => {
              if (toChainIdNumber(this.currentChainIdHex) !== chainId) {
                await this.switchChain(chainId)
              }
              const from = this.accounts[0]
              return await this.provider.request<string>({
                method: 'eth_sendTransaction',
                params: [{ from, to, value: valueHex, ...(data ? { data } : {}) }],
              })
            },
            onImportToken: (chainId, tokenAddress) => this.importCustomToken(chainId, tokenAddress),
            onOpenFullWallet: (path) => {
              this.openWallet(path)
            },
            onDisconnect: () => this.disconnect(),
          },
        })
      : null

    if (options.announceEip6963 !== false) {
      this.stopEip6963 = announceEip6963Provider(this.provider, options.eip6963Info, options.windowObj)
    }
  }

  isConnected(): boolean {
    return this.accounts.length > 0
  }

  getAccounts(): string[] {
    return [...this.accounts]
  }

  getChainId(): string {
    return this.currentChainIdHex
  }

  getAllBalances(): AllBalancesSnapshot | null {
    return this.cachedSnapshot
  }

  openPanel(): void {
    this.widget?.open()
  }

  closePanel(): void {
    this.widget?.close()
  }

  togglePanel(): void {
    this.widget?.toggle()
  }

  async refreshBalances(force = false): Promise<AllBalancesSnapshot> {
    if (!this.isConnected()) {
      return { address: '', items: [], totalUsd: null, updatedAt: Date.now(), hasErrors: false }
    }
    if (this.refreshInFlight) return this.refreshInFlight
    if (!force && this.cachedSnapshot && Date.now() - this.lastRefreshAt < this.refreshCooldownMs) {
      return this.cachedSnapshot
    }

    const address = this.accounts[0]
    this.widget?.update({ loading: true })

    this.refreshInFlight = (async () => {
      try {
        const visibleChains = getVisibleChains(this.chains, {
          showTestnets: this.showTestnets,
          includeLocalChain: this.includeLocalChain,
        })
        const symbols = visibleChains.filter((c) => !c.isTestnet && c.priceSymbol).map((c) => c.priceSymbol as string)
        const prices = await this.priceClient.getPrices(symbols, force)
        const snapshot = await fetchAllNetworkBalances(address, this.chains, {
          showTestnets: this.showTestnets,
          includeLocalChain: this.includeLocalChain,
          autoDetectTokens: this.autoDetectTokens,
          tokensByChain: this.tokensByChain,
          customTokensByChain: this.customTokensByChain,
          fetchImpl: this.fetchImpl,
          prices,
        })
        this.cachedSnapshot = snapshot
        this.lastRefreshAt = Date.now()
        this.widget?.update({ snapshot, loading: false })
        return snapshot
      } finally {
        this.refreshInFlight = null
        this.widget?.update({ loading: false })
      }
    })()

    return this.refreshInFlight
  }

  async connect(): Promise<string[]> {
    const requestId = createRequestId('connect')
    const result = await this.popupRunner<ConnectResult>({
      walletUrl: this.walletOrigin,
      path: '/embed/connect',
      clientId: this.clientId,
      requestId,
      timeoutMs: this.requestTimeoutMs,
      windowObj: this.windowObj,
    })

    if (!result || !Array.isArray(result.accounts) || result.accounts.length === 0) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.UNAUTHORIZED, 'No account returned by Saral Wallet.')
    }

    this.accounts = result.accounts.map((addr) => String(addr))
    if (result.chainId) {
      const nextChainHex = toChainIdHex(result.chainId)
      this.applyActiveChain(nextChainHex)
    }
    if (result.userInfo) {
      this.cachedUserInfo = result.userInfo
    }

    this.syncWidgetState(this.autoOpenPanelOnConnect)
    this.provider.emit('connect', { chainId: this.currentChainIdHex })
    this.provider.emit('accountsChanged', [...this.accounts])
    this.refreshBalances(true).catch(() => {})
    return [...this.accounts]
  }

  disconnect(): void {
    const hadAccounts = this.accounts.length > 0
    this.accounts = []
    this.cachedUserInfo = null
    this.cachedSnapshot = null
    this.activities = []
    this.widget?.update({ connected: false, open: false, address: '', snapshot: null, activities: [] })
    if (hadAccounts) {
      this.provider.emit('accountsChanged', [])
    }
    this.provider.emit(
      'disconnect',
      new SaralRpcError(EIP1193_ERROR_CODES.DISCONNECTED, 'Disconnected from Saral Wallet.')
    )
  }

  async getUserInfo(): Promise<SaralUserInfo> {
    if (!this.isConnected()) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.UNAUTHORIZED, 'Wallet is not connected.')
    }
    if (this.cachedUserInfo) {
      return { ...this.cachedUserInfo }
    }
    const info = await this.provider.request<SaralUserInfo>({ method: 'saral_requestUserInfo' })
    this.cachedUserInfo = info
    return { ...info }
  }

  async switchChain(chainId: number | string): Promise<void> {
    await this.provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: toChainIdHex(chainId) }],
    })
  }

  async importCustomToken(chainId: number, tokenAddress: string): Promise<SaralTokenConfig> {
    const chain = this.chains[chainId]
    if (!chain || !chain.rpcUrls || chain.rpcUrls.length === 0) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.UNRECOGNIZED_CHAIN, `Unsupported chainId: ${chainId}`)
    }
    const meta = await fetchTokenMetadata(chain.rpcUrls, tokenAddress, this.accounts[0], {
      fetchImpl: this.fetchImpl,
    })
    const existing = this.customTokensByChain[chainId] || []
    const lower = meta.address.toLowerCase()
    if (!existing.some((t) => t.address.toLowerCase() === lower)) {
      this.customTokensByChain[chainId] = [
        ...existing,
        {
          address: meta.address,
          symbol: meta.symbol,
          name: meta.name,
          decimals: meta.decimals,
          priceSymbol: meta.priceSymbol,
        },
      ]
      saveCustomTokens(this.customTokensByChain)
    }
    if (this.isConnected()) {
      await this.refreshBalances(true)
    }
    return meta
  }

  openWallet(path = '/wallet/home'): Window | null {
    const win = this.windowObj ?? (typeof window !== 'undefined' ? window : undefined)
    if (!win) return null
    const safePath = path.startsWith('/') ? path : `/${path}`
    const target = new URL(safePath, this.walletOrigin).toString()
    return win.open(target, 'saral_wallet_full', 'noopener,noreferrer')
  }

  destroy(): void {
    this.stopEip6963()
    this.widget?.destroy()
    this.provider.removeAllListeners()
  }

  private syncWidgetState(open?: boolean): void {
    if (!this.widget) return
    const visibleChains = getVisibleChains(this.chains, {
      showTestnets: this.showTestnets,
      includeLocalChain: this.includeLocalChain,
    })
    this.widget.update({
      connected: this.isConnected(),
      ...(open !== undefined ? { open } : {}),
      address: this.accounts[0] || '',
      activeChainId: toChainIdNumber(this.currentChainIdHex),
      chains: visibleChains,
      snapshot: this.cachedSnapshot,
      activities: [...this.activities],
    })
  }

  private recordActivity(type: SessionActivityItem['type'], summary: string, hash?: string): void {
    const chainId = toChainIdNumber(this.currentChainIdHex)
    const chain = this.chains[chainId]
    this.activities = [
      {
        id: createRequestId('act'),
        type,
        chainId,
        chainName: chain?.chainName || `Chain ${chainId}`,
        summary,
        hash,
        explorerUrl: chain?.blockExplorerUrls?.[0],
        timestamp: Date.now(),
      },
      ...this.activities,
    ].slice(0, 25)
    this.widget?.update({ activities: [...this.activities] })
  }

  private applyActiveChain(nextChainHex: string, customRpcUrls?: string[]): void {
    const changed = nextChainHex !== this.currentChainIdHex
    this.currentChainIdHex = nextChainHex
    const chainNum = toChainIdNumber(nextChainHex)
    if (customRpcUrls && customRpcUrls.length > 0) {
      this.customRpcUrlsByChain.set(chainNum, [...customRpcUrls])
    }
    const nextRpc =
      (customRpcUrls && customRpcUrls.length > 0 ? customRpcUrls : undefined) ??
      this.customRpcUrlsByChain.get(chainNum) ??
      this.chains[chainNum]?.rpcUrls
    if (nextRpc && nextRpc.length > 0) {
      this.rpcClient.setRpcUrls(nextRpc)
    }
    if (this.isConnected()) {
      this.widget?.update({ activeChainId: chainNum })
    }
    if (changed) {
      this.provider.emit('chainChanged', nextChainHex)
    }
  }

  private async handleRpcRequest({ method, params }: RequestArguments): Promise<unknown> {
    const normalizedParams = Array.isArray(params) ? params : params !== undefined ? [params] : []

    if (UNSUPPORTED_TSS_METHODS.has(method)) {
      throw new SaralRpcError(
        EIP1193_ERROR_CODES.UNSUPPORTED_METHOD,
        `Method ${method} is not supported on Saral TSS-only accounts.`
      )
    }

    switch (method) {
      case 'eth_accounts':
        return [...this.accounts]
      case 'eth_requestAccounts':
        return this.isConnected() ? [...this.accounts] : this.connect()
      case 'eth_chainId':
        return this.currentChainIdHex
      case 'net_version':
        return String(toChainIdNumber(this.currentChainIdHex))
      case 'eth_coinbase':
        return this.accounts[0] ?? null
      default:
        break
    }

    if (APPROVAL_REQUIRED_METHODS.has(method)) {
      if (!this.isConnected()) {
        throw new SaralRpcError(EIP1193_ERROR_CODES.UNAUTHORIZED, 'Call connect() or eth_requestAccounts before requesting approval.')
      }
      const requestId = createRequestId('rpc')
      const result = await this.popupRunner({
        walletUrl: this.walletOrigin,
        path: '/embed/approve',
        clientId: this.clientId,
        requestId,
        timeoutMs: this.requestTimeoutMs,
        windowObj: this.windowObj,
        initialMessage: {
          type: EMBED_MESSAGE_TYPES.RPC_REQUEST,
          payload: { method, params: normalizedParams },
        },
      })

      if (method === 'wallet_switchEthereumChain' && normalizedParams[0] && typeof normalizedParams[0] === 'object') {
        const arg = normalizedParams[0] as { chainId?: string | number }
        if (arg.chainId !== undefined) {
          this.applyActiveChain(toChainIdHex(arg.chainId))
          this.recordActivity('switch', `Switched to chain ${toChainIdNumber(arg.chainId)}`)
          this.refreshBalances(true).catch(() => {})
        }
      } else if (method === 'wallet_addEthereumChain' && normalizedParams[0] && typeof normalizedParams[0] === 'object') {
        const arg = normalizedParams[0] as { chainId?: string | number; chainName?: string; rpcUrls?: string[]; nativeCurrency?: { name: string; symbol: string; decimals: number } }
        if (arg.chainId !== undefined) {
          const cidNum = toChainIdNumber(arg.chainId)
          if (!this.chains[cidNum] && arg.rpcUrls && arg.rpcUrls.length > 0) {
            this.chains[cidNum] = {
              chainId: cidNum,
              chainName: arg.chainName || `Chain ${cidNum}`,
              rpcUrls: arg.rpcUrls,
              nativeCurrency: arg.nativeCurrency || { name: 'Native', symbol: 'ETH', decimals: 18 },
            }
          }
          this.applyActiveChain(toChainIdHex(arg.chainId), arg.rpcUrls)
          this.syncWidgetState()
          this.refreshBalances(true).catch(() => {})
        }
      } else if (method === 'eth_sendTransaction' && typeof result === 'string') {
        this.recordActivity('tx', 'Transaction sent', result)
        setTimeout(() => {
          this.refreshBalances(true).catch(() => {})
        }, 2000)
      } else if (method === 'personal_sign' || method === 'eth_sign' || method.startsWith('eth_signTypedData')) {
        this.recordActivity('sign', `Signed via ${method}`)
      }
      return result
    }

    // All read-only calls go straight to configured EVM RPC without opening a popup
    return this.rpcClient.request(method, normalizedParams)
  }
}
