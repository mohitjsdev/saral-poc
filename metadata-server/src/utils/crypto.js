const { secp256k1 } = require('@noble/curves/secp256k1')
const { keccak_256: keccak256 } = require('@noble/hashes/sha3')
const { NAMESPACE_RE, REQUIRE_AUTH, SIG_MAX_AGE_SEC } = require('../config/env')

function createHttpError(message, status) {
  const err = new Error(message)
  err.status = status
  return err
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`
  }
  const keys = Object.keys(value).sort()
  const pairs = []
  for (const k of keys) {
    const v = value[k]
    if (v !== undefined) {
      pairs.push(`${JSON.stringify(k)}:${stableStringify(v)}`)
    }
  }
  return `{${pairs.join(',')}}`
}

function normalizeHex(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/^0x/i, '')
    .toLowerCase()
    .replace(/^0+/, '')
  return cleaned || '0'
}

function validateNamespace(ns) {
  const resolved = ns ? String(ns).trim() : 'default'
  if (!NAMESPACE_RE.test(resolved)) {
    throw createHttpError(`Invalid namespace: ${resolved}`, 400)
  }
  return resolved
}

function makeMetadataKey(body = {}) {
  const namespace = validateNamespace(body.namespace)
  return `${namespace}:${normalizeHex(body.pub_key_X)}:${normalizeHex(body.pub_key_Y)}`
}

function decodeSignatureForVerify(sigRaw) {
  let buf
  if (Array.isArray(sigRaw) && sigRaw.length >= 64 && sigRaw.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    buf = Buffer.from(sigRaw)
  } else if (typeof sigRaw === 'string' && sigRaw.trim()) {
    const trimmed = sigRaw.trim()
    const cleanHex = trimmed.replace(/^0x/i, '')
    if (/^[0-9a-fA-F]+$/.test(cleanHex) && cleanHex.length % 2 === 0 && cleanHex.length >= 128) {
      buf = Buffer.from(cleanHex, 'hex')
    } else {
      buf = Buffer.from(trimmed, 'base64')
    }
  } else {
    return null
  }
  if (buf.length === 64 || buf.length === 65) {
    return new Uint8Array(buf.subarray(0, 64))
  }
  // DER-encoded ECDSA signature (used by @tkey/storage-layer-torus v3 & v18 acquireLock/releaseLock)
  if (buf.length >= 68 && buf.length <= 74 && buf[0] === 0x30) {
    try {
      return secp256k1.Signature.fromDER(new Uint8Array(buf)).toCompactRawBytes()
    } catch (_err) {
      return null
    }
  }
  return null
}

function isFreshTimestamp(tsSec) {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return false
  const nowSec = Math.floor(Date.now() / 1000)
  return Math.abs(nowSec - tsSec) <= SIG_MAX_AGE_SEC
}

function verifyCompactSignature(sigRaw, payload, pubBytes, label) {
  const sig64 = decodeSignatureForVerify(sigRaw)
  if (!sig64) {
    throw createHttpError(`Malformed ${label} signature`, 401)
  }
  const msgHash = keccak256(Buffer.from(stableStringify(payload), 'utf8'))
  let ok = false
  try {
    ok = secp256k1.verify(sig64, msgHash, pubBytes, { prehash: false, lowS: false })
  } catch (_err) {
    ok = false
  }
  if (!ok) {
    throw createHttpError(`Invalid ${label} signature`, 401)
  }
}

function verifyMetadataSignature(item) {
  if (!REQUIRE_AUTH) return
  if (!item || typeof item !== 'object') {
    throw createHttpError('Invalid metadata item', 400)
  }
  const { pub_key_X: pubX, pub_key_Y: pubY, set_data: setData, signature } = item
  if (!pubX || !pubY || !setData || typeof setData !== 'object' || !signature) {
    throw createHttpError('Missing pub_key_X, pub_key_Y, set_data, or signature', 401)
  }
  const xClean = String(pubX).trim().replace(/^0x/i, '').toLowerCase()
  const yClean = String(pubY).trim().replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{1,64}$/.test(xClean) || !/^[0-9a-f]{1,64}$/.test(yClean)) {
    throw createHttpError('Invalid public key coordinates', 400)
  }
  const tsRaw = setData.timestamp
  const tsSec = typeof tsRaw === 'number' ? tsRaw : parseInt(String(tsRaw || '').replace(/^0x/i, ''), 16)
  if (!isFreshTimestamp(tsSec)) {
    throw createHttpError('Metadata signature timestamp expired or invalid', 401)
  }
  const pubBytes = Buffer.from(`04${xClean.padStart(64, '0')}${yClean.padStart(64, '0')}`, 'hex')
  verifyCompactSignature(signature, setData, pubBytes, 'metadata')
}

function verifyLockSignature(body) {
  if (!REQUIRE_AUTH) return
  const { key, data, signature } = body || {}
  if (!key || !data || typeof data !== 'object' || !signature) {
    throw createHttpError('Missing key, data, or signature', 401)
  }
  const keyClean = String(key).trim().replace(/^0x/i, '').toLowerCase()
  if (!/^[0-9a-f]{66}$|^[0-9a-f]{130}$/.test(keyClean)) {
    throw createHttpError('Invalid lock public key', 400)
  }
  if (!isFreshTimestamp(Number(data.timestamp))) {
    throw createHttpError('Lock signature timestamp expired or invalid', 401)
  }
  verifyCompactSignature(signature, data, Buffer.from(keyClean, 'hex'), 'lock')
}

module.exports = {
  createHttpError,
  stableStringify,
  normalizeHex,
  validateNamespace,
  makeMetadataKey,
  decodeSignatureForVerify,
  isFreshTimestamp,
  verifyMetadataSignature,
  verifyLockSignature,
}

