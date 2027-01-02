import log from 'loglevel'

const IDB_NAME = 'saral_session_keystore_v1'
const IDB_VERSION = 1
const STORE_KEYS = 'wrapping_keys'
const STORE_SESSIONS = 'sessions'
const WRAPPING_KEY_ID = 'session_aes_gcm_v1'
const ACTIVE_SESSION_ID = 'active_session_v1'

function hasWebCryptoAndIdb() {
  return typeof window !== 'undefined' && Boolean(window.indexedDB) && Boolean(window.crypto && window.crypto.subtle)
}

function openSessionDb() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS)
      }
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS)
      }
    }
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () => reject(request.error || new Error('Failed to open session keystore DB')))
  })
}

function idbGet(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).get(key)
    req.addEventListener('success', () => resolve(req.result))
    req.addEventListener('error', () => reject(req.error || new Error(`IndexedDB read failed on ${storeName}`)))
  })
}

function idbPut(db, storeName, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    const req = tx.objectStore(storeName).put(value, key)
    req.addEventListener('success', () => resolve())
    req.addEventListener('error', () => reject(req.error || new Error(`IndexedDB write failed on ${storeName}`)))
  })
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    const req = tx.objectStore(storeName).delete(key)
    req.addEventListener('success', () => resolve())
    req.addEventListener('error', () => reject(req.error || new Error(`IndexedDB delete failed on ${storeName}`)))
  })
}

async function getOrCreateWrappingKey(db) {
  const existing = await idbGet(db, STORE_KEYS, WRAPPING_KEY_ID)
  if (existing) return existing
  const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  await idbPut(db, STORE_KEYS, WRAPPING_KEY_ID, key)
  return key
}

export function isSessionExpired(session, nowMs = Date.now()) {
  if (!session || typeof session !== 'object') return true
  if (session.sessionExpiresAt > 0 && nowMs >= Number(session.sessionExpiresAt)) return true
  return false
}

export async function saveEmbedSessionAsync(snapshot) {
  if (!hasWebCryptoAndIdb() || !snapshot || typeof snapshot !== 'object') return false
  if (!snapshot.selectedAddress && !snapshot.postboxKey?.privateKey) return false
  const db = await openSessionDb()
  try {
    const key = await getOrCreateWrappingKey(db)
    const iv = window.crypto.getRandomValues(new Uint8Array(12))
    const payload = {
      version: 1,
      userInfo: snapshot.userInfo || {},
      wallet: snapshot.wallet || {},
      selectedAddress: snapshot.selectedAddress || '',
      postboxKey: snapshot.postboxKey || {},
      networkType: snapshot.networkType || null,
      networkId: snapshot.networkId || 0,
      jwtToken: snapshot.jwtToken || {},
      oauthToken: snapshot.oauthToken || '',
      sessionExpiresAt: Number(snapshot.sessionExpiresAt || 0),
      lastActivityAt: Number(snapshot.lastActivityAt || Date.now()),
      updatedAt: Date.now(),
    }
    const encoded = new TextEncoder().encode(JSON.stringify(payload))
    const ciphertext = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
    await idbPut(db, STORE_SESSIONS, ACTIVE_SESSION_ID, {
      version: 1,
      iv: [...iv],
      ciphertext: [...new Uint8Array(ciphertext)],
      updatedAt: payload.updatedAt,
    })
    return true
  } catch (error) {
    log.warn('Failed to persist encrypted embed session:', error)
    return false
  } finally {
    db.close()
  }
}

export async function loadEmbedSessionAsync() {
  if (!hasWebCryptoAndIdb()) return null
  const db = await openSessionDb()
  try {
    const record = await idbGet(db, STORE_SESSIONS, ACTIVE_SESSION_ID)
    if (!record || record.version !== 1 || !Array.isArray(record.iv) || !Array.isArray(record.ciphertext)) {
      return null
    }
    const key = await idbGet(db, STORE_KEYS, WRAPPING_KEY_ID)
    if (!key) return null
    const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, new Uint8Array(record.ciphertext))
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf))
    if (isSessionExpired(parsed)) {
      await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID).catch(() => {})
      return null
    }
    return parsed
  } catch (error) {
    log.warn('Failed to decrypt embed session:', error)
    return null
  } finally {
    db.close()
  }
}

export async function clearEmbedSessionAsync() {
  if (!hasWebCryptoAndIdb()) return
  const db = await openSessionDb()
  try {
    await idbDelete(db, STORE_SESSIONS, ACTIVE_SESSION_ID)
  } catch (error) {
    log.warn('Failed to clear embed session:', error)
  } finally {
    db.close()
  }
}
