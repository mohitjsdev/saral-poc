import NodeDetailManager from '@toruslabs/fetch-node-details'
import log from 'loglevel'
import LocalMessageDuplexStream from 'post-message-stream'
import Web3 from 'web3'

import TorusController from './controllers/TorusController'
import setupMultiplex from './controllers/utils/setupMultiplex'
import { DEFAULT_NETWORK_VERSION } from './utils/enums'
import createLocalNodeDetailManager from './utils/localNodeDetails'
import { resolveLocalOriginUrl } from './utils/localOrigin'
import { getIFrameOrigin, isMain, isPwa, sanitizeNetworkType, storageAvailable } from './utils/utils'
// import store from './store'
let storeReference
let deferredDispatch = []
function getStore() {
  return (
    storeReference || {
      dispatch(...arguments_) {
        deferredDispatch.push(() => {
          storeReference.dispatch(...arguments_)
        })
      },
    }
  )
}

export function injectStore(s) {
  storeReference = s
  deferredDispatch.forEach((fn) => fn())
  deferredDispatch = []
}

function triggerUi(type, payload, request) {
  log.info(`TRIGGERUI:${type}`, payload, request)
  getStore().dispatch('showPopup', { payload, request })
}

function onloadTorus(torus) {
  let sessionData

  if (storageAvailable(!isPwa ? 'sessionStorage' : 'localStorage')) {
    const storage = isPwa ? localStorage : sessionStorage
    sessionData = storage.getItem('saral-poc-app')
  }

  let parsedSessionNetwork
  try {
    const parsedSession = sessionData ? JSON.parse(sessionData) : null
    parsedSessionNetwork = parsedSession && parsedSession.defaultNetworkVersion === DEFAULT_NETWORK_VERSION ? parsedSession.networkType : undefined
  } catch {
    parsedSessionNetwork = undefined
  }
  const sessionCachedNetwork = sanitizeNetworkType(parsedSessionNetwork)

  const torusController = new TorusController({
    sessionCachedNetwork,
    showUnconfirmedMessage: triggerUi.bind(window, 'showUnconfirmedMessage'),
    unlockAccountMessage: triggerUi.bind(window, 'unlockAccountMessage'),
    showUnapprovedTx: triggerUi.bind(window, 'showUnapprovedTx'),
    openPopup: triggerUi.bind(window, 'bindopenPopup'),
    storeProps: () => {
      const { state } = getStore()
      const { selectedAddress, wallet } = state || {}
      return { selectedAddress, wallet }
    },
    storeDispatch: () => getStore().dispatch,
    rehydrate() {
      getStore().dispatch('rehydrate')
    },
  })

  torus.torusController = torusController

  torusController.provider.setMaxListeners(100)
  torus.web3 = new Web3(torusController.provider)

  const proxyNetwork = resolveLocalOriginUrl('/local-rpc', process.env.VUE_APP_PROXY_NETWORK)
  const useLocalNodeDetailManager = Boolean(proxyNetwork) && (process.env.VUE_APP_LOCAL_CLUSTER === 'true' || proxyNetwork.startsWith('http://'))
  torus.nodeDetailManager = useLocalNodeDetailManager
    ? createLocalNodeDetailManager({
        rpcUrl: proxyNetwork,
        proxyAddress: process.env.VUE_APP_PROXY_ADDRESS,
        publicProxyAddress: process.env.VUE_APP_PUBLIC_PROXY_ADDRESS,
        privateProxyAddress: process.env.VUE_APP_PRIVATE_PROXY_ADDRESS,
      })
    : new NodeDetailManager({ network: proxyNetwork, proxyAddress: process.env.VUE_APP_PROXY_ADDRESS })
  torus.nodeDetailManager
    .getNodeDetails()
    .then((nodeDetails) => log.info(nodeDetails))
    .catch((error) => log.error(error))

  // we use this to start accounttracker balances
  torusController.setupControllerConnection()

  if (isMain) return torus

  const metamaskStream = new LocalMessageDuplexStream({
    name: 'iframe_metamask',
    target: 'embed_metamask',
    targetWindow: window.parent,
  })

  const communicationStream = new LocalMessageDuplexStream({
    name: 'iframe_comm',
    target: 'embed_comm',
    targetWindow: window.parent,
  })

  torus.metamaskMux = setupMultiplex(metamaskStream)
  torus.communicationMux = setupMultiplex(communicationStream)
  torus.communicationMux.setMaxListeners(50)

  const providerOutStream = torus.metamaskMux.getStream('provider')

  torusController.setupUntrustedCommunication(providerOutStream, getIFrameOrigin())

  return torus
}

export default onloadTorus
