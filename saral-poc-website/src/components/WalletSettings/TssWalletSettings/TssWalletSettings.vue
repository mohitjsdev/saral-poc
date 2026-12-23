<template>
  <div class="tss-wallet-settings pa-4">
    <div class="d-flex align-center justify-space-between mb-4">
      <div>
        <div class="body-2 font-weight-semibold text_1--text">Threshold Signature Scheme</div>
        <div class="caption text_3--text">Manage device &amp; backup factor keys</div>
      </div>
      <span id="tss-status-badge" class="saral-status-badge" :class="tssState.initialized ? 'is-active' : 'is-muted'">
        <span class="saral-status-dot" />
        {{ tssState.initialized ? 'Active' : 'Not Enabled' }}
      </span>
    </div>

    <v-alert v-if="errorMsg" id="tss-alert-error" type="error" dense text class="caption mb-3" dismissible @input="errorMsg = ''">
      {{ errorMsg }}
    </v-alert>
    <v-alert v-if="successMsg" id="tss-alert-success" type="success" dense text class="caption mb-3" dismissible @input="successMsg = ''">
      {{ successMsg }}
    </v-alert>

    <div v-if="!tssState.initialized">
      <div class="mb-4">
        <v-btn id="create-tss-wallet-btn" color="torusBrand1" class="white--text px-5" :loading="busy" @click="createTssWallet">
          Create Saral Wallet
        </v-btn>
      </div>

      <v-divider class="my-4" />
      <div class="caption font-weight-bold text_1--text mb-2">Recover Existing Saral Wallet with Backup Factor Key</div>
      <v-text-field
        id="recover-tss-factor-input"
        v-model="factorInput"
        dense
        outlined
        hide-details="auto"
        :rules="[factorKeyRule]"
        placeholder="64-hex factor private key"
        class="mb-2 caption saral-mono"
      />
      <v-btn
        id="recover-tss-factor-btn"
        small
        outlined
        color="torusBrand1"
        :loading="busy"
        :disabled="!isValidHex64(factorInput)"
        @click="recoverTssWallet"
      >
        Recover with Factor Key
      </v-btn>

      <v-divider class="my-4" />
      <div class="caption font-weight-bold text_1--text mb-2">Import Existing ECDSA Private Key into TSS</div>
      <v-text-field
        id="import-tss-key-input"
        v-model="importKeyInput"
        dense
        outlined
        hide-details="auto"
        :rules="[factorKeyRule]"
        placeholder="64-hex private key to split into TSS"
        class="mb-2 caption saral-mono"
      />
      <v-btn
        id="import-tss-key-btn"
        small
        outlined
        color="torusBrand1"
        :loading="busy"
        :disabled="!isValidHex64(importKeyInput)"
        @click="importPrivateKeyIntoTss"
      >
        Import Key as Saral Wallet
      </v-btn>
    </div>

    <div v-else>
      <div class="saral-tss-box pa-4 mb-4">
        <div class="d-flex align-center justify-space-between mb-1">
          <span class="caption text_3--text font-weight-medium">Saral Wallet Address</span>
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
          <v-chip v-else x-small outlined color="success" class="font-weight-bold">Selected for Signing</v-chip>
        </div>
        <div class="d-flex align-center">
          <div id="tss-wallet-address" class="caption font-weight-bold text_1--text saral-mono" style="word-break: break-all">
            {{ tssState.tssAddress }}
          </div>
          <ShowToolTip :is-btn="true" :address="tssState.tssAddress" class="ml-2">
            <v-icon x-small class="text_2--text">$vuetify.icons.copy</v-icon>
          </ShowToolTip>
        </div>
        <div class="d-flex flex-wrap align-center mt-2" style="gap: 8px">
          <v-chip x-small label class="caption">
            Tag:
            <strong class="ml-1">{{ tssState.tssTag }}</strong>
          </v-chip>
          <v-chip x-small label class="caption tabular-nums">
            RSS Nonce:
            <strong id="tss-nonce-value" class="ml-1">{{ tssState.tssNonce }}</strong>
          </v-chip>
        </div>
      </div>

      <div class="d-flex align-center justify-space-between mb-2">
        <div class="caption font-weight-bold text_1--text">TSS Factors ({{ tssState.factors.length }})</div>
        <v-chip v-if="tssState.factors.length < 2" x-small color="warning" text-color="white" class="font-weight-bold">Add Backup</v-chip>
      </div>

      <v-list dense outlined class="saral-factor-list pa-0 mb-4">
        <v-list-item v-for="factor in tssState.factors" :key="factor.x" class="tss-factor-item px-3 py-1">
          <v-list-item-content>
            <v-list-item-title class="caption font-weight-semibold text_1--text d-flex align-center">
              <span>{{ factor.label }} (#{{ factor.tssIndex }})</span>
              <span v-if="factor.isActive" class="saral-factor-tag is-device ml-2">Device</span>
              <span v-else class="saral-factor-tag ml-2">Backup</span>
            </v-list-item-title>
            <v-list-item-subtitle class="caption text_3--text saral-mono mt-1">
              {{ factor.x.slice(0, 16) }}...{{ factor.x.slice(-8) }}
            </v-list-item-subtitle>
          </v-list-item-content>
          <v-list-item-action>
            <v-btn
              v-if="tssState.factors.length > 1 && !factor.isActive"
              class="tss-delete-factor-btn"
              icon
              small
              color="error"
              :disabled="busy"
              :aria-label="`Delete factor ${factor.tssIndex}`"
              @click="confirmDelete(factor)"
            >
              <v-icon x-small>$vuetify.icons.trash</v-icon>
            </v-btn>
          </v-list-item-action>
        </v-list-item>
      </v-list>

      <div class="d-flex flex-wrap align-center mb-4" style="gap: 8px">
        <v-btn id="add-tss-factor-btn" small color="torusBrand1" class="white--text px-4" :loading="busy" @click="addFactor">Add Backup Factor</v-btn>
        <v-btn id="refresh-tss-shares-btn" small outlined color="torusBrand1" class="px-4" :loading="busy" @click="refreshShares">
          Refresh Shares
        </v-btn>
      </div>

      <v-alert v-if="lastGeneratedFactorKey" outlined type="warning" class="pa-4 mb-4">
        <div class="caption font-weight-bold text_1--text mb-1">New Backup Factor Key (Save Securely)</div>
        <div class="caption-2 text_2--text mb-2">Store this key offline. You need it to recover your wallet on a new device or cleared browser.</div>
        <div id="tss-new-factor-key" class="saral-key-box caption saral-mono text_1--text mb-3">
          {{ lastGeneratedFactorKey }}
        </div>
        <div class="d-flex flex-wrap" style="gap: 8px">
          <v-btn x-small color="torusBrand1" class="white--text" @click="copyNewFactorKey">Copy Key</v-btn>
          <v-btn x-small outlined color="torusBrand1" @click="downloadBackupFile">Download Backup</v-btn>
          <v-btn id="switch-tss-factor-btn" x-small outlined color="warning" :loading="busy" @click="activateGeneratedFactor">
            Activate This Factor on Device
          </v-btn>
        </div>
      </v-alert>

      <v-divider class="my-4" />
      <div class="caption font-weight-bold text_1--text mb-2">Switch Device Factor Key</div>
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

    <v-dialog v-model="deleteDialog" max-width="400">
      <v-card class="pa-5">
        <div class="title font-weight-bold text_1--text mb-2">Remove Backup Factor?</div>
        <div v-if="pendingDeleteFactor" class="body-2 text_2--text mb-4">
          This will permanently revoke
          <strong>{{ pendingDeleteFactor.label }} (#{{ pendingDeleteFactor.tssIndex }})</strong>
          and rotate TSS shares across all 3 clusters.
        </div>
        <div class="d-flex justify-end" style="gap: 8px">
          <v-btn text :disabled="busy" @click="deleteDialog = false">Cancel</v-btn>
          <v-btn color="error" class="white--text" :loading="busy" @click="executeDeleteFactor">Remove Factor</v-btn>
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
      errorMsg: '',
      successMsg: '',
      factorInput: '',
      importKeyInput: '',
      lastGeneratedFactorKey: '',
      deleteDialog: false,
      pendingDeleteFactor: null,
    }
  },
  computed: {
    ...mapState(['tssState', 'selectedAddress']),
  },
  methods: {
    ...mapActions(['enableTssWallet', 'addTssFactor', 'refreshTssShares', 'deleteTssFactor', 'switchTssFactor', 'updateSelectedAddress']),
    isValidHex64(value) {
      const cleaned = (value || '').trim().replace(/^0x/i, '')
      return /^[\dA-Fa-f]{64}$/.test(cleaned)
    },
    factorKeyRule(value) {
      if (!value) return true
      return this.isValidHex64(value) || 'Enter a valid 64-character hex key'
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
        wallet: 'Saral TSS Threshold Wallet',
        tssAddress: this.tssState.tssAddress,
        tssTag: this.tssState.tssTag,
        tssNonce: this.tssState.tssNonce,
        backupFactorKey: this.lastGeneratedFactorKey,
        createdAt: new Date().toISOString(),
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `saral-tss-backup-${(this.tssState.tssAddress || 'wallet').slice(0, 10)}.json`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      this.successMsg = 'Backup JSON downloaded securely'
    },
    async createTssWallet() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.enableTssWallet({ makeDefault: true })
        this.successMsg = `Saral wallet created: ${status.tssAddress}`
      } catch (error) {
        log.error('createTssWallet error:', error)
        this.errorMsg = error.message || 'Failed to create Saral wallet'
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
        this.successMsg = `Recovered Saral wallet: ${status.tssAddress}`
      } catch (error) {
        log.error('recoverTssWallet error:', error)
        this.errorMsg = error.message || 'Failed to recover Saral wallet'
      } finally {
        this.busy = false
      }
    },
    async importPrivateKeyIntoTss() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.enableTssWallet({ importKeyHex: this.importKeyInput.trim(), makeDefault: true })
        this.importKeyInput = ''
        this.successMsg = `Imported key as Saral wallet: ${status.tssAddress}`
      } catch (error) {
        log.error('importPrivateKeyIntoTss error:', error)
        this.errorMsg = error.message || 'Failed to import key into TSS'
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
        this.successMsg = `Added TSS factor #${result.tssIndex} (RSS nonce ${result.status.tssNonce})`
      } catch (error) {
        log.error('addFactor error:', error)
        if (error && typeof error.text === 'function') {
          const body = await error
            .clone()
            .text()
            .catch(() => '')
          this.errorMsg = body || `HTTP ${error.status || 500} ${error.statusText || 'Failed to add TSS factor'}`
        } else {
          this.errorMsg = (error && error.message) || 'Failed to add TSS factor'
        }
      } finally {
        this.busy = false
      }
    },
    async refreshShares() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.refreshTssShares()
        this.successMsg = `Refreshed all TSS shares (RSS nonce ${status.tssNonce})`
      } catch (error) {
        log.error('refreshShares error:', error)
        this.errorMsg = error.message || 'Failed to refresh TSS shares'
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
        this.successMsg = `Deleted TSS factor; remaining=${status.factors.length} (RSS nonce ${status.tssNonce})`
      } catch (error) {
        log.error('deleteFactor error:', error)
        this.errorMsg = error.message || 'Failed to delete TSS factor'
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
        this.successMsg = 'Switched active device TSS factor key'
      } catch (error) {
        log.error('switchFactor error:', error)
        this.errorMsg = error.message || 'Invalid factor key'
      } finally {
        this.busy = false
      }
    },
    selectTssAccount() {
      if (this.tssState.tssAddress) {
        this.updateSelectedAddress({ selectedAddress: this.tssState.tssAddress })
      }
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

    &.is-active {
      color: var(--v-success-darken1);
      background: var(--v-success-lighten5);
      border-color: var(--v-torusBrand3-base);

      .saral-status-dot {
        background: var(--v-success-base);
      }
    }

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

  .saral-tss-box {
    border-radius: 8px;
    border: 1px solid var(--v-torusGray2-base);
    background: var(--v-torusGray4-base);
  }

  .saral-factor-list {
    border-radius: 8px;
    border-color: var(--v-torusGray2-base) !important;
    overflow: hidden;

    ::v-deep .tss-factor-item + .tss-factor-item {
      border-top: 1px solid var(--v-torusGray2-base);
    }
  }

  .saral-factor-tag {
    display: inline-block;
    font-size: 10px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid var(--v-torusGray1-base);
    color: var(--v-text_2-base);
    background: var(--v-torusGray4-base);

    &.is-device {
      color: var(--v-torusBrand1-base);
      border-color: var(--v-torusBrand3-base);
      background: var(--v-torusBrand4-base);
    }
  }

  .saral-key-box {
    word-break: break-all;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--v-warning-base);
    background: var(--v-warning-lighten5);
  }
}
</style>
