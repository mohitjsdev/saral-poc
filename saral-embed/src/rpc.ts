import { EIP1193_ERROR_CODES, SaralRpcError } from './errors.js'

export interface RpcClientOptions {
  rpcUrls: string[]
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export class ReadOnlyRpcClient {
  private rpcUrls: string[]
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private nextId = 1

  constructor(options: RpcClientOptions) {
    this.rpcUrls = options.rpcUrls.filter((u) => /^https?:\/\//.test(u))
    this.timeoutMs = options.timeoutMs ?? 12_000
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  }

  setRpcUrls(urls: string[]): void {
    this.rpcUrls = urls.filter((u) => /^https?:\/\//.test(u))
  }

  async request<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
    if (this.rpcUrls.length === 0) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.DISCONNECTED, `No RPC URL configured for ${method}`)
    }

    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: this.nextId++,
      method,
      params,
    })

    let lastError: unknown
    for (const url of this.rpcUrls) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null
      try {
        const response = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          ...(controller ? { signal: controller.signal } : {}),
        })
        if (!response.ok) {
          throw new Error(`RPC HTTP ${response.status} from ${url}`)
        }
        const data = (await response.json()) as { result?: T; error?: { code?: number; message?: string; data?: unknown } }
        if (data.error) {
          throw new SaralRpcError(
            typeof data.error.code === 'number' ? data.error.code : EIP1193_ERROR_CODES.INTERNAL_ERROR,
            data.error.message || 'JSON-RPC error',
            data.error.data
          )
        }
        return data.result as T
      } catch (err) {
        if (err instanceof SaralRpcError) throw err
        lastError = err
      } finally {
        if (timer) clearTimeout(timer)
      }
    }

    throw new SaralRpcError(
      EIP1193_ERROR_CODES.DISCONNECTED,
      lastError instanceof Error ? lastError.message : 'All configured RPC endpoints failed'
    )
  }
}

