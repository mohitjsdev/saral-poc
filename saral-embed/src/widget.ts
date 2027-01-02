import { AllBalancesSnapshot, filterBalancesByChain, NetworkBalanceItem, parseUnitsToHex } from './balances.js'
import { SaralChainConfig, SaralTokenConfig, toChainIdNumber } from './chains.js'
import { encodeErc20Transfer } from './tokens.js'

export interface SessionActivityItem {
  id: string
  type: 'tx' | 'sign' | 'switch'
  chainId: number
  chainName: string
  summary: string
  hash?: string
  explorerUrl?: string
  timestamp: number
}

export interface WalletWidgetCallbacks {
  onRefresh: (force?: boolean) => Promise<void>
  onSwitchChain: (chainId: number) => Promise<void>
  onSendTransaction: (params: { chainId: number; to: string; valueHex: string; data?: string; tokenAddress?: string }) => Promise<string>
  onImportToken: (chainId: number, tokenAddress: string) => Promise<SaralTokenConfig>
  onOpenFullWallet: (path: string) => void
  onDisconnect: () => void
}

export type WidgetPillPosition = 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'

export interface WalletWidgetOptions {
  theme?: 'dark' | 'light'
  accentColor?: string
  appName?: string
  pillPosition?: WidgetPillPosition
  showFloatingPill?: boolean
  windowObj?: Window
  callbacks: WalletWidgetCallbacks
}

interface WidgetState {
  connected: boolean
  open: boolean
  loading: boolean
  address: string
  activeChainId: number
  chains: SaralChainConfig[]
  snapshot: AllBalancesSnapshot | null
  tab: 'tokens' | 'activity'
  view: 'home' | 'send' | 'receive' | 'import'
  chainFilter: number | 'all'
  activities: SessionActivityItem[]
  sendChainId: number
  sendAssetId: string
  sendTo: string
  sendAmount: string
  sendBusy: boolean
  sendError: string
  sendSuccess: string
  importChainId: number
  importAddress: string
  importBusy: boolean
  importError: string
  importSuccess: string
  copied: boolean
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function shortAddr(addr: string): string {
  if (!addr || addr.length < 12) return addr
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

function formatUsd(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)
}

function getPillPositionCss(position: WidgetPillPosition): string {
  switch (position) {
    case 'top-left':
      return 'top: 20px; left: 20px;'
    case 'bottom-left':
      return 'bottom: 20px; left: 20px;'
    case 'bottom-right':
      return 'bottom: 20px; right: 20px;'
    case 'top-right':
    default:
      return 'top: 20px; right: 20px;'
  }
}

function buildStyles(isDark: boolean, accent: string, pillPosition: WidgetPillPosition): string {
  const bg = isDark ? '#090d16' : '#ffffff'
  const surface = isDark ? '#111827' : '#f1f5f9'
  const surfaceHover = isDark ? '#1b2436' : '#e2e8f0'
  const border = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)'
  const text = isDark ? '#f8fafc' : '#0f172a'
  const muted = isDark ? '#94a3b8' : '#64748b'
  const danger = '#ef4444'
  const success = '#22c55e'

  return `
    :host { all: initial; font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: ${text}; }
    * { box-sizing: border-box; }
    .pill {
      position: fixed; ${getPillPositionCss(pillPosition)} z-index: 2147483000;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 10px 14px; border-radius: 999px; border: 1px solid ${border};
      background: ${bg}; color: ${text}; cursor: pointer;
      box-shadow: 0 12px 32px rgba(0,0,0,0.35); font-size: 13px; font-weight: 600;
      transition: transform 0.15s ease, border-color 0.15s ease;
    }
    .pill:hover { transform: translateY(-1px); border-color: ${accent}; }
    .pill-dot { width: 8px; height: 8px; border-radius: 50%; background: ${success}; }
    .backdrop {
      position: fixed; inset: 0; z-index: 2147483001;
      background: rgba(2, 6, 23, 0.45); backdrop-filter: blur(2px);
    }
    .drawer {
      position: fixed; top: 0; right: 0; bottom: 0; z-index: 2147483002;
      width: 380px; max-width: 100vw; background: ${bg}; color: ${text};
      border-left: 1px solid ${border}; display: flex; flex-direction: column;
      box-shadow: -16px 0 48px rgba(0,0,0,0.45);
      animation: saralSlideIn 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes saralSlideIn { from { transform: translateX(100%); } to { transform: translateX(0); } }
    @keyframes saralSpin { to { transform: rotate(360deg); } }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 14px 16px; border-bottom: 1px solid ${border};
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .logo {
      width: 30px; height: 30px; border-radius: 9px; background: ${accent};
      color: #fff; font-weight: 800; font-size: 14px; display: inline-flex;
      align-items: center; justify-content: center; flex-shrink: 0;
    }
    .addr-btn {
      background: transparent; border: 0; color: ${text}; font-size: 13px;
      font-weight: 600; cursor: pointer; padding: 2px 4px; border-radius: 6px;
      display: inline-flex; align-items: center; gap: 6px;
    }
    .addr-btn:hover { background: ${surface}; }
    .hdr-actions { display: flex; align-items: center; gap: 6px; }
    .icon-btn {
      width: 32px; height: 32px; border-radius: 9px; border: 1px solid ${border};
      background: ${surface}; color: ${text}; cursor: pointer; font-size: 15px;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .icon-btn:hover:not(:disabled) { background: ${surfaceHover}; border-color: ${accent}; }
    .icon-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .spin { display: inline-block; animation: saralSpin 0.8s linear infinite; }
    .body { flex: 1; overflow-y: auto; padding: 16px; }
    .hero-balance { font-size: 38px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
    .hero-sub { font-size: 12px; color: ${muted}; margin-top: 6px; display: flex; align-items: center; gap: 6px; }
    .dot-active { width: 7px; height: 7px; border-radius: 50%; background: ${success}; display: inline-block; }
    .actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 18px; }
    .action-btn {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 4px; padding: 12px 8px; border-radius: 12px; border: 1px solid ${border};
      background: ${surface}; color: ${text}; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .action-btn:hover { background: ${surfaceHover}; border-color: ${accent}; }
    .action-icon { font-size: 16px; line-height: 1; }
    .tabs { display: flex; gap: 18px; border-bottom: 1px solid ${border}; margin-top: 20px; }
    .tab {
      background: transparent; border: 0; border-bottom: 2px solid transparent;
      color: ${muted}; font-size: 13px; font-weight: 700; padding: 10px 2px; cursor: pointer;
    }
    .tab.active { color: ${text}; border-bottom-color: ${accent}; }
    .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 14px 0 10px; }
    .select {
      background: ${surface}; color: ${text}; border: 1px solid ${border};
      border-radius: 999px; padding: 7px 12px; font-size: 12px; font-weight: 600;
      cursor: pointer; outline: none; max-width: 230px;
    }
    .refresh-meta { font-size: 11px; color: ${muted}; }
    .list { display: flex; flex-direction: column; gap: 6px; }
    .row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 11px 12px; border-radius: 12px; border: 1px solid transparent;
      background: transparent; cursor: pointer; width: 100%; text-align: left; color: ${text};
    }
    .row:hover { background: ${surface}; border-color: ${border}; }
    .row.is-active { background: ${surface}; border-color: ${accent}; }
    .row-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
    .net-badge {
      width: 34px; height: 34px; border-radius: 50%; color: #fff;
      font-size: 10px; font-weight: 800; display: inline-flex;
      align-items: center; justify-content: center; flex-shrink: 0;
    }
    .row-title { font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px; white-space: nowrap; }
    .row-sub { font-size: 11px; color: ${muted}; margin-top: 2px; }
    .chip {
      font-size: 9px; font-weight: 700; padding: 2px 6px; border-radius: 999px;
      background: rgba(14, 165, 233, 0.16); color: #38bdf8; text-transform: uppercase;
    }
    .chip-active { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
    .row-right { text-align: right; flex-shrink: 0; }
    .amt { font-size: 13px; font-weight: 700; }
    .fiat { font-size: 11px; color: ${muted}; margin-top: 2px; }
    .err-text { font-size: 11px; color: ${danger}; margin-top: 2px; }
    .skeleton {
      height: 56px; border-radius: 12px; background: ${surface}; opacity: 0.65;
    }
    .subview-head { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
    .subview-title { font-size: 16px; font-weight: 700; }
    .field { margin-bottom: 14px; }
    .label { display: block; font-size: 12px; color: ${muted}; margin-bottom: 6px; font-weight: 600; }
    .input {
      width: 100%; background: ${surface}; color: ${text}; border: 1px solid ${border};
      border-radius: 10px; padding: 10px 12px; font-size: 13px; outline: none;
    }
    .input:focus { border-color: ${accent}; }
    .primary-btn {
      width: 100%; background: ${accent}; color: #fff; border: 0;
      border-radius: 10px; padding: 12px; font-size: 13px; font-weight: 700; cursor: pointer;
    }
    .primary-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .secondary-btn {
      width: 100%; background: ${surface}; color: ${text}; border: 1px solid ${border};
      border-radius: 10px; padding: 10px; font-size: 12px; font-weight: 600; cursor: pointer; margin-top: 8px;
    }
    .msg-error { background: rgba(239, 68, 68, 0.14); color: #f87171; border-radius: 10px; padding: 10px; font-size: 12px; margin-bottom: 12px; word-break: break-word; }
    .msg-ok { background: rgba(34, 197, 94, 0.14); color: #4ade80; border-radius: 10px; padding: 10px; font-size: 12px; margin-bottom: 12px; word-break: break-all; }
    .addr-box {
      background: ${surface}; border: 1px solid ${border}; border-radius: 12px;
      padding: 14px; font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 12px; word-break: break-all; margin-bottom: 14px; text-align: center;
    }
    .empty { font-size: 12px; color: ${muted}; text-align: center; padding: 28px 12px; }
    .act-item {
      border: 1px solid ${border}; background: ${surface}; border-radius: 10px;
      padding: 10px 12px; margin-bottom: 8px;
    }
    .act-top { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; }
    .act-sub { font-size: 11px; color: ${muted}; margin-top: 4px; word-break: break-all; }
    .act-link { color: #60a5fa; text-decoration: none; font-size: 11px; margin-top: 4px; display: inline-block; }
    .footer {
      border-top: 1px solid ${border}; padding: 12px 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .footer-meta { font-size: 11px; color: ${muted}; }
    .disconnect-btn {
      background: transparent; color: #f87171; border: 1px solid rgba(239, 68, 68, 0.35);
      border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .disconnect-btn:hover { background: rgba(239, 68, 68, 0.12); }
    @media (max-width: 480px) {
      .drawer { width: 100vw; border-left: 0; }
    }
  `
}

export class SaralWalletWidget {
  private readonly win?: Window
  private readonly callbacks: WalletWidgetCallbacks
  private readonly isDark: boolean
  private readonly accent: string
  private readonly appName: string
  private readonly pillPosition: WidgetPillPosition
  private readonly showFloatingPill: boolean

  private hostEl: HTMLElement | null = null
  private shadow: ShadowRoot | null = null
  private containerEl: HTMLElement | null = null

  private state: WidgetState = {
    connected: false,
    open: false,
    loading: false,
    address: '',
    activeChainId: 4646,
    chains: [],
    snapshot: null,
    tab: 'tokens',
    view: 'home',
    chainFilter: 'all',
    activities: [],
    sendChainId: 4646,
    sendAssetId: 'native',
    sendTo: '',
    sendAmount: '',
    sendBusy: false,
    sendError: '',
    sendSuccess: '',
    importChainId: 4646,
    importAddress: '',
    importBusy: false,
    importError: '',
    importSuccess: '',
    copied: false,
  }

  constructor(options: WalletWidgetOptions) {
    this.win = options.windowObj ?? (typeof window !== 'undefined' ? window : undefined)
    this.callbacks = options.callbacks
    this.isDark = options.theme !== 'light'
    this.accent = options.accentColor || '#0b5cd6'
    this.appName = options.appName || 'Saral Wallet'
    this.pillPosition = options.pillPosition || 'top-right'
    this.showFloatingPill = options.showFloatingPill !== false
  }

  update(patch: Partial<WidgetState>): void {
    this.state = { ...this.state, ...patch }
    if (patch.activeChainId !== undefined && this.state.view !== 'send') {
      this.state.sendChainId = patch.activeChainId
      this.state.importChainId = patch.activeChainId
    }
    this.render()
  }

  open(): void {
    if (!this.state.connected) return
    this.state.open = true
    this.state.view = 'home'
    this.render()
  }

  close(): void {
    this.state.open = false
    this.render()
  }

  toggle(): void {
    if (this.state.open) this.close()
    else this.open()
  }

  destroy(): void {
    if (this.hostEl && this.hostEl.parentNode) {
      this.hostEl.parentNode.removeChild(this.hostEl)
    }
    this.hostEl = null
    this.shadow = null
    this.containerEl = null
  }

  private ensureMounted(): ShadowRoot | null {
    if (!this.win || !this.win.document || !this.win.document.body) return null
    if (!this.hostEl) {
      const host = this.win.document.createElement('div')
      host.setAttribute('data-saral-wallet-widget', 'true')
      const shadow = host.attachShadow({ mode: 'open' })
      const style = this.win.document.createElement('style')
      style.textContent = buildStyles(this.isDark, this.accent, this.pillPosition)
      const root = this.win.document.createElement('div')
      shadow.append(style, root)
      this.win.document.body.append(host)
      this.hostEl = host
      this.shadow = shadow
      this.containerEl = root
    }
    return this.shadow
  }

  private copyAddress(): void {
    if (!this.win || !this.state.address) return
    const nav = this.win.navigator
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      nav.clipboard.writeText(this.state.address).catch(() => {})
    }
    this.state.copied = true
    this.render()
    setTimeout(() => {
      this.state.copied = false
      this.render()
    }, 1500)
  }

  private render(): void {
    if (!this.state.connected) {
      this.destroy()
      return
    }
    if (!this.ensureMounted() || !this.win || !this.containerEl) return
    const doc = this.win.document
    this.containerEl.textContent = ''

    // Floating toggle pill when drawer is closed (skip if host app renders its own wallet button)
    if (!this.state.open) {
      if (!this.showFloatingPill) return
      const pill = el(doc, 'button', 'pill')
      pill.type = 'button'
      pill.append(el(doc, 'span', 'pill-dot'))
      pill.append(el(doc, 'span', '', shortAddr(this.state.address)))
      pill.addEventListener('click', () => this.open())
      this.containerEl.append(pill)
      return
    }

    const backdrop = el(doc, 'div', 'backdrop')
    backdrop.addEventListener('click', () => this.close())
    this.containerEl.append(backdrop)

    const drawer = el(doc, 'aside', 'drawer')
    drawer.setAttribute('aria-label', this.appName)

    drawer.append(this.buildHeader(doc))
    drawer.append(this.buildBody(doc))
    drawer.append(this.buildFooter(doc))

    this.containerEl.append(drawer)
  }

  private buildHeader(doc: Document): HTMLElement {
    const header = el(doc, 'div', 'header')
    const brand = el(doc, 'div', 'brand')
    brand.append(el(doc, 'span', 'logo', 'S'))

    const addrBtn = el(doc, 'button', 'addr-btn', this.state.copied ? 'Copied!' : shortAddr(this.state.address))
    addrBtn.type = 'button'
    addrBtn.title = 'Copy wallet address'
    addrBtn.addEventListener('click', () => this.copyAddress())
    brand.append(addrBtn)

    const actions = el(doc, 'div', 'hdr-actions')
    const refreshBtn = el(doc, 'button', 'icon-btn')
    refreshBtn.type = 'button'
    refreshBtn.title = 'Refresh all networks'
    refreshBtn.disabled = this.state.loading
    const iconSpan = el(doc, 'span', this.state.loading ? 'spin' : '', '↻')
    refreshBtn.append(iconSpan)
    refreshBtn.addEventListener('click', () => {
      this.callbacks.onRefresh(true).catch(() => {})
    })

    const closeBtn = el(doc, 'button', 'icon-btn', '×')
    closeBtn.type = 'button'
    closeBtn.title = 'Close panel'
    closeBtn.addEventListener('click', () => this.close())

    actions.append(refreshBtn, closeBtn)
    header.append(brand, actions)
    return header
  }

  private buildBody(doc: Document): HTMLElement {
    const body = el(doc, 'div', 'body')
    if (this.state.view === 'send') {
      body.append(this.buildSendView(doc))
      return body
    }
    if (this.state.view === 'receive') {
      body.append(this.buildReceiveView(doc))
      return body
    }
    if (this.state.view === 'import') {
      body.append(this.buildImportTokenView(doc))
      return body
    }

    const activeChain = this.state.chains.find((c) => c.chainId === this.state.activeChainId)
    const totalBalance = el(doc, 'div', 'hero-balance', formatUsd(this.state.snapshot?.totalUsd ?? null))
    const heroSub = el(doc, 'div', 'hero-sub')
    heroSub.append(el(doc, 'span', 'dot-active'))
    heroSub.append(el(doc, 'span', '', activeChain ? `Active: ${activeChain.chainName} (${activeChain.chainId})` : `Chain ${this.state.activeChainId}`))
    body.append(totalBalance, heroSub)

    const actions = el(doc, 'div', 'actions')
    const sendBtn = this.makeActionButton(doc, '↗', 'Send', () => {
      this.state.sendChainId = this.state.activeChainId
      this.state.sendAssetId = 'native'
      this.state.sendError = ''
      this.state.sendSuccess = ''
      this.state.view = 'send'
      this.render()
    })
    const recvBtn = this.makeActionButton(doc, '↙', 'Receive', () => {
      this.state.view = 'receive'
      this.render()
    })
    const walletBtn = this.makeActionButton(doc, '⊞', 'Full Wallet', () => {
      this.callbacks.onOpenFullWallet('/wallet/home')
    })
    actions.append(sendBtn, recvBtn, walletBtn)
    body.append(actions)

    // Tabs
    const tabs = el(doc, 'div', 'tabs')
    const tokensTab = el(doc, 'button', this.state.tab === 'tokens' ? 'tab active' : 'tab', 'Networks & Tokens')
    tokensTab.type = 'button'
    tokensTab.addEventListener('click', () => {
      this.state.tab = 'tokens'
      this.render()
    })
    const actTab = el(doc, 'button', this.state.tab === 'activity' ? 'tab active' : 'tab', 'Activity')
    actTab.type = 'button'
    actTab.addEventListener('click', () => {
      this.state.tab = 'activity'
      this.render()
    })
    tabs.append(tokensTab, actTab)
    body.append(tabs)

    if (this.state.tab === 'tokens') {
      body.append(this.buildTokensTab(doc))
    } else {
      body.append(this.buildActivityTab(doc))
    }

    return body
  }

  private makeActionButton(doc: Document, icon: string, label: string, onClick: () => void): HTMLButtonElement {
    const btn = el(doc, 'button', 'action-btn')
    btn.type = 'button'
    btn.append(el(doc, 'span', 'action-icon', icon), el(doc, 'span', '', label))
    btn.addEventListener('click', onClick)
    return btn
  }

  private buildTokensTab(doc: Document): HTMLElement {
    const wrap = el(doc, 'div')
    const toolbar = el(doc, 'div', 'toolbar')
    const select = el(doc, 'select', 'select')
    const allOpt = el(doc, 'option', '', 'All networks')
    allOpt.value = 'all'
    select.append(allOpt)

    for (const chain of this.state.chains) {
      const opt = el(doc, 'option', '', chain.chainName)
      opt.value = String(chain.chainId)
      select.append(opt)
    }
    select.value = this.state.chainFilter === 'all' ? 'all' : String(this.state.chainFilter)
    select.addEventListener('change', () => {
      const val = select.value
      this.state.chainFilter = val === 'all' ? 'all' : toChainIdNumber(val)
      this.render()
    })

    const updatedLabel = this.state.loading
      ? 'Refreshing…'
      : this.state.snapshot
        ? `Updated ${new Date(this.state.snapshot.updatedAt).toLocaleTimeString()}`
        : ''
    toolbar.append(select, el(doc, 'span', 'refresh-meta', updatedLabel))
    wrap.append(toolbar)

    const list = el(doc, 'div', 'list')
    if (this.state.loading && !this.state.snapshot) {
      for (let i = 0; i < 4; i += 1) list.append(el(doc, 'div', 'skeleton'))
      wrap.append(list)
      return wrap
    }

    const items = filterBalancesByChain(this.state.snapshot?.items || [], this.state.chainFilter)
    if (items.length === 0) {
      list.append(el(doc, 'div', 'empty', 'No networks available. Click Refresh to retry.'))
      wrap.append(list)
      return wrap
    }

    for (const item of items) {
      list.append(this.buildBalanceRow(doc, item))
    }
    wrap.append(list)

    const importBtn = el(doc, 'button', 'secondary-btn', '+ Import ERC-20 token')
    importBtn.type = 'button'
    importBtn.addEventListener('click', () => {
      this.state.importChainId = this.state.chainFilter === 'all' ? this.state.activeChainId : this.state.chainFilter
      this.state.importAddress = ''
      this.state.importError = ''
      this.state.importSuccess = ''
      this.state.view = 'import'
      this.render()
    })
    wrap.append(importBtn)
    return wrap
  }

  private buildBalanceRow(doc: Document, item: NetworkBalanceItem): HTMLElement {
    const isCurrent = item.chainId === this.state.activeChainId && !item.isToken
    const row = el(doc, 'button', isCurrent ? 'row is-active' : 'row')
    row.type = 'button'
    row.addEventListener('click', () => {
      if (item.status === 'error') {
        this.callbacks.onRefresh(true).catch(() => {})
      } else if (item.chainId !== this.state.activeChainId) {
        this.callbacks.onSwitchChain(item.chainId).catch(() => {})
      }
    })

    const left = el(doc, 'div', 'row-left')
    const badge = el(doc, 'span', 'net-badge', item.shortName)
    badge.style.backgroundColor = item.color
    const meta = el(doc, 'div')
    const title = el(doc, 'div', 'row-title', item.isToken ? item.symbol : item.chainName)
    if (item.isToken) title.append(el(doc, 'span', 'chip', 'ERC-20'))
    else if (item.isTestnet) title.append(el(doc, 'span', 'chip', 'Testnet'))
    else if (isCurrent) title.append(el(doc, 'span', 'chip chip-active', 'Active'))
    const sub = el(doc, 'div', 'row-sub', item.isToken ? item.chainName : item.symbol)
    meta.append(title, sub)
    left.append(badge, meta)

    const right = el(doc, 'div', 'row-right')
    if (item.status === 'error') {
      right.append(el(doc, 'div', 'amt', '—'), el(doc, 'div', 'err-text', 'Unavailable · Retry'))
    } else {
      right.append(el(doc, 'div', 'amt', `${item.formattedBalance} ${item.symbol}`))
      const secondary = item.isTestnet
        ? 'Testnet'
        : item.usdValue !== null && item.usdValue !== undefined
          ? formatUsd(item.usdValue)
          : `Chain ${item.chainId}`
      right.append(el(doc, 'div', 'fiat', secondary))
    }

    row.append(left, right)
    return row
  }

  private buildActivityTab(doc: Document): HTMLElement {
    const wrap = el(doc, 'div')
    if (this.state.activities.length === 0) {
      wrap.append(el(doc, 'div', 'empty', 'No transactions or signatures in this session yet.'))
    } else {
      for (const act of this.state.activities) {
        const card = el(doc, 'div', 'act-item')
        const top = el(doc, 'div', 'act-top')
        top.append(el(doc, 'span', '', act.summary), el(doc, 'span', 'refresh-meta', new Date(act.timestamp).toLocaleTimeString()))
        card.append(top, el(doc, 'div', 'act-sub', `${act.chainName}${act.hash ? ` · ${shortAddr(act.hash)}` : ''}`))
        if (act.explorerUrl && act.hash) {
          const link = el(doc, 'a', 'act-link', 'View on explorer ↗')
          link.href = `${act.explorerUrl.replace(/\/+$/, '')}/tx/${act.hash}`
          link.target = '_blank'
          link.rel = 'noreferrer noopener'
          card.append(link)
        }
        wrap.append(card)
      }
    }
    const histBtn = el(doc, 'button', 'secondary-btn', 'Open full history in Saral Wallet')
    histBtn.type = 'button'
    histBtn.addEventListener('click', () => this.callbacks.onOpenFullWallet('/wallet/history'))
    wrap.append(histBtn)
    return wrap
  }

  private buildSendView(doc: Document): HTMLElement {
    const wrap = el(doc, 'div')
    const head = el(doc, 'div', 'subview-head')
    const back = el(doc, 'button', 'icon-btn', '←')
    back.type = 'button'
    back.addEventListener('click', () => {
      this.state.view = 'home'
      this.render()
    })
    head.append(back, el(doc, 'div', 'subview-title', 'Send'))
    wrap.append(head)

    if (this.state.sendError) wrap.append(el(doc, 'div', 'msg-error', this.state.sendError))
    if (this.state.sendSuccess) wrap.append(el(doc, 'div', 'msg-ok', this.state.sendSuccess))

    const fChain = el(doc, 'div', 'field')
    fChain.append(el(doc, 'label', 'label', 'Network'))
    const chainSel = el(doc, 'select', 'input')
    for (const chain of this.state.chains) {
      const opt = el(doc, 'option', '', `${chain.chainName} (${chain.nativeCurrency.symbol})`)
      opt.value = String(chain.chainId)
      chainSel.append(opt)
    }
    chainSel.value = String(this.state.sendChainId)
    chainSel.addEventListener('change', () => {
      this.state.sendChainId = toChainIdNumber(chainSel.value)
      this.state.sendAssetId = 'native'
      this.render()
    })
    fChain.append(chainSel)

    const targetChain = this.state.chains.find((c) => c.chainId === this.state.sendChainId)
    const chainTokens = (this.state.snapshot?.items || []).filter((i) => i.chainId === this.state.sendChainId && i.isToken && i.tokenAddress)
    const fAsset = el(doc, 'div', 'field')
    fAsset.append(el(doc, 'label', 'label', 'Asset'))
    const assetSel = el(doc, 'select', 'input')
    const nativeOpt = el(doc, 'option', '', `${targetChain?.nativeCurrency.symbol || 'ETH'} (Native)`)
    nativeOpt.value = 'native'
    assetSel.append(nativeOpt)
    for (const tok of chainTokens) {
      const tokOpt = el(doc, 'option', '', `${tok.symbol} — ${tok.formattedBalance} available`)
      tokOpt.value = tok.tokenAddress!
      assetSel.append(tokOpt)
    }
    assetSel.value = this.state.sendAssetId
    assetSel.addEventListener('change', () => {
      this.state.sendAssetId = assetSel.value
    })
    fAsset.append(assetSel)

    const fTo = el(doc, 'div', 'field')
    fTo.append(el(doc, 'label', 'label', 'Recipient Address'))
    const toInput = el(doc, 'input', 'input')
    toInput.placeholder = '0x...'
    toInput.value = this.state.sendTo
    toInput.addEventListener('input', () => {
      this.state.sendTo = toInput.value
    })
    fTo.append(toInput)

    const fAmt = el(doc, 'div', 'field')
    fAmt.append(el(doc, 'label', 'label', 'Amount'))
    const amtInput = el(doc, 'input', 'input')
    amtInput.placeholder = '0.01'
    amtInput.value = this.state.sendAmount
    amtInput.addEventListener('input', () => {
      this.state.sendAmount = amtInput.value
    })
    fAmt.append(amtInput)

    const submit = el(doc, 'button', 'primary-btn', this.state.sendBusy ? 'Waiting for approval…' : 'Review & Send')
    submit.type = 'button'
    submit.disabled = this.state.sendBusy
    submit.addEventListener('click', async () => {
      this.state.sendError = ''
      this.state.sendSuccess = ''
      const to = this.state.sendTo.trim()
      if (!/^0x[0-9a-fA-F]{40}$/.test(to)) {
        this.state.sendError = 'Enter a valid recipient 0x address.'
        this.render()
        return
      }
      const selectedToken =
        this.state.sendAssetId !== 'native'
          ? chainTokens.find((t) => t.tokenAddress && t.tokenAddress.toLowerCase() === this.state.sendAssetId.toLowerCase())
          : undefined
      const decimals = selectedToken ? selectedToken.decimals : targetChain?.nativeCurrency.decimals ?? 18
      let amountHex: string
      try {
        amountHex = parseUnitsToHex(this.state.sendAmount, decimals)
      } catch (err) {
        this.state.sendError = err instanceof Error ? err.message : 'Invalid amount'
        this.render()
        return
      }
      this.state.sendBusy = true
      this.render()
      try {
        const hash = selectedToken && selectedToken.tokenAddress
          ? await this.callbacks.onSendTransaction({
              chainId: this.state.sendChainId,
              to: selectedToken.tokenAddress,
              valueHex: '0x0',
              data: encodeErc20Transfer(to, BigInt(amountHex)),
              tokenAddress: selectedToken.tokenAddress,
            })
          : await this.callbacks.onSendTransaction({ chainId: this.state.sendChainId, to, valueHex: amountHex })
        this.state.sendSuccess = `Submitted: ${hash}`
        this.state.sendAmount = ''
      } catch (err) {
        this.state.sendError = err instanceof Error ? err.message : 'Transaction rejected or failed'
      } finally {
        this.state.sendBusy = false
        this.render()
      }
    })

    wrap.append(fChain, fAsset, fTo, fAmt, submit)
    return wrap
  }

  private buildImportTokenView(doc: Document): HTMLElement {
    const wrap = el(doc, 'div')
    const head = el(doc, 'div', 'subview-head')
    const back = el(doc, 'button', 'icon-btn', '←')
    back.type = 'button'
    back.addEventListener('click', () => {
      this.state.view = 'home'
      this.render()
    })
    head.append(back, el(doc, 'div', 'subview-title', 'Import ERC-20 Token'))
    wrap.append(head)

    if (this.state.importError) wrap.append(el(doc, 'div', 'msg-error', this.state.importError))
    if (this.state.importSuccess) wrap.append(el(doc, 'div', 'msg-ok', this.state.importSuccess))

    const fChain = el(doc, 'div', 'field')
    fChain.append(el(doc, 'label', 'label', 'Network'))
    const chainSel = el(doc, 'select', 'input')
    for (const chain of this.state.chains) {
      const opt = el(doc, 'option', '', chain.chainName)
      opt.value = String(chain.chainId)
      chainSel.append(opt)
    }
    chainSel.value = String(this.state.importChainId)
    chainSel.addEventListener('change', () => {
      this.state.importChainId = toChainIdNumber(chainSel.value)
    })
    fChain.append(chainSel)

    const fAddr = el(doc, 'div', 'field')
    fAddr.append(el(doc, 'label', 'label', 'Token Contract Address'))
    const addrInput = el(doc, 'input', 'input')
    addrInput.placeholder = '0x...'
    addrInput.value = this.state.importAddress
    addrInput.addEventListener('input', () => {
      this.state.importAddress = addrInput.value
    })
    fAddr.append(addrInput)

    const submit = el(doc, 'button', 'primary-btn', this.state.importBusy ? 'Detecting token…' : 'Detect & Import')
    submit.type = 'button'
    submit.disabled = this.state.importBusy
    submit.addEventListener('click', async () => {
      this.state.importError = ''
      this.state.importSuccess = ''
      this.state.importBusy = true
      this.render()
      try {
        const imported = await this.callbacks.onImportToken(this.state.importChainId, this.state.importAddress.trim())
        this.state.importSuccess = `Added ${imported.symbol} (${imported.decimals} decimals)`
        this.state.importAddress = ''
      } catch (err) {
        this.state.importError = err instanceof Error ? err.message : 'Could not detect ERC-20 token'
      } finally {
        this.state.importBusy = false
        this.render()
      }
    })

    wrap.append(fChain, fAddr, submit)
    return wrap
  }

  private buildReceiveView(doc: Document): HTMLElement {
    const wrap = el(doc, 'div')
    const head = el(doc, 'div', 'subview-head')
    const back = el(doc, 'button', 'icon-btn', '←')
    back.type = 'button'
    back.addEventListener('click', () => {
      this.state.view = 'home'
      this.render()
    })
    head.append(back, el(doc, 'div', 'subview-title', 'Receive'))
    wrap.append(head)

    wrap.append(el(doc, 'div', 'addr-box', this.state.address))
    const copyBtn = el(doc, 'button', 'primary-btn', this.state.copied ? 'Address Copied!' : 'Copy Address')
    copyBtn.type = 'button'
    copyBtn.addEventListener('click', () => this.copyAddress())

    const fullBtn = el(doc, 'button', 'secondary-btn', 'Show QR in Full Wallet')
    fullBtn.type = 'button'
    fullBtn.addEventListener('click', () => this.callbacks.onOpenFullWallet('/wallet/home'))

    wrap.append(copyBtn, fullBtn)
    return wrap
  }

  private buildFooter(doc: Document): HTMLElement {
    const footer = el(doc, 'div', 'footer')
    footer.append(el(doc, 'span', 'footer-meta', 'Secured by Saral 3-Cluster TSS'))
    const dcBtn = el(doc, 'button', 'disconnect-btn', 'Disconnect')
    dcBtn.type = 'button'
    dcBtn.addEventListener('click', () => this.callbacks.onDisconnect())
    footer.append(dcBtn)
    return footer
  }
}

