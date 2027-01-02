export const SARAL_EMBED_CHANNEL = 'saral-embed:v1'

export const EMBED_MESSAGE_TYPES = {
  READY: 'READY',
  CONNECT_REQUEST: 'CONNECT_REQUEST',
  CONNECT_RESULT: 'CONNECT_RESULT',
  RPC_REQUEST: 'RPC_REQUEST',
  RPC_RESULT: 'RPC_RESULT',
  ERROR: 'ERROR',
} as const

export const UNSUPPORTED_TSS_METHODS = new Set<string>([
  'eth_decrypt',
  'eth_getEncryptionPublicKey',
  'eth_exportPrivateKey',
])

export const APPROVAL_REQUIRED_METHODS = new Set<string>([
  'eth_sendTransaction',
  'personal_sign',
  'eth_sign',
  'eth_signTypedData',
  'eth_signTypedData_v1',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
  'saral_requestUserInfo',
])

export interface EmbedEnvelope<TPayload = unknown> {
  channel: typeof SARAL_EMBED_CHANNEL
  type: string
  requestId: string
  timestamp: number
  payload?: TPayload
  error?: { code: number; message: string; data?: unknown }
}

export function normalizeOrigin(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return ''
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return parsed.origin
  } catch {
    return ''
  }
}

export function createRequestId(prefix = 'saral'): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export function buildEnvelope<TPayload>(type: string, requestId: string, payload?: TPayload): EmbedEnvelope<TPayload> {
  const envelope: EmbedEnvelope<TPayload> = {
    channel: SARAL_EMBED_CHANNEL,
    type,
    requestId,
    timestamp: Date.now(),
  }
  if (payload !== undefined) {
    envelope.payload = payload
  }
  return envelope
}

export function isValidEnvelope(data: unknown): data is EmbedEnvelope {
  if (!data || typeof data !== 'object') return false
  const record = data as Record<string, unknown>
  if (record.channel !== SARAL_EMBED_CHANNEL) return false
  if (typeof record.type !== 'string' || !record.type) return false
  if (typeof record.requestId !== 'string' || record.requestId.length < 4 || record.requestId.length > 128) return false
  return true
}

