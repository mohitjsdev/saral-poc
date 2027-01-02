import { EIP1193_ERROR_CODES, normalizeRpcError, SaralRpcError } from './errors.js'

export interface RequestArguments {
  readonly method: string
  readonly params?: readonly unknown[] | Record<string, unknown>
}

export type ProviderEventName = 'accountsChanged' | 'chainChanged' | 'connect' | 'disconnect' | 'message'
export type ProviderListener = (...args: unknown[]) => void

export class SaralProvider {
  public readonly isSaral = true
  private readonly handler: (args: RequestArguments) => Promise<unknown>
  private readonly listeners = new Map<ProviderEventName, Set<ProviderListener>>()

  constructor(handler: (args: RequestArguments) => Promise<unknown>) {
    this.handler = handler
  }

  async request<T = unknown>(args: RequestArguments): Promise<T> {
    if (!args || typeof args.method !== 'string' || !args.method.trim()) {
      throw new SaralRpcError(EIP1193_ERROR_CODES.INVALID_PARAMS, 'Invalid EIP-1193 request: method must be a non-empty string.')
    }
    return (await this.handler(args)) as T
  }

  async enable(): Promise<string[]> {
    return this.request<string[]>({ method: 'eth_requestAccounts' })
  }

  sendAsync(
    payload: { id?: number | string; jsonrpc?: string; method: string; params?: unknown[] },
    callback: (err: SaralRpcError | null, result?: { id?: number | string; jsonrpc: string; result?: unknown; error?: SaralRpcError }) => void
  ): void {
    this.request({ method: payload.method, params: payload.params })
      .then((result) => {
        callback(null, { id: payload.id, jsonrpc: payload.jsonrpc ?? '2.0', result })
      })
      .catch((err) => {
        callback(normalizeRpcError(err))
      })
  }

  send(methodOrPayload: string | { id?: number | string; jsonrpc?: string; method: string; params?: unknown[] }, paramsOrCb?: unknown): unknown {
    if (typeof methodOrPayload === 'string') {
      return this.request({
        method: methodOrPayload,
        params: Array.isArray(paramsOrCb) ? paramsOrCb : undefined,
      })
    }
    if (typeof paramsOrCb === 'function') {
      this.sendAsync(methodOrPayload, paramsOrCb as Parameters<SaralProvider['sendAsync']>[1])
      return undefined
    }
    return this.request({ method: methodOrPayload.method, params: methodOrPayload.params })
  }

  on(event: ProviderEventName, listener: ProviderListener): this {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener)
    return this
  }

  removeListener(event: ProviderEventName, listener: ProviderListener): this {
    const set = this.listeners.get(event)
    if (set) set.delete(listener)
    return this
  }

  emit(event: ProviderEventName, ...args: unknown[]): void {
    const set = this.listeners.get(event)
    if (!set) return
    for (const listener of Array.from(set)) {
      listener(...args)
    }
  }

  removeAllListeners(): void {
    this.listeners.clear()
  }
}

