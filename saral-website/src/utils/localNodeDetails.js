import log from 'loglevel'
import Web3 from 'web3'

import { isNonLoopbackLocalOrigin } from './localOrigin'

const NODE_LIST_ABI = [
  {
    constant: true,
    inputs: [],
    name: 'currentEpoch',
    outputs: [{ name: '', type: 'uint256' }],
    type: 'function',
  },
  {
    constant: true,
    inputs: [{ name: 'epoch', type: 'uint256' }],
    name: 'getNodes',
    outputs: [{ name: '', type: 'address[]' }],
    type: 'function',
  },
  {
    constant: true,
    inputs: [{ name: 'nodeAddress', type: 'address' }],
    name: 'nodeDetails',
    outputs: [
      { name: 'declaredIp', type: 'string' },
      { name: 'position', type: 'uint256' },
      { name: 'pubKx', type: 'uint256' },
      { name: 'pubKy', type: 'uint256' },
      { name: 'tmP2PListenAddress', type: 'string' },
      { name: 'p2pListenAddress', type: 'string' },
    ],
    type: 'function',
  },
]

const CLUSTER_CONFIG = {
  1: { name: 'foundation', jrpcBase: 18080, tssBase: 19010 },
  2: { name: 'public', jrpcBase: 18180, tssBase: 19110 },
  3: { name: 'private', jrpcBase: 18280, tssBase: 19210 },
}

function parseClusterIp(declaredIp, fallbackCluster = 1, fallbackIndex = 1) {
  const match = /^192\.167\.10\.(\d)(\d)(?::\d+)?$/.exec(declaredIp || '')
  if (match) {
    const clusterDigit = Number(match[1])
    const nodeIdx = Number(match[2])
    const cfg = CLUSTER_CONFIG[clusterDigit] || CLUSTER_CONFIG[fallbackCluster]
    return { matched: true, clusterName: cfg.name, jrpcBase: cfg.jrpcBase, tssBase: cfg.tssBase, idx: nodeIdx }
  }
  const cfg = CLUSTER_CONFIG[fallbackCluster] || CLUSTER_CONFIG[1]
  return { matched: false, clusterName: cfg.name, jrpcBase: cfg.jrpcBase, tssBase: cfg.tssBase, idx: fallbackIndex }
}

export function mapLocalDeclaredIp(declaredIp, fallbackCluster = 1, fallbackIndex = 1) {
  const host = (typeof window !== 'undefined' && window.location && window.location.hostname) || '127.0.0.1'
  const info = parseClusterIp(declaredIp, fallbackCluster, fallbackIndex)
  if (info.matched) {
    if (isNonLoopbackLocalOrigin()) {
      return `${window.location.origin}/local-nodes/${info.clusterName}/${info.idx}/jrpc`
    }
    return `http://${host}:${info.jrpcBase + info.idx}/jrpc`
  }
  return declaredIp.startsWith('http://') || declaredIp.startsWith('https://') ? `${declaredIp}/jrpc` : `http://${declaredIp}/jrpc`
}

export function mapLocalTssEndpoint(declaredIp, fallbackIndex = 1, fallbackCluster = 1) {
  const host = (typeof window !== 'undefined' && window.location && window.location.hostname) || '127.0.0.1'
  const info = parseClusterIp(declaredIp, fallbackCluster, fallbackIndex)
  if (isNonLoopbackLocalOrigin()) {
    return `${window.location.origin}/local-tss/${info.clusterName}/${info.idx}`
  }
  return `http://${host}:${info.tssBase + info.idx}`
}

async function fetchSingleClusterDetails(web3, proxyAddress, clusterDigit) {
  const contract = new web3.eth.Contract(NODE_LIST_ABI, proxyAddress)
  let epoch = 1
  try {
    const onChainEpoch = await contract.methods.currentEpoch().call()
    if (Number(onChainEpoch) > 0) epoch = Number(onChainEpoch)
  } catch (epochError) {
    log.debug('NodeList contract has no currentEpoch(), defaulting to epoch 1', epochError.message)
  }

  const nodeAddresses = await contract.methods.getNodes(epoch).call()
  const details = await Promise.all(nodeAddresses.map((addr) => contract.methods.nodeDetails(addr).call()))
  details.sort((a, b) => Number(a.position) - Number(b.position))

  const torusNodeEndpoints = details.map((d) => mapLocalDeclaredIp(d.declaredIp, clusterDigit, Number(d.position)))
  const torusNodeRSSEndpoints = details.map((d) => mapLocalTssEndpoint(d.declaredIp, Number(d.position), clusterDigit))

  return {
    currentEpoch: epoch,
    nodeListAddress: proxyAddress,
    torusNodeEndpoints,
    torusNodeSSSEndpoints: [...torusNodeEndpoints],
    torusNodeRSSEndpoints,
    torusNodeTSSEndpoints: [...torusNodeRSSEndpoints],
    torusNodePub: details.map((d) => ({
      X: web3.utils.toHex(d.pubKx).replace(/^0x/, ''),
      Y: web3.utils.toHex(d.pubKy).replace(/^0x/, ''),
    })),
    torusIndexes: details.map((d) => Number(d.position)),
    updated: true,
  }
}

export default function createLocalNodeDetailManager({ rpcUrl, proxyAddress, publicProxyAddress, privateProxyAddress }) {
  const web3 = new Web3(rpcUrl)
  const cached = {
    currentEpoch: 1,
    nodeListAddress: proxyAddress,
    torusNodeEndpoints: [],
    torusNodeSSSEndpoints: [],
    torusNodeRSSEndpoints: [],
    torusNodeTSSEndpoints: [],
    torusNodePub: [],
    torusIndexes: [],
    updated: false,
  }
  let cachedMulti = null

  return {
    async getNodeDetails() {
      try {
        const res = await fetchSingleClusterDetails(web3, proxyAddress, 1)
        Object.assign(cached, res)
      } catch (error) {
        log.error('Failed to query local NodeList contract:', error)
      }
      return cached
    },
    async getMultiClusterNodeDetails() {
      if (!publicProxyAddress || !privateProxyAddress) {
        return null
      }
      try {
        const [foundation, publicCluster, privateCluster] = await Promise.all([
          fetchSingleClusterDetails(web3, proxyAddress, 1),
          fetchSingleClusterDetails(web3, publicProxyAddress, 2),
          fetchSingleClusterDetails(web3, privateProxyAddress, 3),
        ])
        Object.assign(cached, foundation)
        cachedMulti = {
          foundation,
          public: publicCluster,
          private: privateCluster,
        }
      } catch (error) {
        log.error('Failed to query multi-cluster local NodeList contracts:', error)
      }
      return cachedMulti
    },
  }
}
