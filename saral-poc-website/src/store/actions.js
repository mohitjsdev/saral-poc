import randomId from '@chaitanyapotti/random-id'
import clone from 'clone'
import deepmerge from 'deepmerge'
// import jwtDecode from 'jwt-decode'
import log from 'loglevel'

import config from '../config'
import { HandlerFactory as createHandler } from '../handlers/Auth'
import PopupHandler from '../handlers/Popup/PopupHandler'
import PopupWithBcHandler from '../handlers/Popup/PopupWithBcHandler'
import localTssClient from '../handlers/Tkey/LocalTssClient'
import vuetify from '../plugins/vuetify'
import router from '../router'
import torus from '../torus'
import { clearEmbedSessionAsync, loadEmbedSessionAsync, saveEmbedSessionAsync } from '../utils/embedSessionStore'
import {
  ACCOUNT_TYPE,
  DISCORD,
  FACEBOOK,
  FEATURES_DEFAULT_WALLET_WINDOW,
  FEATURES_PROVIDER_CHANGE_WINDOW,
  LOCAL_TEST,
  RPC,
  SUPPORTED_NETWORK_TYPES,
  USER_INFO_REQUEST_APPROVED,
  USER_INFO_REQUEST_REJECTED,
} from '../utils/enums'
import { remove } from '../utils/httpHelpers'
import { evaluateSessionStatus } from '../utils/sessionTimer'
import { fakeStream, getIFrameOriginObject, isMain, isValidHttpUrl, sanitizeNetworkType } from '../utils/utils'
import {
  accountTrackerHandler,
  assetControllerHandler,
  billboardHandler,
  detectTokensControllerHandler,
  encryptionPublicKeyHandler,
  errorMsgHandler as errorMessageHandler,
  etherscanTxHandler,
  messageManagerHandler,
  metadataHandler,
  personalMessageManagerHandler,
  prefsControllerHandler,
  successMsgHandler as successMessageHandler,
  tokenRatesControllerHandler,
  transactionControllerHandler,
  typedMessageManagerHandler,
  unapprovedDecryptMsgsHandler,
  walletConnectHandler,
} from './controllerSubscriptions'
import initialState from './state'

const { baseRoute } = config
const { torusController } = torus || {}
const {
  accountTracker,
  txController,
  assetController,
  typedMessageManager,
  personalMessageManager,
  messageManager,
  detectTokensController,
  tokenRatesController,
  prefsController,
  networkController,
  assetDetectionController,
  walletConnectController,
  encryptionPublicKeyManager,
  decryptMessageManager,
} = torusController || {}

// stream to send logged in status
const { communicationMux = { getStream: () => fakeStream } } = torus || {}
const statusStream = communicationMux.getStream('status')
const oauthStream = communicationMux.getStream('oauth')
const userInfoStream = communicationMux.getStream('user_info')
const providerChangeStream = communicationMux.getStream('provider_change')
const widgetStream = communicationMux.getStream('widget')

const handleProviderChangeSuccess = () => {
  setTimeout(() => {
    providerChangeStream.write({
      name: 'provider_change_status',
      data: {
        success: true,
      },
    })
  }, 100)
}

const handleProviderChangeDeny = (error) => {
  providerChangeStream.write({
    name: 'provider_change_status',
    data: {
      success: false,
      err: error.message || 'Provider change status error',
    },
  })
}
// Have to do this here cause embed calls on init
if (prefsController) {
  prefsController.metadataStore.subscribe(metadataHandler)
}
let controllersSubscribed = false

function resetStore(store, handler, initState) {
  if (initState) store.putState(clone(initState))
  store.unsubscribe(handler)
}

export default {
  async logOut({ commit }, payload = {}) {
    const reason = payload && typeof payload.reason === 'string' ? payload.reason : ''
    controllersSubscribed = false
    commit('logOut', { ...initialState, networkType: sanitizeNetworkType(), networkId: 0 })
    // commit('setTheme', THEME_LIGHT_BLUE_NAME)
    // if (storageAvailable('sessionStorage')) window.sessionStorage.clear()
    statusStream.write({ loggedIn: false })
    resetStore(accountTracker.store, accountTrackerHandler)
    resetStore(txController.store, transactionControllerHandler)
    resetStore(assetController.store, assetControllerHandler)
    resetStore(typedMessageManager.store, typedMessageManagerHandler)
    resetStore(personalMessageManager.store, personalMessageManagerHandler)
    resetStore(messageManager.store, messageManagerHandler)
    resetStore(detectTokensController.detectedTokensStore, detectTokensControllerHandler, detectTokensController.initState)
    resetStore(tokenRatesController.store, tokenRatesControllerHandler)
    resetStore(prefsController.billboardStore, billboardHandler)
    resetStore(prefsController.store, prefsControllerHandler, { selectedAddress: '' })
    resetStore(prefsController.successStore, successMessageHandler)
    resetStore(prefsController.errorStore, errorMessageHandler)
    await walletConnectController.disconnect()
    resetStore(walletConnectController.store, walletConnectHandler, {})
    resetStore(txController.etherscanTxStore, etherscanTxHandler, [])
    resetStore(encryptionPublicKeyManager.store, encryptionPublicKeyHandler)
    resetStore(decryptMessageManager.store, unapprovedDecryptMsgsHandler)
    assetDetectionController.stopAssetDetection()
    localTssClient.reset()
    if (typeof torus.clearLocalAuthCache === 'function') {
      torus.clearLocalAuthCache()
    }
    await clearEmbedSessionAsync()
    commit('setTssState', {
      initialized: false,
      tssAddress: '',
      tssPublicKeyHex: '',
      tssNonce: 0,
      tssTag: 'default',
      activeFactorPubHex: '',
      factors: [],
    })
    torus.updateStaticData({ isUnlocked: false })
    const isEmbedRoute = typeof window !== 'undefined' && window.location && /^\/embed\//.test(String(window.location.pathname || ''))
    if (isMain && !isEmbedRoute) router.push(reason ? { path: '/logout', query: { reason } } : { path: '/logout' }).catch(() => {})
  },
  setSelectedCurrency({ commit }, payload) {
    torusController.setCurrentCurrency(payload, (error, data) => {
      if (error) log.error('currency fetch failed')
      else commit('setCurrencyData', data)
    })
  },
  async forceFetchTokens({ state }) {
    detectTokensController.refreshTokenBalances()
    assetDetectionController.restartAssetDetection()
    const { selectedAddress } = state
    try {
      const response = await prefsController.getEtherScanTokenBalances(selectedAddress)
      const { data } = response
      detectTokensController.detectEtherscanTokenBalance(data, selectedAddress)
    } catch {
      log.error('etherscan balance fetch failed')
    }
  },
  async showProviderChangePopup({ dispatch, state }, payload) {
    const { override, preopenInstanceId } = payload

    if (override) {
      setTimeout(() => {
        dispatch('setProviderType', payload).then(handleProviderChangeSuccess).catch(handleProviderChangeDeny)
      }, 500)
      return
    }
    try {
      const windowId = randomId()
      const channelName = `torus_provider_change_channel_${windowId}`
      const finalUrl = `${baseRoute}providerchange?integrity=true&instanceId=${windowId}`
      const providerChangeWindow = new PopupWithBcHandler({
        url: finalUrl,
        preopenInstanceId,
        target: '_blank',
        features: FEATURES_PROVIDER_CHANGE_WINDOW,
        channelName,
      })
      const result = await providerChangeWindow.handleWithHandshake({
        payload: {
          origin: getIFrameOriginObject(),
          payload,
          currentNetwork: state.networkType,
          whiteLabel: state.whiteLabel,
        },
      })
      const { approve = false } = result
      if (approve) {
        await dispatch('setProviderType', payload)
        handleProviderChangeSuccess()
      } else {
        handleProviderChangeDeny('user denied provider change request')
      }
    } catch (error) {
      log.error(error)
      handleProviderChangeDeny('user denied provider change request')
    }
  },
  async showUserInfoRequestPopup({ dispatch, state }, payload) {
    const { preopenInstanceId } = payload
    log.info(preopenInstanceId, 'userinfo')
    const handleDeny = () => {
      log.info('User Info Request denied')
      dispatch('updateUserInfoAccess', { approved: false })
      userInfoStream.write({ name: 'user_info_response', data: { payload: {}, approved: false } })
    }
    const handleSuccess = () => {
      log.info('User Info Request approved')
      dispatch('updateUserInfoAccess', { approved: true })
      const returnObject = JSON.parse(JSON.stringify(state.userInfo))
      delete returnObject.verifierParams
      userInfoStream.write({ name: 'user_info_response', data: { payload: returnObject, approved: true } })
    }
    try {
      const windowId = randomId()
      const channelName = `user_info_request_channel_${windowId}`
      const finalUrl = `${baseRoute}userinforequest?integrity=true&instanceId=${windowId}`
      const userInfoRequestWindow = new PopupWithBcHandler({
        url: finalUrl,
        preopenInstanceId,
        target: '_blank',
        features: FEATURES_PROVIDER_CHANGE_WINDOW,
        channelName,
      })
      const result = await userInfoRequestWindow.handleWithHandshake({
        payload: {
          origin: getIFrameOriginObject(),
          payload: { ...payload, typeOfLogin: state.userInfo.typeOfLogin },
          whiteLabel: state.whiteLabel,
        },
      })
      const { approve = false } = result
      if (approve) {
        handleSuccess()
      } else {
        handleDeny()
      }
    } catch (error) {
      log.error(error)
      handleDeny()
    }
  },
  showWalletPopup(context, payload) {
    const url = `${baseRoute}wallet${payload.path || ''}`
    const finalUrl = `${url}?integrity=true&instanceId=${torus.instanceId}`
    const walletWindow = new PopupHandler({ url: finalUrl, features: FEATURES_DEFAULT_WALLET_WINDOW })
    walletWindow.open()
    if (walletWindow.window.blur) walletWindow.window.blur()
    if (walletWindow.window.focus) setTimeout(walletWindow.window.focus(), 0)
  },
  addWallet(context, payload) {
    if (payload.ethAddress) {
      if (payload.accountType && payload.accountType !== ACCOUNT_TYPE.TSS) {
        throw new Error('Only TSS wallet accounts are supported in saral-poc-website')
      }
      context.commit('setWallet', {
        ...context.state.wallet,
        [payload.ethAddress]: {
          privateKey: '',
          accountType: ACCOUNT_TYPE.TSS,
          metadataNonceHex: payload.metadataNonce?.toString(16),
          isTss: true,
        },
      })
    }
  },
  updateUserInfoAccess({ commit }, payload) {
    if (payload.approved) commit('setUserInfoAccess', USER_INFO_REQUEST_APPROVED)
    else commit('setUserInfoAccess', USER_INFO_REQUEST_REJECTED)
  },
  updateSelectedAddress(_, payload) {
    torus.updateStaticData({ selectedAddress: payload.selectedAddress })
    torusController.setSelectedAccount(payload.selectedAddress)
  },
  updateNetworkId(context, payload) {
    context.commit('setNetworkId', payload.networkId)
    torus.updateStaticData({ networkId: payload.networkId })
  },
  async setProviderType({ commit, dispatch, state }, payload) {
    let networkType = payload.network
    let isSupportedNetwork = false
    if (SUPPORTED_NETWORK_TYPES[networkType?.host]) {
      networkType = SUPPORTED_NETWORK_TYPES[networkType.host]
      isSupportedNetwork = true
    } else if (!isValidHttpUrl(networkType?.host)) {
      throw new Error('Invalid RPC URL: must start with http:// or https://')
    } else {
      networkType = { ...networkType, host: networkType.host.trim() }
    }
    const currentTicker = networkType.ticker || 'ETH'
    commit('setNetworkType', networkType)
    if ((payload.type && payload.type === RPC) || !isSupportedNetwork) {
      return torusController.setCustomRpc(networkType.host, networkType.chainId || 1, currentTicker, networkType.networkName || '', {
        blockExplorerUrl: networkType.blockExplorer,
      })
    }
    await networkController.setProviderType(networkType.host)
    if (!config.supportedCurrencies.includes(state.selectedCurrency) && networkType.ticker !== state.selectedCurrency)
      await dispatch('setSelectedCurrency', { selectedCurrency: networkType.ticker, origin: 'home' })
    else await dispatch('setSelectedCurrency', { selectedCurrency: state.selectedCurrency, origin: 'store' })
    return undefined
  },
  async triggerLogin({ dispatch, commit, state }, { calledFromEmbed, verifier, preopenInstanceId }) {
    try {
      // This is to maintain backward compatibility
      const currentVeriferConfig = state.embedState.loginConfig[verifier]
      const locale = vuetify.framework.lang.current
      if (!currentVeriferConfig) throw new Error('Invalid verifier')
      const { typeOfLogin, clientId, jwtParameters, targetVerifier } = currentVeriferConfig
      const useLocalBypass = config.bypassOAuth
      const handlerVerifier = useLocalBypass ? 'test' : verifier
      const effectiveVerifier = useLocalBypass ? 'test' : targetVerifier || verifier
      const effectiveTypeOfLogin = useLocalBypass ? LOCAL_TEST : typeOfLogin
      const loginHandler = createHandler({
        typeOfLogin: effectiveTypeOfLogin,
        clientId: clientId || 'local-test',
        verifier: handlerVerifier,
        redirect_uri: config.redirect_uri,
        preopenInstanceId,
        jwtParameters: deepmerge(
          {
            ui_locales: locale,
            languageDictionary: JSON.stringify({
              title: vuetify.framework.lang.t('$vuetify.walletHome.auth0Title') || '',
              error: {
                passwordless: {
                  invalid_user_password: vuetify.framework.lang.t('$vuetify.login.invalid_user_password') || '',
                },
              },
            }),
          },
          jwtParameters || {}
        ),
      })
      if (!calledFromEmbed && !useLocalBypass && loginHandler.finalURL) {
        window.location.href = loginHandler.finalURL.href
        return
      }
      const loginParameters = await loginHandler.handleLoginWindow()
      const { accessToken, idToken } = loginParameters
      const userInfo = await loginHandler.getUserInfo(loginParameters)
      const { profileImage, name, email, verifierId, typeOfLogin: returnTypeOfLogin } = userInfo
      commit('setUserInfo', {
        profileImage,
        name,
        email,
        verifierId,
        verifier: effectiveVerifier,
        verifierParams: { verifier_id: verifierId, ...(effectiveVerifier === 'test' ? { id: verifierId } : {}) },
        typeOfLogin: returnTypeOfLogin,
      })
      await dispatch('handleLogin', { calledFromEmbed, oAuthToken: idToken || accessToken })
    } catch (error) {
      if (error.code === 'TSS_RECOVERY_REQUIRED' || error.code === 'TSS_CREATE_REQUIRED') {
        log.info(`Login paused: ${error.code}`)
      } else {
        log.error(error)
        oauthStream.write({ err: { message: error.message } })
        commit('setOAuthModalStatus', false)
      }
      throw error
    }
  },
  subscribeToControllers() {
    if (controllersSubscribed) return
    controllersSubscribed = true
    accountTracker.store.subscribe(accountTrackerHandler)
    txController.store.subscribe(transactionControllerHandler)
    assetController.store.subscribe(assetControllerHandler)
    typedMessageManager.store.subscribe(typedMessageManagerHandler)
    personalMessageManager.store.subscribe(personalMessageManagerHandler)
    messageManager.store.subscribe(messageManagerHandler)
    detectTokensController.detectedTokensStore.subscribe(detectTokensControllerHandler)
    tokenRatesController.store.subscribe(tokenRatesControllerHandler)

    prefsController.successStore.subscribe(successMessageHandler)
    prefsController.errorStore.subscribe(errorMessageHandler)
    prefsController.billboardStore.subscribe(billboardHandler)
    prefsController.store.subscribe(prefsControllerHandler)
    txController.etherscanTxStore.subscribe(etherscanTxHandler)
    walletConnectController.store.subscribe(walletConnectHandler)
    encryptionPublicKeyManager.store.subscribe(encryptionPublicKeyHandler)
    decryptMessageManager.store.subscribe(unapprovedDecryptMsgsHandler)
  },
  async initTorusKeyring({ dispatch, commit, state }, payload) {
    const { keys, calledFromEmbed, rehydrate, postboxAddress } = payload
    const tssKeys = (keys || []).filter((x) => x && x.accountType === ACCOUNT_TYPE.TSS)
    if (tssKeys.length === 0) {
      return []
    }

    return Promise.all(
      tssKeys.map((x) => {
        dispatch('addWallet', x) // synchronous
        return prefsController.init({
          address: x.ethAddress,
          calledFromEmbed,
          userInfo: state.userInfo,
          rehydrate,
          dispatch,
          commit,
          jwtToken: x.jwtToken,
          accountType: ACCOUNT_TYPE.TSS,
          postboxAddress,
        })
      })
    )
  },
  async finalizeTssLogin({ state, dispatch, commit }, { tssStatus, calledFromEmbed }) {
    const {
      userInfo: { verifier },
    } = state
    const selectedAddress = tssStatus?.tssAddress || ''

    if (!selectedAddress || !Object.keys(state.wallet).includes(selectedAddress)) {
      await dispatch('logOut')
      throw new Error('No TSS account available')
    }
    dispatch('updateSelectedAddress', { selectedAddress }) // synchronous
    // continue enable function
    if (calledFromEmbed) {
      setTimeout(() => {
        oauthStream.write({ selectedAddress })
        commit('setOAuthModalStatus', false)
      }, 50)
    }
    // TODO: deprecate rehydrate false for the next major version bump
    statusStream.write({ loggedIn: true, rehydrate: false, verifier })
    commit('setRehydrationStatus', true)
    torus.updateStaticData({ isUnlocked: true })
    const oauthToken = typeof torus.getCachedSessionToken === 'function' ? torus.getCachedSessionToken(verifier, state.userInfo?.verifierId) : ''
    await saveEmbedSessionAsync({
      userInfo: state.userInfo,
      wallet: state.wallet,
      selectedAddress,
      postboxKey: state.postboxKey,
      networkType: state.networkType,
      networkId: state.networkId,
      jwtToken: state.jwtToken,
      oauthToken,
      sessionExpiresAt: state.sessionExpiresAt,
      lastActivityAt: state.lastActivityAt,
    })
  },
  async checkPendingTssSetup({ state }) {
    const postboxKeyHex = state.postboxKey?.privateKey || ''
    const { verifier, verifierId } = state.userInfo || {}
    if (!postboxKeyHex || !verifier || !verifierId) return null
    return localTssClient.probeExistingTssWallet({ postboxKeyHex, verifier, verifierId })
  },
  async handleLogin({ state, dispatch, commit }, { calledFromEmbed, oAuthToken }) {
    // The error in this is caught above
    dispatch('subscribeToControllers')
    await dispatch('calculatePostboxKey', { oAuthToken })
    dispatch('cleanupOAuth', { oAuthToken })

    const postboxKeyHex = state.postboxKey?.privateKey || ''
    if (!postboxKeyHex) {
      throw new Error('Missing user postbox key for Saral wallet setup')
    }
    const { hasExistingTss } = await localTssClient.probeExistingTssWallet({
      postboxKeyHex,
      verifier: state.userInfo.verifier,
      verifierId: state.userInfo.verifierId,
    })
    if (!hasExistingTss) {
      // Open /wallet/home without creating a wallet yet; user clicks "Create TSS Wallet" on Home
      commit('setRehydrationStatus', true)
      if (calledFromEmbed) {
        oauthStream.write({ status: 'TSS_CREATE_REQUIRED' })
      }
      return { status: 'needs_create' }
    }

    const tssStatus = await dispatch('enableTssWallet', {
      makeDefault: true,
      selectOnComplete: true,
      calledFromEmbed,
    })
    await dispatch('finalizeTssLogin', { tssStatus, calledFromEmbed })
    return { status: 'ready', tssStatus }
  },
  async createTssLogin({ dispatch }, { calledFromEmbed = false } = {}) {
    dispatch('subscribeToControllers')
    const tssStatus = await dispatch('enableTssWallet', {
      makeDefault: true,
      selectOnComplete: true,
      calledFromEmbed,
    })
    await dispatch('finalizeTssLogin', { tssStatus, calledFromEmbed })
    return tssStatus
  },
  async recoverTssLogin({ dispatch }, { factorKeyHex, calledFromEmbed = false }) {
    dispatch('subscribeToControllers')
    const tssStatus = await dispatch('enableTssWallet', {
      factorKeyHex,
      makeDefault: true,
      selectOnComplete: true,
      calledFromEmbed,
    })
    await dispatch('finalizeTssLogin', { tssStatus, calledFromEmbed })
    return tssStatus
  },
  async getTorusKey(_, { verifier, verifierId, verifierParams, oAuthToken }) {
    if (!verifier) throw new Error('Verifier is required')
    const { torusNodeEndpoints, torusNodePub, torusIndexes } = await torus.nodeDetailManager.getNodeDetails()
    const publicAddress = await torus.getPublicAddress(torusNodeEndpoints, torusNodePub, { verifier, verifierId })
    log.info('New private key assigned to user at address ', publicAddress)
    const torusKey = await torus.retrieveShares(torusNodeEndpoints, torusIndexes, verifier, verifierParams, oAuthToken)
    if (publicAddress.toLowerCase() !== torusKey.ethAddress.toLowerCase()) throw new Error('Invalid Key')
    return torusKey
  },
  cleanupOAuth({ state }, payload) {
    const {
      userInfo: { typeOfLogin },
    } = state
    const { oAuthToken } = payload
    if (typeOfLogin === FACEBOOK) {
      remove(`https://graph.facebook.com/me/permissions?access_token=${oAuthToken}`)
        .then((resp) => log.info(resp))
        .catch((error) => log.error(error))
    } else if (typeOfLogin === DISCORD) {
      prefsController.revokeDiscord(oAuthToken)
    }
  },
  async rehydrate({ state, dispatch, commit }) {
    const { wcConnectorSession } = state
    const hasLocalWallet = Object.keys(state.wallet || {}).length > 0 || Boolean(state.postboxKey?.privateKey)
    const sharedSession = hasLocalWallet ? null : await loadEmbedSessionAsync()
    let { selectedAddress, wallet, networkType, networkId, jwtToken, sessionExpiresAt, lastActivityAt, postboxKey } = state
    let { verifier } = state.userInfo
    try {
      // If this is a fresh popup window (/embed/approve) or new wallet tab, restore the encrypted shared session
      if (sharedSession && Object.keys(sharedSession.wallet || {}).length > 0) {
        const nextUserInfo = sharedSession.userInfo || {}
        const nextWallet = sharedSession.wallet || {}
        const nextPostboxKey = sharedSession.postboxKey || {}
        commit('setUserInfo', nextUserInfo)
        commit('setWallet', nextWallet)
        commit('setPostboxKey', nextPostboxKey)
        if (sharedSession.networkType) commit('setNetworkType', sharedSession.networkType)
        if (sharedSession.networkId) commit('setNetworkId', sharedSession.networkId)
        if (sharedSession.jwtToken) commit('setJwtToken', sharedSession.jwtToken)
        commit('setSessionExpiresAt', sharedSession.sessionExpiresAt || 0)
        commit('setLastActivityAt', sharedSession.lastActivityAt || Date.now())
        if (sharedSession.oauthToken && nextUserInfo.verifier && nextUserInfo.verifierId && typeof torus._setSessionToken === 'function') {
          torus._setSessionToken(`${nextUserInfo.verifier}:${nextUserInfo.verifierId}`, sharedSession.oauthToken)
        }
        selectedAddress = sharedSession.selectedAddress || ''
        wallet = nextWallet
        networkType = sharedSession.networkType || networkType
        networkId = sharedSession.networkId || networkId
        jwtToken = sharedSession.jwtToken || jwtToken
        verifier = nextUserInfo.verifier || verifier
        sessionExpiresAt = sharedSession.sessionExpiresAt || 0
        lastActivityAt = sharedSession.lastActivityAt || 0
        postboxKey = nextPostboxKey
      }
      const hasPersistedSession = Object.keys(wallet || {}).length > 0 || Boolean(postboxKey?.privateKey)
      if (hasPersistedSession && (sessionExpiresAt > 0 || lastActivityAt > 0)) {
        const sessionStatus = evaluateSessionStatus({
          nowMs: Date.now(),
          sessionExpiresAt,
          lastActivityAt,
          idleTimeoutMs: config.idleTimeoutMs,
          warningMs: config.sessionWarningMs,
        })
        if (sessionStatus.expired) {
          await dispatch('logOut', { reason: sessionStatus.reason })
          commit('setRehydrationStatus', true)
          return
        }
      }
      const safeNetworkType = sanitizeNetworkType(networkType)
      if (SUPPORTED_NETWORK_TYPES[safeNetworkType.host]) await dispatch('setProviderType', { network: safeNetworkType })
      else await dispatch('setProviderType', { network: safeNetworkType, type: RPC })
      const allWalletKeys = Object.keys(wallet)
      const tssAddresses = allWalletKeys.filter((x) => wallet[x]?.accountType === ACCOUNT_TYPE.TSS)
      if (tssAddresses.length === 0) {
        if (allWalletKeys.length > 0) {
          await dispatch('logOut')
        }
        commit('setRehydrationStatus', true)
        return
      }
      dispatch('subscribeToControllers')
      await dispatch('initTorusKeyring', {
        keys: tssAddresses.map((x) => ({
          ethAddress: x,
          privKey: '',
          accountType: ACCOUNT_TYPE.TSS,
          jwtToken: jwtToken[x],
          isTss: true,
        })),
        calledFromEmbed: false,
        rehydrate: true,
        postboxAddress: state.postboxKey?.ethAddress,
      })
      const rehydratedTss = await dispatch('rehydrateTssWallet', { expectedAddress: tssAddresses[0] }).catch((tssError) => {
        log.error('Failed to rehydrate TSS wallet:', tssError)
        return null
      })
      if (!rehydratedTss) {
        await dispatch('logOut')
        commit('setRehydrationStatus', true)
        return
      }
      const nextSelectedAddress = tssAddresses.includes(selectedAddress) ? selectedAddress : tssAddresses[0]
      if (nextSelectedAddress) {
        dispatch('updateSelectedAddress', { selectedAddress: nextSelectedAddress }) // synchronous
        dispatch('updateNetworkId', { networkId })
        // TODO: deprecate rehydrate true for the next major version bump
        statusStream.write({ loggedIn: true, rehydrate: true, verifier })
        if (Object.keys(wcConnectorSession).length > 0) dispatch('initWalletConnect', { session: wcConnectorSession })
        log.info('rehydrated TSS wallet')
        torus.updateStaticData({ isUnlocked: true })
      }
      commit('setRehydrationStatus', true)
    } catch (error) {
      log.error('Failed to rehydrate', error)
      commit('setRehydrationStatus', true)
    }
  },
  cancelLogin({ commit, dispatch }) {
    oauthStream.write({ err: { message: 'User cancelled login' } })
    commit('setOAuthModalStatus', false)
    dispatch('toggleWidgetVisibility', false)
  },
  startLogin({ commit, dispatch }) {
    commit('setOAuthModalStatus', true)
    dispatch('toggleWidgetVisibility', true)
  },
  toggleWidgetVisibility(context, payload) {
    widgetStream.write({
      data: payload,
    })
  },
  initWalletConnect(_, payload) {
    return walletConnectController.init(payload)
  },
  disconnectWalletConnect(_, __) {
    return walletConnectController.disconnect()
  },
  decryptMessage(_, payload) {
    return torusController.decryptMessageInline(payload)
  },
}
