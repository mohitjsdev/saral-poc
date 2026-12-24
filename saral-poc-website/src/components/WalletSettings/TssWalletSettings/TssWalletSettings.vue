<template>
  <div class="tss-wallet-settings pa-4">
    <div class="d-flex align-center justify-space-between mb-4">
      <div class="caption text_3--text">Manage device &amp; backup factor keys</div>
      <span v-if="!tssState.initialized" id="tss-status-badge" class="saral-status-badge is-muted">
        <span class="saral-status-dot" />
        Not Enabled
      </span>
    </div>

    <v-alert
      v-if="errorMsg"
      id="tss-alert-error"
      type="error"
      dense
      text
      class="saral-top-alert is-error caption mb-4"
      dismissible
      @input="errorMsg = ''"
    >
      {{ errorMsg }}
    </v-alert>
    <v-alert
      v-if="successMsg"
      id="tss-alert-success"
      type="success"
      dense
      text
      class="saral-top-alert is-success caption mb-4"
      dismissible
      @input="successMsg = ''"
    >
      {{ successMsg }}
    </v-alert>

    <div v-if="!tssState.initialized">
      <div v-if="checkingPending" class="py-4 d-flex align-center">
        <v-progress-circular indeterminate size="18" width="2" color="torusBrand1" class="mr-2" />
        <span class="caption text_3--text">Checking wallet status...</span>
      </div>

      <div v-else-if="!hasExistingTss" class="mb-2">
        <div class="caption text_2--text mb-3">No wallet exists for this account yet. Create your wallet to get started.</div>
        <v-btn id="create-tss-wallet-btn" depressed height="40" class="saral-btn-primary px-6" :loading="busy" @click="createTssWallet">
          Create Wallet
        </v-btn>
      </div>

      <div v-else>
        <div class="caption font-weight-bold text_1--text mb-2">Recover Existing Wallet with Backup Factor Key</div>
        <v-text-field
          id="recover-tss-factor-input"
          v-model="factorInput"
          dense
          outlined
          hide-details="auto"
          :rules="[factorKeyRule]"
          placeholder="64-hex factor private key"
          class="mb-3 caption saral-mono"
        />
        <v-btn
          id="recover-tss-factor-btn"
          depressed
          height="38"
          class="saral-btn-primary px-5"
          :loading="busy"
          :disabled="!isValidHex64(factorInput)"
          @click="recoverTssWallet"
        >
          Recover with Factor Key
        </v-btn>
      </div>
    </div>

    <div v-else>
      <div class="saral-tss-box pa-4 mb-4">
        <div class="d-flex align-center justify-space-between mb-1">
          <span class="caption text_3--text font-weight-medium">Wallet Address</span>
          <v-btn
            v-if="selectedAddress.toLowerCase() !== tssState.tssAddress.toLowerCase()"
            id="use-tss-account-btn"
            x-small
            text
            color="torusBrand1"
            @click="selectTssAccount"
          >
            Select Active Account
          </v-btn>
        </div>
        <div class="d-flex align-center justify-space-between">
          <div id="tss-wallet-address" class="caption font-weight-bold text_1--text saral-mono pr-3" style="word-break: break-all">
            {{ tssState.tssAddress }}
          </div>
          <div class="saral-copy-btn flex-shrink-0">
            <ShowToolTip :is-btn="true" :address="tssState.tssAddress">
              <v-icon x-small class="text_2--text">$vuetify.icons.copy</v-icon>
            </ShowToolTip>
          </div>
        </div>
        <div class="d-flex flex-wrap align-center mt-3" style="gap: 8px">
          <span class="saral-meta-pill caption">
            Tag:
            <strong class="ml-1">{{ tssState.tssTag }}</strong>
          </span>
          <span class="saral-meta-pill caption tabular-nums">
            Wallet Nonce:
            <strong id="tss-nonce-value" class="ml-1">{{ tssState.tssNonce }}</strong>
          </span>
        </div>
      </div>

      <div class="d-flex align-center justify-space-between mb-2">
        <div class="caption font-weight-bold text_1--text">Wallet Factors ({{ tssState.factors.length }})</div>
        <v-chip v-if="tssState.factors.length < 2" x-small color="warning" text-color="white" class="font-weight-bold">Add Backup</v-chip>
      </div>

      <div class="saral-factor-list mb-4">
        <div v-for="factor in tssState.factors" :key="factor.x" class="tss-factor-item d-flex align-center justify-space-between px-4 py-3">
          <div class="min-w-0 pr-2">
            <div class="caption font-weight-bold text_1--text d-flex align-center flex-wrap" style="gap: 8px">
              <span>{{ getFactorDisplayLabel(factor) }} (#{{ factor.tssIndex }})</span>
              <span v-if="factor.isActive" class="saral-factor-tag is-device">Device</span>
              <span v-else class="saral-factor-tag">Backup</span>
            </div>
            <div class="caption text_3--text saral-mono mt-1">{{ factor.x.slice(0, 16) }}...{{ factor.x.slice(-8) }}</div>
          </div>
          <v-btn
            v-if="tssState.factors.length > 1 && !factor.isActive"
            class="tss-delete-factor-btn flex-shrink-0"
            icon
            small
            color="error"
            :disabled="busy"
            :aria-label="`Delete factor ${factor.tssIndex}`"
            @click="confirmDelete(factor)"
          >
            <v-icon x-small>$vuetify.icons.trash</v-icon>
          </v-btn>
        </div>
      </div>

      <div class="d-flex flex-wrap align-center mb-4" style="gap: 10px">
        <v-btn id="add-tss-factor-btn" depressed height="36" class="saral-btn-primary px-4" :loading="busy" @click="addFactor">
          Add Backup Factor
        </v-btn>
        <v-btn id="refresh-tss-shares-btn" outlined height="36" class="saral-btn-outline px-4" :loading="busy" @click="refreshShares">
          Refresh Shares
        </v-btn>
      </div>

      <div v-if="lastGeneratedFactorKey" class="saral-backup-key-box pa-4 mb-4">
        <div class="subtitle-2 font-weight-bold saral-backup-title mb-1">New Backup Factor Key (Save Securely)</div>
        <div class="caption saral-backup-desc mb-3">
          Store this key offline. You need it to recover your wallet on a new device or cleared browser.
        </div>
        <div id="tss-new-factor-key" class="saral-key-box caption saral-mono text_1--text mb-3">
          {{ lastGeneratedFactorKey }}
        </div>
        <div class="d-flex flex-wrap" style="gap: 8px">
          <v-btn depressed height="34" class="saral-btn-primary px-4" @click="copyNewFactorKey">Copy Key</v-btn>
          <v-btn outlined height="34" class="saral-btn-outline px-4" @click="downloadBackupFile">Download Backup</v-btn>
          <v-btn id="switch-tss-factor-btn" outlined height="34" class="saral-btn-amber px-4" :loading="busy" @click="activateGeneratedFactor">
            Activate This Factor on Device
          </v-btn>
        </div>
      </div>

      <v-divider class="my-4" />
      <div class="d-flex align-center py-1" style="cursor: pointer" @click="openSwitchFactor = !openSwitchFactor">
        <div class="caption font-weight-bold text_1--text">Advanced: Switch Device Factor Key</div>
        <v-icon
          small
          class="ml-auto text_3--text"
          :style="{ transform: openSwitchFactor ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
        >
          $vuetify.icons.select
        </v-icon>
      </div>
      <v-expand-transition>
        <div v-show="openSwitchFactor" class="pt-3">
          <div class="d-flex align-start" style="gap: 8px">
            <v-text-field
              id="switch-tss-factor-input"
              v-model="factorInput"
              dense
              outlined
              hide-details="auto"
              :rules="[factorKeyRule]"
              placeholder="64-hex factor private key"
              class="caption saral-mono"
            />
            <v-btn
              id="apply-tss-factor-btn"
              outlined
              color="torusBrand1"
              style="height: 40px"
              :loading="busy"
              :disabled="!isValidHex64(factorInput)"
              @click="switchFactor"
            >
              Switch
            </v-btn>
          </div>
        </div>
      </v-expand-transition>
    </div>

    <template v-if="userInfo && (userInfo.name || userDisplayEmail)">
      <v-divider class="my-4" />
      <div class="d-flex align-center justify-space-between flex-wrap" style="gap: 12px">
        <div style="min-width: 0">
          <div class="body-2 font-weight-bold text_1--text text-truncate">{{ userInfo.name || userDisplayEmail }}</div>
          <div
            v-if="userDisplayEmail && userInfo.name && userInfo.name.toLowerCase() !== userDisplayEmail.toLowerCase()"
            class="caption text_3--text text-truncate"
          >
            {{ userDisplayEmail }}
          </div>
        </div>
        <v-btn id="settings-logout-btn" depressed class="saral-logout-btn" @click="handleLogout">
          <svg
            class="mr-2"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          Log Out
        </v-btn>
      </div>
    </template>

    <v-dialog v-model="deleteDialog" max-width="420" content-class="saral-delete-dialog-wrap">
      <v-card flat class="saral-delete-dialog-card pa-6">
        <div class="title font-weight-bold text_1--text mb-2">Remove Backup Factor?</div>
        <div v-if="pendingDeleteFactor" class="body-2 text_2--text mb-6" style="line-height: 1.5">
          This will permanently revoke
          <strong class="text_1--text">{{ getFactorDisplayLabel(pendingDeleteFactor) }} (#{{ pendingDeleteFactor.tssIndex }})</strong>
          and rotate wallet shares across all 3 clusters.
        </div>
        <div class="d-flex justify-end align-center" style="gap: 10px">
          <v-btn text height="40" class="saral-dialog-cancel px-4" :disabled="busy" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn depressed height="40" class="saral-dialog-danger px-5" :loading="busy" @click="executeDeleteFactor">Remove Factor</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script>
import copyToClipboard from 'copy-to-clipboard'
import log from 'loglevel'
import { mapActions, mapState } from 'vuex'

import ShowToolTip from '../../helpers/ShowToolTip'

export default {
  name: 'TssWalletSettings',
  components: { ShowToolTip },
  data() {
    return {
      busy: false,
      checkingPending: false,
      hasExistingTss: false,
      errorMsg: '',
      successMsg: '',
      factorInput: '',
      lastGeneratedFactorKey: '',
      deleteDialog: false,
      pendingDeleteFactor: null,
      openSwitchFactor: false,
    }
  },
  computed: {
    ...mapState(['tssState', 'selectedAddress', 'userInfo']),
    userDisplayEmail() {
      return (this.userInfo && (this.userInfo.email || this.userInfo.verifierId)) || ''
    },
  },
  async mounted() {
    if (!this.tssState.initialized) {
      this.checkingPending = true
      try {
        const probe = await this.checkPendingTssSetup()
        this.hasExistingTss = Boolean(probe && probe.hasExistingTss)
      } catch (error) {
        log.warn('checkPendingTssSetup skipped in settings:', error)
      } finally {
        this.checkingPending = false
      }
    }
  },
  methods: {
    ...mapActions([
      'enableTssWallet',
      'checkPendingTssSetup',
      'addTssFactor',
      'refreshTssShares',
      'deleteTssFactor',
      'switchTssFactor',
      'updateSelectedAddress',
      'logOut',
    ]),
    isValidHex64(value) {
      const cleaned = (value || '').trim().replace(/^0x/i, '')
      return /^[\dA-Fa-f]{64}$/.test(cleaned)
    },
    factorKeyRule(value) {
      if (!value) return true
      return this.isValidHex64(value) || 'Enter a valid 64-character hex key'
    },
    getFactorDisplayLabel(factor) {
      return factor && factor.isActive ? 'Device Factor' : 'Backup Factor'
    },
    clearAlerts() {
      this.errorMsg = ''
      this.successMsg = ''
    },
    copyNewFactorKey() {
      if (!this.lastGeneratedFactorKey) return
      copyToClipboard(this.lastGeneratedFactorKey)
      this.successMsg = 'Backup factor key copied to clipboard'
    },
    downloadBackupFile() {
      if (!this.lastGeneratedFactorKey) return
      const payload = {
        walletAddress: this.tssState.tssAddress,
        backupFactorKey: this.lastGeneratedFactorKey,
        createdAt: new Date().toISOString(),
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `saral-wallet-backup-${(this.tssState.tssAddress || 'wallet').slice(0, 10)}.json`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      this.successMsg = 'Backup JSON downloaded securely'
    },
    async formatWalletError(error, fallback) {
      let rawMessage = ''
      let statusCode = 0
      if (error && typeof error.text === 'function') {
        statusCode = error.status || 0
        try {
          rawMessage = await error.clone().text()
        } catch {
          rawMessage = ''
        }
        if (!rawMessage) {
          rawMessage = error.statusText || (statusCode ? `HTTP ${statusCode}` : '')
        }
      } else if (error && typeof error === 'object') {
        statusCode = error.status || error.statusCode || 0
        rawMessage = error.message || ''
      } else if (typeof error === 'string') {
        rawMessage = error
      }

      const lower = rawMessage.toLowerCase()
      if (statusCode === 401 || statusCode === 403 || /401|403|unauthorized|expired|invalid.*token|auth.*sig/.test(lower)) {
        return 'Your login session has expired. Please log out and sign in again to continue.'
      }
      if (statusCode === 409 || /409|nonce|conflict|stale|outdated/.test(lower)) {
        return 'Wallet state was updated on another device. Click "Refresh Shares" and try again.'
      }
      if (/last remaining/.test(lower)) {
        return 'You must keep at least 1 factor key so you do not lose access to your wallet.'
      }
      if (/currently active|active device factor/.test(lower)) {
        return 'You cannot delete the factor key currently active on this device.'
      }
      if (/not found|invalid factor|gettssshare/.test(lower)) {
        return 'This factor key is invalid or no longer registered with your wallet.'
      }
      if (
        statusCode === 502 ||
        statusCode === 503 ||
        statusCode === 504 ||
        /failed to fetch|networkerror|econnrefused|healthy|timeout|timed out|502|503|504/.test(lower)
      ) {
        return 'Could not reach the wallet security nodes right now. Please check your connection and try again.'
      }
      return rawMessage || fallback
    },
    async createTssWallet() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.enableTssWallet({ makeDefault: true })
        this.hasExistingTss = false
        this.successMsg = `Wallet created: ${status.tssAddress}`
      } catch (error) {
        log.error('createTssWallet error:', error)
        if (error && (error.code === 'TSS_RECOVERY_REQUIRED' || /already exists/i.test(error.message || ''))) {
          this.hasExistingTss = true
        }
        this.errorMsg = await this.formatWalletError(error, 'Could not create wallet. Please try again.')
      } finally {
        this.busy = false
      }
    },
    async recoverTssWallet() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.enableTssWallet({ factorKeyHex: this.factorInput.trim(), makeDefault: true })
        this.factorInput = ''
        this.hasExistingTss = false
        this.successMsg = `Recovered wallet: ${status.tssAddress}`
      } catch (error) {
        log.error('recoverTssWallet error:', error)
        this.errorMsg = await this.formatWalletError(error, 'Could not recover wallet. Please check your factor key and try again.')
      } finally {
        this.busy = false
      }
    },
    async addFactor() {
      this.clearAlerts()
      this.busy = true
      try {
        const result = await this.addTssFactor({ label: `Backup Factor ${this.tssState.factors.length + 1}` })
        this.lastGeneratedFactorKey = result.newFactorKeyHex
        this.successMsg = `Added wallet factor #${result.tssIndex} (nonce ${result.status.tssNonce})`
      } catch (error) {
        log.error('addFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, 'Could not add backup factor. Please try again.')
      } finally {
        this.busy = false
      }
    },
    async refreshShares() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.refreshTssShares()
        this.successMsg = `Refreshed all wallet shares (nonce ${status.tssNonce})`
      } catch (error) {
        log.error('refreshShares error:', error)
        this.errorMsg = await this.formatWalletError(error, 'Could not refresh wallet shares. Please try again.')
      } finally {
        this.busy = false
      }
    },
    confirmDelete(factor) {
      this.pendingDeleteFactor = factor
      this.deleteDialog = true
    },
    async executeDeleteFactor() {
      if (!this.pendingDeleteFactor) return
      const factorPubX = this.pendingDeleteFactor.x
      this.deleteDialog = false
      await this.deleteFactor(factorPubX)
      this.pendingDeleteFactor = null
    },
    async deleteFactor(factorPubX) {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.deleteTssFactor({ factorPubX })
        this.successMsg = `Deleted wallet factor; remaining=${status.factors.length} (nonce ${status.tssNonce})`
      } catch (error) {
        log.error('deleteFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, 'Could not delete backup factor. Please refresh shares and try again.')
      } finally {
        this.busy = false
      }
    },
    async activateGeneratedFactor() {
      if (!this.lastGeneratedFactorKey) return
      this.factorInput = this.lastGeneratedFactorKey
      await this.switchFactor()
    },
    async switchFactor() {
      this.clearAlerts()
      this.busy = true
      try {
        await this.switchTssFactor({ factorKeyHex: this.factorInput.trim() })
        this.factorInput = ''
        this.successMsg = 'Switched active device wallet factor key'
      } catch (error) {
        log.error('switchFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, 'Invalid or unregistered factor key.')
      } finally {
        this.busy = false
      }
    },
    selectTssAccount() {
      if (this.tssState.tssAddress) {
        this.updateSelectedAddress({ selectedAddress: this.tssState.tssAddress })
      }
    },
    handleLogout() {
      this.logOut()
    },
  },
}
</script>

<style lang="scss" scoped>
.tss-wallet-settings {
  .saral-status-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    padding: 3px 9px;
    border-radius: 6px;
    border: 1px solid var(--v-torusGray2-base);

    &.is-muted {
      color: var(--v-text_3-base);
      background: var(--v-torusGray4-base);

      .saral-status-dot {
        background: var(--v-text_3-base);
      }
    }
  }

  .saral-status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
  }

  .saral-top-alert {
    border-radius: 10px !important;

    &.is-success {
      background: #d1fae5 !important;
      border: 1px solid #6ee7b7 !important;
      color: #065f46 !important;
    }

    &.is-error {
      border-radius: 10px !important;
    }
  }

  .saral-tss-box {
    border-radius: 12px;
    border: 1px solid rgba(15, 81, 50, 0.12);
    background: #edf3ee;
  }

  .saral-copy-btn {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    border: 1px solid rgba(0, 0, 0, 0.1);
    background: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .saral-meta-pill {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    border: 1px solid rgba(0, 0, 0, 0.1);
    background: #ffffff;
    color: var(--v-text_1-base);
    font-size: 12px;
  }

  .saral-factor-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .tss-factor-item {
    border-radius: 10px;
    border: 1px solid rgba(15, 81, 50, 0.1);
    background: #edf3ee;
  }

  .saral-factor-tag {
    display: inline-block;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid rgba(0, 0, 0, 0.12);
    color: var(--v-text_2-base);
    background: #ffffff;

    &.is-device {
      color: #065f46;
      border-color: #86efac;
      background: #bbf7d0;
    }
  }

  .saral-btn-primary {
    border-radius: 8px !important;
    background: #0f5132 !important;
    color: #ffffff !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    text-transform: none !important;
    letter-spacing: 0.01em !important;

    &:hover {
      background: #146c43 !important;
    }
  }

  .saral-btn-outline {
    border-radius: 8px !important;
    border-color: rgba(15, 81, 50, 0.25) !important;
    background: #ffffff !important;
    color: #0f5132 !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    text-transform: none !important;
    letter-spacing: 0.01em !important;
  }

  .saral-btn-amber {
    border-radius: 8px !important;
    border-color: #d97706 !important;
    background: #fffbeb !important;
    color: #92400e !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    text-transform: none !important;
    letter-spacing: 0.01em !important;
  }

  .saral-backup-key-box {
    border-radius: 12px;
    border: 1px solid #f5c26b;
    background: #fff8eb;
  }

  .saral-backup-title {
    color: #1e293b;
  }

  .saral-backup-desc {
    color: #475569;
  }

  .saral-key-box {
    word-break: break-all;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid rgba(217, 119, 6, 0.35);
    background: #ffffff;
  }

  .saral-logout-btn {
    height: 36px !important;
    padding: 0 14px !important;
    border-radius: 8px !important;
    border: 1px solid #fca5a5 !important;
    background: #fef2f2 !important;
    color: #b91c1c !important;
    font-size: 13px !important;
    font-weight: 600 !important;
    text-transform: none !important;
    letter-spacing: 0 !important;

    &:hover {
      background: #fee2e2 !important;
    }
  }
}

.theme--dark .tss-wallet-settings {
  .saral-top-alert.is-success {
    background: rgba(16, 185, 129, 0.14) !important;
    border-color: rgba(110, 231, 183, 0.35) !important;
    color: #6ee7b7 !important;
  }

  .saral-tss-box,
  .tss-factor-item {
    background: rgba(255, 255, 255, 0.04);
    border-color: rgba(255, 255, 255, 0.1);
  }

  .saral-copy-btn,
  .saral-meta-pill {
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.12);
  }

  .saral-factor-tag {
    background: rgba(255, 255, 255, 0.07);
    border-color: rgba(255, 255, 255, 0.14);

    &.is-device {
      background: rgba(110, 231, 135, 0.16);
      border-color: rgba(110, 231, 135, 0.35);
      color: #6ee787;
    }
  }

  .saral-btn-primary {
    background: #6ee787 !important;
    color: #0b1f13 !important;

    &:hover {
      background: #86ef9b !important;
    }
  }

  .saral-btn-outline {
    background: transparent !important;
    border-color: rgba(110, 231, 135, 0.35) !important;
    color: #6ee787 !important;
  }

  .saral-btn-amber {
    background: transparent !important;
    border-color: rgba(251, 191, 36, 0.45) !important;
    color: #fbbf24 !important;
  }

  .saral-backup-key-box {
    background: rgba(245, 158, 11, 0.08);
    border-color: rgba(245, 158, 11, 0.4);
  }

  .saral-backup-title {
    color: #f8fafc;
  }

  .saral-backup-desc {
    color: #cbd5e1;
  }

  .saral-key-box {
    background: rgba(0, 0, 0, 0.25);
    border-color: rgba(245, 158, 11, 0.4);
  }

  .saral-logout-btn {
    background: rgba(239, 68, 68, 0.14) !important;
    border-color: rgba(248, 113, 113, 0.35) !important;
    color: #f87171 !important;

    &:hover {
      background: rgba(239, 68, 68, 0.22) !important;
    }
  }
}
</style>
