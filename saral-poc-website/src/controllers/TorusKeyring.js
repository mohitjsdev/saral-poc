import { concatSig, normalize, TypedDataUtils, typedSignatureHash } from 'eth-sig-util'
import { hashPersonalMessage, stripHexPrefix, toBuffer } from 'ethereumjs-util'
import { EventEmitter } from 'events'
import log from 'loglevel'

const type = 'Torus Keyring'

export default class TorusKeyring extends EventEmitter {
  constructor(options) {
    super()
    this.type = type
    this.wallets = []
    this.tssAccounts = {}
    this.deserialize(options)
      .then(() => {
        log.info('TSS keyring initialised')
      })
      .catch((error) => log.error('unable to deserialize', error))
  }

  serialize() {
    return Promise.resolve([])
  }

  deserialize(privateKeys = []) {
    const filteredKeys = (privateKeys || []).filter((x) => typeof x === 'string' && x.trim().length > 0)
    if (filteredKeys.length > 0) {
      return Promise.reject(new Error('Raw private key wallets are disabled in saral-poc-website (TSS-only)'))
    }
    this.wallets = []
    return Promise.resolve()
  }

  addTssAccount({ address, publicKeyHex, signDigest }) {
    if (!address || typeof signDigest !== 'function') {
      throw new Error('Invalid TSS account registration: address and signDigest function required')
    }
    const normalized = normalize(address).toLowerCase()
    this.tssAccounts = this.tssAccounts || {}
    this.tssAccounts[normalized] = {
      address: normalized,
      publicKeyHex: publicKeyHex || '',
      signDigest,
    }
    this.wallets = []
    return Promise.resolve(normalized)
  }

  addAccount() {
    return Promise.reject(new Error('Raw private key accounts are disabled in saral-poc-website (TSS-only)'))
  }

  getAccounts() {
    return Promise.resolve(Object.keys(this.tssAccounts || {}))
  }

  _requireTssAccount(account) {
    const normalized = normalize(account).toLowerCase()
    const tssAcct = (this.tssAccounts && this.tssAccounts[normalized]) || null
    if (!tssAcct) {
      throw new Error(`TSS Keyring - Unable to find matching TSS address: ${account}`)
    }
    return tssAcct
  }

  // tx is an instance of the ethereumjs-transaction class.
  async signTransaction(tx, address) {
    const tssAcct = this._requireTssAccount(address)
    const msgHash = tx.hash(false)
    const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(msgHash))
    const eip155Offset = tx._implementsEIP155() ? tx.getChainId() * 2 + 8 : 0
    const v = recoveryParam + 27 + eip155Offset
    Object.assign(tx, {
      r: Buffer.from(r.toArray('be', 32)),
      s: Buffer.from(s.toArray('be', 32)),
      v,
    })
    if (!tx.verifySignature()) {
      throw new Error('TSS signed transaction failed secp256k1 verification')
    }
    return tx
  }

  // For eth_sign, we need to sign arbitrary data:
  async signMessage(withAccount, data) {
    const tssAcct = this._requireTssAccount(withAccount)
    const msgBytes = Buffer.from(stripHexPrefix(data), 'hex')
    const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(msgBytes))
    return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
  }

  // For personal_sign, we need to prefix the message:
  async signPersonalMessage(withAccount, messageHex) {
    const tssAcct = this._requireTssAccount(withAccount)
    const msgHash = hashPersonalMessage(toBuffer(messageHex))
    const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(msgHash))
    return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
  }

  // personal_signTypedData, signs data along with the schema
  async signTypedData(withAccount, typedData, version) {
    const tssAcct = this._requireTssAccount(withAccount)
    let parsedData = typedData
    if (typeof parsedData === 'string') {
      parsedData = JSON.parse(parsedData)
    }
    const digest = version === 'V1' ? typedSignatureHash(parsedData) : TypedDataUtils.sign(parsedData, version !== 'V3')
    const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(digest))
    return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
  }

  exportAccount() {
    return Promise.reject(new Error('TSS account private key is threshold-shared and cannot be exported in full'))
  }

  removeAccount(address) {
    const normalized = address.toLowerCase()
    if (!this.tssAccounts || !this.tssAccounts[normalized]) {
      throw new Error(`Address ${address} not found in TSS keyring`)
    }
    delete this.tssAccounts[normalized]
  }

  signEncryptionPublicKey() {
    throw new Error('Encryption public key export is not supported for TSS-only accounts')
  }

  decryptMessage() {
    throw new Error('Direct private-key decryption is not supported for TSS-only accounts')
  }
}
TorusKeyring.type = type
