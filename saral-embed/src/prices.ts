export interface PriceFeedOptions {
  priceFeedUrl?: string
  cacheTtlMs?: number
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export class PriceFeedClient {
  private readonly priceFeedUrl?: string
  private readonly cacheTtlMs: number
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private cachedPrices: Record<string, number> = {}
  private cachedAt = 0

  constructor(options: PriceFeedOptions = {}) {
    this.priceFeedUrl = options.priceFeedUrl?.trim() || undefined
    this.cacheTtlMs = options.cacheTtlMs ?? 60_000
    this.timeoutMs = options.timeoutMs ?? 4000
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  }

  async getPrices(symbols: string[], forceRefresh = false): Promise<Record<string, number>> {
    if (!this.priceFeedUrl) return {}
    const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)))
    if (unique.length === 0) return {}

    if (!forceRefresh && Date.now() - this.cachedAt < this.cacheTtlMs && Object.keys(this.cachedPrices).length > 0) {
      return { ...this.cachedPrices }
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null
    try {
      const url = new URL(this.priceFeedUrl)
      url.searchParams.set('symbols', unique.join(','))
      const resp = await this.fetchImpl(url.toString(), {
        method: 'GET',
        ...(controller ? { signal: controller.signal } : {}),
      })
      if (!resp.ok) return { ...this.cachedPrices }
      const raw = (await resp.json()) as Record<string, unknown>
      const source = raw && typeof raw.prices === 'object' && raw.prices !== null ? (raw.prices as Record<string, unknown>) : raw
      const parsed: Record<string, number> = {}
      for (const [k, v] of Object.entries(source || {})) {
        const num = typeof v === 'number' ? v : Number(v)
        if (Number.isFinite(num) && num >= 0) {
          parsed[k.toUpperCase()] = num
        }
      }
      this.cachedPrices = parsed
      this.cachedAt = Date.now()
      return { ...parsed }
    } catch {
      return { ...this.cachedPrices }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}

