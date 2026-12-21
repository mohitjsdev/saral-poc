#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const path = require('node:path')

const ROOT_DIR = path.resolve(__dirname, '..')
const fromRoot = (...segments) => path.join(ROOT_DIR, ...segments)

const BN = require(fromRoot('tss-nodes/node_modules/bn.js'))
const elliptic = require(fromRoot('tss-nodes/node_modules/elliptic'))
const { keccak256 } = require(fromRoot('tss-nodes/node_modules/ethereum-cryptography/keccak'))
const { Transaction } = require(fromRoot('saral-poc-website/node_modules/ethereumjs-tx'))
const Common = require(fromRoot('saral-poc-website/node_modules/ethereumjs-common')).default
const ethUtil = require(fromRoot('saral-poc-website/node_modules/ethereumjs-util'))

const {
  TKeyTSS,
  TSSTorusServiceProvider,
  factorKeyCurve,
  signDigestWithTss,
  bnToBigInt,
  toEllipticPoint,
} = require(fromRoot('tkey/packages/tss/dist/lib.cjs/index.js'))
const { KeyType, Point, ShareStore } = require(fromRoot('tkey/node_modules/@tkey/common-types/dist/lib.cjs/index.js'))
const { TorusStorageLayer } = require(fromRoot('tkey/node_modules/@tkey/storage-layer-torus/dist/lib.cjs/index.js'))

const ec = new elliptic.ec('secp256k1')

const METADATA_URL = 'http://127.0.0.1:5051'
const GANACHE_URL = 'http://127.0.0.1:8545'
const NODELISTS = {
  foundation: { address: '0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8', jrpcBase: 18080, tssBase: 19010 },
  public: { address: '0x6dD289483c495D35c337508933a31Ccb9ff1CD02', jrpcBase: 18180, tssBase: 19110 },
  private: { address: '0x9F7579cE6d0d7102A08c67518e3634945E40F098', jrpcBase: 18280, tssBase: 19210 },
}
const Web3 = require(fromRoot('saral-poc-website/node_modules/web3'))
const NODE_LIST_ABI = require(fromRoot('saral-node/solidity/build/contracts/NodeList.json')).abi

let rpcSeq = 1
function rpcCall(url, method, params = []) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: rpcSeq++, method, params })
    const u = new URL(url)
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 15000,
      },
      (res) => {
        let data = ''
        res.on('data', (c) => {
          data += c
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(data))
          } catch (err) {
            reject(err)
          }
        })
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

async function ganacheRpc(method, params = []) {
  const res = await rpcCall(GANACHE_URL, method, params)
  if (res.error) throw new Error(`Ganache ${method} error: ${JSON.stringify(res.error)}`)
  return res.result
}

async function waitForReceipt(txHash) {
  for (let i = 0; i < 40; i += 1) {
    const receipt = await ganacheRpc('eth_getTransactionReceipt', [txHash])
    if (receipt && receipt.blockNumber) {
      assert.equal(receipt.status, '0x1', `Tx ${txHash} failed: ${JSON.stringify(receipt)}`)
      return receipt
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`Timed out waiting for receipt of ${txHash}`)
}

async function getSingleClusterFromChain(web3, cfg) {
  const contract = new web3.eth.Contract(NODE_LIST_ABI, cfg.address)
  const nodeAddrs = await contract.methods.getNodes(1).call()
  const details = await Promise.all(nodeAddrs.map((a) => contract.methods.nodeDetails(a).call()))
  details.sort((a, b) => Number(a.position) - Number(b.position))
  assert.equal(details.length, 5, `Expected 5 nodes on ${cfg.address}, got ${details.length}`)

  const torusNodeEndpoints = details.map((d) => {
    const m = /^192\.167\.10\.\d(\d)/.exec(d.declaredIp || '')
    const cfgIdx = m ? Number(m[1]) : Number(d.position)
    return `http://127.0.0.1:${cfg.jrpcBase + cfgIdx}/jrpc`
  })
  const torusNodeTSSEndpoints = details.map((d) => {
    const m = /^192\.167\.10\.\d(\d)/.exec(d.declaredIp || '')
    const cfgIdx = m ? Number(m[1]) : Number(d.position)
    return `http://127.0.0.1:${cfg.tssBase + cfgIdx}`
  })

  return {
    torusNodeEndpoints,
    torusNodeSSSEndpoints: [...torusNodeEndpoints],
    torusNodeRSSEndpoints: [...torusNodeTSSEndpoints],
    torusNodeTSSEndpoints,
    torusNodePub: details.map((d) => ({
      X: web3.utils.toHex(d.pubKx).replace(/^0x/, '').padStart(64, '0'),
      Y: web3.utils.toHex(d.pubKy).replace(/^0x/, '').padStart(64, '0'),
    })),
    torusIndexes: details.map((d) => Number(d.position)),
  }
}

async function getMultiClusterDetailsFromChain() {
  const web3 = new Web3(GANACHE_URL)
  const [foundation, publicCluster, privateCluster] = await Promise.all([
    getSingleClusterFromChain(web3, NODELISTS.foundation),
    getSingleClusterFromChain(web3, NODELISTS.public),
    getSingleClusterFromChain(web3, NODELISTS.private),
  ])
  return { foundation, public: publicCluster, private: privateCluster }
}

async function lookupOrAssignKey(endpoints, verifier, verifierId, extendedVerifierId) {
  const params = {
    verifier,
    verifier_id: verifierId,
    ...(extendedVerifierId ? { extended_verifier_id: extendedVerifierId } : {}),
  }
  const check = async () => {
    const res = await Promise.all(endpoints.map((ep) => rpcCall(ep, 'VerifierLookupRequest', params).catch(() => null)))
    return res.filter((r) => r && r.result && Array.isArray(r.result.keys) && r.result.keys.length > 0)
  }
  let ok = await check()
  if (ok.length < 3) {
    await rpcCall(endpoints[0], 'KeyAssign', params)
    for (let i = 0; i < 25; i += 1) {
      await new Promise((r) => setTimeout(r, 300))
      ok = await check()
      if (ok.length >= 3) break
    }
  }
  assert.ok(ok.length >= 3, `Expected >=3 nodes with assigned key for ${extendedVerifierId || verifierId} on ${endpoints[0]}`)
  const k = ok[0].result.keys[0]
  return {
    X: k.pub_key_X.padStart(64, '0'),
    Y: k.pub_key_Y.padStart(64, '0'),
    evmAddress: k.address,
  }
}

async function getSignedClusterAuth(endpoints, verifier, verifierId, baseToken = 'blublu') {
  const kp = ec.genKeyPair()
  const temppubx = kp.getPublic().getX().toString(16, 64)
  const temppuby = kp.getPublic().getY().toString(16, 64)
  const idToken = baseToken.includes(':') ? baseToken : `${baseToken}:${crypto.randomBytes(8).toString('hex')}`
  const tokencommitment = Buffer.from(keccak256(Buffer.from(idToken, 'utf8'))).toString('hex')
  const commitRes = await Promise.all(
    endpoints.map((ep) =>
      rpcCall(ep, 'CommitmentRequest', {
        messageprefix: 'mug00',
        tokencommitment,
        temppubx,
        temppuby,
        verifieridentifier: verifier,
      }).catch(() => null)
    )
  )
  const nodeSigs = commitRes.filter((r) => r && !r.error && r.result).map((r) => r.result)
  assert.ok(nodeSigs.length >= 4, `Expected >=4 commitments from ${endpoints[0]}, got ${nodeSigs.length}`)
  return [JSON.stringify({ verifier, verifierId, idToken, nodeSigs })]
}

async function getSignedAuthByCluster(multiDetails, verifier, verifierId) {
  const [foundation, publicAuth, privateAuth] = await Promise.all([
    getSignedClusterAuth(multiDetails.foundation.torusNodeEndpoints, verifier, verifierId),
    getSignedClusterAuth(multiDetails.public.torusNodeEndpoints, verifier, verifierId),
    getSignedClusterAuth(multiDetails.private.torusNodeEndpoints, verifier, verifierId),
  ])
  return { foundation, public: publicAuth, private: privateAuth }
}

function pointToEthAddress(pubPoint) {
  const x = pubPoint.x.toString(16).padStart(64, '0')
  const y = pubPoint.y.toString(16).padStart(64, '0')
  const h = keccak256(Buffer.from(`${x}${y}`, 'hex'))
  return ethUtil.toChecksumAddress(`0x${Buffer.from(h).slice(-20).toString('hex')}`)
}

async function sendDkls10PartyTx({ tKey, factorKey, fromAddress, toAddress, valueHex, clusterSelectedServers, clusterAuthSignatures }) {
  const netVer = await ganacheRpc('net_version', [])
  const chainId = Number(netVer) || 1337
  const nonceHex = await ganacheRpc('eth_getTransactionCount', [fromAddress, 'pending'])
  const gasPriceHex = await ganacheRpc('eth_gasPrice', [])
  const common = Common.forCustomChain(1, { chainId }, 'istanbul')
  const tx = new Transaction(
    {
      nonce: nonceHex,
      gasPrice: gasPriceHex,
      gasLimit: '0x5208',
      to: toAddress,
      value: valueHex,
      chainId,
    },
    { common }
  )
  const msgHash = tx.hash(false)
  const { r, s, recoveryParam } = await signDigestWithTss({
    tKey,
    factorKey,
    digest32: new Uint8Array(msgHash),
    authSignatures: clusterAuthSignatures.foundation,
    clusterAuthSignatures,
    accountIndex: 0,
    clusterSelectedServers,
    socketPath: '/tss/socket.io',
  })
  const v = recoveryParam + 27 + (tx._implementsEIP155() ? tx.getChainId() * 2 + 8 : 0)
  Object.assign(tx, {
    r: Buffer.from(r.toArray('be', 32)),
    s: Buffer.from(s.toArray('be', 32)),
    v,
  })
  assert.equal(tx.verifySignature(), true, '10-party DKLS EIP-155 signature must verify')
  assert.equal(`0x${tx.getSenderAddress().toString('hex').toLowerCase()}`, fromAddress.toLowerCase())

  const rawTx = `0x${tx.serialize().toString('hex')}`
  const txHash = await ganacheRpc('eth_sendRawTransaction', [rawTx])
  await waitForReceipt(txHash)
  return txHash
}

function makeMultiClusterCustomAuthShim(multiDetails) {
  return {
    nodeDetailManager: {
      getNodeDetails: async () => multiDetails.foundation,
      getMultiClusterNodeDetails: async () => multiDetails,
    },
    torus: {
      async getPublicAddress(endpoints, _nodePubs, verifierParams) {
        const keyData = await lookupOrAssignKey(
          endpoints,
          verifierParams.verifier,
          verifierParams.verifierId,
          verifierParams.extendedVerifierId
        )
        return {
          finalKeyData: { X: keyData.X, Y: keyData.Y, evmAddress: keyData.evmAddress },
          oAuthKeyData: { X: keyData.X, Y: keyData.Y, evmAddress: keyData.evmAddress },
          nodesData: { nodeIndexes: [1, 2, 3, 4, 5] },
        }
      },
    },
  }
}

async function main() {
  const multiDetails = await getMultiClusterDetailsFromChain()
  const verifier = 'test'
  const verifierId = `tss-3c-e2e-${Date.now()}@torus.test`
  const serviceKeyHex = ec.genKeyPair().getPrivate().toString(16, 64)

  const createTKeyInstance = () => {
    const serviceProvider = new TSSTorusServiceProvider({
      postboxKey: serviceKeyHex,
      customAuthArgs: {
        network: 'testnet',
        baseUrl: 'http://127.0.0.1:3001',
        web3AuthClientId: 'local-test',
        storageServerUrl: METADATA_URL,
      },
      authConnectionId: verifier,
      userId: verifierId,
      localNodeDetails: multiDetails.foundation,
      multiClusterNodeDetails: multiDetails,
    })
    serviceProvider.authConnectionId = verifier
    serviceProvider.userId = verifierId
    serviceProvider.customAuthInstance = makeMultiClusterCustomAuthShim(multiDetails)
    const storageLayer = new TorusStorageLayer({ hostUrl: METADATA_URL })
    return new TKeyTSS({
      serviceProvider,
      storageLayer,
      tssKeyType: KeyType.secp256k1,
      tssTag: 'default',
    })
  }

  // [3C-E2E-0] Verify cluster auth isolation: Foundation sigs rejected by Public & Private TSS nodes
  const clusterAuthSigs = await getSignedAuthByCluster(multiDetails, verifier, verifierId)
  for (const foreignCluster of ['public', 'private']) {
    const badResp = await fetch(`${multiDetails[foreignCluster].torusNodeTSSEndpoints[0]}/rss_round_1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        server_set: 'new',
        server_index: 1,
        new_servers_info: {
          pubkeys: multiDetails[foreignCluster].torusNodePub.map((k) => ({ x: k.X, y: k.Y })),
          selected: [1, 2, 3],
          threshold: 3,
        },
        user_temp_pubkey: { x: multiDetails[foreignCluster].torusNodePub[0].X, y: multiDetails[foreignCluster].torusNodePub[0].Y },
        target_index: [2],
        auth: { label: `${verifier}\u001c${verifierId}\u0015default\u00160`, sigs: clusterAuthSigs.foundation },
        key_type: 'secp256k1',
      }),
    })
    assert.equal(badResp.status, 401, `Expected 401 when sending Foundation auth to ${foreignCluster} TSS node`)
  }
  console.log('[3C-E2E-0] Cluster auth isolation verified (Foundation sig rejected by Public & Private)')

  // [3C-E2E-1] Initialize TSS Wallet with Share 1 = F + P + R
  const factor1BN = factorKeyCurve.genKeyPair().getPrivate()
  const factor1Pt = factorKeyCurve.g.mul(factor1BN)
  const factor1Pub = new Point(bnToBigInt(factor1Pt.getX()), bnToBigInt(factor1Pt.getY()))

  const tKey = createTKeyInstance()
  await tKey.initialize({ factorPub: factor1Pub, deviceTSSIndex: 2 })
  await tKey.reconstructKey()
  await tKey.syncLocalMetadataTransitions()

  const clusterRes = await tKey.serviceProvider.getClusterTSSPubKeys('default', 0)
  assert.ok(clusterRes, 'Expected 3-cluster TSS pubkeys')
  const fPt = toEllipticPoint(clusterRes.clusterPubKeys.foundation, ec)
  const pPt = toEllipticPoint(clusterRes.clusterPubKeys.public, ec)
  const rPt = toEllipticPoint(clusterRes.clusterPubKeys.private, ec)
  assert.equal(fPt.eq(pPt), false, 'Foundation and Public pubkeys must differ')
  assert.equal(pPt.eq(rPt), false, 'Public and Private pubkeys must differ')
  assert.equal(fPt.add(pPt).add(rPt).eq(toEllipticPoint(clusterRes.combinedPubKey, ec)), true, 'Share1 PubKey must equal F + P + R')

  const polyId = tKey.metadata.getLatestPublicPolynomial().getPolynomialID()
  const deviceShareIndex = Object.keys(tKey.shares[polyId] || {}).find((idx) => idx !== '1')
  assert.ok(deviceShareIndex, `Expected device share index in shares[${polyId}]`)
  const savedShareStoreJSON = JSON.parse(JSON.stringify(tKey.outputShareStore(deviceShareIndex)))

  const tssAddress = pointToEthAddress(tKey.getTSSPub(0))
  console.log(`[3C-E2E-1] Initialized 3-cluster TSS wallet ${tssAddress} (Share1 = F + P + R verified)`)

  // [3C-E2E-2] Multi-cluster RSS: add backup factor (nonce 0->1), delete original factor (nonce 1->2)
  const factor2BN = factorKeyCurve.genKeyPair().getPrivate()
  const factor2Pt = factorKeyCurve.g.mul(factor2BN)
  const factor2Pub = new Point(bnToBigInt(factor2Pt.getX()), bnToBigInt(factor2Pt.getY()))

  await tKey.addFactorPub({
    existingFactorKey: factor1BN,
    newFactorPub: factor2Pub,
    newTSSIndex: 3,
    selectedServers: [1, 2, 3],
    authSignatures: clusterAuthSigs.foundation,
    clusterSelectedServers: { foundation: [1, 2, 3], public: [2, 3, 5], private: [1, 4, 5] },
    clusterAuthSignatures: clusterAuthSigs,
    refreshShares: true,
  })
  assert.equal(pointToEthAddress(tKey.getTSSPub(0)), tssAddress, 'Address must stay identical after 3-cluster addFactor')

  await tKey.deleteFactorPub({
    factorKey: factor2BN,
    deleteFactorPub: factor1Pub,
    selectedServers: [2, 3, 4],
    authSignatures: clusterAuthSigs.foundation,
    clusterSelectedServers: { foundation: [1, 3, 5], public: [1, 2, 4], private: [2, 3, 4] },
    clusterAuthSignatures: clusterAuthSigs,
  })
  assert.equal(pointToEthAddress(tKey.getTSSPub(0)), tssAddress, 'Address must stay identical after 3-cluster deleteFactor')
  assert.equal(tKey.metadata.tssNonces.default, 2)
  await assert.rejects(() => tKey.getTSSShare(factor1BN), /factor pub .* not found/i)
  const { tssIndex: f2Idx } = await tKey.getTSSShare(factor2BN)
  assert.equal(f2Idx, 3)
  console.log('[3C-E2E-2] 3-cluster RSS addFactor + deleteFactor passed; nonce 0->1->2 rotated')

  // [3C-E2E-3] Fund TSS wallet & broadcast 10-party DKLS23 tx (3F + 3P + 3R + 1 Client)
  const accounts = await ganacheRpc('eth_accounts', [])
  const funder = accounts[0]
  const recipient = accounts[2]
  await waitForReceipt(
    await ganacheRpc('eth_sendTransaction', [
      { from: funder, to: tssAddress, value: '0x0de0b6b3a7640000', gas: '0x5208' }, // 1.0 ETH
    ])
  )

  const beforeBal = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  const txHash1 = await sendDkls10PartyTx({
    tKey,
    factorKey: factor2BN,
    fromAddress: tssAddress,
    toAddress: recipient,
    valueHex: '0x470de4df820000', // 0.02 ETH
    clusterSelectedServers: { foundation: [1, 2, 3], public: [2, 4, 5], private: [1, 3, 5] },
    clusterAuthSignatures: clusterAuthSigs,
  })
  const afterBal = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(afterBal - beforeBal, BigInt('20000000000000000'))
  console.log(`[3C-E2E-3] Broadcast 10-party DKLS tx #1 (${txHash1}) -> +0.02 ETH verified`)

  // [3C-E2E-4] Rehydrate from :5051 + broadcast 2nd 10-party DKLS tx with different node subsets
  const rehydrated = createTKeyInstance()
  await rehydrated.initialize({ neverInitializeNewKey: true })
  rehydrated.inputShareStore(ShareStore.fromJSON(savedShareStoreJSON))
  await rehydrated.reconstructKey()
  const rehydratedAddr = pointToEthAddress(rehydrated.getTSSPub(0))
  assert.equal(rehydratedAddr.toLowerCase(), tssAddress.toLowerCase())

  const txHash2 = await sendDkls10PartyTx({
    tKey: rehydrated,
    factorKey: factor2BN,
    fromAddress: rehydratedAddr,
    toAddress: recipient,
    valueHex: '0x2386f26fc10000', // 0.01 ETH
    clusterSelectedServers: { foundation: [2, 4, 5], public: [1, 3, 5], private: [1, 2, 4] },
    clusterAuthSignatures: clusterAuthSigs,
  })
  const afterBal2 = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(afterBal2 - afterBal, BigInt('10000000000000000'))
  console.log(`[3C-E2E-4] Rehydrated from :5051 and broadcast 10-party DKLS tx #2 (${txHash2}) -> +0.01 ETH verified`)

  // [3C-E2E-5] Import existing funded ECDSA key into 3-cluster TSS & sign via 10-party DKLS
  const impKeyKP = ec.genKeyPair()
  const impPrivBN = impKeyKP.getPrivate()
  const impPub = impKeyKP.getPublic()
  const impEthAddr = ethUtil.toChecksumAddress(
    `0x${Buffer.from(keccak256(Buffer.from(`${impPub.getX().toString(16, 64)}${impPub.getY().toString(16, 64)}`, 'hex'))).slice(-20).toString('hex')}`
  )
  await waitForReceipt(
    await ganacheRpc('eth_sendTransaction', [
      { from: funder, to: impEthAddr, value: '0x06f05b59d3b20000', gas: '0x5208' }, // 0.5 ETH
    ])
  )

  const impVerifierId = `tss-3c-import-${Date.now()}@torus.test`
  const impServiceHex = ec.genKeyPair().getPrivate().toString(16, 64)
  const impSP = new TSSTorusServiceProvider({
    postboxKey: impServiceHex,
    customAuthArgs: {
      network: 'testnet',
      baseUrl: 'http://127.0.0.1:3001',
      web3AuthClientId: 'local-test',
      storageServerUrl: METADATA_URL,
    },
    authConnectionId: verifier,
    userId: impVerifierId,
    localNodeDetails: multiDetails.foundation,
    multiClusterNodeDetails: multiDetails,
  })
  impSP.authConnectionId = verifier
  impSP.userId = impVerifierId
  impSP.customAuthInstance = makeMultiClusterCustomAuthShim(multiDetails)

  const impTKey = new TKeyTSS({
    serviceProvider: impSP,
    storageLayer: new TorusStorageLayer({ hostUrl: METADATA_URL }),
    tssKeyType: KeyType.secp256k1,
    tssTag: 'default',
  })
  await impTKey.initialize({ skipTssInit: true })
  await impTKey.reconstructKey()

  const impFactorBN = factorKeyCurve.genKeyPair().getPrivate()
  const impFactorPt = factorKeyCurve.g.mul(impFactorBN)
  const impFactorPub = new Point(bnToBigInt(impFactorPt.getX()), bnToBigInt(impFactorPt.getY()))
  const impAuthByCluster = await getSignedAuthByCluster(multiDetails, verifier, impVerifierId)

  await impTKey.importTssKey(
    {
      tag: 'default',
      importKey: Uint8Array.from(Buffer.from(impPrivBN.toString(16, 64), 'hex')),
      factorPub: impFactorPub,
      newTSSIndex: 2,
    },
    {
      selectedServers: [1, 3, 5],
      authSignatures: impAuthByCluster.foundation,
      clusterSelectedServers: { foundation: [1, 3, 5], public: [2, 3, 4], private: [1, 2, 5] },
      clusterAuthSignatures: impAuthByCluster,
    }
  )
  await impTKey.syncLocalMetadataTransitions()
  assert.equal(pointToEthAddress(impTKey.getTSSPub(0)).toLowerCase(), impEthAddr.toLowerCase())

  const balBeforeImp = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  const txHash3 = await sendDkls10PartyTx({
    tKey: impTKey,
    factorKey: impFactorBN,
    fromAddress: impEthAddr,
    toAddress: recipient,
    valueHex: '0x2386f26fc10000', // 0.01 ETH
    clusterSelectedServers: { foundation: [1, 3, 5], public: [2, 3, 4], private: [1, 2, 5] },
    clusterAuthSignatures: impAuthByCluster,
  })
  const balAfterImp = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(balAfterImp - balBeforeImp, BigInt('10000000000000000'))
  console.log(`[3C-E2E-5] Imported ${impEthAddr} and broadcast 10-party DKLS tx #3 (${txHash3}) verified`)
  console.log('ALL 3-CLUSTER E2E CHECKS PASSED')
}

main().catch((err) => {
  console.error('VERIFY_TSS_3CLUSTER_E2E_FAILED:', err && err.stack ? err.stack : err)
  if (err && err.cause) {
    console.error('CAUSE:', err.cause && err.cause.stack ? err.cause.stack : err.cause)
  }
  process.exit(1)
})

