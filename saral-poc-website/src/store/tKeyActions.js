import log from 'loglevel'

import config from '../config'
import localTssClient from '../handlers/Tkey/LocalTssClient'
import torus from '../torus'
import { ACCOUNT_TYPE } from '../utils/enums'
import { computeSessionExpiresAt } from '../utils/sessionTimer'

const { torusController } = torus || {}

export default {
  async calculatePostboxKey({ state, commit, dispatch }, payload) {
    try {
      const { userInfo } = state
      const { oAuthToken: idToken } = payload
      if (config.localCluster && userInfo.verifier === 'test') {
        const postboxVerifierId = `${userInfo.verifierId}:tkey`
        const postboxKey = await dispatch('getTorusKey', {
          verifier: 'test',
          verifierId: postboxVerifierId,
          verifierParams: { verifier_id: postboxVerifierId, id: postboxVerifierId },
          oAuthToken: 'blublu',
        })
        commit('setPostboxKey', {
          privateKey: postboxKey.privKey,
          ethAddress: postboxKey.ethAddress,
          metadataNonceHex: postboxKey.metadataNonce.toString(16),
        })
        const now = Date.now()
        commit('setSessionExpiresAt', computeSessionExpiresAt({ idToken: 'blublu', nowMs: now, maxDurationMs: config.sessionMaxMs }))
        commit('setLastActivityAt', now)
        return
      }
      // Single direct verifier (TSS-only): used for both local and staging/production
      // without aggregate/linked Torus verifiers.
      const postboxKey = await dispatch('getTorusKey', {
        verifier: userInfo.verifier,
        verifierId: userInfo.verifierId,
        verifierParams: { verifier_id: userInfo.verifierId },
        oAuthToken: idToken,
      })
      commit('setPostboxKey', {
        privateKey: postboxKey.privKey,
        ethAddress: postboxKey.ethAddress,
        metadataNonceHex: postboxKey.metadataNonce.toString(16),
      })
      const now = Date.now()
      commit('setSessionExpiresAt', computeSessionExpiresAt({ idToken, nowMs: now, maxDurationMs: config.sessionMaxMs }))
      commit('setLastActivityAt', now)
    } catch (error) {
      log.error(error, 'unable to get postbox key')
      // Surface the real node/verifier error (e.g. "Insufficient valid shares (0/3): <node error>")
      // instead of the generic "Missing user postbox key" thrown later by handleLogin.
      throw new Error(`Unable to get postbox key: ${error?.message || error}`)
    }
  },
  async enableTssWallet({ state, commit, dispatch }, payload = {}) {
    const { userInfo } = state
    const postboxKeyHex = state.postboxKey?.privateKey || ''
    if (!postboxKeyHex) {
      throw new Error('Missing user postbox key for TSS metadata encryption')
    }
    const status = await localTssClient.createOrEnableTssWallet({
      postboxKeyHex,
      verifier: userInfo.verifier,
      verifierId: userInfo.verifierId,
      factorKeyHex: payload.factorKeyHex,
      importKeyHex: payload.importKeyHex,
    })
    await torusController.registerTssAccount({
      address: status.tssAddress,
      publicKeyHex: status.tssPublicKeyHex,
      signDigest: (digest, opts) => localTssClient.signDigest(digest, opts),
    })
    await dispatch('initTorusKeyring', {
      keys: [
        {
          ethAddress: status.tssAddress,
          privKey: '',
          accountType: ACCOUNT_TYPE.TSS,
          isTss: true,
        },
      ],
      calledFromEmbed: Boolean(payload.calledFromEmbed),
      rehydrate: false,
      postboxAddress: state.postboxKey?.ethAddress,
    })
    commit('setTssState', status)
    if (payload.makeDefault !== false) {
      dispatch('setDefaultPublicAddress', status.tssAddress).catch((error) => log.warn('setDefaultPublicAddress:', error))
    }
    if (payload.selectOnComplete !== false) {
      dispatch('updateSelectedAddress', { selectedAddress: status.tssAddress })
    }
    return status
  },
  async rehydrateTssWallet({ state, commit }, { expectedAddress } = {}) {
    const { userInfo } = state
    const postboxKeyHex = state.postboxKey?.privateKey || ''
    if (!postboxKeyHex || !userInfo?.verifier || !userInfo?.verifierId) {
      return null
    }
    const status = await localTssClient.rehydrateTssWallet({
      postboxKeyHex,
      verifier: userInfo.verifier,
      verifierId: userInfo.verifierId,
      expectedAddress,
    })
    await torusController.registerTssAccount({
      address: status.tssAddress,
      publicKeyHex: status.tssPublicKeyHex,
      signDigest: (digest, opts) => localTssClient.signDigest(digest, opts),
    })
    commit('setTssState', status)
    return status
  },
  async addTssFactor({ commit }, payload = {}) {
    const result = await localTssClient.addFactor(payload)
    commit('setTssState', result.status)
    return result
  },
  async refreshTssShares({ commit }) {
    const status = await localTssClient.refreshShares()
    commit('setTssState', status)
    return status
  },
  async deleteTssFactor({ commit }, payload = {}) {
    const status = await localTssClient.deleteFactor(payload.factorPubX)
    commit('setTssState', status)
    return status
  },
  async switchTssFactor({ commit }, payload = {}) {
    const status = await localTssClient.switchActiveFactor(payload.factorKeyHex)
    commit('setTssState', status)
    return status
  },
}
