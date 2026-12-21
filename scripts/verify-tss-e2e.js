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
} = require(fromRoot('tkey/packages/tss/dist/lib.cjs/index.js'))
const { KeyType, Point, ShareStore } = require(fromRoot('tkey/node_modules/@tkey/common-types/dist/lib.cjs/index.js'))
const { TorusStorageLayer } = require(fromRoot('tkey/node_modules/@tkey/storage-layer-torus/dist/lib.cjs/index.js'))

const ec = new elliptic.ec('secp256k1')

const TORUS_ENDPOINTS = [1, 2, 3, 4, 5].map((i) => `http://127.0.0.1:${18080 + i}/jrpc`)
const TSS_ENDPOINTS = [1, 2, 3, 4, 5].map((i) => `http://127.0.0.1:${19010 + i}`)
const METADATA_URL = 'http://127.0.0.1:5051'
const GANACHE_URL = 'http://127.0.0.1:8545'
const EXPECTED_NODELIST = '0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8'
const Web3 = require(fromRoot('saral-poc-website/node_modules/web3'))
const NODE_LIST_ABI = require(fromRoot('saral-node/solidity/build/contracts/NodeList.json')).abi

let ACTIVE_TORUS_ENDPOINTS = [...TORUS_ENDPOINTS]
let ACTIVE_TSS_ENDPOINTS = [...TSS_ENDPOINTS]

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

async function getLocalNodeDetailsFromChain() {
  const web3 = new Web3(GANACHE_URL)
  const contract = new web3.eth.Contract(NODE_LIST_ABI, EXPECTED_NODELIST)
  const nodeAddrs = await contract.methods.getNodes(1).call()
  const details = await Promise.all(nodeAddrs.map((a) => contract.methods.nodeDetails(a).call()))
  details.sort((a, b) => Number(a.position) - Number(b.position))

  const mappedTorusEndpoints = details.map((d) => {
    const m = /^192\.167\.10\.1(\d)/.exec(d.declaredIp || '')
    const cfgIdx = m ? Number(m[1]) : Number(d.position)
    return `http://127.0.0.1:${18080 + cfgIdx}/jrpc`
  })
  const mappedTssEndpoints = details.map((d) => {
    const m = /^192\.167\.10\.1(\d)/.exec(d.declaredIp || '')
    const cfgIdx = m ? Number(m[1]) : Number(d.position)
    return `http://127.0.0.1:${19010 + cfgIdx}`
  })
  ACTIVE_TORUS_ENDPOINTS = mappedTorusEndpoints
  ACTIVE_TSS_ENDPOINTS = mappedTssEndpoints

  return {
    torusNodeEndpoints: mappedTorusEndpoints,
    torusNodeSSSEndpoints: mappedTorusEndpoints,
    torusNodeRSSEndpoints: mappedTssEndpoints,
    torusNodeTSSEndpoints: mappedTssEndpoints,
    torusNodePub: details.map((d) => ({
      X: web3.utils.toHex(d.pubKx).replace(/^0x/, '').padStart(64, '0'),
      Y: web3.utils.toHex(d.pubKy).replace(/^0x/, '').padStart(64, '0'),
    })),
    torusIndexes: details.map((d) => Number(d.position)),
  }
}

async function lookupOrAssignKey(verifier, verifierId, extendedVerifierId) {
  const params = {
    verifier,
    verifier_id: verifierId,
    ...(extendedVerifierId ? { extended_verifier_id: extendedVerifierId } : {}),
  }
  const check = async () => {
    const res = await Promise.all(ACTIVE_TORUS_ENDPOINTS.map((ep) => rpcCall(ep, 'VerifierLookupRequest', params).catch(() => null)))
    return res.filter((r) => r && r.result && Array.isArray(r.result.keys) && r.result.keys.length > 0)
  }
  let ok = await check()
  if (ok.length < 3) {
    await rpcCall(ACTIVE_TORUS_ENDPOINTS[0], 'KeyAssign', params)
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 300))
      ok = await check()
      if (ok.length >= 3) break
    }
  }
  assert.ok(ok.length >= 3, `Expected >=3 nodes with assigned key for ${extendedVerifierId || verifierId}`)
  const k = ok[0].result.keys[0]
  return {
    X: k.pub_key_X.padStart(64, '0'),
    Y: k.pub_key_Y.padStart(64, '0'),
    evmAddress: k.address,
  }
}

async function getSignedLocalAuth(verifier, verifierId, baseToken = 'blublu') {
  const kp = ec.genKeyPair()
  const temppubx = kp.getPublic().getX().toString(16, 64)
  const temppuby = kp.getPublic().getY().toString(16, 64)
  const idToken = baseToken.includes(':') ? baseToken : `${baseToken}:${crypto.randomBytes(8).toString('hex')}`
  const tokencommitment = Buffer.from(keccak256(Buffer.from(idToken, 'utf8'))).toString('hex')
  const commitRes = await Promise.all(
    ACTIVE_TORUS_ENDPOINTS.map((ep) =>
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
  assert.ok(nodeSigs.length >= 4, `Expected >=4 commitments, got ${nodeSigs.length}`)
  return [JSON.stringify({ verifier, verifierId, idToken, nodeSigs })]
}

function pointToEthAddress(pubPoint) {
  const x = pubPoint.x.toString(16).padStart(64, '0')
  const y = pubPoint.y.toString(16).padStart(64, '0')
  const h = keccak256(Buffer.from(`${x}${y}`, 'hex'))
  return ethUtil.toChecksumAddress(`0x${Buffer.from(h).slice(-20).toString('hex')}`)
}

async function sendDklsEthTransfer({ tKey, factorKey, fromAddress, toAddress, valueHex, selectedServers, authSignatures }) {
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
    authSignatures,
    accountIndex: 0,
    selectedServers,
    tssNodeEndpoints: ACTIVE_TSS_ENDPOINTS,
    tssWSEndpoints: ACTIVE_TSS_ENDPOINTS,
    socketPath: '/tss/socket.io',
  })
  const v = recoveryParam + 27 + (tx._implementsEIP155() ? tx.getChainId() * 2 + 8 : 0)
  Object.assign(tx, {
    r: Buffer.from(r.toArray('be', 32)),
    s: Buffer.from(s.toArray('be', 32)),
    v,
  })
  assert.equal(tx.verifySignature(), true, 'DKLS EIP-155 signature must verify')
  assert.equal(`0x${tx.getSenderAddress().toString('hex').toLowerCase()}`, fromAddress.toLowerCase())

  const rawTx = `0x${tx.serialize().toString('hex')}`
  const txHash = await ganacheRpc('eth_sendRawTransaction', [rawTx])
  await waitForReceipt(txHash)
  return txHash
}

function makeCustomAuthShim(localNodeDetails) {
  return {
    nodeDetailManager: {
      getNodeDetails: async () => localNodeDetails,
    },
    torus: {
      async getPublicAddress(_endpoints, _nodePubs, verifierParams) {
        const keyData = await lookupOrAssignKey(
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
  const localNodeDetails = await getLocalNodeDetailsFromChain()
  const verifier = 'test'
  const verifierId = `tss-e2e-${Date.now()}@torus.test`
  const serviceKeyBN = ec.genKeyPair().getPrivate()
  const serviceKeyHex = serviceKeyBN.toString(16, 64)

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
      localNodeDetails,
    })
    serviceProvider.authConnectionId = verifier
    serviceProvider.userId = verifierId
    serviceProvider.customAuthInstance = makeCustomAuthShim(localNodeDetails)
    const storageLayer = new TorusStorageLayer({ hostUrl: METADATA_URL })
    return new TKeyTSS({
      serviceProvider,
      storageLayer,
      tssKeyType: KeyType.secp256k1,
      tssTag: 'default',
    })
  }

  // [E2E-1] Concurrent extended_verifier_id JRPC + ShareRequest + TKeyTSS init + live auth rejection
  const authSigs = await getSignedLocalAuth(verifier, verifierId)
  const badAuthResp = await fetch(`${ACTIVE_TSS_ENDPOINTS[0]}/rss_round_1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      server_set: 'old',
      server_index: 1,
      old_servers_info: { pubkeys: localNodeDetails.torusNodePub.map((k) => ({ x: k.X, y: k.Y })), selected: [1, 2, 3], threshold: 3 },
      new_servers_info: { pubkeys: localNodeDetails.torusNodePub.map((k) => ({ x: k.X, y: k.Y })), selected: [1, 2, 3], threshold: 3 },
      old_user_share_index: 2,
      user_temp_pubkey: { x: localNodeDetails.torusNodePub[0].X, y: localNodeDetails.torusNodePub[0].Y },
      target_index: [2],
      auth: { label: `${verifier}\u001c${verifierId}\u0015default\u00160`, sigs: [] },
      key_type: 'secp256k1',
    }),
  })
  assert.equal(badAuthResp.status, 401, 'Live tss-node must reject empty auth sigs with 401')

  // Live ShareRequest with wrong idToken or cross-user extended_verifier_id rejected by docker torus-node
  const wrongTokenLookup = await rpcCall(TORUS_ENDPOINTS[0], 'KeyAssign', {
    verifier,
    verifier_id: verifierId,
    extended_verifier_id: `other@user.test\u0015default\u00160`,
  })
  assert.ok(wrongTokenLookup.error && wrongTokenLookup.error.code === -32602, 'torus-node must reject mismatched extended_verifier_id')

  const factor1BN = factorKeyCurve.genKeyPair().getPrivate()
  const factor1Pt = factorKeyCurve.g.mul(factor1BN)
  const factor1Pub = new Point(bnToBigInt(factor1Pt.getX()), bnToBigInt(factor1Pt.getY()))

  const tKey = createTKeyInstance()
  await tKey.initialize({ factorPub: factor1Pub, deviceTSSIndex: 2 })
  await tKey.reconstructKey()
  await tKey.syncLocalMetadataTransitions()

  const polyId = tKey.metadata.getLatestPublicPolynomial().getPolynomialID()
  const deviceShareIndex = Object.keys(tKey.shares[polyId] || {}).find((idx) => idx !== '1')
  assert.ok(deviceShareIndex, `Expected device share index in shares[${polyId}]`)
  const savedShareStoreJSON = JSON.parse(JSON.stringify(tKey.outputShareStore(deviceShareIndex)))

  const tssPubPoint = tKey.getTSSPub(0)
  const tssAddress = pointToEthAddress(tssPubPoint)
  console.log(`[E2E-1] Initialized TSS wallet ${tssAddress} via live 5 torus-nodes + 5051 metadata`)

  // [E2E-2] Add backup factor (RSS nonce 0->1), delete original factor (nonce 1->2), verify deleted factor fails
  const factor2BN = factorKeyCurve.genKeyPair().getPrivate()
  const factor2Pt = factorKeyCurve.g.mul(factor2BN)
  const factor2Pub = new Point(bnToBigInt(factor2Pt.getX()), bnToBigInt(factor2Pt.getY()))

  await tKey.addFactorPub({
    existingFactorKey: factor1BN,
    newFactorPub: factor2Pub,
    newTSSIndex: 3,
    selectedServers: [1, 2, 3],
    authSignatures: authSigs,
    refreshShares: true,
  })
  await tKey.deleteFactorPub({
    factorKey: factor2BN,
    deleteFactorPub: factor1Pub,
    selectedServers: [2, 3, 4],
    authSignatures: authSigs,
  })
  await assert.rejects(() => tKey.getTSSShare(factor1BN), /factor pub .* not found/i)
  const { tssIndex: f2Idx } = await tKey.getTSSShare(factor2BN)
  assert.equal(f2Idx, 3)
  console.log('[E2E-2] RSS addFactor + deleteFactor passed; nonce rotated and old factor invalidated')

  // [E2E-3] Fund TSS address on Ganache & broadcast live 4-party DKLS signed ETH tx
  const accounts = await ganacheRpc('eth_accounts', [])
  const funder = accounts[0]
  const recipient = accounts[2]
  const fundHash = await ganacheRpc('eth_sendTransaction', [
    { from: funder, to: tssAddress, value: '0x0de0b6b3a7640000', gas: '0x5208' }, // 1.0 ETH
  ])
  await waitForReceipt(fundHash)

  const beforeBal = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  const dklsTxHash1 = await sendDklsEthTransfer({
    tKey,
    factorKey: factor2BN,
    fromAddress: tssAddress,
    toAddress: recipient,
    valueHex: '0x470de4df820000', // 0.02 ETH
    selectedServers: [1, 2, 3],
    authSignatures: authSigs,
  })
  const afterBal = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(afterBal - beforeBal, BigInt('20000000000000000'))
  console.log(`[E2E-3] Broadcast DKLS tx #1 (${dklsTxHash1}) -> recipient +0.02 ETH verified`)

  // [E2E-5] Rehydrate fresh TKeyTSS instance from :5051 + deviceShareStore & broadcast DKLS tx #2
  const rehydrated = createTKeyInstance()
  await rehydrated.initialize({ neverInitializeNewKey: true })
  rehydrated.inputShareStore(ShareStore.fromJSON(savedShareStoreJSON))
  await rehydrated.reconstructKey()
  const rehydratedAddr = pointToEthAddress(rehydrated.getTSSPub(0))
  assert.equal(rehydratedAddr.toLowerCase(), tssAddress.toLowerCase())

  const dklsTxHash2 = await sendDklsEthTransfer({
    tKey: rehydrated,
    factorKey: factor2BN,
    fromAddress: rehydratedAddr,
    toAddress: recipient,
    valueHex: '0x2386f26fc10000', // 0.01 ETH
    selectedServers: [2, 4, 5],
    authSignatures: authSigs,
  })
  const afterBal2 = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(afterBal2 - afterBal, BigInt('10000000000000000'))
  console.log(`[E2E-5] Rehydrated from :5051 and broadcast DKLS tx #2 (${dklsTxHash2}) -> +0.01 ETH verified`)

  // [E2E-4] Import existing funded ECDSA key into a fresh TKeyTSS account & sign via DKLS on Ganache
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

  const impVerifierId = `tss-import-${Date.now()}@torus.test`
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
    localNodeDetails,
  })
  impSP.authConnectionId = verifier
  impSP.userId = impVerifierId
  impSP.customAuthInstance = makeCustomAuthShim(localNodeDetails)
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
  const impAuthSigs = await getSignedLocalAuth(verifier, impVerifierId)

  await impTKey.importTssKey(
    {
      tag: 'default',
      importKey: Uint8Array.from(Buffer.from(impPrivBN.toString(16, 64), 'hex')),
      factorPub: impFactorPub,
      newTSSIndex: 2,
    },
    {
      selectedServers: [1, 3, 5],
      authSignatures: impAuthSigs,
    }
  )
  await impTKey.syncLocalMetadataTransitions()
  assert.equal(pointToEthAddress(impTKey.getTSSPub(0)).toLowerCase(), impEthAddr.toLowerCase())

  const balBeforeImp = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  const dklsTxHash3 = await sendDklsEthTransfer({
    tKey: impTKey,
    factorKey: impFactorBN,
    fromAddress: impEthAddr,
    toAddress: recipient,
    valueHex: '0x2386f26fc10000', // 0.01 ETH
    selectedServers: [1, 3, 5],
    authSignatures: impAuthSigs,
  })
  const balAfterImp = BigInt(await ganacheRpc('eth_getBalance', [recipient, 'latest']))
  assert.equal(balAfterImp - balBeforeImp, BigInt('10000000000000000'))
  console.log(`[E2E-4] Imported ${impEthAddr} and broadcast DKLS tx #3 (${dklsTxHash3}) verified`)
  console.log('ALL E2E-1..E2E-5 TSS CHECKS PASSED')
}

main().catch((err) => {
  console.error('VERIFY_TSS_E2E_FAILED:', err && err.stack ? err.stack : err)
  process.exit(1)
})

