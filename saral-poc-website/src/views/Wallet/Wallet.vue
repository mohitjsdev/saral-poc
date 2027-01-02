<template>
  <div class="saral-shell">
    <Navbar :show-nav="true" :show-language-selector="true" :header-items="headerItems">
      <template #drawer>
        <v-btn
          v-if="$vuetify.breakpoint.smAndDown"
          id="menu-dropdown-mobile-btn"
          icon
          :aria-label="drawer ? t('saral.nav.closeAccountMenu') : t('saral.nav.openAccountMenu')"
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
      :color="$vuetify.theme.dark ? '#081228' : '#FFFFFF'"
    >
      <AccountMenu :show-nav="true" :show-language-selector="true" :header-items="headerItems"></AccountMenu>
    </v-navigation-drawer>
    <v-main class="saral-main">
      <div class="saral-page-wrap">
        <transition name="wallet-hydrate-fade" mode="out-in">
          <SaralVaultLoader v-if="!isRehydrationComplete" key="saral-vault-loader" />
          <router-view v-else key="wallet-router-view"></router-view>
        </transition>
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
    <v-dialog id="session-warning-dialog" v-model="sessionWarningOpen" persistent max-width="420">
      <v-card class="pa-6">
        <div class="headline font-weight-bold text_1--text mb-2">
          {{ sessionWarningReason === 'expired' ? t('saral.session.expiringTitle') : t('saral.session.idleTitle') }}
        </div>
        <!-- prettier-ignore -->
        <p class="body-2 text_2--text mb-4">
          {{ sessionWarningParts[0] }}<strong>{{ sessionCountdownText }}</strong>{{ sessionWarningParts[1] }}
        </p>
        <div class="d-flex justify-end" style="gap: 8px">
          <v-btn text color="error" @click="forceSessionLogout(sessionWarningReason || 'idle')">
            {{ sessionWarningReason === 'expired' ? t('saral.session.reloginNow') : t('saral.common.logOut') }}
          </v-btn>
          <v-btn v-if="sessionWarningReason === 'expired'" color="torusBrand1" class="white--text" @click="dismissTokenWarning">
            {{ t('saral.session.gotIt') }}
          </v-btn>
          <v-btn v-else id="session-stay-logged-in-btn" color="torusBrand1" class="white--text" @click="stayLoggedIn">
            {{ t('saral.session.stayLoggedIn') }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script>
import { BroadcastChannel } from 'broadcast-channel'
import { mapActions, mapMutations, mapState } from 'vuex'

import ConfirmForm from '../../components/Confirm/ConfirmForm'
import Navbar from '../../components/helpers/Navbar'
import SaralVaultLoader from '../../components/helpers/SaralVaultLoader'
import AccountMenu from '../../components/WalletAccount/AccountMenu'
import config from '../../config'
import { evaluateSessionStatus, formatRemainingTime } from '../../utils/sessionTimer'
import { broadcastChannelOptions } from '../../utils/utils'

const SESSION_CHANNEL_NAME = 'saral_session_channel'
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart']
const LOCAL_ACTIVITY_THROTTLE_MS = 2000
const BROADCAST_ACTIVITY_THROTTLE_MS = 5000

export default {
  components: {
    Navbar,
    AccountMenu,
    ConfirmForm,
    SaralVaultLoader,
  },
  data() {
    return {
      drawer: false,
      sessionTimerId: null,
      sessionChannel: null,
      lastLocalActivityWrite: 0,
      lastBroadcastActivityAt: 0,
      sessionWarningOpen: false,
      sessionWarningReason: '',
      sessionRemainingMs: 0,
      tokenWarningDismissed: false,
      loggingOutForSession: false,
    }
  },
  computed: {
    ...mapState({
      wallet: 'wallet',
      confirmModals: 'confirmModals',
      sessionExpiresAt: 'sessionExpiresAt',
      lastActivityAt: 'lastActivityAt',
      isRehydrationComplete: 'isRehydrationComplete',
    }),
    sessionCountdownText() {
      return formatRemainingTime(this.sessionRemainingMs)
    },
    sessionWarningParts() {
      return this.tParts(this.sessionWarningReason === 'expired' ? 'saral.session.expiringDesc' : 'saral.session.idleDesc')
    },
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
  watch: {
    isRehydrationComplete(done) {
      if (done && Object.keys(this.wallet).length === 0 && !this.$store.state.postboxKey?.privateKey) {
        this.$router.push({ name: 'login' }).catch((_) => {})
      } else if (done && !this.sessionTimerId) {
        this.startSessionGuard()
      }
    },
  },
  mounted() {
    if (!this.isRehydrationComplete) {
      return
    }
    if (Object.keys(this.wallet).length === 0 && !this.$store.state.postboxKey?.privateKey) {
      this.$router.push({ name: 'login' }).catch((_) => {})
      return
    }
    this.startSessionGuard()
  },
  beforeDestroy() {
    this.stopSessionGuard()
  },
  methods: {
    ...mapActions(['handleConfirmModal', 'logOut']),
    ...mapMutations(['setSessionExpiresAt', 'setLastActivityAt']),
    startSessionGuard() {
      const now = Date.now()
      if (!this.sessionExpiresAt || this.sessionExpiresAt <= 0) {
        this.setSessionExpiresAt(now + config.sessionMaxMs)
      }
      if (!this.lastActivityAt || this.lastActivityAt <= 0) {
        this.setLastActivityAt(now)
      }
      this.lastLocalActivityWrite = now
      this.lastBroadcastActivityAt = now

      ACTIVITY_EVENTS.forEach((eventName) => {
        window.addEventListener(eventName, this.onUserActivity, { passive: true })
      })

      try {
        this.sessionChannel = new BroadcastChannel(SESSION_CHANNEL_NAME, broadcastChannelOptions)
        this.sessionChannel.addEventListener('message', this.onSessionChannelMessage)
      } catch {
        this.sessionChannel = null
      }

      this.checkSessionStatus()
      this.sessionTimerId = window.setInterval(this.checkSessionStatus, 1000)
    },
    stopSessionGuard() {
      if (this.sessionTimerId) {
        window.clearInterval(this.sessionTimerId)
        this.sessionTimerId = null
      }
      ACTIVITY_EVENTS.forEach((eventName) => {
        window.removeEventListener(eventName, this.onUserActivity)
      })
      if (this.sessionChannel) {
        try {
          this.sessionChannel.removeEventListener('message', this.onSessionChannelMessage)
          this.sessionChannel.close()
        } catch {
          // ignore close errors
        }
        this.sessionChannel = null
      }
    },
    onUserActivity() {
      // Do not silently dismiss an active idle-warning dialog from a stray mouse bump.
      if (this.sessionWarningOpen && this.sessionWarningReason === 'idle') return
      const now = Date.now()
      if (now - this.lastLocalActivityWrite < LOCAL_ACTIVITY_THROTTLE_MS) return
      this.recordActivity(now, true)
    },
    recordActivity(timestamp, shouldBroadcast = false) {
      this.lastLocalActivityWrite = timestamp
      this.setLastActivityAt(timestamp)
      if (shouldBroadcast && this.sessionChannel && timestamp - this.lastBroadcastActivityAt >= BROADCAST_ACTIVITY_THROTTLE_MS) {
        this.lastBroadcastActivityAt = timestamp
        this.sessionChannel.postMessage({ type: 'activity', ts: timestamp }).catch(() => {})
      }
    },
    onSessionChannelMessage(ev) {
      const data = ev && ev.data ? ev.data : ev
      if (!data || typeof data !== 'object') return
      if (data.type === 'activity' && typeof data.ts === 'number' && data.ts > this.lastActivityAt) {
        this.lastLocalActivityWrite = data.ts
        this.setLastActivityAt(data.ts)
        if (this.sessionWarningOpen && this.sessionWarningReason === 'idle') {
          this.sessionWarningOpen = false
          this.sessionWarningReason = ''
        }
      } else if (data.type === 'logout' && !this.loggingOutForSession) {
        this.loggingOutForSession = true
        this.stopSessionGuard()
        this.logOut({ reason: data.reason || 'idle' })
      }
    },
    checkSessionStatus() {
      if (this.loggingOutForSession) return
      const status = evaluateSessionStatus({
        nowMs: Date.now(),
        sessionExpiresAt: this.sessionExpiresAt,
        lastActivityAt: this.lastActivityAt,
        idleTimeoutMs: config.idleTimeoutMs,
        warningMs: config.sessionWarningMs,
      })

      if (status.expired) {
        this.forceSessionLogout(status.reason)
        return
      }

      if (status.warning) {
        this.sessionRemainingMs = status.remainingMs
        if (status.warningReason === 'expired' && this.tokenWarningDismissed) {
          this.sessionWarningOpen = false
          return
        }
        this.sessionWarningReason = status.warningReason
        this.sessionWarningOpen = true
      } else if (this.sessionWarningOpen) {
        this.sessionWarningOpen = false
        this.sessionWarningReason = ''
      }
    },
    stayLoggedIn() {
      const now = Date.now()
      this.sessionWarningOpen = false
      this.sessionWarningReason = ''
      this.recordActivity(now, true)
    },
    dismissTokenWarning() {
      this.tokenWarningDismissed = true
      this.sessionWarningOpen = false
    },
    forceSessionLogout(reason) {
      if (this.loggingOutForSession) return
      this.loggingOutForSession = true
      this.sessionWarningOpen = false
      if (this.sessionChannel) {
        this.sessionChannel.postMessage({ type: 'logout', reason }).catch(() => {})
      }
      this.stopSessionGuard()
      this.logOut({ reason })
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'Wallet.scss';

.wallet-hydrate-fade-enter-active,
.wallet-hydrate-fade-leave-active {
  transition: opacity 0.22s ease;
}

.wallet-hydrate-fade-enter,
.wallet-hydrate-fade-leave-to {
  opacity: 0;
}
</style>
