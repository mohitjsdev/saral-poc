<template>
  <v-container class="saral-home pt-4" :class="$vuetify.breakpoint.xsOnly ? 'px-2' : ''">
    <div class="mb-6">
      <div class="d-flex align-center justify-space-between" style="gap: 8px">
        <div
          class="font-weight-bold text_1--text page-title"
          :class="$vuetify.breakpoint.width > 420 ? 'display-1' : $vuetify.breakpoint.width > 360 ? 'title' : 'subtitle-1'"
        >
          {{ tssState.initialized ? t('walletHome.walletHome') : t('walletHome.welcomeTitle') }}
        </div>
        <div v-if="tssState.initialized" class="ml-auto flex-shrink-0">
          <QuickAddress />
        </div>
      </div>
      <div class="caption text_3--text mt-1">
        {{
          tssState.initialized
            ? `${t('walletHome.overviewSubtitle')}${networkType && networkType.networkName ? ` on ${networkType.networkName}` : ''}`
            : t('walletHome.onboardingSubtitle')
        }}
      </div>
    </div>

    <!-- Pre-wallet onboarding / recovery card -->
    <v-card v-if="!tssState.initialized" id="home-create-tss-card" flat class="saral-onboarding-card">
      <div class="pa-6 pa-sm-7 pb-5">
        <div class="d-flex align-center mb-5">
          <div class="saral-icon-box mr-4" :class="{ 'is-warning': hasExistingTss }">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <div>
            <h2 class="title font-weight-bold text_1--text mb-1" style="line-height: 1.25">
              {{ hasExistingTss ? t('walletHome.recoverTssTitle') : t('walletHome.createTssTitle') }}
            </h2>
            <span v-if="userInfo.verifierId" class="saral-account-tag saral-mono">
              {{ userInfo.verifierId }}
            </span>
          </div>
        </div>

        <p class="body-2 text_2--text mb-0" style="line-height: 1.55">
          {{ hasExistingTss ? t('walletHome.recoverTssDesc') : t('walletHome.createTssDesc') }}
        </p>
      </div>

      <v-divider class="mx-6 mx-sm-7" />
      <div class="pa-6 pa-sm-7 pt-5">
        <v-alert v-if="tssCreateError" id="home-create-tss-error" type="error" dense text class="caption mb-4">
          {{ tssCreateError }}
        </v-alert>

        <div v-if="hasExistingTss">
          <div class="saral-recover-tabs d-inline-flex mb-5">
            <button type="button" class="saral-recover-tab" :class="{ 'is-active': recoverMode === 'key' }" @click="setRecoverMode('key')">
              {{ t('saral.home.enterFactorKey') }}
            </button>
            <button type="button" class="saral-recover-tab" :class="{ 'is-active': recoverMode === 'file' }" @click="setRecoverMode('file')">
              {{ t('saral.home.uploadBackupJson') }}
            </button>
          </div>

          <div v-if="recoverMode === 'key'">
            <div class="caption font-weight-medium text_2--text mb-2">{{ t('walletHome.backupFactorLabel') }}</div>
            <v-text-field
              id="home-recover-factor-input"
              v-model="factorInput"
              :type="showFactorKey ? 'text' : 'password'"
              dense
              outlined
              :placeholder="t('walletHome.backupFactorPlaceholder')"
              :rules="[factorKeyRule]"
              class="mb-4 caption saral-mono"
            >
              <template #append>
                <v-icon small class="text_3--text" style="cursor: pointer" @click="showFactorKey = !showFactorKey">
                  {{ showFactorKey ? '$vuetify.icons.visibility_off' : '$vuetify.icons.visibility_on' }}
                </v-icon>
              </template>
            </v-text-field>
          </div>

          <div v-else class="mb-5">
            <input ref="backupFileInput" type="file" accept=".json,application/json" class="d-none" @change="onBackupFileSelected" />
            <div
              class="saral-upload-box pa-6 text-center"
              :class="{ 'is-loaded': Boolean(uploadedBackupName), 'is-dragging': isDraggingBackup }"
              @click="$refs.backupFileInput && $refs.backupFileInput.click()"
              @dragover.prevent="isDraggingBackup = true"
              @dragleave.prevent="isDraggingBackup = false"
              @drop.prevent="onBackupFileDrop"
            >
              <svg
                class="saral-upload-icon mb-2"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <div class="body-2 font-weight-medium text_1--text mb-1">
                {{ uploadedBackupName ? uploadedBackupName : t('saral.home.uploadPrompt') }}
              </div>
              <div v-if="uploadedWalletAddress" class="caption text_2--text saral-mono">
                {{ t('saral.home.uploadedWallet', uploadedWalletAddress) }}
              </div>
              <div v-else class="caption text_3--text">{{ t('saral.home.uploadHint') }}</div>
            </div>
          </div>

          <v-btn
            id="home-recover-factor-btn"
            depressed
            height="42"
            class="saral-recover-cta px-6"
            :loading="recoveringTss"
            :disabled="!isValidFactorInput"
            @click="onRecoverTssWallet"
          >
            {{ t('walletHome.recoverWithFactor') }}
          </v-btn>
        </div>
        <v-btn
          v-else
          id="home-create-tss-wallet-btn"
          depressed
          height="44"
          class="saral-create-cta px-7"
          :loading="creatingTss"
          @click="onCreateTssWallet"
        >
          {{ t('walletHome.createTssButton') }}
        </v-btn>
      </div>
    </v-card>

    <!-- Active wallet dashboard -->
    <template v-else>
      <div v-if="tssState.factors.length < 2" class="saral-backup-banner d-flex align-center justify-space-between flex-wrap flex-sm-nowrap mb-5">
        <div class="d-flex align-center saral-backup-content">
          <svg
            class="saral-backup-icon mr-3 flex-shrink-0"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span class="body-2 saral-backup-text">
            <strong>{{ t('walletHome.backupRecommended') }}</strong>
            {{ t('walletHome.backupRecommendedDesc') }}
          </span>
        </div>
        <v-btn depressed class="saral-backup-cta px-5" height="38" @click="goToSettings">
          {{ t('walletHome.addBackupFactor') }}
        </v-btn>
      </div>

      <v-row>
        <v-col cols="12" md="7" lg="6">
          <v-card class="saral-hero-card">
            <div class="d-flex align-center px-6 pt-5 pb-4">
              <span class="saral-section-label">
                {{ t('walletHome.totalValue') }}
              </span>
              <div class="ml-auto">
                <NetworkSwitcher />
              </div>
            </div>

            <div class="px-6 py-4">
              <ComponentLoader v-if="!weiBalanceLoaded || !tokenDataLoaded" />
              <div v-else class="d-flex align-baseline flex-wrap">
                <span class="saral-balance-amount text_1--text tabular-nums mr-2">
                  {{ nativeBalance }}
                </span>
                <span id="selected-currency" class="title font-weight-semibold text_3--text">
                  {{ nativeSymbol }}
                </span>
              </div>
            </div>

            <v-divider />
            <div class="d-flex flex-wrap align-center px-4 px-sm-6 py-4 saral-hero-actions" style="gap: 10px">
              <v-btn depressed class="saral-send-cta px-4 px-sm-5 gtm-transfer-cta" height="40" @click="initiateTransfer">
                <svg
                  class="mr-2"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.1"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
                {{ t('saral.common.sendSymbol', nativeSymbol) }}
              </v-btn>
              <div
                class="saral-receive-btn d-flex align-center px-3"
                style="cursor: pointer"
                @click="$refs.receiveQr && ($refs.receiveQr.qrDialoag = true)"
              >
                <ExportQrCode ref="receiveQr" :custom-address="tssState.tssAddress || selectedAddress">
                  <v-icon x-small class="text_2--text">$vuetify.icons.qr</v-icon>
                </ExportQrCode>
                <span class="caption font-weight-bold text_1--text ml-1">{{ t('walletHome.receive') }}</span>
              </div>
              <v-btn
                :icon="$vuetify.breakpoint.xsOnly"
                :text="!$vuetify.breakpoint.xsOnly"
                class="text_2--text px-sm-3"
                height="40"
                :loading="refreshing"
                :aria-label="t('walletHome.refresh')"
                @click="refreshBalances"
              >
                <v-icon :left="!$vuetify.breakpoint.xsOnly" :small="$vuetify.breakpoint.xsOnly" :x-small="!$vuetify.breakpoint.xsOnly">
                  $vuetify.icons.refresh
                </v-icon>
                <span v-if="!$vuetify.breakpoint.xsOnly">{{ t('walletHome.refresh') }}</span>
              </v-btn>
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- Tokens Section -->
      <v-row class="mt-4">
        <v-col cols="12" md="7" lg="6">
          <v-card id="home-tokens-card" class="saral-tokens-card">
            <div class="d-flex align-center justify-space-between px-5 px-sm-6 pt-5 pb-3" style="gap: 10px">
              <div class="d-flex align-center flex-wrap" style="gap: 8px">
                <span class="saral-section-label">{{ t('saral.tokens.title') }}</span>
                <span class="caption text_3--text tabular-nums">({{ displayTokenRows.length }})</span>
              </div>
              <v-btn id="add-token-btn" depressed small class="saral-add-token-btn px-3" @click="addTokenModalOpen = true">
                <svg
                  class="mr-1"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                {{ t('homeToken.addToken') }}
              </v-btn>
            </div>

            <v-divider />

            <div class="saral-token-list">
              <div v-for="token in displayTokenRows" :key="token.id" class="saral-token-row d-flex align-center px-4 px-sm-6 py-3">
                <img
                  :src="resolveAssetLogo(token.logo)"
                  width="32"
                  height="32"
                  class="mr-3 flex-shrink-0"
                  style="object-fit: contain; border-radius: 50%"
                  onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                  :alt="token.symbol"
                />
                <div class="flex-grow-1" style="min-width: 0">
                  <div class="d-flex align-center flex-wrap" style="gap: 6px">
                    <span class="body-2 font-weight-bold text_1--text text-truncate">{{ token.symbol }}</span>
                    <span v-if="token.isCustom" class="saral-custom-badge">{{ t('saral.tokens.customBadge') }}</span>
                  </div>
                  <div class="caption text_3--text text-truncate">{{ token.name }}</div>
                </div>
                <div class="text-right ml-3 flex-shrink-0">
                  <div class="body-2 font-weight-bold text_1--text tabular-nums">{{ token.computedBalanceRounded }}</div>
                  <div class="caption text_3--text">{{ token.symbol }}</div>
                </div>
                <v-menu left bottom offset-y>
                  <template #activator="{ on, attrs }">
                    <v-btn icon small class="ml-2 text_3--text" :aria-label="token.symbol" v-bind="attrs" v-on="on">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="5" r="2" />
                        <circle cx="12" cy="12" r="2" />
                        <circle cx="12" cy="19" r="2" />
                      </svg>
                    </v-btn>
                  </template>
                  <v-list dense>
                    <v-list-item @click="sendToken(token)">
                      <v-list-item-title class="caption">{{ t('saral.tokens.send') }} {{ token.symbol }}</v-list-item-title>
                    </v-list-item>
                    <v-list-item v-if="token.erc20" @click="copyTokenAddress(token.tokenAddress)">
                      <v-list-item-title class="caption">{{ t('saral.tokens.copyContract') }}</v-list-item-title>
                    </v-list-item>
                    <v-list-item v-if="token.erc20 && tokenExplorerUrl(token)" @click="openTokenExplorer(token)">
                      <v-list-item-title class="caption">{{ t('saral.tokens.viewExplorer') }}</v-list-item-title>
                    </v-list-item>
                    <v-list-item v-if="token.isCustom" @click="promptRemoveToken(token)">
                      <v-list-item-title class="caption error--text">{{ t('homeToken.hideToken') }}</v-list-item-title>
                    </v-list-item>
                  </v-list>
                </v-menu>
              </div>
            </div>

            <div v-if="erc20TokenCount === 0" class="px-5 px-sm-6 py-4 text-center saral-tokens-empty">
              <div class="caption text_3--text mb-1">{{ t('saral.tokens.emptyHint') }}</div>
              <button type="button" class="saral-inline-link caption font-weight-semibold" @click="addTokenModalOpen = true">
                {{ t('homeToken.didNotSee') }} {{ t('homeToken.addToken') }}
              </button>
            </div>
          </v-card>
        </v-col>
      </v-row>

      <AddTokenModal v-model="addTokenModalOpen" @added="onCustomTokenAdded" />

      <v-dialog v-model="removeDialogOpen" max-width="400">
        <v-card class="saral-token-modal pa-5">
          <div class="title font-weight-bold text_1--text mb-2">{{ t('homeToken.hideToken') }}</div>
          <p class="body-2 text_2--text mb-4">
            {{ tokenPendingRemoval ? `${tokenPendingRemoval.symbol} (${tokenPendingRemoval.name})` : '' }} — {{ t('homeToken.hideTokenDesc') }}
          </p>
          <div class="d-flex justify-end" style="gap: 8px">
            <v-btn text class="text_2--text" @click="removeDialogOpen = false">{{ t('homeToken.cancel') }}</v-btn>
            <v-btn id="confirm-remove-token-btn" depressed color="error" @click="confirmRemoveToken">{{ t('saral.tokens.confirmRemove') }}</v-btn>
          </div>
        </v-card>
      </v-dialog>
    </template>
  </v-container>
</template>

<script>
import copyToClipboard from 'copy-to-clipboard'
import { mapActions, mapGetters, mapState } from 'vuex'

import ComponentLoader from '../../../components/helpers/ComponentLoader'
import ExportQrCode from '../../../components/helpers/ExportQrCode'
import NetworkSwitcher from '../../../components/helpers/NetworkSwitcher'
import QuickAddress from '../../../components/helpers/QuickAddress'
import AddTokenModal from '../../../components/WalletHome/AddTokenModal'
import config from '../../../config'
import { getTokenExplorerUrl } from '../../../utils/customTokens'

export default {
  name: 'WalletHome',
  components: { QuickAddress, ComponentLoader, NetworkSwitcher, ExportQrCode, AddTokenModal },
  data() {
    return {
      creatingTss: false,
      recoveringTss: false,
      refreshing: false,
      hasExistingTss: false,
      recoverMode: 'key',
      factorInput: '',
      showFactorKey: false,
      uploadedBackupName: '',
      uploadedWalletAddress: '',
      isDraggingBackup: false,
      tssCreateError: '',
      balancePollTimer: null,
      pollInFlight: false,
      addTokenModalOpen: false,
      removeDialogOpen: false,
      tokenPendingRemoval: null,
      logosUrl: config.logosUrl,
    }
  },
  computed: {
    ...mapGetters(['tokenBalances']),
    ...mapState({
      weiBalanceLoaded: 'weiBalanceLoaded',
      tokenDataLoaded: 'tokenDataLoaded',
      networkType: 'networkType',
      supportedNetworks: 'supportedNetworks',
      selectedAddress: 'selectedAddress',
      tssState: 'tssState',
      userInfo: 'userInfo',
    }),
    displayTokenRows() {
      return (this.tokenBalances && this.tokenBalances.finalBalancesArray) || []
    },
    erc20TokenCount() {
      return this.displayTokenRows.filter((item) => item && item.erc20).length
    },
    nativeEntry() {
      const list = this.displayTokenRows
      return list[0] || null
    },
    nativeBalance() {
      return (this.nativeEntry && this.nativeEntry.computedBalanceRounded) || '0'
    },
    nativeSymbol() {
      return (this.nativeEntry && this.nativeEntry.symbol) || this.networkType.ticker || 'ETH'
    },
    isValidFactorInput() {
      const cleaned = this.factorInput.trim().replace(/^0x/i, '')
      return /^[\dA-Fa-f]{64}$/.test(cleaned)
    },
  },
  async mounted() {
    this.$vuetify.goTo(0)
    if (!this.tssState.initialized) {
      const probe = await this.checkPendingTssSetup().catch(() => null)
      if (probe && probe.hasExistingTss) {
        this.hasExistingTss = true
      }
    }
    this.startBalancePolling()
    document.addEventListener('visibilitychange', this.onVisibilityChange)
  },
  beforeDestroy() {
    this.stopBalancePolling()
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
  },
  methods: {
    ...mapActions(['forceFetchTokens', 'createTssLogin', 'recoverTssLogin', 'checkPendingTssSetup', 'removeCustomTokenLocal']),
    startBalancePolling() {
      this.stopBalancePolling()
      this.balancePollTimer = setInterval(() => {
        if (this.tssState.initialized && !document.hidden) {
          this.silentRefreshBalances()
        }
      }, 15000)
    },
    stopBalancePolling() {
      if (this.balancePollTimer) {
        clearInterval(this.balancePollTimer)
        this.balancePollTimer = null
      }
    },
    onVisibilityChange() {
      if (!document.hidden && this.tssState.initialized) {
        this.silentRefreshBalances()
      }
    },
    async silentRefreshBalances() {
      if (this.pollInFlight || this.refreshing) return
      this.pollInFlight = true
      try {
        await this.forceFetchTokens()
      } catch {
        // Ignore transient RPC polling errors; next tick will retry
      } finally {
        this.pollInFlight = false
      }
    },
    factorKeyRule(value) {
      if (!value) return true
      const cleaned = value.trim().replace(/^0x/i, '')
      return /^[\dA-Fa-f]{64}$/.test(cleaned) || this.t('saral.home.invalidFactorKey')
    },
    setRecoverMode(mode) {
      this.recoverMode = mode
      this.tssCreateError = ''
    },
    onBackupFileSelected(event) {
      const file = event && event.target && event.target.files && event.target.files[0]
      if (file) this.readBackupJsonFile(file)
    },
    onBackupFileDrop(event) {
      this.isDraggingBackup = false
      const file = event && event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]
      if (file) this.readBackupJsonFile(file)
    },
    async readBackupJsonFile(file) {
      this.tssCreateError = ''
      try {
        const text = await file.text()
        const parsed = JSON.parse(text)
        const rawKey = typeof parsed.backupFactorKey === 'string' ? parsed.backupFactorKey.trim().replace(/^0x/i, '') : ''
        if (!/^[\dA-Fa-f]{64}$/.test(rawKey)) {
          throw new Error(this.t('saral.home.backupJsonNoKey'))
        }
        this.factorInput = rawKey
        this.uploadedBackupName = file.name
        this.uploadedWalletAddress = typeof parsed.walletAddress === 'string' ? parsed.walletAddress : parsed.tssAddress || ''
      } catch (error) {
        this.factorInput = ''
        this.uploadedBackupName = ''
        this.uploadedWalletAddress = ''
        this.tssCreateError =
          error instanceof SyntaxError ? this.t('saral.home.invalidBackupJson') : error.message || this.t('saral.home.invalidBackupJson')
      }
    },
    async onCreateTssWallet() {
      this.tssCreateError = ''
      this.creatingTss = true
      try {
        await this.createTssLogin({ calledFromEmbed: false })
      } catch (error) {
        if (error.code === 'TSS_RECOVERY_REQUIRED' || /already exists/i.test(error.message || '')) {
          this.hasExistingTss = true
        }
        this.tssCreateError = error.message || this.t('saral.home.createFailed')
      } finally {
        this.creatingTss = false
      }
    },
    async onRecoverTssWallet() {
      if (!this.isValidFactorInput) {
        this.tssCreateError = this.t('saral.home.invalidFactorKey')
        return
      }
      this.tssCreateError = ''
      this.recoveringTss = true
      try {
        await this.recoverTssLogin({ factorKeyHex: this.factorInput.trim(), calledFromEmbed: false })
        this.factorInput = ''
        this.uploadedBackupName = ''
        this.uploadedWalletAddress = ''
        this.hasExistingTss = false
      } catch (error) {
        this.tssCreateError = error.message || this.t('saral.home.recoverFailed')
      } finally {
        this.recoveringTss = false
      }
    },
    async refreshBalances() {
      this.refreshing = true
      try {
        await this.forceFetchTokens()
      } finally {
        setTimeout(() => {
          this.refreshing = false
        }, 400)
      }
    },
    initiateTransfer() {
      this.$router.push({ name: 'walletTransfer' }).catch((_) => {})
    },
    goToSettings() {
      this.$router.push({ name: 'walletSettings' }).catch((_) => {})
    },
    resolveAssetLogo(logo) {
      if (!logo) return `${this.logosUrl}/eth-badge.svg`
      if (/^https?:\/\//i.test(logo) || logo.startsWith('data:')) return logo
      return `${this.logosUrl}/${logo}`
    },
    sendToken(token) {
      if (!token || !token.erc20) {
        this.initiateTransfer()
        return
      }
      this.$router.push({ name: 'walletTransfer', query: { contract: token.tokenAddress } }).catch((_) => {})
    },
    copyTokenAddress(address) {
      if (!address) return
      copyToClipboard(address)
      this.$store.commit('setSuccessMsg', 'saral.tokens.copiedContract')
    },
    tokenExplorerUrl(token) {
      return getTokenExplorerUrl(this.networkType, token && token.tokenAddress, this.supportedNetworks)
    },
    openTokenExplorer(token) {
      const url = this.tokenExplorerUrl(token)
      if (url && typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    },
    promptRemoveToken(token) {
      this.tokenPendingRemoval = token
      this.removeDialogOpen = true
    },
    confirmRemoveToken() {
      if (this.tokenPendingRemoval && this.tokenPendingRemoval.customTokenId) {
        this.removeCustomTokenLocal(this.tokenPendingRemoval.customTokenId)
      }
      this.removeDialogOpen = false
      this.tokenPendingRemoval = null
    },
    onCustomTokenAdded() {
      this.silentRefreshBalances()
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletHomeMain.scss';

.saral-send-cta {
  border-radius: 10px !important;
  background: #0f5132 !important;
  color: #ffffff !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover {
    background: #146c43 !important;
  }
}

.theme--dark .saral-send-cta {
  background: #6ee787 !important;
  color: #0b1f13 !important;

  &:hover {
    background: #86ef9b !important;
  }
}

.saral-receive-btn {
  border-radius: 10px !important;
}

.saral-backup-banner {
  background: #fef3c7;
  border: 1px solid #f59e0b;
  border-radius: 12px;
  padding: 12px 18px;
  gap: 16px;
}

.saral-backup-content {
  flex: 1 1 auto;
  min-width: 0;
}

.saral-backup-icon {
  color: #92400e;
}

.saral-backup-text {
  color: #78350f;
}

.saral-backup-cta {
  background: #b45309 !important;
  color: #ffffff !important;
  border-radius: 8px !important;
  font-weight: 700 !important;
  font-size: 13px !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;
  flex-shrink: 0;

  &:hover {
    background: #92400e !important;
  }
}

.theme--dark .saral-backup-banner {
  background: #fef3c7;
  border-color: #f59e0b;
}

.theme--dark .saral-backup-icon {
  color: #92400e;
}

.theme--dark .saral-backup-text {
  color: #78350f;
}

.saral-recover-tabs {
  padding: 4px;
  border-radius: 10px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.03);
  gap: 4px;
}

.theme--dark .saral-recover-tabs {
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
}

.saral-recover-tab {
  padding: 7px 14px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 13px;
  font-weight: 600;
  opacity: 0.72;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    opacity: 1;
  }

  &.is-active {
    opacity: 1;
    background: #0f5132;
    color: #ffffff;
  }
}

.theme--dark .saral-recover-tab {
  &.is-active {
    background: #6ee787;
    color: #0b1f13;
  }
}

.saral-upload-icon {
  color: #64748b;
}

.theme--dark .saral-upload-icon {
  color: #94a3b8;
}

.saral-recover-cta {
  border-radius: 10px !important;
  background: #0f5132 !important;
  color: #ffffff !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover:not(:disabled) {
    background: #146c43 !important;
  }

  &.v-btn--disabled {
    opacity: 0.45 !important;
  }
}

.theme--dark .saral-recover-cta {
  background: #6ee787 !important;
  color: #0b1f13 !important;

  &:hover:not(:disabled) {
    background: #86ef9b !important;
  }
}

.saral-upload-box {
  border: 1.5px dashed rgba(0, 0, 0, 0.22);
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;

  &:hover,
  &.is-dragging {
    border-color: #0f5132;
    background: rgba(15, 81, 50, 0.04);
  }

  &.is-loaded {
    border-style: solid;
    border-color: #0f5132;
    background: rgba(15, 81, 50, 0.06);
  }
}

.theme--dark .saral-upload-box {
  border-color: rgba(255, 255, 255, 0.2);

  &:hover,
  &.is-dragging {
    border-color: #6ee787;
    background: rgba(110, 231, 135, 0.06);
  }

  &.is-loaded {
    border-style: solid;
    border-color: #6ee787;
    background: rgba(110, 231, 135, 0.08);
  }
}

.saral-tokens-card {
  border-radius: 14px !important;
  overflow: hidden;
}

.saral-add-token-btn {
  border-radius: 8px !important;
  background: rgba(15, 81, 50, 0.1) !important;
  color: #0f5132 !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover {
    background: rgba(15, 81, 50, 0.16) !important;
  }
}

.theme--dark .saral-add-token-btn {
  background: rgba(110, 231, 135, 0.14) !important;
  color: #6ee787 !important;

  &:hover {
    background: rgba(110, 231, 135, 0.22) !important;
  }
}

.saral-token-row {
  transition: background 0.15s ease;

  &:not(:last-child) {
    border-bottom: 1px solid rgba(0, 0, 0, 0.06);
  }

  &:hover {
    background: rgba(0, 0, 0, 0.02);
  }
}

.theme--dark .saral-token-row {
  &:not(:last-child) {
    border-bottom-color: rgba(255, 255, 255, 0.07);
  }

  &:hover {
    background: rgba(255, 255, 255, 0.03);
  }
}

.saral-custom-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(15, 81, 50, 0.1);
  color: #0f5132;
}

.theme--dark .saral-custom-badge {
  background: rgba(110, 231, 135, 0.14);
  color: #6ee787;
}

.saral-tokens-empty {
  border-top: 1px solid rgba(0, 0, 0, 0.06);
}

.theme--dark .saral-tokens-empty {
  border-top-color: rgba(255, 255, 255, 0.07);
}

.saral-inline-link {
  border: none;
  background: transparent;
  padding: 0;
  color: #0f5132;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
}

.theme--dark .saral-inline-link {
  color: #6ee787;
}
</style>
