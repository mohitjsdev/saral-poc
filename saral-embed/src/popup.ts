import { EIP1193_ERROR_CODES, SaralRpcError } from './errors.js'
import { buildEnvelope, EMBED_MESSAGE_TYPES, isValidEnvelope, normalizeOrigin } from './protocol.js'

export interface PopupRequestOptions {
  walletUrl: string
  path: '/embed/connect' | '/embed/approve'
  clientId: string
  requestId: string
  initialMessage?: { type: string; payload?: unknown }
  timeoutMs?: number
  width?: number
  height?: number
  windowObj?: Window
}

export function buildPopupUrl({
  walletUrl,
  path,
  clientId,
  requestId,
  callerOrigin,
}: {
  walletUrl: string
  path: string
  clientId: string
  requestId: string
  callerOrigin: string
}): string {
  const url = new URL(path, walletUrl)
  url.searchParams.set('origin', callerOrigin)
  url.searchParams.set('clientId', clientId)
  url.searchParams.set('requestId', requestId)
  return url.toString()
}

export function openCenteredPopup(win: Window, url: string, name: string, width: number, height: number): Window | null {
  const left = Math.max(0, Math.round((win.screenX ?? 0) + ((win.outerWidth ?? width) - width) / 2))
  const top = Math.max(0, Math.round((win.screenY ?? 0) + ((win.outerHeight ?? height) - height) / 2))
  const features = `popup=yes,noopener=no,noreferrer=no,width=${width},height=${height},left=${left},top=${top}`
  return win.open(url, name, features)
}

export function runPopupRequest<TResult = unknown>(options: PopupRequestOptions): Promise<TResult> {
  const win = options.windowObj ?? (typeof window !== 'undefined' ? window : undefined)
  if (!win) {
    return Promise.reject(new SaralRpcError(EIP1193_ERROR_CODES.DISCONNECTED, 'Browser window is unavailable'))
  }

  const walletOrigin = normalizeOrigin(options.walletUrl)
  if (!walletOrigin) {
    return Promise.reject(new SaralRpcError(EIP1193_ERROR_CODES.INVALID_PARAMS, `Invalid walletUrl: ${options.walletUrl}`))
  }

  const callerOrigin = win.location.origin
  const targetUrl = buildPopupUrl({
    walletUrl: walletOrigin,
    path: options.path,
    clientId: options.clientId,
    requestId: options.requestId,
    callerOrigin,
  })

  const width = options.width ?? 440
  const height = options.height ?? 680
  const timeoutMs = options.timeoutMs ?? 180_000

  const popup = openCenteredPopup(win, targetUrl, `saral_wallet_${options.requestId}`, width, height)
  if (!popup) {
    return Promise.reject(
      new SaralRpcError(
        EIP1193_ERROR_CODES.USER_REJECTED,
        'Popup was blocked by the browser. Please allow popups for this site and click again.'
      )
    )
  }

  return new Promise<TResult>((resolve, reject) => {
    let settled = false
    let readySent = false

    const cleanup = () => {
      win.removeEventListener('message', onMessage)
      clearInterval(closePoller)
      clearTimeout(timeoutTimer)
    }

    const finishResolve = (value: TResult) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    const finishReject = (err: SaralRpcError) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== walletOrigin) return
      if (event.source !== popup) return
      if (!isValidEnvelope(event.data)) return
      if (event.data.requestId !== options.requestId) return

      if (event.data.type === EMBED_MESSAGE_TYPES.READY) {
        if (options.initialMessage && !readySent) {
          readySent = true
          popup.postMessage(
            buildEnvelope(options.initialMessage.type, options.requestId, options.initialMessage.payload),
            walletOrigin
          )
        }
        return
      }

      if (event.data.type === EMBED_MESSAGE_TYPES.ERROR) {
        const errObj = event.data.error
        finishReject(
          new SaralRpcError(
            errObj?.code ?? EIP1193_ERROR_CODES.INTERNAL_ERROR,
            errObj?.message ?? 'Saral popup returned an error',
            errObj?.data
          )
        )
        return
      }

      if (event.data.type === EMBED_MESSAGE_TYPES.CONNECT_RESULT || event.data.type === EMBED_MESSAGE_TYPES.RPC_RESULT) {
        finishResolve(event.data.payload as TResult)
      }
    }

    const closePoller = setInterval(() => {
      if (popup.closed) {
        finishReject(new SaralRpcError(EIP1193_ERROR_CODES.USER_REJECTED, 'User closed the Saral wallet popup.'))
      }
    }, 350)

    const timeoutTimer = setTimeout(() => {
      try {
        popup.close()
      } catch {
        // ignore cross-origin close restrictions
      }
      finishReject(new SaralRpcError(EIP1193_ERROR_CODES.INTERNAL_ERROR, 'Saral wallet request timed out.'))
    }, timeoutMs)

    win.addEventListener('message', onMessage)
  })
}

