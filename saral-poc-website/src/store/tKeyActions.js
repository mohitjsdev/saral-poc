import log from 'loglevel'
import { keccak256 } from 'web3-utils'

import config from '../config'
import localTssClient from '../handlers/Tkey/LocalTssClient'
import torus from '../torus'
import { ACCOUNT_TYPE, LINKED_VERIFIER_SUBIDENTIFIER } from '../utils/enums'

const { torusController } = torus || {}

export default {
  async calculatePostboxKey({ state, commit, dispatch }, payload) {
    try {
      const { userInfo, embedState } = state
      const { oAuthToken: idToken } = payload
      const currentVeriferConfig = embedState.loginConfig[userInfo.verifier]
      if (config.localCluster && currentVeriferConfig?.linkedVerifier === 'test') {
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
        return
      }
      if (config.localCluster) {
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
        return
      }
      const aggregateVerifierParams = { verify_params: [], sub_verifier_ids: [], verifier_id: '' }
      const aggregateIdTokenSeeds = []
      let aggregateVerifierId = ''

      aggregateVerifierParams.verify_params.push({ verifier_id: userInfo.verifierId, idtoken: idToken })
      aggregateVerifierParams.sub_verifier_ids.push(LINKED_VERIFIER_SUBIDENTIFIER)
      aggregateIdTokenSeeds.push(idToken)
      aggregateVerifierId = userInfo.verifierId // using last because idk
      aggregateIdTokenSeeds.sort()
      const aggregateIdToken = keccak256(aggregateIdTokenSeeds.join(String.fromCharCode(29))).slice(2)
      aggregateVerifierParams.verifier_id = aggregateVerifierId
      const postboxKey = await dispatch('getTorusKey', {
        verifier: currentVeriferConfig.linkedVerifier,
        verifierId: aggregateVerifierId,
        verifierParams: aggregateVerifierParams,
        oAuthToken: aggregateIdToken,
      })
      commit('setPostboxKey', {
        privateKey: postboxKey.privKey,
        ethAddress: postboxKey.ethAddress,
        metadataNonceHex: postboxKey.metadataNonce.toString(16),
      })
    } catch (error) {
      log.error(error, 'unable to get postbox key')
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
