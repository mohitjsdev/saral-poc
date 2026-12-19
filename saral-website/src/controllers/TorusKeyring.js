import {
  concatSig,
  decrypt,
  getEncryptionPublicKey,
  normalize,
  personalSign,
  signTypedData,
  signTypedData_v4 as signTypedDataV4,
  signTypedDataLegacy,
  TypedDataUtils,
  typedSignatureHash,
} from 'eth-sig-util'
import { bufferToHex, ecsign, hashPersonalMessage, stripHexPrefix, toBuffer } from 'ethereumjs-util'
import Wallet from 'ethereumjs-wallet'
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
        log.info('wallet initialised')
      })
      .catch((error) => log.error('unable to deserialize', error))
  }

  serialize() {
    return new Promise((resolve, reject) => {
      try {
        const keys = this.wallets.map((x) => this.generatePrivKey(x))
        resolve(keys)
      } catch (error) {
        reject(error)
      }
    })
  }

  generatePrivKey(wallet) {
    return wallet.getPrivateKey().toString('hex')
  }

  generateWallet(privateKey) {
    const stripped = stripHexPrefix(privateKey)
    const buffer = Buffer.from(stripped, 'hex')
    const wallet = Wallet.fromPrivateKey(buffer)
    return wallet
  }

  deserialize(privateKeys = []) {
    return new Promise((resolve, reject) => {
      try {
        const existingKeys = this.wallets.map((x) => this.generatePrivKey(x))
        const filteredKeys = (privateKeys || []).filter((x) => typeof x === 'string' && x.trim().length > 0)
        this.wallets = [...new Set([...existingKeys, ...filteredKeys])].map((x) => this.generateWallet(x))
        resolve()
      } catch (error) {
        reject(error)
      }
    })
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
    // Guarantee TSS address is never stored alongside any raw privateKey wallet
    this.wallets = this.wallets.filter((w) => w.getAddressString().toLowerCase() !== normalized)
    return Promise.resolve(normalized)
  }

  addAccount(privKey) {
    return new Promise((resolve, reject) => {
      try {
        for (let index = 0; index < this.wallets.length; index += 1) {
          const element = this.generatePrivKey(this.wallets[index])
          if (element === privKey) reject(new Error('Already added'))
        }
        this.wallets.push(this.generateWallet(privKey))
        resolve()
      } catch (error) {
        reject(error)
      }
    })
  }

  // Not using
  addRandomAccounts(n = 1) {
    const newWallets = []
    for (let i = 0; i < n; i += 1) {
      newWallets.push(Wallet.generate())
    }
    this.wallets = [...this.wallets, ...newWallets]
    const hexWallets = newWallets.map((w) => bufferToHex(w.getAddress()))
    return Promise.resolve(hexWallets)
  }

  // Not using
  getAccounts() {
    const standard = this.wallets.map((w) => bufferToHex(w.getAddress()))
    const tss = Object.keys(this.tssAccounts || {})
    return Promise.resolve([...new Set([...standard, ...tss])])
  }

  _getTssAccount(account) {
    const normalized = normalize(account).toLowerCase()
    return (this.tssAccounts && this.tssAccounts[normalized]) || null
  }

  // tx is an instance of the ethereumjs-transaction class.
  async signTransaction(tx, address) {
    const tssAcct = this._getTssAccount(address)
    if (tssAcct) {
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
    const wallet = this._getWalletForAccount(address)
    const privKey = wallet.getPrivateKey()
    tx.sign(privKey)
    return tx
  }

  // For eth_sign, we need to sign arbitrary data:
  async signMessage(withAccount, data) {
    const tssAcct = this._getTssAccount(withAccount)
    if (tssAcct) {
      const msgBytes = Buffer.from(stripHexPrefix(data), 'hex')
      const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(msgBytes))
      return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
    }
    const wallet = this._getWalletForAccount(withAccount)
    const message = stripHexPrefix(data)
    const privKey = wallet.getPrivateKey()
    const messageSig = ecsign(Buffer.from(message, 'hex'), privKey)
    return concatSig(messageSig.v, messageSig.r, messageSig.s)
  }

  // For personal_sign, we need to prefix the message:
  async signPersonalMessage(withAccount, messageHex) {
    const tssAcct = this._getTssAccount(withAccount)
    if (tssAcct) {
      const msgHash = hashPersonalMessage(toBuffer(messageHex))
      const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(msgHash))
      return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
    }
    const wallet = this._getWalletForAccount(withAccount)
    const privKey = stripHexPrefix(wallet.getPrivateKeyString())
    const privKeyBuffer = Buffer.from(privKey, 'hex')
    return personalSign(privKeyBuffer, { data: messageHex })
  }

  // personal_signTypedData, signs data along with the schema
  async signTypedData(withAccount, typedData, version) {
    const tssAcct = this._getTssAccount(withAccount)
    let parsedData = typedData
    if (typeof parsedData === 'string') {
      parsedData = JSON.parse(parsedData)
    }
    if (tssAcct) {
      const digest = version === 'V1' ? typedSignatureHash(parsedData) : TypedDataUtils.sign(parsedData, version !== 'V3')
      const { r, s, recoveryParam } = await tssAcct.signDigest(new Uint8Array(digest))
      return concatSig(toBuffer(27 + recoveryParam), Buffer.from(r.toArray('be', 32)), Buffer.from(s.toArray('be', 32)))
    }
    const wallet = this._getWalletForAccount(withAccount)
    const privKey = wallet.getPrivateKey()
    if (version) {
      switch (version) {
        case 'V1':
          return signTypedDataLegacy(privKey, { data: typedData })
        case 'V4':
          return signTypedDataV4(privKey, { data: parsedData })
        case 'V3':
        default:
          return signTypedData(privKey, { data: parsedData })
      }
    }
    return signTypedData(privKey, { data: parsedData })
  }

  // not using
  // exportAccount should return a hex-encoded private key:
  exportAccount(address) {
    if (this._getTssAccount(address)) {
      return Promise.reject(new Error('TSS account private key is threshold-shared and cannot be exported in full'))
    }
    const wallet = this._getWalletForAccount(address)
    return Promise.resolve(wallet.getPrivateKey().toString('hex'))
  }

  // not using
  removeAccount(address) {
    const normalized = address.toLowerCase()
    if (this.tssAccounts && this.tssAccounts[normalized]) {
      delete this.tssAccounts[normalized]
      return
    }
    if (!this.wallets.map((w) => w.getAddressString().toLowerCase()).includes(normalized)) {
      throw new Error(`Address ${address} not found in this keyring`)
    }
    this.wallets = this.wallets.filter((w) => w.getAddressString().toLowerCase() !== normalized)
  }

  signEncryptionPublicKey(address) {
    const wallet = this._getWalletForAccount(address)
    const privKey = wallet.getPrivateKey()
    return getEncryptionPublicKey(privKey)
  }

  decryptMessage(msgParams, address) {
    const wallet = this._getWalletForAccount(address)
    const privKey = wallet.getPrivateKey()
    return decrypt(msgParams.data, privKey)
  }

  /* PRIVATE METHODS */

  _getWalletForAccount(account) {
    const address = normalize(account)
    const wallet = this.wallets.find((w) => w.getAddressString() === address)
    if (!wallet) throw new Error('Torus Keyring - Unable to find matching address.')
    return wallet
  }
}
TorusKeyring.type = type
