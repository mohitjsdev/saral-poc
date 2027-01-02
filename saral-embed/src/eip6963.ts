export interface EIP6963ProviderInfo {
  uuid: string
  name: string
  icon: string
  rdns: string
}

const SARAL_ICON_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
    <rect width="64" height="64" rx="16" fill="#0B5CD6"/>
    <path d="M32 14L48 23V41L32 50L16 41V23L32 14Z" stroke="#FFFFFF" stroke-width="4" fill="none"/>
    <circle cx="32" cy="29" r="5" fill="#FFFFFF"/>
    <path d="M29 33H35L36.5 41H27.5L29 33Z" fill="#FFFFFF"/>
  </svg>`
)

export const DEFAULT_SARAL_PROVIDER_INFO: EIP6963ProviderInfo = {
  uuid: '5a7a1c0e-2b5c-4f10-9a8d-5a4a10000001',
  name: 'Saral Wallet',
  icon: `data:image/svg+xml,${SARAL_ICON_SVG}`,
  rdns: 'io.saral.wallet',
}

export function announceEip6963Provider(
  provider: unknown,
  info: Partial<EIP6963ProviderInfo> = {},
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined
): () => void {
  if (!win || typeof win.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') {
    return () => {}
  }

  const fullInfo: EIP6963ProviderInfo = {
    ...DEFAULT_SARAL_PROVIDER_INFO,
    ...info,
  }

  const announce = () => {
    win.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: Object.freeze({ info: Object.freeze(fullInfo), provider }),
      })
    )
  }

  win.addEventListener('eip6963:requestProvider', announce)
  announce()

  return () => {
    win.removeEventListener('eip6963:requestProvider', announce)
  }
}

