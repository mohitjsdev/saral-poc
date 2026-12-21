<template>
  <v-container class="saral-home pt-6" :class="$vuetify.breakpoint.xsOnly ? 'px-3' : ''">
    <div class="d-flex align-center flex-wrap mb-6">
      <div>
        <div class="font-weight-bold text_1--text page-title" :class="$vuetify.breakpoint.width > 390 ? 'display-1' : 'headline'">
          {{ tssState.initialized ? t('walletHome.walletHome') : 'Welcome to Saral' }}
        </div>
        <div class="caption text_3--text mt-1">
          {{ tssState.initialized ? '3-cluster DKLS threshold wallet overview' : 'Initialize or recover your MPC threshold wallet' }}
        </div>
      </div>
      <div v-if="tssState.initialized" class="ml-auto mt-2 mt-sm-0">
        <QuickAddress />
      </div>
    </div>

    <!-- Pre-wallet onboarding / recovery card -->
    <v-card v-if="!tssState.initialized" id="home-create-tss-card" class="saral-onboarding-card pa-7 pa-sm-8">
      <div class="d-flex align-center mb-4">
        <div class="saral-icon-circle mr-4" :class="{ 'is-warning': hasExistingTss }">
          <v-icon :color="hasExistingTss ? 'warning' : 'primary'">
            {{ hasExistingTss ? '$vuetify.icons.lock_filled' : '$vuetify.icons.shield_lock' }}
          </v-icon>
        </div>
        <div>
          <h2 class="headline font-weight-bold text_1--text mb-1">
            {{ hasExistingTss ? 'Recover Existing TSS Wallet' : 'Create Your TSS Wallet' }}
          </h2>
          <v-chip v-if="userInfo.verifierId" x-small outlined color="torusBrand1" class="font-weight-medium">
            {{ userInfo.verifierId }}
          </v-chip>
        </div>
      </div>

      <p class="body-2 text_2--text mb-5">
        {{
          hasExistingTss
            ? 'A TSS wallet already exists for this account. Enter a saved 64-hex backup factor key to authorize this device.'
            : 'No TSS wallet exists for this account yet. Create your 3-cluster DKLS wallet — your full private key is never generated.'
        }}
      </p>

      <v-row v-if="!hasExistingTss" dense class="mb-5">
        <v-col cols="12" sm="4">
          <div class="saral-step-pill h-100">
            <div class="caption font-weight-bold text_1--text mb-1">1. Share 1 (Nodes)</div>
            <div class="caption-2 text_3--text">Split across Foundation, Public &amp; Private clusters.</div>
          </div>
        </v-col>
        <v-col cols="12" sm="4">
          <div class="saral-step-pill h-100">
            <div class="caption font-weight-bold text_1--text mb-1">2. Share 2 (Device)</div>
            <div class="caption-2 text_3--text">Stored locally on this browser for fast signing.</div>
          </div>
        </v-col>
        <v-col cols="12" sm="4">
          <div class="saral-step-pill h-100">
            <div class="caption font-weight-bold text_1--text mb-1">3. Backup Factor</div>
            <div class="caption-2 text_3--text">Add a backup key in Settings for new-device recovery.</div>
          </div>
        </v-col>
      </v-row>

      <v-alert v-if="tssCreateError" id="home-create-tss-error" type="error" dense text class="caption mb-4">
        {{ tssCreateError }}
      </v-alert>

      <div v-if="hasExistingTss">
        <v-text-field
          id="home-recover-factor-input"
          v-model="factorInput"
          :type="showFactorKey ? 'text' : 'password'"
          dense
          outlined
          placeholder="64-hex factor private key"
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
          Recover with Factor Key
        </v-btn>
      </div>
      <v-btn
        v-else
        id="home-create-tss-wallet-btn"
        large
        color="torusBrand1"
        class="white--text px-7"
        :loading="creatingTss"
        @click="onCreateTssWallet"
      >
        Create TSS Wallet
      </v-btn>
    </v-card>

    <!-- Active wallet dashboard -->
    <template v-else>
      <v-alert v-if="tssState.factors.length < 2" type="warning" dense text border="left" class="mb-5 body-2" icon="$vuetify.icons.info">
        <div class="d-flex align-center flex-wrap">
          <span class="mr-3">
            <strong>Backup recommended:</strong>
            Only 1 factor is registered. Add a backup factor key so you can recover this wallet on a new device.
          </span>
          <v-btn small text color="warning" class="font-weight-bold ml-auto px-2" @click="goToSettings">Add Backup Factor →</v-btn>
        </div>
      </v-alert>

      <v-row>
        <v-col cols="12" md="7" lg="6">
          <v-card class="saral-hero-card pa-6">
            <div class="d-flex align-center mb-4">
              <span class="caption font-weight-bold text-uppercase text_3--text" style="letter-spacing: 0.06em">
                {{ t('walletHome.totalValue') }}
              </span>
              <div class="ml-auto">
                <NetworkDisplay :network="networkType.networkName" :store-network-type="networkType"></NetworkDisplay>
              </div>
            </div>

            <div class="my-2">
              <ComponentLoader v-if="!weiBalanceLoaded || !tokenDataLoaded" />
              <div v-else class="d-flex align-baseline flex-wrap">
                <span class="saral-balance-amount text_1--text tabular-nums mr-2">
                  {{ nativeBalance }}
                </span>
                <span id="selected-currency" class="title font-weight-bold text_3--text">
                  {{ nativeSymbol }}
                </span>
              </div>
            </div>

            <div class="d-flex flex-wrap align-center mt-5" style="gap: 10px">
              <v-btn large color="torusBrand1" class="white--text px-6 gtm-transfer-cta" @click="initiateTransfer">
                <v-icon left small>$vuetify.icons.send</v-icon>
                {{ t('walletHome.transfer') }}
              </v-btn>
              <div class="d-flex align-center px-3" style="border: 1px solid rgba(37, 99, 235, 0.35); border-radius: 10px; height: 44px">
                <ExportQrCode :custom-address="tssState.tssAddress || selectedAddress">
                  <v-icon x-small color="torusBrand1">$vuetify.icons.qr</v-icon>
                </ExportQrCode>
                <span class="caption font-weight-bold ml-1" style="color: var(--v-torusBrand1-base)">Receive</span>
              </div>
              <v-btn large text class="text_2--text ml-auto" :loading="refreshing" @click="refreshBalances">
                <v-icon left x-small>$vuetify.icons.refresh</v-icon>
                Refresh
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
  },
  methods: {
    ...mapActions(['forceFetchTokens', 'createTssLogin', 'recoverTssLogin', 'checkPendingTssSetup']),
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
        this.tssCreateError = error.message || 'Failed to create TSS wallet'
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
        this.tssCreateError = error.message || 'Failed to recover TSS wallet'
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
