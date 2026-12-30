<template>
  <div class="tss-wallet-settings pa-4">
    <div class="d-flex align-center justify-space-between mb-4">
      <div class="caption text_3--text">{{ t('saral.factors.manage') }}</div>
      <span v-if="!tssState.initialized" id="tss-status-badge" class="saral-status-badge is-muted">
        <span class="saral-status-dot" />
        {{ t('saral.factors.notEnabled') }}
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
        <span class="caption text_3--text">{{ t('saral.factors.checking') }}</span>
      </div>

      <div v-else-if="!hasExistingTss" class="mb-2">
        <div class="caption text_2--text mb-3">{{ t('saral.factors.noWallet') }}</div>
        <v-btn id="create-tss-wallet-btn" depressed height="40" class="saral-btn-primary px-6" :disabled="busy" @click="createTssWallet">
          {{ t('saral.factors.createWallet') }}
        </v-btn>
      </div>

      <div v-else>
        <div class="caption font-weight-bold text_1--text mb-2">{{ t('saral.factors.recoverTitle') }}</div>
        <v-text-field
          id="recover-tss-factor-input"
          v-model="factorInput"
          dense
          outlined
          hide-details="auto"
          :rules="[factorKeyRule]"
          :placeholder="t('saral.common.factorKeyPlaceholder')"
          class="mb-3 caption saral-mono"
        />
        <v-btn
          id="recover-tss-factor-btn"
          depressed
          height="38"
          class="saral-btn-primary px-5"
          :disabled="busy || !isValidHex64(factorInput)"
          @click="recoverTssWallet"
        >
          {{ t('saral.factors.recoverWithKey') }}
        </v-btn>
      </div>
    </div>

    <div v-else>
      <div class="saral-tss-box pa-4 mb-4">
        <div class="d-flex align-center justify-space-between mb-1">
          <span class="caption text_3--text font-weight-medium">{{ t('saral.factors.walletAddress') }}</span>
          <v-btn
            v-if="selectedAddress.toLowerCase() !== tssState.tssAddress.toLowerCase()"
            id="use-tss-account-btn"
            x-small
            text
            color="torusBrand1"
            @click="selectTssAccount"
          >
            {{ t('saral.factors.selectActiveAccount') }}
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
            {{ t('saral.factors.tag') }}
            <strong class="ml-1">{{ tssState.tssTag }}</strong>
          </span>
          <span class="saral-meta-pill caption tabular-nums">
            {{ t('saral.factors.walletNonce') }}
            <strong id="tss-nonce-value" class="ml-1">{{ tssState.tssNonce }}</strong>
          </span>
        </div>
      </div>

      <div class="d-flex align-center justify-space-between mb-2">
        <div class="caption font-weight-bold text_1--text">{{ t('saral.factors.walletFactors', tssState.factors.length) }}</div>
        <v-chip v-if="tssState.factors.length < 2" x-small color="warning" text-color="white" class="font-weight-bold">
          {{ t('saral.factors.addBackup') }}
        </v-chip>
      </div>

      <div class="saral-factor-list mb-4">
        <div v-for="factor in tssState.factors" :key="factor.x" class="tss-factor-item d-flex align-center justify-space-between px-4 py-3">
          <div class="min-w-0 pr-2">
            <div class="caption font-weight-bold text_1--text d-flex align-center flex-wrap" style="gap: 8px">
              <span>{{ getFactorDisplayLabel(factor) }} (#{{ factor.tssIndex }})</span>
              <span v-if="factor.isActive" class="saral-factor-tag is-device">{{ t('saral.factors.device') }}</span>
              <span v-else class="saral-factor-tag">{{ t('saral.factors.backup') }}</span>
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
            :aria-label="t('saral.factors.deleteFactor', factor.tssIndex)"
            @click="confirmDelete(factor)"
          >
            <v-icon x-small>$vuetify.icons.trash</v-icon>
          </v-btn>
        </div>
      </div>

      <div class="d-flex flex-wrap align-center mb-4" style="gap: 10px">
        <v-btn id="add-tss-factor-btn" depressed height="36" class="saral-btn-primary px-4" :disabled="busy" @click="addFactor">
          {{ t('saral.factors.addBackupFactor') }}
        </v-btn>
        <v-btn id="refresh-tss-shares-btn" outlined height="36" class="saral-btn-outline px-4" :disabled="busy" @click="refreshShares">
          {{ t('saral.factors.refreshShares') }}
        </v-btn>
      </div>

      <div v-if="lastGeneratedFactorKey" class="saral-backup-key-box pa-4 mb-4">
        <div class="subtitle-2 font-weight-bold saral-backup-title mb-1">{{ t('saral.factors.newKeyTitle') }}</div>
        <div class="caption saral-backup-desc mb-3">
          {{ t('saral.factors.newKeyDesc') }}
        </div>
        <div id="tss-new-factor-key" class="saral-key-box caption saral-mono text_1--text mb-3">
          {{ lastGeneratedFactorKey }}
        </div>
        <div class="d-flex flex-wrap" style="gap: 8px">
          <v-btn depressed height="34" class="saral-btn-primary px-4" @click="copyNewFactorKey">{{ t('saral.factors.copyKey') }}</v-btn>
          <v-btn outlined height="34" class="saral-btn-outline px-4" @click="downloadBackupFile">{{ t('saral.factors.downloadBackup') }}</v-btn>
          <v-btn id="switch-tss-factor-btn" outlined height="34" class="saral-btn-amber px-4" :disabled="busy" @click="activateGeneratedFactor">
            {{ t('saral.factors.activateFactor') }}
          </v-btn>
        </div>
      </div>

      <v-divider class="my-4" />
      <div class="d-flex align-center py-1" style="cursor: pointer" @click="openSwitchFactor = !openSwitchFactor">
        <div class="caption font-weight-bold text_1--text">{{ t('saral.factors.advancedSwitch') }}</div>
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
              :placeholder="t('saral.common.factorKeyPlaceholder')"
              class="caption saral-mono"
            />
            <v-btn
              id="apply-tss-factor-btn"
              outlined
              color="torusBrand1"
              style="height: 40px"
              :disabled="busy || !isValidHex64(factorInput)"
              @click="switchFactor"
            >
              {{ t('saral.factors.switch') }}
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
          {{ t('saral.common.logOut') }}
        </v-btn>
      </div>
    </template>

    <v-dialog v-model="deleteDialog" max-width="420" content-class="saral-delete-dialog-wrap">
      <v-card flat class="saral-delete-dialog-card pa-6">
        <div class="title font-weight-bold text_1--text mb-2">{{ t('saral.factors.removeTitle') }}</div>
        <!-- prettier-ignore -->
        <div v-if="pendingDeleteFactor" class="body-2 text_2--text mb-6" style="line-height: 1.5">
          {{ removeDescParts[0] }}<strong class="text_1--text">{{ pendingDeleteLabel }}</strong>{{ removeDescParts[1] }}
        </div>
        <div class="d-flex justify-end align-center" style="gap: 10px">
          <v-btn text height="40" class="saral-dialog-cancel px-4" :disabled="busy" @click="deleteDialog = false">
            {{ t('saral.common.cancel') }}
          </v-btn>
          <v-btn depressed height="40" class="saral-dialog-danger px-5" :disabled="busy" @click="executeDeleteFactor">
            {{ t('saral.factors.removeFactor') }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <transition name="saral-overlay-fade">
      <div v-if="busy" id="tss-action-overlay" class="saral-action-overlay" :class="$vuetify.theme.dark ? 'theme--dark' : 'theme--light'">
        <div
          id="tss-action-loader"
          class="saral-action-loader-card"
          :class="$vuetify.theme.dark ? 'theme--dark' : 'theme--light'"
          role="alert"
          aria-busy="true"
        >
          <SaralVaultLoader compact :title="loaderConfig.title" :subtitles="loaderConfig.subtitles" :hint="loaderConfig.hint" />
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import copyToClipboard from 'copy-to-clipboard'
import log from 'loglevel'
import { mapActions, mapState } from 'vuex'

import SaralVaultLoader from '../../helpers/SaralVaultLoader'
import ShowToolTip from '../../helpers/ShowToolTip'

export default {
  name: 'TssWalletSettings',
  components: { SaralVaultLoader, ShowToolTip },
  data() {
    return {
      busy: false,
      activeAction: '',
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
    removeDescParts() {
      return this.tParts('saral.factors.removeDesc')
    },
    pendingDeleteLabel() {
      const factor = this.pendingDeleteFactor
      return factor ? `${this.getFactorDisplayLabel(factor)} (#${factor.tssIndex})` : ''
    },
    loaderConfig() {
      const tr = (key, fallback) => {
        const val = this.t(key)
        return val && val !== key ? val : fallback
      }
      const hint = tr('saral.factors.loaderHint', 'Syncing securely across 3 clusters. Please keep this tab open.')
      const configs = {
        create: {
          title: tr('saral.factors.loaderCreateTitle', 'Creating Wallet'),
          subtitles: [
            tr('saral.factors.loaderCreateStep1', 'Generating device factor key...'),
            tr('saral.factors.loaderCreateStep2', 'Initializing shares across 3 clusters...'),
            tr('saral.factors.loaderCreateStep3', 'Saving encrypted wallet metadata...'),
          ],
          hint,
        },
        recover: {
          title: tr('saral.factors.loaderRecoverTitle', 'Recovering Wallet'),
          subtitles: [
            tr('saral.factors.loaderRecoverStep1', 'Verifying backup factor key...'),
            tr('saral.factors.loaderRecoverStep2', 'Decrypting wallet shares...'),
            tr('saral.factors.loaderRecoverStep3', 'Restoring device session...'),
          ],
          hint,
        },
        add: {
          title: tr('saral.factors.loaderAddTitle', 'Adding Backup Factor'),
          subtitles: [
            tr('saral.factors.loaderAddStep1', 'Generating new backup key...'),
            tr('saral.factors.loaderAddStep2', 'Rotating shares across 3 clusters...'),
            tr('saral.factors.loaderAddStep3', 'Updating encrypted wallet metadata...'),
          ],
          hint,
        },
        refresh: {
          title: tr('saral.factors.loaderRefreshTitle', 'Refreshing Wallet Shares'),
          subtitles: [
            tr('saral.factors.loaderRefreshStep1', 'Verifying active device factor...'),
            tr('saral.factors.loaderRefreshStep2', 'Rotating shares across 3 clusters...'),
            tr('saral.factors.loaderRefreshStep3', 'Updating wallet nonce...'),
          ],
          hint,
        },
        delete: {
          title: tr('saral.factors.loaderDeleteTitle', 'Removing Backup Factor'),
          subtitles: [
            tr('saral.factors.loaderDeleteStep1', 'Revoking selected factor key...'),
            tr('saral.factors.loaderDeleteStep2', 'Rotating shares across 3 clusters...'),
            tr('saral.factors.loaderDeleteStep3', 'Updating encrypted wallet metadata...'),
          ],
          hint,
        },
        switch: {
          title: tr('saral.factors.loaderSwitchTitle', 'Switching Device Factor'),
          subtitles: [
            tr('saral.factors.loaderSwitchStep1', 'Verifying factor key share...'),
            tr('saral.factors.loaderSwitchStep2', 'Updating active device key...'),
            tr('saral.factors.loaderSwitchStep3', 'Saving local device state...'),
          ],
          hint: tr('saral.factors.loaderSwitchHint', 'Verifying your factor key locally and with security nodes.'),
        },
      }
      return configs[this.activeAction] || configs.refresh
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
      return this.isValidHex64(value) || this.t('saral.common.invalidFactorKey')
    },
    getFactorDisplayLabel(factor) {
      return factor && factor.isActive ? this.t('saral.factors.deviceFactor') : this.t('saral.factors.backupFactor')
    },
    clearAlerts() {
      this.errorMsg = ''
      this.successMsg = ''
    },
    copyNewFactorKey() {
      if (!this.lastGeneratedFactorKey) return
      copyToClipboard(this.lastGeneratedFactorKey)
      this.successMsg = this.t('saral.factors.keyCopied')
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
      this.successMsg = this.t('saral.factors.backupDownloaded')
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
        return this.t('saral.factors.errSessionExpired')
      }
      if (statusCode === 409 || /409|nonce|conflict|stale|outdated/.test(lower)) {
        return this.t('saral.factors.errStale')
      }
      if (/last remaining/.test(lower)) {
        return this.t('saral.factors.errLastFactor')
      }
      if (/currently active|active device factor/.test(lower)) {
        return this.t('saral.factors.errActiveFactor')
      }
      if (/not found|invalid factor|gettssshare/.test(lower)) {
        return this.t('saral.factors.errInvalidFactor')
      }
      if (
        statusCode === 502 ||
        statusCode === 503 ||
        statusCode === 504 ||
        /failed to fetch|networkerror|econnrefused|healthy|timeout|timed out|502|503|504/.test(lower)
      ) {
        return this.t('saral.factors.errUnreachable')
      }
      return rawMessage || fallback
    },
    async waitForLoaderPaint() {
      await this.$nextTick()
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        await new Promise((resolve) => window.requestAnimationFrame(() => resolve()))
      }
    },
    async createTssWallet() {
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'create'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        const status = await this.enableTssWallet({ makeDefault: true })
        this.hasExistingTss = false
        this.successMsg = this.t('saral.factors.created', status.tssAddress)
      } catch (error) {
        log.error('createTssWallet error:', error)
        if (error && (error.code === 'TSS_RECOVERY_REQUIRED' || /already exists/i.test(error.message || ''))) {
          this.hasExistingTss = true
        }
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.createFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
      }
    },
    async recoverTssWallet() {
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'recover'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        const status = await this.enableTssWallet({ factorKeyHex: this.factorInput.trim(), makeDefault: true })
        this.factorInput = ''
        this.hasExistingTss = false
        this.successMsg = this.t('saral.factors.recovered', status.tssAddress)
      } catch (error) {
        log.error('recoverTssWallet error:', error)
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.recoverFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
      }
    },
    async addFactor() {
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'add'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        const result = await this.addTssFactor({ label: `Backup Factor ${this.tssState.factors.length + 1}` })
        this.lastGeneratedFactorKey = result.newFactorKeyHex
        this.successMsg = this.t('saral.factors.added', result.tssIndex, result.status.tssNonce)
      } catch (error) {
        log.error('addFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.addFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
      }
    },
    async refreshShares() {
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'refresh'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        const status = await this.refreshTssShares()
        this.successMsg = this.t('saral.factors.refreshed', status.tssNonce)
      } catch (error) {
        log.error('refreshShares error:', error)
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.refreshFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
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
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'delete'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        const status = await this.deleteTssFactor({ factorPubX })
        this.successMsg = this.t('saral.factors.deleted', status.factors.length, status.tssNonce)
      } catch (error) {
        log.error('deleteFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.deleteFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
      }
    },
    async activateGeneratedFactor() {
      if (!this.lastGeneratedFactorKey) return
      this.factorInput = this.lastGeneratedFactorKey
      await this.switchFactor()
    },
    async switchFactor() {
      if (this.busy) return
      this.clearAlerts()
      this.activeAction = 'switch'
      this.busy = true
      await this.waitForLoaderPaint()
      try {
        await this.switchTssFactor({ factorKeyHex: this.factorInput.trim() })
        this.factorInput = ''
        this.successMsg = this.t('saral.factors.switched')
      } catch (error) {
        log.error('switchFactor error:', error)
        this.errorMsg = await this.formatWalletError(error, this.t('saral.factors.switchFailed'))
      } finally {
        this.busy = false
        this.activeAction = ''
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
    border: 1px solid rgba(11, 92, 214, 0.12);
    background: #eef4fd;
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
    border: 1px solid rgba(11, 92, 214, 0.1);
    background: #eef4fd;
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
      color: #00489c;
      border-color: #9ac3ff;
      background: #c7d8ff;
    }
  }

  .saral-btn-primary {
    border-radius: 8px !important;
    background: #0b5cd6 !important;
    color: #ffffff !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    text-transform: none !important;
    letter-spacing: 0.01em !important;

    &:hover {
      background: #00489c !important;
    }
  }

  .saral-btn-outline {
    border-radius: 8px !important;
    border-color: rgba(11, 92, 214, 0.25) !important;
    background: #ffffff !important;
    color: #0b5cd6 !important;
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

.saral-action-overlay {
  position: fixed;
  inset: 0;
  z-index: 250;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(238, 244, 253, 0.86);
  contain: layout style paint;

  &.theme--dark {
    background: rgba(4, 10, 24, 0.82);
  }
}

.saral-overlay-fade-enter-active,
.saral-overlay-fade-leave-active {
  transition: opacity 0.2s ease;
  will-change: opacity;
}

.saral-overlay-fade-enter,
.saral-overlay-fade-leave-to {
  opacity: 0;
}

.saral-action-loader-card {
  width: min(360px, calc(100vw - 32px));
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
      background: rgba(91, 157, 255, 0.16);
      border-color: rgba(91, 157, 255, 0.35);
      color: #5b9dff;
    }
  }

  .saral-btn-primary {
    background: #1f6ff0 !important;
    color: #ffffff !important;

    &:hover {
      background: #0b5cd6 !important;
    }
  }

  .saral-btn-outline {
    background: transparent !important;
    border-color: rgba(91, 157, 255, 0.35) !important;
    color: #5b9dff !important;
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
