<template>
  <div class="saral-shell">
    <Navbar :show-nav="true" :show-language-selector="true" :header-items="headerItems">
      <template #drawer>
        <v-btn
          v-if="$vuetify.breakpoint.smAndDown"
          id="menu-dropdown-mobile-btn"
          icon
          :aria-label="drawer ? 'Close Account Menu' : 'Open Account Menu'"
          @click="drawer = !drawer"
        >
          <v-icon class="torusBrand1--text">{{ drawer ? '$vuetify.icons.close' : '$vuetify.icons.menu' }}</v-icon>
        </v-btn>
      </template>
    </Navbar>
    <v-navigation-drawer
      v-model="drawer"
      disable-resize-watcher
      app
      right
      clipped
      :width="$vuetify.breakpoint.xsOnly ? 256 : 300"
      style="top: 64px; height: calc(100% - 64px); max-width: 74vw; transition: transform 0.28s cubic-bezier(0.4, 0, 0.2, 1)"
      :color="$vuetify.theme.dark ? '#181B1A' : '#FFFFFF'"
    >
      <AccountMenu :show-nav="true" :show-language-selector="true" :header-items="headerItems"></AccountMenu>
    </v-navigation-drawer>
    <v-main class="saral-main">
      <div class="saral-page-wrap">
        <router-view></router-view>
      </div>
    </v-main>
    <v-dialog v-model="showConfirmDialog" persistent width="520">
      <v-card class="saral-modal-card">
        <ConfirmForm
          :current-confirm-modal="currentConfirmModal"
          :is-confirm-modal="true"
          @triggerSign="handleConfirmModal"
          @triggerDeny="handleConfirmModal"
        />
      </v-card>
    </v-dialog>
  </div>
</template>

<script>
import { mapActions, mapState } from 'vuex'

import ConfirmForm from '../../components/Confirm/ConfirmForm'
import Navbar from '../../components/helpers/Navbar'
import AccountMenu from '../../components/WalletAccount/AccountMenu'

export default {
  components: {
    Navbar,
    AccountMenu,
    ConfirmForm,
  },
  data() {
    return {
      drawer: false,
    }
  },
  computed: {
    ...mapState({
      wallet: 'wallet',
      confirmModals: 'confirmModals',
    }),
    showConfirmDialog() {
      return !!this.currentConfirmModal
    },
    currentConfirmModal() {
      if (this.confirmModals.length > 0) {
        const { type, txParams, selectedCurrency, currencyData, balance, network, jwtToken, tokenRates, origin } = this.confirmModals[0]
        return {
          type,
          txParams,
          selectedCurrency,
          currencyData,
          balance,
          network,
          jwtToken,
          tokenRates,
          origin,
        }
      }
      return undefined
    },
    headerItems() {
      return [
        { name: 'home', display: this.t('navBar.home'), route: '/wallet/home', icon: 'wallet' },
        { name: 'transfer', display: this.t('navBar.transfer'), route: '/wallet/transfer', icon: 'transaction' },
        { name: 'activity', display: this.t('navBar.activity'), route: '/wallet/history', icon: 'activities' },
        { name: 'settings', display: this.t('navBar.settings'), route: '/wallet/settings', icon: 'settings' },
      ]
    },
  },
  mounted() {
    if (Object.keys(this.wallet).length === 0 && !this.$store.state.postboxKey?.privateKey) {
      this.$router.push({ name: 'login' }).catch((_) => {})
    }
  },
  methods: {
    ...mapActions(['handleConfirmModal']),
  },
}
</script>

<style lang="scss" scoped>
@import 'Wallet.scss';
</style>
