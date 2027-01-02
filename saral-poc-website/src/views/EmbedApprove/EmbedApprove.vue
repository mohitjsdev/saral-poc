<template>
  <v-container class="embed-shell d-flex align-center justify-center fill-height pa-4">
    <v-card class="embed-card pa-6" elevation="8" max-width="460" width="100%">
      <div class="d-flex align-center justify-space-between mb-4">
        <div class="d-flex align-center" style="gap: 10px">
          <img :src="logoSrc" alt="Saral" height="24" />
          <span class="subtitle-2 font-weight-bold text_1--text">Approval Request</span>
        </div>
        <v-chip v-if="partner.allowed" x-small outlined color="primary">{{ partner.appName }}</v-chip>
      </div>

      <div v-if="callerOrigin" class="embed-box mb-4 px-3 py-2">
        <div class="caption text_3--text">Origin</div>
        <div class="body-2 font-weight-medium text_1--text text-truncate">{{ callerOrigin }}</div>
      </div>

      <v-alert v-if="errorMsg" type="error" dense text class="mb-4 embed-alert">{{ errorMsg }}</v-alert>

      <div v-if="phase === 'WAITING'" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" size="34" class="mb-3" />
        <div class="body-2 text_2--text">{{ statusText || 'Restoring Saral Wallet session…' }}</div>
      </div>

      <div v-else-if="phase === 'SIGNING'" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" size="38" class="mb-3" />
        <div class="body-2 font-weight-medium text_1--text mb-1">Signing with 3-Cluster TSS (10-party DKLS23)…</div>
        <div class="caption text_3--text">This usually takes a few seconds. Please keep this window open.</div>
      </div>

      <div v-else-if="phase === 'INVALID'" class="py-4">
        <div class="title font-weight-bold text_1--text mb-2">Request Blocked</div>
        <div class="body-2 text_2--text mb-4">{{ errorMsg }}</div>
        <v-btn block outlined @click="reject(errorMsg || 'Unauthorized request', 4100)">Close</v-btn>
      </div>

      <div v-else-if="phase === 'REVIEW'">
        <div class="title font-weight-bold text_1--text mb-3">{{ actionTitle }}</div>

        <v-alert v-if="method === 'eth_sign'" type="warning" dense text class="mb-3">
          Warning: eth_sign can sign arbitrary data. Only approve if you fully trust this site.
        </v-alert>
        <v-alert v-if="method === 'eth_sendTransaction' && decodedCall.isRisky" type="error" dense text class="mb-3">
          High risk: {{ decodedCall.label }}. Double-check the spender and contract address before approving.
        </v-alert>

        <!-- Transaction Review -->
        <div v-if="method === 'eth_sendTransaction'" class="embed-box pa-3 mb-4">
          <div class="d-flex justify-space-between align-center mb-2">
            <span class="caption text_3--text">Action</span>
            <v-chip x-small :color="decodedCall.isRisky ? 'error' : 'primary'" outlined>{{ decodedCall.label }}</v-chip>
          </div>
          <div class="caption text_3--text">From</div>
          <div class="caption font-weight-medium text-truncate mb-2">{{ txSummary.from }}</div>
          <div class="caption text_3--text">{{ decodedCall.kind === 'native' ? 'To' : 'Contract / To' }}</div>
          <div class="caption font-weight-medium text-truncate mb-2">{{ txSummary.to || 'Contract Deployment' }}</div>
          <template v-if="decodedCall.kind === 'erc20_transfer'">
            <div class="caption text_3--text">Token Recipient</div>
            <div class="caption font-weight-medium text-truncate mb-2">{{ decodedCall.recipient }}</div>
            <div class="caption text_3--text">Raw Token Units</div>
            <div class="caption embed-mono mb-2">{{ decodedCall.amountRaw }}</div>
          </template>
          <template v-else-if="decodedCall.kind === 'erc20_approve'">
            <div class="caption text_3--text">Spender</div>
            <div class="caption font-weight-medium text-truncate mb-2">{{ decodedCall.spender }}</div>
            <div class="caption text_3--text">Allowance (raw units)</div>
            <div class="caption embed-mono mb-2">{{ decodedCall.amountRaw }}</div>
          </template>
          <template v-else-if="decodedCall.kind === 'erc20_transferFrom'">
            <div class="caption text_3--text">Token From → To</div>
            <div class="caption embed-mono mb-2">{{ decodedCall.from }} → {{ decodedCall.recipient }}</div>
          </template>
          <div class="caption text_3--text">Value</div>
          <div class="body-1 font-weight-bold text_1--text mb-2">{{ txSummary.valueFormatted }}</div>
          <div class="caption text_3--text">Estimated Gas Fee</div>
          <div class="caption font-weight-medium mb-2">{{ txSummary.gasFeeText }}</div>
          <div class="caption text_3--text">Network</div>
          <div class="caption font-weight-medium mb-2">{{ networkLabel }} (chainId {{ networkChainIdHex }})</div>
          <template v-if="decodedCall.dataPreview">
            <div class="caption text_3--text">Calldata</div>
            <div class="caption embed-mono">{{ decodedCall.dataPreview }}</div>
          </template>
        </div>

        <!-- Message Review -->
        <div v-else-if="isMessageMethod" class="embed-box pa-3 mb-4">
          <div class="caption text_3--text mb-1">Account</div>
          <div class="caption font-weight-medium text-truncate mb-2">{{ selectedAddress }}</div>
          <div class="caption text_3--text mb-1">Message</div>
          <div class="body-2 embed-mono embed-scroll">{{ decodedMessage }}</div>
        </div>

        <!-- Chain Switch / Add -->
        <div v-else-if="isChainMethod" class="embed-box pa-3 mb-4">
          <div class="caption text_3--text">Target Chain ID</div>
          <div class="body-1 font-weight-bold text_1--text mb-2">{{ chainRequestSummary.chainIdHex }} ({{ chainRequestSummary.chainIdDec }})</div>
          <template v-if="chainRequestSummary.chainName">
            <div class="caption text_3--text">Name</div>
            <div class="body-2 mb-2">{{ chainRequestSummary.chainName }}</div>
          </template>
          <template v-if="chainRequestSummary.rpcUrl">
            <div class="caption text_3--text">RPC URL</div>
            <div class="caption embed-mono">{{ chainRequestSummary.rpcUrl }}</div>
          </template>
        </div>

        <!-- User Info Consent -->
        <div v-else-if="method === 'saral_requestUserInfo'" class="embed-box pa-3 mb-4">
          <div class="body-2 text_1--text mb-2">This app is requesting read access to your Saral login profile:</div>
          <ul class="body-2 text_2--text pl-4 mb-0">
            <li>Name: {{ userInfo.name || 'Not set' }}</li>
            <li>Email: {{ userInfo.email || 'Not set' }}</li>
            <li>Login provider: {{ userInfo.typeOfLogin || 'Unknown' }}</li>
          </ul>
        </div>

        <div class="d-flex" style="gap: 10px">
          <v-btn outlined class="flex-grow-1" @click="reject('User rejected the request.', 4001)">Reject</v-btn>
          <v-btn depressed color="primary" class="flex-grow-1" @click="approve">Approve</v-btn>
        </div>
      </div>
    </v-card>
  </v-container>
</template>

<script>
import Common from 'ethereumjs-common'
import { Transaction } from 'ethereumjs-tx'
import { addHexPrefix, bufferToHex } from 'ethereumjs-util'
import { mapActions, mapGetters, mapState } from 'vuex'
import { fromWei, hexToUtf8 } from 'web3-utils'

import torus from '../../torus'
import {
  buildEmbedEnvelope,
  createEip1193Error,
  EIP1193_ERROR_CODES,
  EMBED_MESSAGE_TYPES,
  isValidEmbedMessage,
  normalizeOrigin,
  postEmbedMessage,
  UNSUPPORTED_TSS_METHODS,
} from '../../utils/embedProtocol'
import { RPC, SUPPORTED_NETWORK_TYPES } from '../../utils/enums'
import resolvePartnerApp from '../../utils/partnerRegistry'
import { decodeCalldataSummary, formatGasFeeEstimate } from '../../utils/txDecoder'

const BUILTIN_CHAIN_IDS = new Set([1, 3, 4, 5, 42])

export default {
  name: 'EmbedApprove',
  data() {
    return {
      phase: 'WAITING',
      statusText: 'Waiting for request details…',
      callerOrigin: '',
      clientId: '',
      requestId: '',
      method: '',
      params: [],
      partner: { allowed: false, appName: '' },
      errorMsg: '',
      settled: false,
      pendingEnvelope: null,
    }
  },
  computed: {
    ...mapState({
      selectedAddress: 'selectedAddress',
      userInfo: 'userInfo',
      networkType: 'networkType',
      isRehydrationComplete: 'isRehydrationComplete',
    }),
    ...mapGetters(['getLogo']),
    logoSrc() {
      return this.getLogo.logo
    },
    networkLabel() {
      return this.networkType?.networkName || this.networkType?.host || 'Unknown'
    },
    networkChainIdDec() {
      const raw = this.networkType?.chainId
      if (typeof raw === 'string' && raw.startsWith('0x')) return Number.parseInt(raw, 16)
      return Number(raw || 1)
    },
    networkChainIdHex() {
      return `0x${this.networkChainIdDec.toString(16)}`
    },
    isMessageMethod() {
      return ['personal_sign', 'eth_sign', 'eth_signTypedData', 'eth_signTypedData_v1', 'eth_signTypedData_v3', 'eth_signTypedData_v4'].includes(
        this.method
      )
    },
    isChainMethod() {
      return this.method === 'wallet_switchEthereumChain' || this.method === 'wallet_addEthereumChain'
    },
    actionTitle() {
      switch (this.method) {
        case 'eth_sendTransaction':
          return 'Confirm Transaction'
        case 'personal_sign':
        case 'eth_sign':
          return 'Sign Message'
        case 'eth_signTypedData':
        case 'eth_signTypedData_v1':
        case 'eth_signTypedData_v3':
        case 'eth_signTypedData_v4':
          return 'Sign Typed Data (EIP-712)'
        case 'wallet_switchEthereumChain':
          return 'Switch Network'
        case 'wallet_addEthereumChain':
          return 'Add & Switch Network'
        case 'saral_requestUserInfo':
          return 'Share Profile Info'
        default:
          return 'Approve Request'
      }
    },
    decodedCall() {
      const tx = (this.params && this.params[0]) || {}
      return decodeCalldataSummary(tx.data || tx.input || '')
    },
    txSummary() {
      const tx = (this.params && this.params[0]) || {}
      const rawValue = tx.value || '0x0'
      let valueEth = '0'
      try {
        valueEth = fromWei(BigInt(rawValue).toString(), 'ether')
      } catch {
        valueEth = '0'
      }
      const ticker = this.networkType?.ticker || 'ETH'
      return {
        from: tx.from || this.selectedAddress,
        to: tx.to || '',
        valueFormatted: `${valueEth} ${ticker}`,
        gasFeeText: formatGasFeeEstimate({
          gasHex: tx.gas || tx.gasLimit,
          gasPriceHex: tx.gasPrice || tx.maxFeePerGas,
          ticker,
        }),
      }
    },
    decodedMessage() {
      if (this.method === 'personal_sign' || this.method === 'eth_sign') {
        const raw = this.method === 'personal_sign' ? this.params[0] : this.params[1]
        if (!raw) return ''
        try {
          return hexToUtf8(raw)
        } catch {
          return String(raw)
        }
      }
      const typed = this.params[1] !== undefined ? this.params[1] : this.params[0]
      if (typeof typed === 'string') {
        try {
          return JSON.stringify(JSON.parse(typed), null, 2)
        } catch {
          return typed
        }
      }
      return JSON.stringify(typed || {}, null, 2)
    },
    chainRequestSummary() {
      const arg = (this.params && this.params[0]) || {}
      const rawId = String(arg.chainId || '0x1')
      const dec = rawId.startsWith('0x') ? Number.parseInt(rawId, 16) : Number(rawId)
      return {
        chainIdHex: Number.isFinite(dec) ? `0x${dec.toString(16)}` : rawId,
        chainIdDec: Number.isFinite(dec) ? dec : '?',
        chainName: arg.chainName || '',
        rpcUrl: Array.isArray(arg.rpcUrls) ? arg.rpcUrls[0] : '',
      }
    },
  },
  watch: {
    isRehydrationComplete(done) {
      if (done && this.pendingEnvelope) {
        const envelope = this.pendingEnvelope
        this.pendingEnvelope = null
        this.processIncomingRpc(envelope)
      }
    },
  },
  async mounted() {
    window.addEventListener('message', this.onWindowMessage)
    window.addEventListener('beforeunload', this.onBeforeUnload)

    const { query } = this.$route
    this.callerOrigin = normalizeOrigin(String(query.origin || ''))
    this.clientId = String(query.clientId || '').trim()
    this.requestId = String(query.requestId || '').trim()

    if (!this.callerOrigin || !this.requestId) {
      this.errorMsg = 'Missing required origin or requestId.'
      this.phase = 'INVALID'
      return
    }

    const resolved = await resolvePartnerApp({ clientId: this.clientId, origin: this.callerOrigin })
    if (!resolved.allowed) {
      this.errorMsg = resolved.reason || 'Unauthorized origin.'
      this.phase = 'INVALID'
      return
    }
    this.partner = resolved
    if (resolved.whiteLabel && Object.keys(resolved.whiteLabel).length > 0) {
      this.$store.commit('setWhiteLabel', resolved.whiteLabel)
    }

    if (window.opener) {
      postEmbedMessage(
        window.opener,
        this.callerOrigin,
        buildEmbedEnvelope({ type: EMBED_MESSAGE_TYPES.READY, requestId: this.requestId, payload: { mode: 'approve' } })
      )
    }
  },
  beforeDestroy() {
    window.removeEventListener('message', this.onWindowMessage)
    window.removeEventListener('beforeunload', this.onBeforeUnload)
  },
  methods: {
    ...mapActions(['setProviderType']),
    onWindowMessage(event) {
      if (event.origin !== this.callerOrigin) return
      if (window.opener && event.source !== window.opener) return
      if (!isValidEmbedMessage(event.data)) return
      if (event.data.requestId !== this.requestId) return
      if (event.data.type !== EMBED_MESSAGE_TYPES.RPC_REQUEST) return

      if (!this.isRehydrationComplete) {
        this.statusText = 'Unlocking Saral Wallet session…'
        this.pendingEnvelope = event.data
        return
      }
      this.processIncomingRpc(event.data)
    },
    processIncomingRpc(envelope) {
      const { method, params = [] } = envelope.payload || {}
      this.method = String(method || '')
      this.params = Array.isArray(params) ? params : []

      if (UNSUPPORTED_TSS_METHODS.has(this.method)) {
        this.reject(`Method ${this.method} is not supported for TSS-only accounts.`, EIP1193_ERROR_CODES.UNSUPPORTED_METHOD)
        return
      }

      const permissions = torus?.torusController?.permissionsController
      if (!this.selectedAddress || !permissions || !permissions.hasOriginPermission(this.callerOrigin)) {
        this.errorMsg = 'Wallet session is locked or expired. Please reconnect from the app.'
        this.phase = 'INVALID'
        return
      }

      if (this.method === 'saral_requestUserInfo' && permissions.isUserInfoApproved(this.callerOrigin)) {
        this.sendResult({
          name: this.userInfo.name || '',
          email: this.userInfo.email || '',
          profileImage: this.userInfo.profileImage || '',
          typeOfLogin: this.userInfo.typeOfLogin || '',
        })
        return
      }

      this.phase = 'REVIEW'
    },
    async rpcCall(method, params = []) {
      return new Promise((resolve, reject) => {
        torus.torusController.provider.sendAsync({ id: Date.now(), jsonrpc: '2.0', method, params }, (err, res) => {
          if (err) reject(err)
          else if (res && res.error) reject(new Error(res.error.message || 'RPC error'))
          else resolve(res.result)
        })
      })
    },
    async approve() {
      this.errorMsg = ''
      this.phase = 'SIGNING'
      try {
        let result
        if (this.method === 'eth_sendTransaction') {
          result = await this.executeTransaction()
        } else if (this.method === 'personal_sign') {
          result = await torus.torusController.keyringController.signPersonalMessage(this.selectedAddress, this.params[0])
        } else if (this.method === 'eth_sign') {
          result = await torus.torusController.keyringController.signMessage(this.selectedAddress, this.params[1])
        } else if (this.method === 'eth_signTypedData' || this.method === 'eth_signTypedData_v1') {
          result = await torus.torusController.keyringController.signTypedData(this.selectedAddress, this.params[0], 'V1')
        } else if (this.method === 'eth_signTypedData_v3') {
          result = await torus.torusController.keyringController.signTypedData(this.selectedAddress, this.params[1], 'V3')
        } else if (this.method === 'eth_signTypedData_v4') {
          result = await torus.torusController.keyringController.signTypedData(this.selectedAddress, this.params[1], 'V4')
        } else if (this.method === 'wallet_switchEthereumChain') {
          result = await this.handleSwitchChain()
        } else if (this.method === 'wallet_addEthereumChain') {
          result = await this.handleAddChain()
        } else if (this.method === 'saral_requestUserInfo') {
          torus.torusController.permissionsController.setUserInfoConsent(this.callerOrigin, true)
          result = {
            name: this.userInfo.name || '',
            email: this.userInfo.email || '',
            profileImage: this.userInfo.profileImage || '',
            typeOfLogin: this.userInfo.typeOfLogin || '',
          }
        } else {
          this.reject(`Unsupported method: ${this.method}`, EIP1193_ERROR_CODES.UNSUPPORTED_METHOD)
          return
        }
        this.sendResult(result)
      } catch (error) {
        const code = error && Number.isInteger(error.code) ? error.code : EIP1193_ERROR_CODES.INTERNAL_ERROR
        this.reject(error?.message || 'Approval execution failed', code)
      }
    },
    async executeTransaction() {
      const tx = { ...(this.params[0] || {}) }
      const from = this.selectedAddress
      if (tx.from && tx.from.toLowerCase() !== from.toLowerCase()) {
        throw createEip1193Error(EIP1193_ERROR_CODES.INVALID_PARAMS, 'Transaction sender does not match connected Saral account')
      }
      if (!tx.nonce) {
        tx.nonce = await this.rpcCall('eth_getTransactionCount', [from, 'pending'])
      }
      // Support legacy gasPrice or EIP-1559 maxFeePerGas fallback cleanly
      const resolvedGasPrice = tx.gasPrice || tx.maxFeePerGas || (await this.rpcCall('eth_gasPrice', []))
      const resolvedGasLimit =
        tx.gas || tx.gasLimit || (await this.rpcCall('eth_estimateGas', [{ from, to: tx.to, value: tx.value || '0x0', data: tx.data || '0x' }]))
      const chainId = this.networkChainIdDec
      const txParams = {
        nonce: tx.nonce,
        gasPrice: resolvedGasPrice,
        gasLimit: resolvedGasLimit,
        to: tx.to,
        value: tx.value || '0x0',
        data: tx.data || '0x',
        chainId,
      }
      const chainOpts = BUILTIN_CHAIN_IDS.has(chainId) ? { chain: chainId } : { common: Common.forCustomChain(1, { chainId }, 'istanbul') }
      const ethTx = new Transaction(txParams, chainOpts)
      await torus.torusController.keyringController.signTransaction(ethTx, from)
      const rawTx = addHexPrefix(bufferToHex(ethTx.serialize()))
      return this.rpcCall('eth_sendRawTransaction', [rawTx])
    },
    async handleSwitchChain() {
      const arg = (this.params && this.params[0]) || {}
      const targetDec = Number.parseInt(String(arg.chainId || ''), 16)
      const match = Object.values(SUPPORTED_NETWORK_TYPES).find((n) => Number(n.chainId) === targetDec)
      if (!match) {
        throw createEip1193Error(EIP1193_ERROR_CODES.UNRECOGNIZED_CHAIN, `Unrecognized chainId ${arg.chainId}`)
      }
      await this.setProviderType({ network: match })
      return null
    },
    async handleAddChain() {
      const arg = (this.params && this.params[0]) || {}
      const chainId = Number.parseInt(String(arg.chainId || ''), 16)
      const rpcUrl = Array.isArray(arg.rpcUrls) ? arg.rpcUrls[0] : ''
      if (!Number.isFinite(chainId) || !rpcUrl || !/^https?:\/\//.test(rpcUrl)) {
        throw createEip1193Error(EIP1193_ERROR_CODES.INVALID_PARAMS, 'Valid chainId and HTTP(S) rpcUrls[0] are required')
      }
      await this.setProviderType({
        type: RPC,
        network: {
          host: rpcUrl,
          chainId,
          networkName: arg.chainName || rpcUrl,
          ticker: arg.nativeCurrency?.symbol || 'ETH',
          tickerName: arg.nativeCurrency?.name || 'Native',
          blockExplorer: Array.isArray(arg.blockExplorerUrls) ? arg.blockExplorerUrls[0] : '',
        },
      })
      return null
    },
    sendResult(result) {
      this.settled = true
      if (window.opener && this.callerOrigin) {
        postEmbedMessage(
          window.opener,
          this.callerOrigin,
          buildEmbedEnvelope({
            type: EMBED_MESSAGE_TYPES.RPC_RESULT,
            requestId: this.requestId,
            payload: result,
          })
        )
      }
      window.close()
    },
    reject(message, code = EIP1193_ERROR_CODES.USER_REJECTED) {
      this.settled = true
      if (window.opener && this.callerOrigin && this.requestId) {
        postEmbedMessage(
          window.opener,
          this.callerOrigin,
          buildEmbedEnvelope({
            type: EMBED_MESSAGE_TYPES.ERROR,
            requestId: this.requestId,
            error: createEip1193Error(code, message),
          })
        )
      }
      window.close()
    },
    onBeforeUnload() {
      if (!this.settled && window.opener && this.callerOrigin && this.requestId) {
        this.reject('User closed approval popup.', EIP1193_ERROR_CODES.USER_REJECTED)
      }
    },
  },
}
</script>

<style lang="scss" scoped>
.embed-shell {
  min-height: 100vh;
}

.embed-card {
  border-radius: 16px;
}

.embed-box {
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 10px;
}

.embed-mono {
  font-family: monospace;
  word-break: break-all;
}

.embed-scroll {
  max-height: 190px;
  overflow-y: auto;
  white-space: pre-wrap;
}

.embed-alert {
  word-break: break-word;
  overflow-wrap: anywhere;
}
</style>
