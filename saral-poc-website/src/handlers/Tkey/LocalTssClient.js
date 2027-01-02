import { bigIntReplacer, decrypt, encrypt, KEY_NOT_FOUND, KeyType, Point, ShareStore } from '@tkey/common-types'
import { TorusStorageLayer } from '@tkey/storage-layer-torus'
import { bnToBigInt, factorKeyCurve, signDigestWithTss, TKeyTSS, TSSTorusServiceProvider } from '@tkey/tss'
import { WebStorageModule } from '@tkey/web-storage'
import { bytesToUtf8, hexToBytes, utf8ToBytes } from '@toruslabs/metadata-helpers'
import BN from 'bn.js'
import { stripHexPrefix } from 'ethereumjs-util'
import log from 'loglevel'
import { keccak256, toChecksumAddress } from 'web3-utils'

import config from '../../config'
import torus from '../../torus'
import { hasLegacyDeviceState, loadDeviceStateAsync, saveDeviceStateAsync } from '../../utils/deviceFactorStore'

const DEFAULT_TSS_TAG = 'default'
const CLUSTER_NAMES = ['foundation', 'public', 'private']

function deriveTssServiceKeyHex(postboxKeyHex) {
  const cleanHex = stripHexPrefix(String(postboxKeyHex || '')).padStart(64, '0')
  const digest = stripHexPrefix(keccak256(`torus-tss-meta-v1:${cleanHex}`)).padStart(64, '0')
  const ec = factorKeyCurve
  const scalar = new BN(digest, 'hex').umod(ec.n)
  return (scalar.isZero() ? new BN(1) : scalar).toString(16, 64)
}

function bnPointToTkeyPoint(ecPoint) {
  return new Point(bnToBigInt(ecPoint.getX()), bnToBigInt(ecPoint.getY()))
}

function pointToEthAddress(pubPoint) {
  const xHex = pubPoint.x.toString(16).padStart(64, '0')
  const yHex = pubPoint.y.toString(16).padStart(64, '0')
  const hash = stripHexPrefix(keccak256(`0x${xHex}${yHex}`))
  return toChecksumAddress(`0x${hash.slice(-40)}`)
}

function pointToUncompressedHex(pubPoint) {
  const xHex = pubPoint.x.toString(16).padStart(64, '0')
  const yHex = pubPoint.y.toString(16).padStart(64, '0')
  return `04${xHex}${yHex}`
}

async function fetchJsonWithTimeout(url, timeoutMs = 2500) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const resp = await fetch(url, controller ? { signal: controller.signal } : {})
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    return await resp.json()
  } finally {
    if (timer) clearTimeout(timer)
  }
}

class LocalTssClient {
  constructor() {
    this.tKey = null
    this.verifier = ''
    this.verifierId = ''
    this.postboxKeyHex = ''
    this.activeFactorKeyHex = ''
    this.factorLabels = {}
    this.tssAddress = ''
    this.tssPublicKeyHex = ''
  }

  hasSavedDeviceState(verifier, verifierId) {
    return hasLegacyDeviceState(verifier, verifierId)
  }

  async hasSavedDeviceStateAsync(verifier, verifierId) {
    const saved = await loadDeviceStateAsync(verifier, String(verifierId || ''))
    return Boolean(saved && saved.factorKeyHex)
  }

  _requireReady() {
    if (!this.tKey || !this.activeFactorKeyHex) {
      throw new Error('Saral wallet is not initialized or unlocked on this device')
    }
  }

  async _getNodeDetails() {
    const details = await torus.nodeDetailManager.getNodeDetails()
    if (!details || !Array.isArray(details.torusNodeEndpoints) || details.torusNodeEndpoints.length === 0) {
      throw new Error('Local torus-node endpoints unavailable from NodeList')
    }
    if (!Array.isArray(details.torusNodeTSSEndpoints) || details.torusNodeTSSEndpoints.length === 0) {
      throw new Error('Local TSS server endpoints unavailable')
    }
    return details
  }

  async _getMultiClusterNodeDetails() {
    if (typeof torus.nodeDetailManager.getMultiClusterNodeDetails !== 'function') {
      return null
    }
    return torus.nodeDetailManager.getMultiClusterNodeDetails()
  }

  async _pickClusterHealthy(clusterName, clusterDetails, threshold = 3) {
    const endpoints = clusterDetails.torusNodeTSSEndpoints || []
    const checks = await Promise.all(
      endpoints.map(async (ep, idx) => {
        try {
          const health = await fetchJsonWithTimeout(`${ep}/healthz`, 2000)
          if (health && health.status === 'ok') return clusterDetails.torusIndexes[idx] || idx + 1
        } catch (error) {
          log.warn(`${clusterName} TSS node ${idx + 1} unreachable (${ep}):`, error.message)
        }
        return null
      })
    )
    const healthyIndexes = checks.filter(Boolean)
    if (healthyIndexes.length < threshold) {
      throw new Error(`Insufficient healthy ${clusterName} TSS servers (${healthyIndexes.length}/${threshold})`)
    }
    return healthyIndexes.slice(0, threshold)
  }

  async _pickHealthyServers(threshold = 3) {
    const multiDetails = await this._getMultiClusterNodeDetails()
    if (multiDetails) {
      const selectedPairs = await Promise.all(
        CLUSTER_NAMES.map(async (cluster) => [cluster, await this._pickClusterHealthy(cluster, multiDetails[cluster], threshold)])
      )
      const selectedByCluster = Object.fromEntries(selectedPairs)
      return {
        multiDetails,
        selectedByCluster,
        details: multiDetails.foundation,
        selectedServers: selectedByCluster.foundation,
      }
    }
    const details = await this._getNodeDetails()
    const selectedServers = await this._pickClusterHealthy('foundation', details, threshold)
    return {
      multiDetails: null,
      selectedByCluster: null,
      details,
      selectedServers,
    }
  }

  async _getAuthSignatures() {
    const multiDetails = await this._getMultiClusterNodeDetails()
    if (multiDetails && typeof torus.getLocalAuthSignaturesByCluster === 'function') {
      const clusterAuthSignatures = await torus.getLocalAuthSignaturesByCluster(multiDetails, this.verifier, this.verifierId)
      return {
        authSignatures: clusterAuthSignatures.foundation,
        clusterAuthSignatures,
      }
    }
    const details = await this._getNodeDetails()
    const authSignatures = await torus.getLocalAuthSignatures(details.torusNodeEndpoints, this.verifier, this.verifierId)
    return {
      authSignatures,
      clusterAuthSignatures: undefined,
    }
  }

  _buildInstance(postboxKeyHex, verifier, verifierId) {
    const serviceKeyHex = deriveTssServiceKeyHex(postboxKeyHex)
    const serviceProvider = new TSSTorusServiceProvider({
      postboxKey: serviceKeyHex,
      customAuthArgs: {
        network: config.tssNetwork || 'testnet',
        baseUrl: typeof window !== 'undefined' ? window.location.origin : config.baseUrl,
        web3AuthClientId: config.web3AuthClientId || 'saral-wallet',
        storageServerUrl: config.metadataHost,
      },
      authConnectionId: verifier,
      userId: verifierId,
      localNodeDetails: () => this._getNodeDetails(),
      multiClusterNodeDetails: () => this._getMultiClusterNodeDetails(),
    })
    serviceProvider.authConnectionId = verifier
    serviceProvider.userId = verifierId
    serviceProvider.customAuthInstance = {
      torus,
      nodeDetailManager: {
        getNodeDetails: () => this._getNodeDetails(),
        getMultiClusterNodeDetails: () => this._getMultiClusterNodeDetails(),
      },
    }
    const storageLayer = new TorusStorageLayer({
      hostUrl: config.metadataHost,
    })
    const webStorage = new WebStorageModule()
    return new TKeyTSS({
      serviceProvider,
      storageLayer,
      modules: { webStorage },
      manualSync: true,
      tssKeyType: KeyType.secp256k1,
      tssTag: DEFAULT_TSS_TAG,
    })
  }

  async _tryInputOuterShareFromFactor(tKey, factorKeyHex) {
    if (!factorKeyHex || !tKey || !tKey.metadata) return false
    const domain = tKey.metadata.getGeneralStoreDomain('tssOuterFactorShares')
    if (!domain || typeof domain !== 'object') return false
    const cleanHex = stripHexPrefix(factorKeyHex).padStart(64, '0')
    const factorPt = factorKeyCurve.g.mul(new BN(cleanHex, 'hex'))
    const factorXHex = factorPt.getX().toString(16, 64)
    const encMsg = domain[factorXHex]
    if (!encMsg) return false
    const decBytes = await decrypt(hexToBytes(cleanHex), encMsg)
    const shareJson = JSON.parse(bytesToUtf8(decBytes))
    tKey.inputShareStore(ShareStore.fromJSON(shareJson))
    return true
  }

  async _unlockOuterTKey(tKey, factorKeyHex = '') {
    if (tKey.getKeyDetails().requiredShares > 0 && tKey.modules && tKey.modules.webStorage) {
      await tKey.modules.webStorage.inputShareFromWebStorage().catch(() => undefined)
    }
    if (tKey.getKeyDetails().requiredShares > 0 && factorKeyHex) {
      await this._tryInputOuterShareFromFactor(tKey, factorKeyHex).catch((error) => {
        log.warn('Failed to decrypt factor-backed outer share:', error.message)
        return false
      })
    }
  }

  async _syncOuterFactorShares(tKey) {
    const factorPubs = (tKey.metadata && tKey.metadata.factorPubs && tKey.metadata.factorPubs[DEFAULT_TSS_TAG]) || []
    if (factorPubs.length === 0) return
    const shareStores = tKey.getAllShareStoresForLatestPolynomial()
    const deviceShareStore = shareStores.find((s) => s.share.shareIndex.toString(16) !== '1') || shareStores[0]
    if (!deviceShareStore) return
    const payloadBytes = utf8ToBytes(JSON.stringify(deviceShareStore, bigIntReplacer))
    const entries = await Promise.all(
      factorPubs.map(async (fp) => {
        const xHex = fp.x.toString(16).padStart(64, '0')
        const enc = await encrypt(fp.toSEC1(false), payloadBytes)
        return [xHex, enc]
      })
    )
    tKey.metadata.setGeneralStoreDomain('tssOuterFactorShares', Object.fromEntries(entries))
    await tKey._syncShareMetadata()
  }

  async _ensureOuterFactorShares(tKey) {
    const factorPubs = (tKey.metadata && tKey.metadata.factorPubs && tKey.metadata.factorPubs[DEFAULT_TSS_TAG]) || []
    if (factorPubs.length === 0) return
    const existingOuter = (tKey.metadata && tKey.metadata.getGeneralStoreDomain('tssOuterFactorShares')) || {}
    const missingAny = factorPubs.some((fp) => !existingOuter[fp.x.toString(16).padStart(64, '0')])
    if (missingAny) {
      await this._syncOuterFactorShares(tKey)
      await tKey.syncLocalMetadataTransitions()
    }
  }

  async _resetOrphanedOuterMetadata(tKey) {
    const keyNotFound = KEY_NOT_FOUND || 'KEY_NOT_FOUND'
    await tKey.storageLayer.setMetadata({
      input: { message: keyNotFound },
      serviceProvider: tKey.serviceProvider,
    })
  }

  async _persistLocalDevice() {
    await saveDeviceStateAsync(this.verifier, this.verifierId, {
      factorKeyHex: this.activeFactorKeyHex,
      factorLabels: this.factorLabels,
      tssTag: DEFAULT_TSS_TAG,
    })
  }

  getStatus() {
    if (!this.tKey || !this.tKey.metadata) {
      return {
        initialized: false,
        tssAddress: '',
        tssPublicKeyHex: '',
        tssNonce: 0,
        tssTag: DEFAULT_TSS_TAG,
        activeFactorPubHex: '',
        factors: [],
      }
    }
    const tssTag = this.tKey.tssTag || DEFAULT_TSS_TAG
    const { metadata } = this.tKey
    const factorPubs = (metadata.factorPubs && metadata.factorPubs[tssTag]) || []
    const factorEncs = (metadata.factorEncs && metadata.factorEncs[tssTag]) || {}
    const tssNonce = (metadata.tssNonces && metadata.tssNonces[tssTag]) || 0

    let activePubX = ''
    if (this.activeFactorKeyHex) {
      const activePt = factorKeyCurve.g.mul(new BN(this.activeFactorKeyHex, 'hex'))
      activePubX = activePt.getX().toString(16, 64)
    }

    const tssPubPoint = this.tKey.getTSSPub(0)
    this.tssAddress = pointToEthAddress(tssPubPoint)
    this.tssPublicKeyHex = pointToUncompressedHex(tssPubPoint)

    const factors = factorPubs.map((pt, idx) => {
      const xHex = pt.x.toString(16).padStart(64, '0')
      const yHex = pt.y.toString(16).padStart(64, '0')
      const enc = factorEncs[xHex] || {}
      return {
        x: xHex,
        y: yHex,
        factorPubHex: `04${xHex}${yHex}`,
        tssIndex: enc.tssIndex || idx + 2,
        label: this.factorLabels[xHex] || (xHex === activePubX ? 'Device Factor' : `Backup Factor ${idx + 1}`),
        isActive: xHex === activePubX,
      }
    })

    return {
      initialized: true,
      tssAddress: this.tssAddress,
      tssPublicKeyHex: this.tssPublicKeyHex,
      tssNonce,
      tssTag,
      activeFactorPubHex: activePubX,
      factors,
    }
  }

  async probeExistingTssWallet({ postboxKeyHex, verifier, verifierId } = {}) {
    if (!postboxKeyHex || !verifier || !verifierId) {
      throw new Error('postboxKeyHex, verifier, and verifierId are required to check TSS wallet')
    }
    const tKey = this._buildInstance(stripHexPrefix(postboxKeyHex), verifier, String(verifierId))
    try {
      await tKey.initialize({ neverInitializeNewKey: true })
      return {
        hasExistingTss: Boolean(tKey.metadata && tKey.metadata.tssPolyCommits && tKey.metadata.tssPolyCommits[DEFAULT_TSS_TAG]),
      }
    } catch (probeError) {
      log.info('No existing TSS wallet found during probe:', probeError.message)
      return { hasExistingTss: false }
    }
  }

  async createOrEnableTssWallet({ postboxKeyHex, verifier, verifierId, factorKeyHex, importKeyHex } = {}) {
    if (!postboxKeyHex || !verifier || !verifierId) {
      throw new Error('postboxKeyHex, verifier, and verifierId are required to enable TSS wallet')
    }
    this.verifier = verifier
    this.verifierId = String(verifierId)
    this.postboxKeyHex = stripHexPrefix(postboxKeyHex)

    const saved = await loadDeviceStateAsync(this.verifier, this.verifierId)
    if (saved && saved.factorLabels) {
      this.factorLabels = { ...saved.factorLabels }
    }

    let tKey = this._buildInstance(this.postboxKeyHex, this.verifier, this.verifierId)

    // Probe existing metadata first
    let hasAnyMetadata = false
    let hasExistingTss = false
    try {
      await tKey.initialize({ neverInitializeNewKey: true })
      hasAnyMetadata = Boolean(tKey.metadata)
      hasExistingTss = Boolean(tKey.metadata && tKey.metadata.tssPolyCommits && tKey.metadata.tssPolyCommits[DEFAULT_TSS_TAG])
    } catch (probeError) {
      log.info('No existing TSS wallet found during metadata probe:', probeError.message)
      hasAnyMetadata = false
      hasExistingTss = false
      try {
        const rawSlot = await tKey.storageLayer.getMetadata({ serviceProvider: tKey.serviceProvider })
        if (!rawSlot || typeof rawSlot !== 'object' || (rawSlot.message !== KEY_NOT_FOUND && !rawSlot.share)) {
          await this._resetOrphanedOuterMetadata(tKey)
        }
      } catch (cleanupError) {
        log.warn('Probe metadata check/cleanup skipped:', cleanupError.message)
      }
    }

    if (hasExistingTss && !importKeyHex) {
      const candidateFactorHex = stripHexPrefix(factorKeyHex || (saved && saved.factorKeyHex) || '')
      await this._unlockOuterTKey(tKey, candidateFactorHex)

      if (!candidateFactorHex) {
        const recoveryError = new Error('Saral wallet already exists for this account. Enter your backup factor key to recover it on this device.')
        recoveryError.code = 'TSS_RECOVERY_REQUIRED'
        throw recoveryError
      }
      if (tKey.getKeyDetails().requiredShares > 0) {
        const recoveryError = new Error(
          'Unable to unlock Saral wallet on this device. Please verify your backup factor key or recover from the original browser.'
        )
        recoveryError.code = 'TSS_RECOVERY_REQUIRED'
        throw recoveryError
      }
      await tKey.reconstructKey()

      const factorBN = new BN(candidateFactorHex, 'hex')
      try {
        await tKey.getTSSShare(factorBN)
      } catch (shareError) {
        const msg = shareError?.message || String(shareError || '')
        if (/factor pub.*not found|not found for tsstag/i.test(msg)) {
          const recoveryError = new Error(
            'This device’s saved factor key does not match your existing TSS wallet. Enter your backup factor key to recover it.'
          )
          recoveryError.code = 'TSS_RECOVERY_REQUIRED'
          throw recoveryError
        }
        throw shareError
      }
      await this._ensureOuterFactorShares(tKey)
      this.activeFactorKeyHex = candidateFactorHex.padStart(64, '0')
    } else if (importKeyHex) {
      const cleanImport = stripHexPrefix(importKeyHex).padStart(64, '0')
      if (!/^[\dA-Fa-f]{64}$/.test(cleanImport) || new BN(cleanImport, 'hex').isZero()) {
        throw new Error('Invalid 64-hex private key for TSS import')
      }
      const factorBN = factorKeyHex ? new BN(stripHexPrefix(factorKeyHex), 'hex') : factorKeyCurve.genKeyPair().getPrivate()
      const factorPoint = factorKeyCurve.g.mul(factorBN)
      const factorPub = bnPointToTkeyPoint(factorPoint, Point, bnToBigInt)
      const factorXHex = factorPoint.getX().toString(16, 64)

      if (hasAnyMetadata && !hasExistingTss) {
        await this._unlockOuterTKey(tKey, '')
        if (tKey.getKeyDetails().requiredShares > 0) {
          await this._resetOrphanedOuterMetadata(tKey)
          tKey = this._buildInstance(this.postboxKeyHex, this.verifier, this.verifierId)
          hasAnyMetadata = false
        }
      }

      if (!hasAnyMetadata) {
        await tKey.initialize({ skipTssInit: true })
      } else if (tKey.getKeyDetails().requiredShares > 0) {
        await this._unlockOuterTKey(tKey, factorKeyHex || (saved && saved.factorKeyHex) || '')
      }
      if (!tKey.secp256k1Key) {
        await tKey.reconstructKey()
      }

      const { selectedServers, selectedByCluster } = await this._pickHealthyServers(3)
      const { authSignatures, clusterAuthSignatures } = await this._getAuthSignatures()
      const existingEncs = (tKey.metadata && tKey.metadata.factorEncs && tKey.metadata.factorEncs[DEFAULT_TSS_TAG]) || {}
      const maxExistingIdx = Object.values(existingEncs).reduce((m, e) => Math.max(m, Number(e.tssIndex || 1)), 1)
      const newTSSIndex = maxExistingIdx + 1

      await tKey.importTssKey(
        {
          tag: DEFAULT_TSS_TAG,
          importKey: hexToBytes(cleanImport),
          factorPub,
          newTSSIndex,
        },
        {
          selectedServers,
          authSignatures,
          ...(selectedByCluster ? { clusterSelectedServers: selectedByCluster } : {}),
          ...(clusterAuthSignatures ? { clusterAuthSignatures } : {}),
        }
      )
      await this._syncOuterFactorShares(tKey)
      await tKey.syncLocalMetadataTransitions()
      this.activeFactorKeyHex = factorBN.toString(16, 64)
      this.factorLabels[factorXHex] = 'Imported Key Factor'
    } else {
      const factorBN = factorKeyHex ? new BN(stripHexPrefix(factorKeyHex), 'hex') : factorKeyCurve.genKeyPair().getPrivate()
      const factorPoint = factorKeyCurve.g.mul(factorBN)
      const factorPub = bnPointToTkeyPoint(factorPoint, Point, bnToBigInt)
      const factorXHex = factorPoint.getX().toString(16, 64)

      let targetTKey = tKey
      if (hasAnyMetadata) {
        await this._unlockOuterTKey(targetTKey, '')
        if (targetTKey.getKeyDetails().requiredShares > 0) {
          await this._resetOrphanedOuterMetadata(targetTKey)
          targetTKey = this._buildInstance(this.postboxKeyHex, this.verifier, this.verifierId)
        }
      }
      await targetTKey.initialize({ factorPub, deviceTSSIndex: 2 })
      await targetTKey.reconstructKey()
      await this._syncOuterFactorShares(targetTKey)
      await targetTKey.syncLocalMetadataTransitions()

      await targetTKey.getTSSShare(factorBN)
      this.tKey = targetTKey
      this.activeFactorKeyHex = factorBN.toString(16, 64)
      this.factorLabels[factorXHex] = 'Device Factor'
      await this._persistLocalDevice()
      return this.getStatus()
    }

    this.tKey = tKey
    await this.tKey.getTSSShare(new BN(this.activeFactorKeyHex, 'hex'))
    await this._persistLocalDevice()
    return this.getStatus()
  }

  async rehydrateTssWallet({ postboxKeyHex, verifier, verifierId, expectedAddress } = {}) {
    const saved = await loadDeviceStateAsync(verifier, String(verifierId))
    if (!saved || !saved.factorKeyHex) {
      throw new Error('No local TSS device factor stored for rehydration')
    }
    const status = await this.createOrEnableTssWallet({
      postboxKeyHex,
      verifier,
      verifierId,
      factorKeyHex: saved.factorKeyHex,
    })
    if (expectedAddress && status.tssAddress.toLowerCase() !== expectedAddress.toLowerCase()) {
      throw new Error(`Rehydrated TSS address ${status.tssAddress} does not match expected wallet ${expectedAddress}`)
    }
    return status
  }

  async addFactor({ label = 'Backup Factor', factorKeyHex } = {}) {
    this._requireReady()

    const newFactorBN = factorKeyHex ? new BN(stripHexPrefix(factorKeyHex), 'hex') : factorKeyCurve.genKeyPair().getPrivate()
    const newFactorPoint = factorKeyCurve.g.mul(newFactorBN)
    const newFactorPub = bnPointToTkeyPoint(newFactorPoint, Point, bnToBigInt)
    const xHex = newFactorPoint.getX().toString(16, 64)

    const existingEncs = (this.tKey.metadata.factorEncs && this.tKey.metadata.factorEncs[DEFAULT_TSS_TAG]) || {}
    const maxIdx = Object.values(existingEncs).reduce((m, item) => Math.max(m, Number(item.tssIndex || 1)), 1)
    const newTSSIndex = maxIdx + 1

    const { selectedServers, selectedByCluster } = await this._pickHealthyServers(3)
    const { authSignatures, clusterAuthSignatures } = await this._getAuthSignatures()

    await this.tKey.addFactorPub({
      existingFactorKey: new BN(this.activeFactorKeyHex, 'hex'),
      newFactorPub,
      newTSSIndex,
      selectedServers,
      authSignatures,
      ...(selectedByCluster ? { clusterSelectedServers: selectedByCluster } : {}),
      ...(clusterAuthSignatures ? { clusterAuthSignatures } : {}),
      refreshShares: true,
    })
    await this._syncOuterFactorShares(this.tKey)
    await this.tKey.syncLocalMetadataTransitions()

    this.factorLabels[xHex] = label || `Factor #${newTSSIndex}`
    await this._persistLocalDevice()

    return {
      newFactorKeyHex: newFactorBN.toString(16, 64),
      newFactorPubHex: `04${xHex}${newFactorPoint.getY().toString(16, 64)}`,
      tssIndex: newTSSIndex,
      status: this.getStatus(),
    }
  }

  async refreshShares() {
    this._requireReady()
    const activeFactorBN = new BN(this.activeFactorKeyHex, 'hex')
    const { tssShare, tssIndex } = await this.tKey.getTSSShare(activeFactorBN)
    const factorPubs = (this.tKey.metadata.factorPubs && this.tKey.metadata.factorPubs[DEFAULT_TSS_TAG]) || []
    const targetIndexes = factorPubs.map((fp) => this.tKey.getFactorEncs(fp).tssIndex)
    const verifierNameVerifierId = this.tKey.serviceProvider.getVerifierNameVerifierId()
    const rssNodeDetails = await this.tKey._getRssNodeDetails()
    const { selectedServers, selectedByCluster } = await this._pickHealthyServers(3)
    const { authSignatures, clusterAuthSignatures } = await this._getAuthSignatures()

    await this.tKey._refreshTSSShares(true, tssShare, tssIndex, factorPubs, targetIndexes, verifierNameVerifierId, {
      ...rssNodeDetails,
      selectedServers,
      authSignatures,
      ...(selectedByCluster ? { clusterSelectedServers: selectedByCluster } : {}),
      ...(clusterAuthSignatures ? { clusterAuthSignatures } : {}),
    })
    await this.tKey.syncLocalMetadataTransitions()
    return this.getStatus()
  }

  async deleteFactor(factorPubXHex) {
    this._requireReady()
    const normalizedX = stripHexPrefix(factorPubXHex).padStart(64, '0').toLowerCase()
    const factorPubs = (this.tKey.metadata.factorPubs && this.tKey.metadata.factorPubs[DEFAULT_TSS_TAG]) || []
    if (factorPubs.length <= 1) {
      throw new Error('Cannot delete the last remaining TSS factor')
    }

    const targetPoint = factorPubs.find((pt) => pt.x.toString(16).padStart(64, '0').toLowerCase() === normalizedX)
    if (!targetPoint) {
      throw new Error(`Factor public key ${normalizedX} not found`)
    }

    const status = this.getStatus()
    if (status.activeFactorPubHex === normalizedX) {
      throw new Error('Cannot delete the currently active device factor; recover/switch to another factor first')
    }

    const { selectedServers, selectedByCluster } = await this._pickHealthyServers(3)
    const { authSignatures, clusterAuthSignatures } = await this._getAuthSignatures()

    await this.tKey.deleteFactorPub({
      factorKey: new BN(this.activeFactorKeyHex, 'hex'),
      deleteFactorPub: targetPoint,
      selectedServers,
      authSignatures,
      ...(selectedByCluster ? { clusterSelectedServers: selectedByCluster } : {}),
      ...(clusterAuthSignatures ? { clusterAuthSignatures } : {}),
    })
    await this._syncOuterFactorShares(this.tKey)
    await this.tKey.syncLocalMetadataTransitions()
    delete this.factorLabels[normalizedX]
    await this._persistLocalDevice()
    return this.getStatus()
  }

  async switchActiveFactor(factorKeyHex) {
    if (!this.tKey) {
      throw new Error('TSS instance not loaded')
    }
    const cleanHex = stripHexPrefix(factorKeyHex).padStart(64, '0')
    await this.tKey.getTSSShare(new BN(cleanHex, 'hex'))
    this.activeFactorKeyHex = cleanHex
    await this._persistLocalDevice()
    return this.getStatus()
  }

  async signDigest(digest32, { accountIndex = 0 } = {}) {
    this._requireReady()
    const { details, selectedServers, selectedByCluster } = await this._pickHealthyServers(3)
    const { authSignatures, clusterAuthSignatures } = await this._getAuthSignatures()
    const sessionNonce = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

    return signDigestWithTss({
      tKey: this.tKey,
      factorKey: new BN(this.activeFactorKeyHex, 'hex'),
      digest32,
      authSignatures,
      ...(clusterAuthSignatures ? { clusterAuthSignatures } : {}),
      accountIndex,
      selectedServers,
      ...(selectedByCluster ? { clusterSelectedServers: selectedByCluster } : {}),
      sessionNonce,
      socketPath: '/tss/socket.io',
      tssNodeEndpoints: details.torusNodeTSSEndpoints,
      tssWSEndpoints: details.torusNodeTSSEndpoints,
    })
  }

  reset() {
    this.tKey = null
    this.activeFactorKeyHex = ''
    this.tssAddress = ''
    this.tssPublicKeyHex = ''
  }
}

const localTssClient = new LocalTssClient()

export { LocalTssClient }
export default localTssClient
