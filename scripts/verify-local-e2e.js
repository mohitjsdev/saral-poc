#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * End-to-end verification of the local DKG/postbox + metadata stack in Saral-poc:
 *  - Ganache (127.0.0.1:8545) + NodeList (0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8)
 *  - 5-node torus-node BFT cluster (127.0.0.1:18081..18085/jrpc, verifier=test, idtoken=blublu)
 *  - Metadata mock server (127.0.0.1:5051)
 *  - saral-poc-website dev server allow endpoint (127.0.0.1:3001/local-allow)
 */

const path = require('path')
const http = require('http')
const assert = require('assert')

const webModules = path.resolve(__dirname, '../saral-poc-website/node_modules')
const nodeFetch = require(path.join(webModules, 'node-fetch'))
const Web3 = require(path.join(webModules, 'web3'))
const Torus = require(path.join(webModules, '@toruslabs/torus.js'))
const { generateJsonRPCObject, post } = require(path.join(webModules, '@toruslabs/http-helpers'))
const { TorusStorageLayer } = require(path.join(webModules, '@tkey/storage-layer-torus'))

global.atob = (str) => Buffer.from(str, 'base64').toString('binary')
global.btoa = (str) => Buffer.from(str, 'binary').toString('base64')

global.fetch = function guardedLocalFetch(input, init) {
  const target = typeof input === 'string' ? input : input && input.url
  const parsed = new URL(target)
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error(`External network request blocked in local E2E check: ${target}`)
  }
  return nodeFetch(input, init)
}

const GANACHE_URL = 'http://127.0.0.1:8545'
const NODELIST_ADDRESS = '0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8'
const METADATA_URL = 'http://127.0.0.1:5051'
const ALLOW_URL = 'http://127.0.0.1:3001/local-allow'

const NODE_LIST_ABI = [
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

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, json: JSON.parse(data) })
          } catch (err) {
            reject(new Error(`Invalid JSON from ${url} (HTTP ${res.statusCode}): ${data}`))
          }
        })
      })
      .on('error', reject)
  })
}

function mapLocalDeclaredIp(declaredIp) {
  const match = /^192\.167\.10\.1(\d)(?::\d+)?$/.exec(declaredIp || '')
  if (match) {
    return `http://127.0.0.1:${18080 + Number(match[1])}/jrpc`
  }
  return declaredIp
}

async function fetchLocalNodeDetails(web3) {
  const contract = new web3.eth.Contract(NODE_LIST_ABI, NODELIST_ADDRESS)
  const nodeAddresses = await contract.methods.getNodes(1).call()
  const details = await Promise.all(nodeAddresses.map((addr) => contract.methods.nodeDetails(addr).call()))
  return {
    torusNodeEndpoints: details.map((d) => mapLocalDeclaredIp(d.declaredIp)),
    torusNodePub: details.map((d) => ({
      X: web3.utils.toHex(d.pubKx).replace(/^0x/, '').padStart(64, '0'),
      Y: web3.utils.toHex(d.pubKy).replace(/^0x/, '').padStart(64, '0'),
    })),
    torusIndexes: details.map((d) => Number(d.position)),
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function assignAndLookupLocal(endpoints, verifier, verifierId) {
  const threshold = Math.floor(endpoints.length / 2) + 1
  async function lookup() {
    const responses = await Promise.all(
      endpoints.map((ep) =>
        post(ep, generateJsonRPCObject('VerifierLookupRequest', { verifier, verifier_id: verifierId })).catch(() => undefined)
      )
    )
    return responses.filter((res) => res && res.result && Array.isArray(res.result.keys) && res.result.keys.length > 0).length >= threshold
  }
  if (!(await lookup())) {
    const assignPayload = generateJsonRPCObject('KeyAssign', { verifier, verifier_id: verifierId })
    let assigned = false
    for (const ep of endpoints) {
      try {
        const res = await post(ep, assignPayload, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
        if (res && !res.error) {
          assigned = true
          break
        }
      } catch (_) {}
    }
    assert.ok(assigned, 'KeyAssign failed across all local nodes')
    for (let i = 0; i < 15; i += 1) {
      await wait(500)
      if (await lookup()) break
    }
  }
}

async function main() {
  const web3 = new Web3(GANACHE_URL)
  const blockNumber = await web3.eth.getBlockNumber()
  console.log(`[1/8] Ganache connected: blockNumber=${blockNumber}`)

  const nodeDetails = await fetchLocalNodeDetails(web3)
  assert.strictEqual(nodeDetails.torusNodeEndpoints.length, 5, 'Expected 5 Torus nodes')
  console.log(`[2/8] NodeList contract verified: endpoints=${nodeDetails.torusNodeEndpoints.join(', ')}`)

  const allowResp = await httpGetJson(ALLOW_URL)
  assert.strictEqual(allowResp.status, 200)
  assert.strictEqual(allowResp.json.allow, true)
  console.log('[3/8] torus-website /local-allow OK:', JSON.stringify(allowResp.json))

  const torus = new Torus({
    enableLogging: false,
    metadataHost: METADATA_URL,
    allowHost: ALLOW_URL,
  })

  const verifier = 'test'
  const idToken = 'blublu'
  const verifierId = `metamask_local_e2e_${Date.now()}`
  const verifierParams = { verifier_id: verifierId, id: verifierId }

  await assignAndLookupLocal(nodeDetails.torusNodeEndpoints, verifier, verifierId)
  const pubResult = await torus.getPublicAddress(
    nodeDetails.torusNodeEndpoints,
    nodeDetails.torusNodePub,
    { verifier, verifierId },
    true
  )
  const pubAddr = typeof pubResult === 'string' ? pubResult : pubResult.address

  // Verify 10 consecutive retrievals return the exact same key & address
  const retrievedList = []
  for (let i = 0; i < 10; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const s = await torus.retrieveShares(
      nodeDetails.torusNodeEndpoints,
      nodeDetails.torusIndexes,
      verifier,
      verifierParams,
      idToken
    )
    retrievedList.push(s)
  }
  const share1 = retrievedList[0]
  for (let i = 1; i < retrievedList.length; i += 1) {
    assert.strictEqual(retrievedList[i].privKey, share1.privKey, `Retrieve attempt ${i + 1} returned different privKey`)
    assert.strictEqual(retrievedList[i].ethAddress.toLowerCase(), share1.ethAddress.toLowerCase(), `Retrieve attempt ${i + 1} address mismatch`)
  }

  const privHex1 = share1.privKey.padStart(64, '0')
  const derivedAddr = web3.eth.accounts.privateKeyToAccount(`0x${privHex1}`).address
  assert.strictEqual(share1.ethAddress.toLowerCase(), derivedAddr.toLowerCase(), 'Derived address mismatch')
  assert.strictEqual(share1.ethAddress.toLowerCase(), pubAddr.toLowerCase(), 'Public vs retrieved address mismatch')

  // Verify different user gets a different wallet address
  const otherId = `metamask_other_e2e_${Date.now()}`
  await assignAndLookupLocal(nodeDetails.torusNodeEndpoints, verifier, otherId)
  const otherPubRes = await torus.getPublicAddress(nodeDetails.torusNodeEndpoints, nodeDetails.torusNodePub, { verifier, verifierId: otherId }, true)
  const otherAddr = typeof otherPubRes === 'string' ? otherPubRes : otherPubRes.address
  assert.notStrictEqual(otherAddr.toLowerCase(), share1.ethAddress.toLowerCase(), 'Different users received identical addresses')
  console.log(`[4/8] Torus DKG assign + 10x retrieve + distinct user check passed: ethAddress=${share1.ethAddress}, otherAddress=${otherAddr}`)

  // [5/8] Simultaneous KeyAssign concurrency test across all 5 nodes
  const concurrentId = `concurrent_e2e_${Date.now()}`
  const assignPayload = generateJsonRPCObject('KeyAssign', { verifier, verifier_id: concurrentId })
  const concurrentAssigns = await Promise.all(
    nodeDetails.torusNodeEndpoints.map((ep) =>
      post(ep, assignPayload, { headers: { 'Content-Type': 'application/json; charset=utf-8' } }).catch((err) => ({ err: err.message }))
    )
  )
  assert.ok(concurrentAssigns.some((r) => r && r.result && Array.isArray(r.result.keys) && r.result.keys.length > 0), 'Simultaneous KeyAssign failed on all nodes')
  await wait(1500)
  const lookupPayload = generateJsonRPCObject('VerifierLookupRequest', { verifier, verifier_id: concurrentId })
  const concurrentLookups = await Promise.all(nodeDetails.torusNodeEndpoints.map((ep) => post(ep, lookupPayload)))
  const concurrentAddrs = new Set()
  for (const res of concurrentLookups) {
    assert.ok(res && res.result && Array.isArray(res.result.keys), `Expected keys array from VerifierLookupRequest, got ${JSON.stringify(res)}`)
    assert.strictEqual(res.result.keys.length, 1, `Duplicate KeyAssign detected for ${concurrentId}: keys.length=${res.result.keys.length}`)
    concurrentAddrs.add(res.result.keys[0].address.toLowerCase())
  }
  assert.strictEqual(concurrentAddrs.size, 1, 'Nodes disagreed on concurrent assignment address')
  console.log(`[5/8] Simultaneous 5-node KeyAssign deduplication passed for ${concurrentId}: keys.length=1, address=${Array.from(concurrentAddrs)[0]}`)

  const ephAccount = web3.eth.accounts.create()
  const ephPrivHex = ephAccount.privateKey.replace(/^0x/, '')
  const ephPrivKey = BigInt(`0x${ephPrivHex}`)
  const storage = new TorusStorageLayer({ hostUrl: METADATA_URL, enableLogging: false })
  const lockRes = await storage.acquireWriteLock({ privKey: ephPrivKey })
  assert.strictEqual(lockRes.status, 1, 'acquireWriteLock failed')
  const samplePayload = { hello: 'local-metamask', ts: Date.now() }
  await storage.setMetadata({ input: samplePayload, privKey: ephPrivKey })
  const fetched = await storage.getMetadata({ privKey: ephPrivKey })
  assert.deepStrictEqual(fetched, samplePayload, 'Metadata mock round-trip mismatch')
  const unlockRes = await storage.releaseWriteLock({ privKey: ephPrivKey, id: lockRes.id })
  assert.strictEqual(unlockRes.status, 1, 'releaseWriteLock failed')
  const health = await httpGetJson(`${METADATA_URL}/healthz`)
  assert.ok(health.json.keys >= 1, 'Metadata mock did not persist key in memory')
  console.log(`[6/8] @tkey/storage-layer-torus + metadata-mock passed: ${JSON.stringify(health.json)}`)

  const accounts = await web3.eth.getAccounts()
  const fundReceipt = await web3.eth.sendTransaction({
    from: accounts[0],
    to: share1.ethAddress,
    value: web3.utils.toWei('0.05', 'ether'),
    gas: 21000,
  })
  assert.strictEqual(fundReceipt.status, true, 'Funding Ganache tx failed')

  const recipientBefore = web3.utils.toBN(await web3.eth.getBalance(accounts[1]))
  const sendAmount = web3.utils.toBN(web3.utils.toWei('0.01', 'ether'))
  const gasPrice = await web3.eth.getGasPrice()
  const nonce = await web3.eth.getTransactionCount(share1.ethAddress)
  const netId = await web3.eth.net.getId()
  const signed = await web3.eth.accounts.signTransaction(
    {
      from: share1.ethAddress,
      to: accounts[1],
      value: sendAmount.toString(),
      gas: 21000,
      gasPrice,
      nonce,
      chainId: netId,
    },
    `0x${privHex1}`
  )
  const sendReceipt = await web3.eth.sendSignedTransaction(signed.rawTransaction)
  assert.strictEqual(sendReceipt.status, true, 'Torus-key signed transfer failed')
  const recipientAfter = web3.utils.toBN(await web3.eth.getBalance(accounts[1]))
  assert.strictEqual(recipientAfter.sub(recipientBefore).toString(), sendAmount.toString(), 'Recipient delta mismatch')
  console.log(`[7/8] Ganache client-side ECDSA signed tx passed: txHash=${sendReceipt.transactionHash}, newWalletBalanceWei=${await web3.eth.getBalance(share1.ethAddress)}`)

  // [8/8] Fault & Auth Rejection Checks (torus-node debug verifier + 3-of-5 threshold)
  let invalidTokenRejected = false
  try {
    await torus.retrieveShares(
      nodeDetails.torusNodeEndpoints,
      nodeDetails.torusIndexes,
      verifier,
      verifierParams,
      'invalid-token-not-blublu'
    )
  } catch (_) {
    invalidTokenRejected = true
  }
  assert.strictEqual(invalidTokenRejected, true, 'Expected ShareRequest with wrong idtoken to be rejected')

  let subthresholdFailed = false
  try {
    await torus.retrieveShares(
      nodeDetails.torusNodeEndpoints.slice(0, 2),
      nodeDetails.torusIndexes.slice(0, 2),
      verifier,
      verifierParams,
      idToken
    )
  } catch (_) {
    subthresholdFailed = true
  }
  assert.strictEqual(subthresholdFailed, true, 'Expected retrieveShares with only 2-of-5 nodes to fail')

  const subsetShare = await torus.retrieveShares(
    nodeDetails.torusNodeEndpoints.slice(1, 5),
    nodeDetails.torusIndexes.slice(1, 5),
    verifier,
    verifierParams,
    idToken
  )
  assert.strictEqual(subsetShare.privKey, share1.privKey, '4-of-5 subset derived different key')
  assert.strictEqual(subsetShare.ethAddress.toLowerCase(), share1.ethAddress.toLowerCase(), '4-of-5 subset address mismatch')
  console.log(`[8/8] Fault & auth checks passed: wrongTokenRejected=true, 2-of-5Rejected=true, 4-of-5RecoveryOK=${subsetShare.ethAddress}`)
  console.log('ALL E2E CHECKS PASSED.')
}

main()
  .then(() => {
    process.exit(0)
  })
  .catch((err) => {
    console.error('E2E FAILED:', err)
    process.exit(1)
  })
