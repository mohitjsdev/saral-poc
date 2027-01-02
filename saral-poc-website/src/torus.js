import randomId from '@chaitanyapotti/random-id'
import { generateJsonRPCObject, get, post } from '@toruslabs/http-helpers'
import Torus from '@toruslabs/torus.js'
import { hashPersonalMessage } from 'ethereumjs-util'
import log from 'loglevel'
import { keccak256 } from 'web3-utils'

import config from './config'
import setupMultiplex from './controllers/utils/setupMultiplex'
import onloadTorus from './onload'
import { fakeStream, selectChainId } from './utils/utils'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function kCombinations(n, k) {
  const result = []
  const combo = []
  function recurse(start) {
    if (combo.length === k) {
      result.push([...combo])
      return
    }
    for (let i = start; i < n; i += 1) {
      combo.push(i)
      recurse(i + 1)
      combo.pop()
    }
  }
  recurse(0)
  return result
}

async function lookupThreshold(endpoints, verifier, verifierId, extendedVerifierId) {
  const params = {
    verifier,
    verifier_id: verifierId.toString(),
    ...(extendedVerifierId ? { extended_verifier_id: extendedVerifierId } : {}),
  }
  const responses = await Promise.all(
    endpoints.map((endpoint) => post(endpoint, generateJsonRPCObject('VerifierLookupRequest', params)).catch(() => undefined))
  )
  const threshold = Math.floor(endpoints.length / 2) + 1
  const validResults = responses.filter((res) => res && res.result && Array.isArray(res.result.keys) && res.result.keys.length > 0)
  const assignedCount = validResults.length
  const unassignedCount = responses.filter(
    (res) => res && res.error && JSON.stringify(res.error).includes('Verifier + VerifierID has not yet been assigned')
  ).length
  const firstKey = validResults[0]?.result?.keys?.[0] || null
  return {
    assigned: assignedCount >= threshold,
    assignedAll: assignedCount === endpoints.length,
    unassigned: unassignedCount >= threshold,
    firstKey,
    nodeIndexes: endpoints.map((_, idx) => idx + 1),
  }
}

async function assignKeyLocal(endpoints, verifier, verifierId, extendedVerifierId) {
  const params = {
    verifier,
    verifier_id: verifierId.toString(),
    ...(extendedVerifierId ? { extended_verifier_id: extendedVerifierId } : {}),
  }
  const payload = generateJsonRPCObject('KeyAssign', params)
  const startIndex = Math.floor(Math.random() * endpoints.length)
  let lastError
  for (let offset = 0; offset < endpoints.length; offset += 1) {
    const endpoint = endpoints[(startIndex + offset) % endpoints.length]
    try {
      // eslint-disable-next-line no-await-in-loop
      const res = await post(endpoint, payload, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
      if (res && !res.error) return res
      lastError = new Error(JSON.stringify(res?.error || 'KeyAssign error'))
    } catch (error) {
      lastError = error
    }
  }
  throw lastError || new Error('KeyAssign failed on all local nodes')
}

// Make this a class. Use ES6 class
class TorusExtended extends Torus {
  constructor() {
    super({
      metadataHost: config.metadataHost,
      allowHost: config.allowHost,
    })
    this.instanceId = randomId()
    this.setupMultiplex = setupMultiplex
    this._localRetrieveLock = Promise.resolve()
    this._pendingPublicAddress = new Map()
    this._lastLocalAuthByCluster = new Map()
    this._lastOAuthTokenByUser = new Map()
  }

  clearLocalAuthCache() {
    this._lastLocalAuthByCluster.clear()
    this._lastOAuthTokenByUser.clear()
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const prefix = 'saral_oauth_token:'
        Object.keys(window.sessionStorage).forEach((key) => {
          if (key.startsWith(prefix)) window.sessionStorage.removeItem(key)
        })
      }
    } catch {
      // ignore storage access errors in restricted contexts
    }
  }

  _isJwtExpired(token) {
    if (!token || typeof token !== 'string') return false
    const parts = token.split('.')
    if (parts.length !== 3) return false
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
      const payload = JSON.parse(window.atob(padded))
      return typeof payload.exp === 'number' && Date.now() + 30000 >= payload.exp * 1000
    } catch {
      return false
    }
  }

  _setSessionToken(userKey, token) {
    if (!userKey || !token) return
    this._lastOAuthTokenByUser.set(userKey, token)
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(`saral_oauth_token:${userKey}`, token)
      }
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }

  _getSessionToken(userKey) {
    if (!userKey) return ''
    let token = this._lastOAuthTokenByUser.get(userKey) || ''
    if (!token) {
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          token = window.sessionStorage.getItem(`saral_oauth_token:${userKey}`) || ''
        }
      } catch {
        token = ''
      }
    }
    if (token && this._isJwtExpired(token)) {
      this._lastOAuthTokenByUser.delete(userKey)
      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.removeItem(`saral_oauth_token:${userKey}`)
        }
      } catch {
        // ignore storage errors
      }
      return ''
    }
    if (token) this._lastOAuthTokenByUser.set(userKey, token)
    return token
  }

  getCachedSessionToken(verifier, verifierId) {
    if (!verifier || !verifierId) return ''
    return this._getSessionToken(`${verifier}:${String(verifierId)}`)
  }

  async getPublicAddress(endpoints, torusNodePub, verifierParams, isExtended) {
    const { verifier, verifierId, extendedVerifierId } = verifierParams
    const extId = extendedVerifierId || (isExtended ? verifierId : undefined)
    if (config.localCluster) {
      const lookupKey = `${endpoints[0] || ''}:${verifier}:${extId || verifierId}`
      if (!this._pendingPublicAddress.has(lookupKey)) {
        const pending = (async () => {
          let status = await lookupThreshold(endpoints, verifier, verifierId, extId)
          if (!status.assigned && status.unassigned) {
            await assignKeyLocal(endpoints, verifier, verifierId, extId)
            for (let attempt = 0; attempt < 20; attempt += 1) {
              // eslint-disable-next-line no-await-in-loop
              await wait(400)
              // eslint-disable-next-line no-await-in-loop
              status = await lookupThreshold(endpoints, verifier, verifierId, extId)
              if (status.assignedAll || (status.assigned && attempt >= 10)) break
            }
          }
          if (extId) {
            if (!status.assigned || !status.firstKey) {
              throw new Error(`Extended verifier lookup failed for ${lookupKey}`)
            }
            const pubX = status.firstKey.pub_key_X.padStart(64, '0')
            const pubY = status.firstKey.pub_key_Y.padStart(64, '0')
            return {
              finalKeyData: {
                X: pubX,
                Y: pubY,
                evmAddress: status.firstKey.address,
              },
              oAuthKeyData: {
                X: pubX,
                Y: pubY,
                evmAddress: status.firstKey.address,
              },
              nodesData: {
                nodeIndexes: status.nodeIndexes,
              },
            }
          }
          return super.getPublicAddress(endpoints, torusNodePub, { verifier, verifierId }, isExtended)
        })().finally(() => {
          this._pendingPublicAddress.delete(lookupKey)
        })
        this._pendingPublicAddress.set(lookupKey, pending)
      }
      return this._pendingPublicAddress.get(lookupKey)
    }
    return super.getPublicAddress(endpoints, torusNodePub, verifierParams, isExtended)
  }

  async getLocalAuthSignatures(endpoints, verifier, verifierId, baseIdToken) {
    const resolvedVerifierId = String(verifierId)
    const userKey = `${verifier}:${resolvedVerifierId}`
    const effectiveToken = baseIdToken || (verifier === 'test' ? 'blublu' : this._getSessionToken(userKey))
    if (!effectiveToken) {
      throw new Error('OAuth session expired. Please log out and sign in again.')
    }
    const clusterKey = endpoints.join('|')
    const cached = this._lastLocalAuthByCluster.get(clusterKey)
    if (
      cached &&
      cached.verifier === verifier &&
      cached.verifierId === resolvedVerifierId &&
      (verifier === 'test' || cached.idToken === effectiveToken) &&
      Array.isArray(cached.nodeSigs) &&
      cached.nodeSigs.length >= 3 &&
      Date.now() - cached.updatedAt < 60000
    ) {
      return [
        JSON.stringify({
          verifier,
          verifierId: resolvedVerifierId,
          idToken: cached.idToken,
          nodeSigs: cached.nodeSigs,
        }),
      ]
    }
    const ephem = this.ec.genKeyPair()
    const pubHex = ephem.getPublic(false, 'hex')
    const temppubx = pubHex.slice(2, 66)
    const temppuby = pubHex.slice(66)
    // Only append a nonce suffix for the local debug "test" verifier; real OAuth/JWT tokens must stay unmodified.
    const scopedToken = verifier === 'test' && !effectiveToken.includes(':') ? `${effectiveToken}:${Date.now()}-${randomId()}` : effectiveToken
    const tokenCommitment = keccak256(scopedToken).slice(2)
    const commitResponses = await Promise.all(
      endpoints.map((ep) =>
        post(
          ep,
          generateJsonRPCObject('CommitmentRequest', {
            messageprefix: 'mug00',
            tokencommitment: tokenCommitment,
            temppubx,
            temppuby,
            verifieridentifier: verifier,
          })
        ).catch((error) => log.error('commitment', error))
      )
    )
    const nodeSigs = commitResponses.filter((r) => r && typeof r === 'object' && !r.error && r.result).map((r) => r.result)
    if (nodeSigs.length < 3) {
      throw new Error(`Insufficient local commitment signatures (${nodeSigs.length}/3)`)
    }
    this._lastLocalAuthByCluster.set(clusterKey, {
      verifier,
      verifierId: resolvedVerifierId,
      idToken: scopedToken,
      nodeSigs,
      updatedAt: Date.now(),
    })
    return [
      JSON.stringify({
        verifier,
        verifierId: resolvedVerifierId,
        idToken: scopedToken,
        nodeSigs,
      }),
    ]
  }

  async getLocalAuthSignaturesByCluster(multiDetails, verifier, verifierId, baseIdToken) {
    const clusters = ['foundation', 'public', 'private']
    const entries = await Promise.all(
      clusters.map(async (cluster) => {
        const sigs = await this.getLocalAuthSignatures(multiDetails[cluster].torusNodeEndpoints, verifier, verifierId, baseIdToken)
        return [cluster, sigs]
      })
    )
    return Object.fromEntries(entries)
  }

  retrieveShares(endpoints, indexes, verifier, verifierParams, idToken, extraParams = {}) {
    if (!config.localCluster) {
      return super.retrieveShares(endpoints, indexes, verifier, verifierParams, idToken, extraParams)
    }
    // torus-node caches CommitmentRequest tempPubKey by (verifier, keccak256(idToken));
    // serialize local calls so concurrent login + postbox key derivations sharing the
    // debug "blublu" token never overwrite each other's ephemeral pubkey mid-flight.
    const run = this._localRetrieveLock.then(() => this._retrieveSharesLocal(endpoints, indexes, verifier, verifierParams, idToken, extraParams))
    this._localRetrieveLock = run.catch(() => {})
    return run
  }

  async _retrieveSharesLocal(endpoints, indexes, verifier, verifierParams, idToken, extraParams = {}) {
    await get(this.allowHost, {}, { useAPIKey: true }).catch(() => undefined)
    const BN = this.ec.curve.n.constructor
    const ephem = this.ec.genKeyPair()
    const pubHex = ephem.getPublic(false, 'hex')
    const temppubx = pubHex.slice(2, 66)
    const temppuby = pubHex.slice(66)
    const tokenCommitment = keccak256(idToken).slice(2)

    const commitResponses = await Promise.all(
      endpoints.map((ep) =>
        post(
          ep,
          generateJsonRPCObject('CommitmentRequest', {
            messageprefix: 'mug00',
            tokencommitment: tokenCommitment,
            temppubx,
            temppuby,
            verifieridentifier: verifier,
          })
        ).catch((error) => log.error('commitment', error))
      )
    )
    const minCommits = 3 * Math.floor(endpoints.length / 4) + 1
    const nodeSigs = commitResponses.filter((r) => r && typeof r === 'object' && !r.error && r.result).map((r) => r.result)
    if (nodeSigs.length < minCommits) {
      throw new Error(`Insufficient commitment signatures (${nodeSigs.length}/${minCommits})`)
    }
    const resolvedVerifierId = String(verifierParams?.verifier_id || verifierParams?.id || '')
    if (resolvedVerifierId && idToken) {
      this._setSessionToken(`${verifier}:${resolvedVerifierId}`, idToken)
    }
    this._lastLocalAuthByCluster.set(endpoints.join('|'), {
      verifier,
      verifierId: resolvedVerifierId,
      idToken,
      nodeSigs,
      updatedAt: Date.now(),
    })

    const shareResponses = await Promise.all(
      endpoints.map((ep) =>
        post(
          ep,
          generateJsonRPCObject('ShareRequest', {
            encrypted: 'yes',
            item: [{ ...verifierParams, idtoken: idToken, nodesignatures: nodeSigs, verifieridentifier: verifier, ...extraParams }],
          })
        ).catch((error) => log.error('share req', error))
      )
    )
    const threshold = Math.floor(endpoints.length / 2) + 1
    const rawShares = []
    let expectedPub
    for (const [i, shareRes] of shareResponses.entries()) {
      const keyObj = shareRes?.result?.keys?.[0]
      if (keyObj) {
        if (keyObj.Metadata && keyObj.Metadata.ephemPublicKey) {
          return super.retrieveShares(endpoints, indexes, verifier, verifierParams, idToken, extraParams)
        }
        expectedPub = expectedPub || keyObj.PublicKey
        rawShares.push({
          index: new BN(indexes[i]),
          value: new BN(Buffer.from(keyObj.Share, 'base64')),
        })
      }
    }
    if (rawShares.length < threshold || !expectedPub) {
      const nodeErrors = shareResponses.map((r) => r?.error?.data || r?.error?.message).filter(Boolean)
      const detail = nodeErrors.length > 0 ? `: ${nodeErrors[0]}` : ''
      throw new Error(`Insufficient valid shares (${rawShares.length}/${threshold})${detail}`)
    }

    let reconstructedPriv
    const combos = kCombinations(rawShares.length, threshold)
    for (const combo of combos) {
      const subset = combo.map((idx) => rawShares[idx])
      const candidate = this.lagrangeInterpolation(
        subset.map((s) => s.value),
        subset.map((s) => s.index)
      )
      const pub = this.ec.keyFromPrivate(candidate.toString(16, 64), 'hex').getPublic()
      if (pub.getX().cmp(new BN(expectedPub.X, 16)) === 0 && pub.getY().cmp(new BN(expectedPub.Y, 16)) === 0) {
        reconstructedPriv = candidate
        break
      }
    }
    if (!reconstructedPriv) {
      throw new Error('Could not derive private key from local node shares')
    }

    const metadataNonce = await this.getMetadata({ pub_key_X: expectedPub.X, pub_key_Y: expectedPub.Y })
    const finalPriv = reconstructedPriv.add(metadataNonce).umod(this.ec.curve.n)
    return {
      ethAddress: this.generateAddressFromPrivKey(finalPriv),
      privKey: finalPriv.toString('hex', 64),
      metadataNonce,
    }
  }

  updateStaticData(payload) {
    log.info('STATIC DATA:', payload)
    const publicConfigOutStream = (this.metamaskMux && this.metamaskMux.getStream('publicConfig')) || fakeStream
    // JSON.stringify is used here even though the stream is in object mode
    // because it is parsed in the dapp context, this behavior emulates nonobject mode
    // for compatibility reasons when using pump
    if (payload.selectedAddress) {
      publicConfigOutStream.write(JSON.stringify({ selectedAddress: payload.selectedAddress }))
    } else if (payload.networkId) {
      publicConfigOutStream.write(JSON.stringify({ networkVersion: payload.networkId }))
      if (payload.networkId !== 'loading') {
        publicConfigOutStream.write(
          JSON.stringify({ chainId: selectChainId(payload.networkId.toString(), this.torusController.networkController.networkStore) })
        )
      }
    } else if (payload.isUnlocked) {
      publicConfigOutStream.write(JSON.stringify({ isUnlocked: payload.isUnlocked }))
    }
  }

  hashMessage(message) {
    const bufferedMessage = Buffer.from(message)
    return hashPersonalMessage(bufferedMessage).toString('hex')
  }
}

/* Inialize torus object on load */
const torus = onloadTorus(new TorusExtended())

export default torus
