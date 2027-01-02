function base64UrlEncode(bytes) {
  let binary = ''
  bytes.forEach((b) => {
    binary += String.fromCharCode(b)
  })
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function generateRandomNonce(byteLength = 32) {
  const bytes = new Uint8Array(byteLength)
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes)
    return base64UrlEncode(bytes)
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export async function createPkcePair() {
  const verifier = generateRandomNonce(48)
  if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
    return { codeVerifier: verifier, codeChallenge: verifier, method: 'plain' }
  }
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return {
    codeVerifier: verifier,
    codeChallenge: base64UrlEncode(new Uint8Array(digest)),
    method: 'S256',
  }
}

export function validateOAuthRedirect({ expectedVerifier, expectedNonce, returnedData }) {
  if (!returnedData || typeof returnedData !== 'object') {
    throw new Error('Malformed OAuth redirect payload')
  }
  const instanceParams = returnedData.instanceParams || {}
  if (expectedVerifier && instanceParams.verifier !== expectedVerifier) {
    throw new Error(`OAuth verifier mismatch (expected ${expectedVerifier}, got ${instanceParams.verifier || 'none'})`)
  }
  if (expectedNonce && instanceParams.instanceId !== expectedNonce) {
    throw new Error('OAuth state nonce mismatch')
  }
  return true
}
