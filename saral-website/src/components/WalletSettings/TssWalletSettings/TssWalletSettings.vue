<template>
  <div class="tss-wallet-settings" :class="$vuetify.breakpoint.xsOnly ? 'pt-5' : 'py-5 px-4'">
    <div class="d-flex align-center justify-space-between mb-3">
      <div class="body-2 font-weight-bold text_1--text">Threshold Signature Scheme (DKLS 2/3)</div>
      <v-chip id="tss-status-badge" x-small :color="tssState.initialized ? 'success' : 'grey'" text-color="white">
        {{ tssState.initialized ? 'Active' : 'Not Enabled' }}
      </v-chip>
    </div>

    <v-alert v-if="errorMsg" id="tss-alert-error" type="error" dense text class="caption mb-3">
      {{ errorMsg }}
    </v-alert>
    <v-alert v-if="successMsg" id="tss-alert-success" type="success" dense text class="caption mb-3">
      {{ successMsg }}
    </v-alert>

    <div v-if="!tssState.initialized">
      <div class="d-flex flex-wrap align-center mb-4">
        <v-btn id="create-tss-wallet-btn" color="torusBrand1" class="white--text caption mr-2 mb-2" :loading="busy" @click="createTssWallet">
          Create TSS Wallet
        </v-btn>
      </div>

      <v-divider class="my-3" />
      <div class="caption font-weight-bold text_1--text mb-2">Recover Existing TSS Wallet with Backup Factor Key</div>
      <v-text-field
        id="recover-tss-factor-input"
        v-model="factorInput"
        dense
        outlined
        hide-details
        placeholder="64-hex factor private key"
        class="mb-2 caption"
      />
      <v-btn id="recover-tss-factor-btn" small outlined color="torusBrand1" :loading="busy" :disabled="!factorInput" @click="recoverTssWallet">
        Recover with Factor Key
      </v-btn>

      <v-divider class="my-3" />
      <div class="caption font-weight-bold text_1--text mb-2">Import Existing ECDSA Private Key into TSS</div>
      <v-text-field
        id="import-tss-key-input"
        v-model="importKeyInput"
        dense
        outlined
        hide-details
        placeholder="64-hex private key to split into TSS"
        class="mb-2 caption"
      />
      <v-btn id="import-tss-key-btn" small outlined color="torusBrand1" :loading="busy" :disabled="!importKeyInput" @click="importPrivateKeyIntoTss">
        Import Key as TSS Wallet
      </v-btn>
    </div>

    <div v-else>
      <v-card outlined class="pa-3 mb-3">
        <div class="d-flex align-center justify-space-between mb-1">
          <span class="caption text_2--text">TSS Wallet Address</span>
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
          <span v-else class="caption success--text font-weight-bold">Selected for Signing</span>
        </div>
        <div id="tss-wallet-address" class="caption font-weight-bold text_1--text" style="word-break: break-all">
          {{ tssState.tssAddress }}
        </div>
        <div class="caption text_2--text mt-1">
          Tag:
          <strong>{{ tssState.tssTag }}</strong>
          &bull; RSS Nonce:
          <strong id="tss-nonce-value">{{ tssState.tssNonce }}</strong>
        </div>
      </v-card>

      <div class="caption font-weight-bold text_1--text mb-2">TSS Factors ({{ tssState.factors.length }})</div>
      <v-list dense outlined class="pa-0 mb-3">
        <v-list-item v-for="factor in tssState.factors" :key="factor.x" class="tss-factor-item px-2">
          <v-list-item-content>
            <v-list-item-title class="caption text_1--text">
              {{ factor.label }} (#{{ factor.tssIndex }})
              <v-chip v-if="factor.isActive" x-small color="primary" text-color="white" class="ml-1">Device</v-chip>
            </v-list-item-title>
            <v-list-item-subtitle class="caption text_2--text">{{ factor.x.slice(0, 16) }}...{{ factor.x.slice(-8) }}</v-list-item-subtitle>
          </v-list-item-content>
          <v-list-item-action>
            <v-btn
              v-if="tssState.factors.length > 1 && !factor.isActive"
              class="tss-delete-factor-btn"
              icon
              x-small
              color="error"
              :disabled="busy"
              :aria-label="`Delete factor ${factor.tssIndex}`"
              @click="deleteFactor(factor.x)"
            >
              <v-icon x-small>$vuetify.icons.trash</v-icon>
            </v-btn>
          </v-list-item-action>
        </v-list-item>
      </v-list>

      <div class="d-flex flex-wrap align-center mb-3">
        <v-btn id="add-tss-factor-btn" small color="torusBrand1" class="white--text caption mr-2 mb-2" :loading="busy" @click="addFactor">
          Add Backup Factor
        </v-btn>
        <v-btn id="refresh-tss-shares-btn" small outlined color="torusBrand1" class="caption mb-2" :loading="busy" @click="refreshShares">
          Refresh Shares
        </v-btn>
      </div>

      <v-card v-if="lastGeneratedFactorKey" outlined class="pa-3 mb-3">
        <div class="caption font-weight-bold text_1--text">New Backup Factor Key (Save Securely)</div>
        <div id="tss-new-factor-key" class="caption text_2--text my-1" style="word-break: break-all">
          {{ lastGeneratedFactorKey }}
        </div>
        <v-btn id="switch-tss-factor-btn" x-small outlined color="torusBrand1" :loading="busy" @click="activateGeneratedFactor">
          Activate This Factor on Device
        </v-btn>
      </v-card>

      <v-divider class="my-2" />
      <div class="caption font-weight-bold text_1--text mb-1">Switch Device Factor Key</div>
      <div class="d-flex align-center">
        <v-text-field
          id="switch-tss-factor-input"
          v-model="factorInput"
          dense
          outlined
          hide-details
          placeholder="64-hex factor private key"
          class="caption mr-2"
        />
        <v-btn id="apply-tss-factor-btn" small outlined color="torusBrand1" :loading="busy" :disabled="!factorInput" @click="switchFactor">
          Switch
        </v-btn>
      </div>
    </div>
  </div>
</template>

<script>
import log from 'loglevel'
import { mapActions, mapState } from 'vuex'

export default {
  name: 'TssWalletSettings',
  data() {
    return {
      busy: false,
      errorMsg: '',
      successMsg: '',
      factorInput: '',
      importKeyInput: '',
      lastGeneratedFactorKey: '',
    }
  },
  computed: {
    ...mapState(['tssState', 'selectedAddress']),
  },
  methods: {
    ...mapActions(['enableTssWallet', 'addTssFactor', 'refreshTssShares', 'deleteTssFactor', 'switchTssFactor', 'updateSelectedAddress']),
    clearAlerts() {
      this.errorMsg = ''
      this.successMsg = ''
    },
    async createTssWallet() {
      this.clearAlerts()
      this.busy = true
      try {
        const status = await this.enableTssWallet({ makeDefault: true })
        this.successMsg = `TSS wallet created: ${status.tssAddress}`
      } catch (error) {
        log.error('createTssWallet error:', error)
        this.errorMsg = error.message || 'Failed to create TSS wallet'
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
        this.successMsg = `Recovered TSS wallet: ${status.tssAddress}`
      } catch (error) {
        log.error('recoverTssWallet error:', error)
        this.errorMsg = error.message || 'Failed to recover TSS wallet'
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
        this.successMsg = `Imported key as TSS wallet: ${status.tssAddress}`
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
        this.errorMsg = error.message || 'Failed to add TSS factor'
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
  .v-card {
    border-radius: 6px;
  }
}
</style>
