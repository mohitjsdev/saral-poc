export const EIP1193_ERROR_CODES = {
  USER_REJECTED: 4001,
  UNAUTHORIZED: 4100,
  UNSUPPORTED_METHOD: 4200,
  DISCONNECTED: 4900,
  CHAIN_DISCONNECTED: 4901,
  UNRECOGNIZED_CHAIN: 4902,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const

export class SaralRpcError extends Error {
  public readonly code: number
  public readonly data?: unknown

  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = 'SaralRpcError'
    this.code = code
    if (data !== undefined) {
      this.data = data
    }
  }
}

export function normalizeRpcError(err: unknown): SaralRpcError {
  if (err instanceof SaralRpcError) return err
  if (err && typeof err === 'object') {
    const record = err as { code?: unknown; message?: unknown; data?: unknown }
    if (typeof record.code === 'number' && typeof record.message === 'string') {
      return new SaralRpcError(record.code, record.message, record.data)
    }
    if (typeof record.message === 'string') {
      return new SaralRpcError(EIP1193_ERROR_CODES.INTERNAL_ERROR, record.message)
    }
  }
  return new SaralRpcError(EIP1193_ERROR_CODES.INTERNAL_ERROR, String(err || 'Unknown Saral wallet error'))
}

