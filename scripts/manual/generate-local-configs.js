#!/usr/bin/env node
/**
 * Purpose: Option 2 helper — Generate 15 fresh local Go DKG node config files from scratch
 *          and (by default) update the 15 nodeAddresses in saral-node/cmd/localdeploy/main.go.
 *
 * What it creates (gitignored — safe, never committed):
 *   - saral-node/config/config.local.1..5.json  (Foundation, 192.167.10.11..15, NL 0xC362...)
 *   - saral-node/config/config.cat2.1..5.json   (Public,     192.167.10.21..25, NL 0x6dD2...)
 *   - saral-node/config/config.cat3.1..5.json   (Private,    192.167.10.31..35, NL 0x9F75...)
 *
 * What it updates (git-tracked — DO NOT push unless all teammates share these exact configs):
 *   - saral-node/cmd/localdeploy/main.go -> clusters[].nodeAddresses (only those 15 addresses;
 *     the 3 Ganache deployer keys [0], [10], [11] and 3 NodeList addresses stay unchanged).
 *
 * Why localdeploy/main.go stays tied to Ganache [0]:
 *   Fresh node accounts start with 0 ETH. When localdeploy runs in Step 3/7, Ganache account[0]
 *   automatically sends 5 ETH gas to each node account and whitelists all 15 addresses in Epoch 1.
 *
 * Flags:
 *   --dry-run           Preview generated addresses & target files without writing anything
 *   --force             Overwrite existing config.{local,cat2,cat3}.{1..5}.json files
 *   --skip-localdeploy  Create the 15 config JSON files only; do not modify localdeploy/main.go
 *   -h, --help          Show this help message
 */

'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const ROOT_DIR = path.resolve(__dirname, '../..')
const CONFIG_DIR = path.join(ROOT_DIR, 'saral-node/config')
const LOCALDEPLOY_FILE = path.join(ROOT_DIR, 'saral-node/cmd/localdeploy/main.go')

const elliptic = require(path.join(ROOT_DIR, 'tss-nodes/node_modules/elliptic'))
const { keccak256 } = require(path.join(ROOT_DIR, 'tss-nodes/node_modules/ethereum-cryptography/keccak'))

const ec = new elliptic.ec('secp256k1')
const SECP256K1_N = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141')

const CLUSTERS = [
  {
    name: 'foundation',
    prefix: 'local',
    nodelist: '0xC362bCCD24C2D6Cd1b79a800aCbF2cB39EdD8BC8',
    ipBase: 10, // 192.167.10.11..15 (matches saral-node/docker-compose.yml)
  },
  {
    name: 'public',
    prefix: 'cat2',
    nodelist: '0x6dD289483c495D35c337508933a31Ccb9ff1CD02',
    ipBase: 20, // 192.167.10.21..25 (matches saral-node/docker-compose.yml)
  },
  {
    name: 'private',
    prefix: 'cat3',
    nodelist: '0x9F7579cE6d0d7102A08c67518e3634945E40F098',
    ipBase: 30, // 192.167.10.31..35 (matches saral-node/docker-compose.yml)
  },
]

function printHelp() {
  console.log(`Usage: node ./scripts/manual/generate-local-configs.js [options]

Purpose:
  Option 2 generator — Creates 15 fresh local Go DKG node config files under
  saral-node/config/ and updates the 15 nodeAddresses in saral-node/cmd/localdeploy/main.go.

Options:
  --dry-run           Preview what would be created/updated without writing files
  --force             Overwrite existing config.{local,cat2,cat3}.{1..5}.json files
  --skip-localdeploy  Do not edit saral-node/cmd/localdeploy/main.go
  -h, --help          Show this help text

Order of execution:
  1. node ./scripts/manual/generate-local-configs.js
  2. ./scripts/manual/00-step-zero.sh
  3. ./scripts/manual/01-build-image.sh --build   (rebuilds /torus/localdeploy with new addresses)
  4. ./scripts/manual/02-start-db-ganache.sh ... ./scripts/manual/07-start-website.sh

Note:
  If you have old Docker volumes from a previous key set, clear them first:
    cd saral-node && docker compose -p saral-poc down -v
  Do NOT commit/push localdeploy/main.go unless teammates use these same 15 config files.`)
}

function generateNodeKeyPair() {
  while (true) {
    // Go ethCrypto.HexToECDSA and big.Int.SetString(..., 16) require 64-char hex WITHOUT "0x"
    const privBuf = crypto.randomBytes(32)
    const d = BigInt(`0x${privBuf.toString('hex')}`)
    if (d <= 0n || d >= SECP256K1_N) continue

    const privHex = privBuf.toString('hex').toLowerCase()
    const pub = ec.keyFromPrivate(privHex, 'hex').getPublic()
    const xyHex = `${pub.getX().toString(16, 64)}${pub.getY().toString(16, 64)}`
    const addrBytes = keccak256(Buffer.from(xyHex, 'hex')).slice(-20)
    const address = `0x${Buffer.from(addrBytes).toString('hex').toLowerCase()}`
    return { privHex, address }
  }
}

function readEnvValue(key) {
  const envPath = path.join(ROOT_DIR, 'saral-poc-website/.env.development.local')
  if (!fs.existsSync(envPath)) return ''
  const re = new RegExp(`^${key}=(.*)$`, 'm')
  const match = fs.readFileSync(envPath, 'utf8').match(re)
  return match ? match[1].trim() : ''
}

function buildNodeConfig(cluster, nodeIndex, privHex, authEnv) {
  return {
    httpServerPort: '18080',
    managementRPCPort: '8081',
    useManagementRPC: false,
    ethconnection: 'http://ganache:8545',
    ethprivatekey: privHex,
    googleClientID: authEnv.googleClientID,
    auth0Domain: authEnv.auth0Domain,
    auth0ClientID: authEnv.auth0ClientID,
    bfturi: 'tcp://0.0.0.0:26657',
    abciserver: 'tcp://127.0.0.1:26658',
    tmp2plistenaddress: 'tcp://0.0.0.0:26656',
    p2plistenaddress: '/ip4/0.0.0.0/tcp/1080',
    nodelistaddress: cluster.nodelist,
    keybuffer: 5,
    keysperepoch: 100,
    keybuffertriggerpercentage: 50,
    basepath: '/torus/data',
    initepoch: 1,
    register: true,
    debug: true, // Enables local test verifier ("blublu") and /debug ShareCount check
    pprofPort: '6060',
    pprofEnabled: false,
    ipAddress: `192.167.10.${cluster.ipBase + nodeIndex}`,
    loglevel: 'info',
    tendermintLogging: false,
    tmMessageQueueProcesses: 10,
    maxBftConnections: 20,
    ethPollFreq: 2,
    tendermintMetrics: false,
    encryptShares: true,
    validateDealer: true,
    jrpcAuth: false,
    pssShareDelayMS: 100,
    staggerDelay: 100,
    osFreeMemoryMS: 60000,
    ignoreEpochForKeyAssign: false,
  }
}

function updateLocalDeployGo(source, generatedByCluster) {
  let updated = source
  for (const cluster of CLUSTERS) {
    const addrs = generatedByCluster[cluster.name].map((entry) => entry.address)
    const blockRe = new RegExp(
      `(name:\\s*"${cluster.name}",\\s*deployerPriv:\\s*\\w+,\\s*nodeAddresses:\\s*\\[\\]string\\{)([\\s\\S]*?)(\\n\\s*\\},)`,
      'm'
    )
    if (!blockRe.test(updated)) {
      throw new Error(`Could not find nodeAddresses block for cluster "${cluster.name}" in ${LOCALDEPLOY_FILE}`)
    }
    const formattedAddrs = `\n${addrs.map((a) => `\t\t\t"${a}",`).join('\n')}`
    updated = updated.replace(blockRe, `$1${formattedAddrs}$3`)
  }
  return updated
}

function main() {
  const args = process.argv.slice(2)
  let dryRun = false
  let force = false
  let skipLocalDeploy = false

  for (const arg of args) {
    if (arg === '--dry-run') dryRun = true
    else if (arg === '--force') force = true
    else if (arg === '--skip-localdeploy') skipLocalDeploy = true
    else if (arg === '-h' || arg === '--help') {
      printHelp()
      return
    } else {
      console.error(`ERROR: Unknown option: ${arg} (use --help)`)
      process.exit(1)
    }
  }

  // Safety check: refuse to overwrite existing configs unless --force is given
  const existingFiles = []
  for (const cluster of CLUSTERS) {
    for (let i = 1; i <= 5; i++) {
      const filePath = path.join(CONFIG_DIR, `config.${cluster.prefix}.${i}.json`)
      if (fs.existsSync(filePath)) existingFiles.push(filePath)
    }
  }
  if (existingFiles.length > 0 && !force && !dryRun) {
    console.error('ERROR: Refusing to overwrite existing config files (pass --force to overwrite):')
    for (const f of existingFiles) console.error(`  - ${path.relative(ROOT_DIR, f)}`)
    process.exit(1)
  }

  const authEnv = {
    googleClientID: readEnvValue('VUE_APP_GOOGLE_CLIENT_ID'),
    auth0Domain: readEnvValue('VUE_APP_LOGIN_DOMAIN'),
    auth0ClientID: readEnvValue('VUE_APP_HOSTED_EMAIL_PASSWORDLESS_CLIENT_ID'),
  }
  const generatedByCluster = {}
  const plannedFiles = []

  for (const cluster of CLUSTERS) {
    generatedByCluster[cluster.name] = []
    for (let i = 1; i <= 5; i++) {
      const { privHex, address } = generateNodeKeyPair()
      const filePath = path.join(CONFIG_DIR, `config.${cluster.prefix}.${i}.json`)
      const configObj = buildNodeConfig(cluster, i, privHex, authEnv)
      generatedByCluster[cluster.name].push({ nodeIndex: i, filePath, address, configObj })
      plannedFiles.push({ cluster: cluster.name, nodeIndex: i, filePath, address, ip: configObj.ipAddress })
    }
  }

  // Validate localdeploy/main.go replacement before writing anything
  let nextMainGo = null
  if (!skipLocalDeploy) {
    const currentMainGo = fs.readFileSync(LOCALDEPLOY_FILE, 'utf8')
    nextMainGo = updateLocalDeployGo(currentMainGo, generatedByCluster)
  }

  console.log('=================================================================')
  console.log(` Option 2: Fresh 15 Local Node Configs${dryRun ? ' (DRY RUN)' : ''}`)
  console.log('=================================================================')
  for (const cluster of CLUSTERS) {
    console.log(`\n[${cluster.name}] prefix=${cluster.prefix} | NodeList=${cluster.nodelist}`)
    for (const entry of generatedByCluster[cluster.name]) {
      console.log(
        `  node #${entry.nodeIndex} (${entry.configObj.ipAddress}) -> ${path.relative(ROOT_DIR, entry.filePath)} | addr=${entry.address}`
      )
    }
  }

  if (dryRun) {
    console.log('\nDRY RUN: No files were written or modified.')
    if (!skipLocalDeploy) {
      console.log(`Would update 15 nodeAddresses in: ${path.relative(ROOT_DIR, LOCALDEPLOY_FILE)}`)
    }
    return
  }

  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  for (const cluster of CLUSTERS) {
    for (const entry of generatedByCluster[cluster.name]) {
      fs.writeFileSync(entry.filePath, `${JSON.stringify(entry.configObj, null, 2)}\n`, { mode: 0o600 })
    }
  }
  console.log('\nCreated 15 fresh config files (mode 0600, gitignored).')

  if (!skipLocalDeploy && nextMainGo !== null) {
    fs.writeFileSync(LOCALDEPLOY_FILE, nextMainGo, 'utf8')
    console.log(`Updated 15 nodeAddresses in ${path.relative(ROOT_DIR, LOCALDEPLOY_FILE)}.`)
    console.log('  (Deployer keys [0], [10], [11] and 3 NodeList addresses were NOT changed.)')
    console.log('  WARNING: Do NOT commit/push localdeploy/main.go unless teammates share these 15 configs.')
  } else {
    console.log('Skipped updating saral-node/cmd/localdeploy/main.go (--skip-localdeploy).')
  }

  console.log('\nNext steps:')
  console.log('  1. (If old Docker volumes exist) cd saral-node && docker compose -p saral-poc down -v')
  console.log('  2. ./scripts/manual/00-step-zero.sh')
  console.log('  3. ./scripts/manual/01-build-image.sh --build')
  console.log('  4. ./scripts/manual/02-start-db-ganache.sh ... ./scripts/manual/07-start-website.sh')
}

main()

