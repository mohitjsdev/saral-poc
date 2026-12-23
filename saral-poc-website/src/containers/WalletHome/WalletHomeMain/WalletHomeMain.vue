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
        {{ tssState.initialized ? t('walletHome.overviewSubtitle') : t('walletHome.onboardingSubtitle') }}
      </div>
    </div>

    <!-- Pre-wallet onboarding / recovery card -->
    <v-card v-if="!tssState.initialized" id="home-create-tss-card" class="saral-onboarding-card">
      <div class="pa-6 pa-sm-7">
        <div class="d-flex align-center mb-4">
          <div class="saral-icon-box mr-4" :class="{ 'is-warning': hasExistingTss }">
            <v-icon size="20" :color="hasExistingTss ? 'warning' : 'primary'">
              {{ hasExistingTss ? '$vuetify.icons.lock_filled' : '$vuetify.icons.shield_lock' }}
            </v-icon>
          </div>
          <div>
            <h2 class="headline font-weight-bold text_1--text mb-1">
              {{ hasExistingTss ? t('walletHome.recoverTssTitle') : t('walletHome.createTssTitle') }}
            </h2>
            <span v-if="userInfo.verifierId" class="saral-account-tag saral-mono">
              {{ userInfo.verifierId }}
            </span>
          </div>
        </div>

        <p class="body-2 text_2--text mb-0">
          {{ hasExistingTss ? t('walletHome.recoverTssDesc') : t('walletHome.createTssDesc') }}
        </p>
      </div>

      <v-divider />
      <div class="pa-6 pa-sm-7">
        <v-alert v-if="tssCreateError" id="home-create-tss-error" type="error" dense text class="caption mb-4">
          {{ tssCreateError }}
        </v-alert>

        <div v-if="hasExistingTss">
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
          <v-btn
            id="home-recover-factor-btn"
            large
            color="torusBrand1"
            class="white--text px-6"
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
          large
          color="torusBrand1"
          class="white--text px-6"
          :loading="creatingTss"
          @click="onCreateTssWallet"
        >
          {{ t('walletHome.createTssButton') }}
        </v-btn>
      </div>
    </v-card>

    <!-- Active wallet dashboard -->
    <template v-else>
      <v-alert v-if="tssState.factors.length < 2" type="warning" dense text border="left" class="mb-5 body-2" icon="$vuetify.icons.info">
        <div class="d-flex align-center flex-wrap">
          <span class="mr-3">
            <strong>{{ t('walletHome.backupRecommended') }}</strong>
            {{ t('walletHome.backupRecommendedDesc') }}
          </span>
          <v-btn small text color="warning" class="font-weight-bold ml-auto px-2" @click="goToSettings">{{ t('walletHome.addBackupFactor') }}</v-btn>
        </div>
      </v-alert>

      <v-row>
        <v-col cols="12" md="7" lg="6">
          <v-card class="saral-hero-card">
            <div class="d-flex align-center px-6 pt-5 pb-4">
              <span class="saral-section-label">
                {{ t('walletHome.totalValue') }}
              </span>
              <div class="ml-auto">
                <NetworkDisplay :network="networkType.networkName" :store-network-type="networkType"></NetworkDisplay>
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
            <div class="d-flex flex-wrap align-center px-4 px-sm-6 py-4 saral-hero-actions" style="gap: 8px">
              <v-btn color="torusBrand1" class="white--text px-4 px-sm-5 gtm-transfer-cta" height="40" @click="initiateTransfer">
                <v-icon left x-small>$vuetify.icons.send</v-icon>
                {{ t('walletHome.transfer') }}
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
                class="text_2--text ml-auto px-sm-3"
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
    </template>
  </v-container>
</template>

<script>
import { mapActions, mapGetters, mapState } from 'vuex'

import ComponentLoader from '../../../components/helpers/ComponentLoader'
import ExportQrCode from '../../../components/helpers/ExportQrCode'
import NetworkDisplay from '../../../components/helpers/NetworkDisplay'
import QuickAddress from '../../../components/helpers/QuickAddress'

export default {
  name: 'WalletHome',
  components: { QuickAddress, ComponentLoader, NetworkDisplay, ExportQrCode },
  data() {
    return {
      creatingTss: false,
      recoveringTss: false,
      refreshing: false,
      hasExistingTss: false,
      factorInput: '',
      showFactorKey: false,
      tssCreateError: '',
      balancePollTimer: null,
      pollInFlight: false,
    }
  },
  computed: {
    ...mapGetters(['tokenBalances']),
    ...mapState({
      weiBalanceLoaded: 'weiBalanceLoaded',
      tokenDataLoaded: 'tokenDataLoaded',
      networkType: 'networkType',
      selectedAddress: 'selectedAddress',
      tssState: 'tssState',
      userInfo: 'userInfo',
    }),
    nativeEntry() {
      const list = (this.tokenBalances && this.tokenBalances.finalBalancesArray) || []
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
    ...mapActions(['forceFetchTokens', 'createTssLogin', 'recoverTssLogin', 'checkPendingTssSetup']),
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
      return /^[\dA-Fa-f]{64}$/.test(cleaned) || 'Enter a valid 64-character hex factor key'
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
        this.tssCreateError = error.message || 'Failed to create Saral wallet'
      } finally {
        this.creatingTss = false
      }
    },
    async onRecoverTssWallet() {
      if (!this.isValidFactorInput) {
        this.tssCreateError = 'Enter a valid 64-character hex backup factor key'
        return
      }
      this.tssCreateError = ''
      this.recoveringTss = true
      try {
        await this.recoverTssLogin({ factorKeyHex: this.factorInput.trim(), calledFromEmbed: false })
        this.factorInput = ''
        this.hasExistingTss = false
      } catch (error) {
        this.tssCreateError = error.message || 'Failed to recover Saral wallet'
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
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletHomeMain.scss';
</style>
