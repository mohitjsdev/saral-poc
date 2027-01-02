<template>
  <v-container class="embed-shell d-flex align-center justify-center fill-height pa-4">
    <v-card class="embed-card pa-6" elevation="8" max-width="430" width="100%">
      <div class="d-flex align-center justify-space-between mb-4">
        <div class="d-flex align-center" style="gap: 10px">
          <img :src="logoSrc" alt="Saral" height="24" />
          <span class="subtitle-2 font-weight-bold text_1--text">Saral Connect</span>
        </div>
        <v-chip v-if="partner.allowed" x-small outlined color="primary">{{ partner.appName }}</v-chip>
      </div>

      <div v-if="callerOrigin" class="embed-origin-pill mb-4 px-3 py-2">
        <div class="caption text_3--text">Requesting site</div>
        <div class="body-2 font-weight-medium text_1--text text-truncate">{{ callerOrigin }}</div>
      </div>

      <v-alert v-if="errorMsg" type="error" dense text class="mb-4 embed-alert">{{ errorMsg }}</v-alert>

      <!-- State: Verifying partner -->
      <div v-if="phase === 'VERIFYING'" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" size="36" class="mb-3" />
        <div class="body-2 text_2--text">Verifying partner app and session…</div>
      </div>

      <!-- State: Invalid request -->
      <div v-else-if="phase === 'INVALID_REQUEST'" class="py-4">
        <div class="title font-weight-bold text_1--text mb-2">Connection Blocked</div>
        <div class="body-2 text_2--text mb-5">{{ errorMsg || 'This origin is not authorized to connect to Saral Wallet.' }}</div>
        <v-btn block outlined @click="closeWithReject('Unauthorized embed origin', 4100)">Close</v-btn>
      </div>

      <!-- State: Login -->
      <div v-else-if="phase === 'LOGIN'" class="py-2">
        <div class="title font-weight-bold text_1--text mb-1">Sign in to Saral</div>
        <div class="body-2 text_2--text mb-5">Your keys stay isolated inside Saral Wallet and are never shared with this app.</div>
        <div v-for="btn in loginOptions" :key="btn.verifier" class="mb-3">
          <v-btn block large color="primary" depressed :loading="busy" @click="onLoginClick(btn.verifier)">
            Continue with {{ formatProviderLabel(btn) }}
          </v-btn>
        </div>
        <div v-if="loginOptions.length === 0" class="body-2 text_3--text mb-4">No login providers are configured for this app.</div>
        <v-btn block text class="mt-2" @click="closeWithReject('User cancelled login', 4001)">Cancel</v-btn>
      </div>

      <!-- State: Busy / Authenticating -->
      <div v-else-if="phase === 'AUTHENTICATING'" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" size="36" class="mb-3" />
        <div class="body-2 font-weight-medium text_1--text mb-1">{{ statusText || 'Preparing your TSS wallet…' }}</div>
        <div class="caption text_3--text">Do not close this window.</div>
      </div>

      <!-- State: Needs Create TSS Wallet -->
      <div v-else-if="phase === 'NEEDS_CREATE'" class="py-2">
        <div class="title font-weight-bold text_1--text mb-2">Create Your TSS Wallet</div>
        <div class="body-2 text_2--text mb-4">
          No threshold wallet exists for this account yet. Creating one distributes Share 1 across 3 independent clusters (15 nodes) and keeps Share 2
          encrypted on this device.
        </div>
        <v-btn block large color="primary" depressed :loading="busy" @click="onCreateWallet">Create TSS Wallet</v-btn>
        <v-btn block text class="mt-2" :disabled="busy" @click="closeWithReject('User cancelled wallet creation', 4001)">Cancel</v-btn>
      </div>

      <!-- State: Optional Backup Factor Prompt -->
      <div v-else-if="phase === 'BACKUP_PROMPT'" class="py-2">
        <div class="title font-weight-bold text_1--text mb-2">Save a Recovery Backup</div>
        <div class="body-2 text_2--text mb-3">
          If you clear browser storage or switch phones, you will need a Backup Factor Key to recover your self-custodial wallet.
        </div>
        <div v-if="backupKeyHex" class="embed-secret-box pa-3 mb-3">
          <div class="caption text_3--text mb-1">Backup Factor Key (store offline securely)</div>
          <div class="caption font-weight-bold text-break">{{ backupKeyHex }}</div>
          <div class="d-flex mt-2" style="gap: 8px">
            <v-btn x-small outlined color="primary" @click="copyBackupKey">{{ backupCopied ? 'Copied' : 'Copy' }}</v-btn>
            <v-btn x-small outlined color="primary" @click="downloadBackupKey">Download</v-btn>
          </div>
        </div>
        <v-btn v-else block outlined color="primary" class="mb-3" :loading="busy" @click="onGenerateBackup">
          Generate Backup Factor Key (Recommended)
        </v-btn>
        <v-checkbox
          v-model="backupAck"
          dense
          hide-details
          class="mb-4"
          label="I understand Saral cannot recover my wallet without my backup key or this device."
        />
        <v-btn block large color="primary" depressed :disabled="!backupAck" @click="phase = 'CONSENT'">Continue to App</v-btn>
      </div>

      <!-- State: Needs Recovery -->
      <div v-else-if="phase === 'NEEDS_RECOVERY'" class="py-2">
        <div class="title font-weight-bold text_1--text mb-2">Recover Your TSS Wallet</div>
        <div class="body-2 text_2--text mb-3">An existing wallet was found for your account. Enter your Backup Factor Key to unlock this device.</div>
        <v-text-field
          v-model="factorInput"
          outlined
          dense
          type="password"
          label="Backup Factor Key (64 hex)"
          placeholder="Enter your backup factor key"
          hide-details="auto"
          class="mb-4"
        />
        <v-btn block large color="primary" depressed :loading="busy" :disabled="!factorInput.trim()" @click="onRecoverWallet">Unlock & Recover</v-btn>
        <v-btn block text class="mt-2" :disabled="busy" @click="closeWithReject('User cancelled recovery', 4001)">Cancel</v-btn>
      </div>

      <!-- State: Origin Consent -->
      <div v-else-if="phase === 'CONSENT'" class="py-2">
        <div class="title font-weight-bold text_1--text mb-2">Approve Connection</div>
        <div class="body-2 text_2--text mb-4">
          Allow
          <strong>{{ partner.appName }}</strong>
          to view your public wallet address and request signatures.
        </div>
        <div class="embed-origin-pill px-3 py-3 mb-3">
          <div class="caption text_3--text">Wallet address</div>
          <div class="body-2 font-weight-bold text_1--text text-truncate">{{ selectedAddress }}</div>
          <div class="caption text_3--text mt-1">Network: {{ networkLabel }} (chainId {{ networkChainIdHex }})</div>
        </div>
        <v-checkbox v-model="shareUserInfo" dense hide-details class="mb-5" label="Also share my basic profile (email, name) with this app" />
        <div class="d-flex" style="gap: 10px">
          <v-btn outlined class="flex-grow-1" @click="closeWithReject('User rejected connection request', 4001)">Reject</v-btn>
          <v-btn depressed color="primary" class="flex-grow-1" :loading="busy" @click="approveConnection">Connect</v-btn>
        </div>
      </div>

      <div class="caption text_3--text text-center mt-4">
        <a :href="termsUrl" target="_blank" rel="noreferrer noopener" class="text_3--text text-decoration-none">Terms</a>
        <span class="mx-2">·</span>
        <a :href="privacyUrl" target="_blank" rel="noreferrer noopener" class="text_3--text text-decoration-none">Privacy</a>
      </div>
    </v-card>
  </v-container>
</template>

<script>
import { mapActions, mapGetters, mapState } from 'vuex'

import config from '../../config'
import torus from '../../torus'
import {
  buildEmbedEnvelope,
  createEip1193Error,
  EIP1193_ERROR_CODES,
  EMBED_MESSAGE_TYPES,
  normalizeOrigin,
  postEmbedMessage,
} from '../../utils/embedProtocol'
import { saveEmbedSessionAsync } from '../../utils/embedSessionStore'
import resolvePartnerApp from '../../utils/partnerRegistry'
import { downloadItem } from '../../utils/utils'

export default {
  name: 'EmbedConnect',
  data() {
    return {
      phase: 'VERIFYING',
      callerOrigin: '',
      clientId: '',
      requestId: '',
      partner: { allowed: false, appName: '', allowedChains: [], allowedLoginProviders: [], whiteLabel: {} },
      busy: false,
      errorMsg: '',
      statusText: '',
      factorInput: '',
      backupKeyHex: '',
      backupCopied: false,
      backupAck: false,
      shareUserInfo: false,
      settled: false,
    }
  },
  computed: {
    ...mapState({
      selectedAddress: 'selectedAddress',
      userInfo: 'userInfo',
      networkType: 'networkType',
      postboxKey: 'postboxKey',
    }),
    ...mapGetters(['loginButtonsArray', 'getLogo']),
    logoSrc() {
      return this.getLogo.logo
    },
    termsUrl() {
      return config.termsUrl
    },
    privacyUrl() {
      return config.privacyUrl
    },
    loginOptions() {
      const allowed = this.partner.allowedLoginProviders
      if (Array.isArray(allowed) && allowed.length > 0) {
        return this.loginButtonsArray.filter((btn) => allowed.includes(btn.verifier) || allowed.includes(btn.typeOfLogin))
      }
      return this.loginButtonsArray
    },
    networkLabel() {
      return this.networkType?.networkName || this.networkType?.host || 'Unknown'
    },
    networkChainIdHex() {
      const raw = this.networkType?.chainId
      if (typeof raw === 'string' && raw.startsWith('0x')) return raw
      const num = Number(raw || 1)
      return Number.isFinite(num) ? `0x${num.toString(16)}` : '0x1'
    },
  },
  async mounted() {
    window.addEventListener('beforeunload', this.onBeforeUnload)
    // Check query params before anything else
    const { query } = this.$route
    this.callerOrigin = normalizeOrigin(String(query.origin || ''))
    this.clientId = String(query.clientId || '').trim()
    this.requestId = String(query.requestId || '').trim()

    if (!this.callerOrigin || !this.requestId) {
      this.errorMsg = 'Missing required origin or requestId parameter.'
      this.phase = 'INVALID_REQUEST'
      return
    }

    try {
      const resolved = await resolvePartnerApp({ clientId: this.clientId, origin: this.callerOrigin })
      if (!resolved.allowed) {
        this.errorMsg = resolved.reason || 'Partner origin is not authorized.'
        this.phase = 'INVALID_REQUEST'
        return
      }
      this.partner = resolved
      if (resolved.whiteLabel && Object.keys(resolved.whiteLabel).length > 0) {
        this.$store.commit('setWhiteLabel', resolved.whiteLabel)
      }

      // Signal readiness to SDK opener
      if (window.opener) {
        postEmbedMessage(
          window.opener,
          this.callerOrigin,
          buildEmbedEnvelope({ type: EMBED_MESSAGE_TYPES.READY, requestId: this.requestId, payload: { mode: 'connect' } })
        )
      }

      await this.resumeOrPromptLogin()
    } catch (error) {
      this.errorMsg = error?.message || 'Unable to verify partner app or wallet session.'
      this.phase = 'INVALID_REQUEST'
    }
  },
  beforeDestroy() {
    window.removeEventListener('beforeunload', this.onBeforeUnload)
  },
  methods: {
    ...mapActions(['triggerLogin', 'createTssLogin', 'recoverTssLogin', 'addTssFactor', 'rehydrate']),
    formatProviderLabel(btn) {
      if (btn.name === 'email' || btn.torusDescription === 'login.signUpEmail') return 'Email'
      if (btn.typeOfLogin === 'test' || btn.verifier === 'test') return 'Local Dev Account'
      const raw = String(btn.name || btn.verifier || 'Account')
      return raw.charAt(0).toUpperCase() + raw.slice(1)
    },
    async resumeOrPromptLogin() {
      if (this.selectedAddress && torus?.torusController?.keyringController) {
        const accounts = await torus.torusController.keyringController.getAccounts().catch(() => [])
        if (accounts.length > 0) {
          this.phase = 'CONSENT'
          return
        }
      }
      if (this.postboxKey?.privateKey && !this.selectedAddress) {
        this.phase = 'NEEDS_CREATE'
        return
      }
      this.phase = 'LOGIN'
    },
    async onLoginClick(verifier) {
      this.errorMsg = ''
      this.busy = true
      this.statusText = 'Authenticating with identity provider…'
      this.phase = 'AUTHENTICATING'
      try {
        const result = await this.triggerLogin({ verifier, calledFromEmbed: true })
        if (this.selectedAddress || (result && result.status === 'ready')) {
          this.phase = 'CONSENT'
        } else {
          this.phase = 'NEEDS_CREATE'
        }
      } catch (error) {
        if (error && error.code === 'TSS_RECOVERY_REQUIRED') {
          this.errorMsg = error.message || ''
          this.phase = 'NEEDS_RECOVERY'
        } else {
          this.errorMsg = error?.message || 'Login failed. Please try again.'
          this.phase = 'LOGIN'
        }
      } finally {
        this.busy = false
        this.statusText = ''
      }
    },
    async onCreateWallet() {
      this.errorMsg = ''
      this.busy = true
      this.statusText = 'Generating 3-cluster TSS wallet shares…'
      try {
        await this.createTssLogin({ calledFromEmbed: true })
        this.phase = 'BACKUP_PROMPT'
      } catch (error) {
        if (error && (error.code === 'TSS_RECOVERY_REQUIRED' || /already exists/i.test(error.message || ''))) {
          this.phase = 'NEEDS_RECOVERY'
        } else {
          this.errorMsg = error?.message || 'Failed to create TSS wallet.'
        }
      } finally {
        this.busy = false
        this.statusText = ''
      }
    },
    async onGenerateBackup() {
      this.errorMsg = ''
      this.busy = true
      try {
        const result = await this.addTssFactor({ label: `Backup (${new Date().toISOString().slice(0, 10)})` })
        this.backupKeyHex = result.newFactorKeyHex
      } catch (error) {
        this.errorMsg = error?.message || 'Could not generate backup factor key.'
      } finally {
        this.busy = false
      }
    },
    async copyBackupKey() {
      if (!this.backupKeyHex || !navigator.clipboard) return
      await navigator.clipboard.writeText(this.backupKeyHex).catch(() => {})
      this.backupCopied = true
    },
    downloadBackupKey() {
      if (!this.backupKeyHex) return
      downloadItem(
        `saral-backup-factor-${this.selectedAddress.slice(0, 8)}.json`,
        JSON.stringify(
          {
            wallet: this.selectedAddress,
            backupFactorKey: this.backupKeyHex,
            createdAt: new Date().toISOString(),
            warning: 'Keep this file private. Anyone with this key and your login can sign transactions.',
          },
          null,
          2
        )
      )
    },
    async onRecoverWallet() {
      this.errorMsg = ''
      this.busy = true
      try {
        await this.recoverTssLogin({ factorKeyHex: this.factorInput.trim(), calledFromEmbed: true })
        this.factorInput = ''
        this.phase = 'CONSENT'
      } catch (error) {
        this.errorMsg = error?.message || 'Invalid backup factor key or recovery failed.'
      } finally {
        this.busy = false
      }
    },
    async approveConnection() {
      const permissions = torus?.torusController?.permissionsController
      if (!this.selectedAddress || !permissions) {
        this.errorMsg = 'Wallet session is not ready.'
        return
      }
      permissions.grantOrigin(this.callerOrigin, [this.selectedAddress], {
        appName: this.partner.appName,
        userInfoApproved: this.shareUserInfo,
      })

      const oauthToken =
        typeof torus.getCachedSessionToken === 'function' ? torus.getCachedSessionToken(this.userInfo.verifier, this.userInfo.verifierId) : ''
      await saveEmbedSessionAsync({
        userInfo: this.userInfo,
        wallet: this.$store.state.wallet,
        selectedAddress: this.selectedAddress,
        postboxKey: this.postboxKey,
        networkType: this.networkType,
        networkId: this.$store.state.networkId,
        jwtToken: this.$store.state.jwtToken,
        oauthToken,
        sessionExpiresAt: this.$store.state.sessionExpiresAt,
        lastActivityAt: this.$store.state.lastActivityAt,
      }).catch(() => {})

      const payload = {
        accounts: [this.selectedAddress],
        chainId: this.networkChainIdHex,
      }
      if (this.shareUserInfo) {
        payload.userInfo = {
          name: this.userInfo.name || '',
          email: this.userInfo.email || '',
          profileImage: this.userInfo.profileImage || '',
          typeOfLogin: this.userInfo.typeOfLogin || '',
        }
      }

      this.settled = true
      postEmbedMessage(
        window.opener,
        this.callerOrigin,
        buildEmbedEnvelope({
          type: EMBED_MESSAGE_TYPES.CONNECT_RESULT,
          requestId: this.requestId,
          payload,
        })
      )
      window.close()
    },
    closeWithReject(message, code = EIP1193_ERROR_CODES.USER_REJECTED) {
      if (!this.settled && window.opener && this.callerOrigin) {
        this.settled = true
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
        this.settled = true
        postEmbedMessage(
          window.opener,
          this.callerOrigin,
          buildEmbedEnvelope({
            type: EMBED_MESSAGE_TYPES.ERROR,
            requestId: this.requestId,
            error: createEip1193Error(EIP1193_ERROR_CODES.USER_REJECTED, 'User closed the connect popup'),
          })
        )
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

.embed-origin-pill {
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 10px;
}

.embed-secret-box {
  border: 1px solid rgba(31, 111, 240, 0.45);
  border-radius: 10px;
  font-family: monospace;
  word-break: break-all;
}

.embed-alert {
  word-break: break-word;
  overflow-wrap: anywhere;
}
</style>
