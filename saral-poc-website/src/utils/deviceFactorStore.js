import log from 'loglevel'

const DEVICE_STORAGE_PREFIX = 'torus_tss_device_v1'
const IDB_NAME = 'saral_tss_keystore_v1'
const IDB_VERSION = 1
const STORE_KEYS = 'wrapping_keys'
const STORE_DEVICES = 'device_factors'
const WRAPPING_KEY_ID = 'device_aes_gcm_v1'

export function getDeviceStorageKey(verifier, verifierId) {
  return `${DEVICE_STORAGE_PREFIX}:${verifier}:${String(verifierId || '')}`
}

function hasWebCryptoAndIdb() {
  return typeof window !== 'undefined' && Boolean(window.indexedDB) && Boolean(window.crypto && window.crypto.subtle)
}

function openKeystoreDb() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS)
      }
      if (!db.objectStoreNames.contains(STORE_DEVICES)) {
        db.createObjectStore(STORE_DEVICES)
      }
    }
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () => reject(request.error || new Error('Failed to open device keystore DB')))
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

function readLegacyLocalStorage(storageKey) {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (error) {
    log.warn('Failed to parse legacy TSS device state:', error)
    return null
  }
}

function removeLegacyLocalStorage(storageKey) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.removeItem(storageKey)
  } catch {
    // ignore storage removal errors
  }
}

export async function saveDeviceStateAsync(verifier, verifierId, data) {
  const storageKey = getDeviceStorageKey(verifier, verifierId)
  if (!hasWebCryptoAndIdb()) {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey, JSON.stringify(data))
    }
    return
  }
  const db = await openKeystoreDb()
  try {
    const key = await getOrCreateWrappingKey(db)
    const iv = window.crypto.getRandomValues(new Uint8Array(12))
    const encoded = new TextEncoder().encode(JSON.stringify(data))
    const ciphertext = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
    await idbPut(db, STORE_DEVICES, storageKey, {
      version: 2,
      iv: [...iv],
      ciphertext: [...new Uint8Array(ciphertext)],
      updatedAt: Date.now(),
    })
    removeLegacyLocalStorage(storageKey)
  } finally {
    db.close()
  }
}

export async function loadDeviceStateAsync(verifier, verifierId) {
  const storageKey = getDeviceStorageKey(verifier, verifierId)
  if (!hasWebCryptoAndIdb()) {
    return readLegacyLocalStorage(storageKey)
  }
  const db = await openKeystoreDb()
  try {
    const record = await idbGet(db, STORE_DEVICES, storageKey)
    if (record && record.version === 2 && Array.isArray(record.iv) && Array.isArray(record.ciphertext)) {
      const key = await idbGet(db, STORE_KEYS, WRAPPING_KEY_ID)
      if (!key) return null
      const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, key, new Uint8Array(record.ciphertext))
      const parsed = JSON.parse(new TextDecoder().decode(plainBuf))
      return parsed && typeof parsed === 'object' ? parsed : null
    }
  } catch (error) {
    log.warn('Failed to decrypt IndexedDB device state:', error)
  } finally {
    db.close()
  }

  // One-time seamless migration from legacy plaintext localStorage
  const legacy = readLegacyLocalStorage(storageKey)
  if (legacy && legacy.factorKeyHex) {
    await saveDeviceStateAsync(verifier, verifierId, legacy).catch((error) => {
      log.warn('Could not migrate legacy device state to IndexedDB:', error)
    })
    return legacy
  }
  return null
}

export async function deleteDeviceStateAsync(verifier, verifierId) {
  const storageKey = getDeviceStorageKey(verifier, verifierId)
  removeLegacyLocalStorage(storageKey)
  if (!hasWebCryptoAndIdb()) return
  const db = await openKeystoreDb()
  try {
    await idbDelete(db, STORE_DEVICES, storageKey)
  } finally {
    db.close()
  }
}

export function hasLegacyDeviceState(verifier, verifierId) {
  const legacy = readLegacyLocalStorage(getDeviceStorageKey(verifier, verifierId))
  return Boolean(legacy && legacy.factorKeyHex)
}

export async function hasDeviceStateAsync(verifier, verifierId) {
  const state = await loadDeviceStateAsync(verifier, verifierId)
  return Boolean(state && state.factorKeyHex)
}
