<template>
  <div class="saral-login" :class="$vuetify.theme.dark ? 'theme--dark' : 'theme--light'">
    <template v-if="!loginInProgress">
      <header class="saral-login__header">
        <div class="saral-login__header-inner">
          <img class="saral-login__logo" :src="logoSrc" alt="Saral" />
          <div id="login-theme-toggle" class="saral-theme-switch" role="group" :aria-label="t('saral.common.theme')">
            <button
              type="button"
              class="saral-theme-switch__btn"
              :class="{ 'is-active': $vuetify.theme.dark }"
              :title="t('saral.common.darkMode')"
              :aria-label="t('saral.common.switchToDark')"
              :aria-pressed="$vuetify.theme.dark"
              @click="setThemeMode(true)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            </button>
            <button
              type="button"
              class="saral-theme-switch__btn"
              :class="{ 'is-active': !$vuetify.theme.dark }"
              :title="t('saral.common.lightMode')"
              :aria-label="t('saral.common.switchToLight')"
              :aria-pressed="!$vuetify.theme.dark"
              @click="setThemeMode(false)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <circle cx="12" cy="12" r="4.5" />
                <line x1="12" y1="2" x2="12" y2="4.5" />
                <line x1="12" y1="19.5" x2="12" y2="22" />
                <line x1="4.93" y1="4.93" x2="6.7" y2="6.7" />
                <line x1="17.3" y1="17.3" x2="19.07" y2="19.07" />
                <line x1="2" y1="12" x2="4.5" y2="12" />
                <line x1="19.5" y1="12" x2="22" y2="12" />
                <line x1="4.93" y1="19.07" x2="6.7" y2="17.3" />
                <line x1="17.3" y1="6.7" x2="19.07" y2="4.93" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main class="saral-login__main">
        <div class="saral-login__grid">
          <section class="saral-login__editorial">
            <h1 class="saral-login__headline">
              {{ t('login.headlineLine1') }}
              <br />
              {{ t('login.headlineLine2') }}
              <span class="saral-login__headline-accent">{{ t('login.headlineAccent') }}</span>
            </h1>
            <p class="saral-login__subtitle">{{ t('login.subtitle') }}</p>

            <div class="saral-login__schematic" aria-hidden="true">
              <svg viewBox="0 0 360 220" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="180" cy="110" r="92" class="sch-ring" stroke-dasharray="3 5" />
                <circle cx="180" cy="110" r="60" class="sch-ring-solid" />

                <path d="M180 18 L180 68" class="sch-link" />
                <path d="M100 156 L144 131" class="sch-link" />
                <path d="M260 156 L216 131" class="sch-link" />

                <path d="M180 74 L211 92 L211 128 L180 146 L149 128 L149 92 Z" class="sch-core-fill" />
                <path d="M180 74 L211 92 L211 128 L180 146 L149 128 L149 92 Z" class="sch-core-stroke" />
                <circle cx="180" cy="105" r="7" class="sch-keyhole" />
                <path d="M177.2 110.5 L182.8 110.5 L184 123 L176 123 Z" class="sch-keyhole" />

                <circle cx="180" cy="18" r="11" class="sch-node-bg" />
                <circle cx="180" cy="18" r="11" class="sch-node-stroke" />
                <circle cx="180" cy="18" r="3.5" class="sch-node-dot" />

                <circle cx="100" cy="156" r="11" class="sch-node-bg" />
                <circle cx="100" cy="156" r="11" class="sch-node-stroke" />
                <circle cx="100" cy="156" r="3.5" class="sch-node-dot" />

                <circle cx="260" cy="156" r="11" class="sch-node-bg" />
                <circle cx="260" cy="156" r="11" class="sch-node-stroke" />
                <circle cx="260" cy="156" r="3.5" class="sch-node-dot" />

                <text x="199" y="22" class="sch-label">01 / FND</text>
                <text x="20" y="160" class="sch-label">02 / PUB</text>
                <text x="279" y="160" class="sch-label">03 / PRV</text>
              </svg>
            </div>
          </section>

          <section class="saral-login__auth">
            <v-card v-if="!isLogout" class="saral-login__card">
              <div class="mb-6">
                <h2 class="saral-login__card-title">{{ t('login.cardTitle') }}</h2>
                <p class="saral-login__card-sub mb-0">{{ t('login.cardSub') }}</p>
              </div>

              <v-btn
                v-if="showGoogleLogin"
                id="loginBtn"
                block
                depressed
                class="saral-login__google-btn gmt-login gmt-login-google mb-3"
                @click="startLogin(GOOGLE_VERIFIER)"
              >
                <img class="mr-3" width="18" height="18" src="../../assets/img/icons/login-google.svg" alt="Google Icon" />
                {{ t('login.continueWithGoogle') }}
              </v-btn>

              <template v-if="localDevButtons.length > 0">
                <div class="saral-login__divider my-4">
                  <v-divider />
                  <span class="caption text_3--text px-3">{{ t('login.or') }}</span>
                  <v-divider />
                </div>
                <div v-for="verifier in localDevButtons" :key="verifier.verifier" class="mb-2">
                  <v-btn :id="`${verifier.name}LoginBtn`" block outlined class="saral-login__alt-btn" @click="startLogin(verifier.verifier)">
                    <svg
                      v-if="verifier.typeOfLogin === LOCAL_TEST"
                      class="mr-2"
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <polyline points="16 18 22 12 16 6" />
                      <polyline points="8 6 2 12 8 18" />
                    </svg>
                    <svg
                      v-else-if="/email|passwordless/i.test(verifier.typeOfLogin || verifier.name)"
                      class="mr-2"
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <rect x="2" y="4" width="20" height="16" rx="2" />
                      <polyline points="22,6 12,13 2,6" />
                    </svg>
                    <v-icon v-else small left class="text_2--text">{{ `$vuetify.icons.${verifier.name.toLowerCase()}` }}</v-icon>
                    {{ formatDescription(verifier) }}
                  </v-btn>
                </div>
              </template>

              <v-divider class="my-5" />
              <div class="caption text_3--text">
                {{ t('login.dataPrivacy') }}
              </div>
            </v-card>

            <v-card v-else class="saral-login__card">
              <h2 class="saral-login__card-title mb-2">{{ t('login.beenLoggedOut') }}</h2>
              <p class="saral-login__card-sub mb-6">{{ t('login.loggedOutSub') }}</p>
              <v-btn block large color="torusBrand1" class="white--text" @click="returnHome">
                {{ t('login.returnHome') }}
              </v-btn>
            </v-card>
          </section>
        </div>
      </main>
    </template>

    <template v-else>
      <component :is="activeLoader"></component>
    </template>

    <v-snackbar v-model="snackbar" :color="snackbarColor" bottom right timeout="6000">
      {{ snackbarText }}
      <v-btn dark text @click="snackbar = false">{{ t('walletTopUp.close') }}</v-btn>
    </v-snackbar>

    <v-dialog id="tss-create-dialog" v-model="createDialog" persistent max-width="440">
      <v-card class="pa-6">
        <div class="headline font-weight-bold text_1--text mb-2">{{ t('saral.login.createWallet') }}</div>
        <div v-if="userInfo.verifierId" class="caption font-weight-medium text_2--text mb-3">
          {{ t('saral.login.signedInAs', userInfo.verifierId) }}
        </div>
        <div class="body-2 text_2--text mb-4">{{ t('saral.login.createDesc') }}</div>
        <v-alert v-if="createError" id="login-create-error" type="error" dense text class="caption mb-3">
          {{ createError }}
        </v-alert>
        <div class="d-flex justify-end">
          <v-btn text class="mr-2" :disabled="createBusy" @click="cancelTssCreate">{{ t('saral.common.cancel') }}</v-btn>
          <v-btn id="login-create-tss-wallet-btn" color="torusBrand1" class="white--text" :loading="createBusy" @click="submitTssCreate">
            {{ t('saral.login.createWallet') }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog id="tss-recovery-dialog" v-model="recoveryDialog" persistent max-width="440">
      <v-card class="pa-6">
        <div class="headline font-weight-bold text_1--text mb-2">{{ t('saral.login.recoverWallet') }}</div>
        <div v-if="userInfo.verifierId" class="caption font-weight-medium text_2--text mb-3">{{ t('saral.login.account', userInfo.verifierId) }}</div>
        <div class="body-2 text_2--text mb-3">
          {{ t('saral.login.recoverDesc') }}
        </div>
        <v-alert v-if="recoveryError" id="login-recovery-error" type="error" dense text class="caption mb-3">
          {{ recoveryError }}
        </v-alert>
        <v-text-field
          id="login-recover-factor-input"
          v-model="recoveryFactorKey"
          outlined
          dense
          hide-details
          :placeholder="t('saral.common.factorKeyPlaceholder')"
          class="mb-4 caption saral-mono"
        />
        <div class="d-flex justify-end">
          <v-btn text class="mr-2" :disabled="recoveryBusy" @click="cancelTssRecovery">{{ t('saral.common.cancel') }}</v-btn>
          <v-btn
            id="login-recover-submit-btn"
            color="torusBrand1"
            class="white--text"
            :loading="recoveryBusy"
            :disabled="!recoveryFactorKey.trim()"
            @click="submitTssRecovery"
          >
            {{ t('saral.login.recoverWallet') }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script>
import log from 'loglevel'
import { mapActions, mapGetters, mapMutations, mapState } from 'vuex'

import saralLogoBlue from '../../assets/images/saral-logo-blue.svg'
import saralLogoWhite from '../../assets/images/saral-logo-white.svg'
import config from '../../config'
import {
  WalletActivityLoader,
  WalletActivityLoaderMobile,
  WalletHomeLoader,
  WalletHomeLoaderMobile,
  WalletLoginLoader,
  WalletLoginLoaderMobile,
  WalletSettingsLoader,
  WalletSettingsLoaderMobile,
  WalletTransferLoader,
  WalletTransferLoaderMobile,
} from '../../content-loader'
import { HandlerFactory as createHandler } from '../../handlers/Auth'
import { GOOGLE, GOOGLE_VERIFIER, LOCAL_TEST, THEME_DARK_BLACK_NAME, THEME_LIGHT_BLUE_NAME } from '../../utils/enums'
import { handleRedirectParameters } from '../../utils/utils'

export default {
  name: 'Login',
  components: { WalletLoginLoader, WalletLoginLoaderMobile },
  data() {
    return {
      isLogout: false,
      GOOGLE,
      GOOGLE_VERIFIER,
      LOCAL_TEST,
      loginInProgress: false,
      snackbar: false,
      snackbarText: '',
      snackbarColor: 'error',
      createDialog: false,
      createError: '',
      createBusy: false,
      recoveryDialog: false,
      recoveryFactorKey: '',
      recoveryError: '',
      recoveryBusy: false,
    }
  },
  computed: {
    ...mapState({
      selectedAddress: 'selectedAddress',
      userInfo: 'userInfo',
      postboxKey: 'postboxKey',
      loginConfig: (state) => state.embedState.loginConfig,
    }),
    ...mapGetters(['loginButtonsArray']),
    logoSrc() {
      return this.$vuetify.theme.dark ? saralLogoWhite : saralLogoBlue
    },
    loggedIn() {
      return this.selectedAddress !== '' && !this.loginInProgress
    },
    activeLoader() {
      const redirectPath = this.$route.query.redirect
      if (redirectPath === '/wallet/transfer') {
        return this.$vuetify.breakpoint.xsOnly ? WalletTransferLoaderMobile : WalletTransferLoader
      }
      if (redirectPath === '/wallet/history') {
        return this.$vuetify.breakpoint.xsOnly ? WalletActivityLoaderMobile : WalletActivityLoader
      }
      if (redirectPath === '/wallet/settings') {
        return this.$vuetify.breakpoint.xsOnly ? WalletSettingsLoaderMobile : WalletSettingsLoader
      }
      return this.$vuetify.breakpoint.xsOnly ? WalletHomeLoaderMobile : WalletHomeLoader
    },
    showGoogleLogin() {
      const g = this.loginConfig[GOOGLE_VERIFIER]
      return Boolean(g && g.showOnModal)
    },
    localDevButtons() {
      return this.loginButtonsArray.filter(
        (button) =>
          button.showOnDesktop &&
          button.torusDescription &&
          ((button.typeOfLogin === LOCAL_TEST && config.bypassOAuth) || (button.typeOfLogin !== LOCAL_TEST && Boolean(button.clientId)))
      )
    },
  },
  watch: {
    selectedAddress(newAddress, oldAddress) {
      if (newAddress !== oldAddress && newAddress !== '') {
        let redirectPath = this.$route.query.redirect
        if (redirectPath === undefined || (redirectPath && redirectPath.includes('index.html'))) redirectPath = '/wallet/home'
        this.$router.push(redirectPath).catch((_) => {})
      }
    },
    'postboxKey.privateKey': function postboxKeyWatcher(newKey) {
      if (newKey && !this.recoveryDialog) {
        let redirectPath = this.$route.query.redirect
        if (redirectPath === undefined || (redirectPath && redirectPath.includes('index.html'))) redirectPath = '/wallet/home'
        this.$router.push(redirectPath).catch((_) => {})
      }
    },
  },
  async mounted() {
    if (this.selectedAddress !== '') this.$router.push(this.$route.query.redirect || '/wallet').catch((_) => {})
    this.isLogout = this.$route.name !== 'login'
    const logoutReason = this.$route.query && this.$route.query.reason
    if (logoutReason === 'idle') {
      this.snackbarColor = 'warning'
      this.snackbarText = this.t('saral.login.loggedOutIdle')
      this.snackbar = true
    } else if (logoutReason === 'expired') {
      this.snackbarColor = 'warning'
      this.snackbarText = this.t('saral.login.sessionExpired')
      this.snackbar = true
    }

    try {
      const hash = this.$router.currentRoute.hash.slice(1)
      const queryParameters = this.$router.currentRoute.query
      const { error, instanceParameters, hashParameters } = handleRedirectParameters(hash, queryParameters)
      if (error) throw new Error(error)
      const { verifier: returnedVerifier } = instanceParameters
      if (returnedVerifier) {
        this.loginInProgress = true
      } else {
        if (!this.isLogout && this.selectedAddress === '' && this.postboxKey?.privateKey && this.userInfo?.verifier && this.userInfo?.verifierId) {
          const probe = await this.checkPendingTssSetup()
          if (probe && probe.hasExistingTss) {
            this.recoveryError = this.t('saral.login.walletExists')
            this.recoveryDialog = true
          } else if (probe) {
            this.createError = ''
            this.createDialog = true
          }
        }
        return
      }
      const { access_token: accessToken, id_token: idToken } = hashParameters
      const currentVeriferConfig = this.loginConfig[returnedVerifier]
      const { typeOfLogin, clientId, jwtParameters, targetVerifier } = currentVeriferConfig
      const effectiveVerifier = targetVerifier || returnedVerifier
      const loginHandler = createHandler({
        typeOfLogin,
        clientId,
        verifier: returnedVerifier,
        redirect_uri: '',
        preopenInstanceId: '',
        jwtParameters: jwtParameters || {},
      })
      const userInfo = await loginHandler.getUserInfo({ accessToken, idToken })
      const { profileImage, name, email, verifierId, typeOfLogin: returnTypeOfLogin } = userInfo
      this.setUserInfo({
        profileImage,
        name,
        email,
        verifierId,
        verifier: effectiveVerifier,
        verifierParams: { verifier_id: verifierId },
        typeOfLogin: returnTypeOfLogin,
      })
      await this.handleLogin({ calledFromEmbed: false, oAuthToken: idToken || accessToken })
    } catch (error) {
      if (error.code === 'TSS_CREATE_REQUIRED') {
        log.info('Manual TSS wallet creation required after login')
        this.createError = ''
        this.createDialog = true
        return
      }
      if (error.code === 'TSS_RECOVERY_REQUIRED') {
        log.info('TSS recovery required on this device')
        this.recoveryError = error.message
        this.recoveryDialog = true
        return
      }
      log.error(error)
      this.snackbar = true
      this.snackbarColor = 'error'
      this.snackbarText = error.message?.includes('email_verified')
        ? this.t('login.errorVerifyEmail')
        : config.localCluster && error.message
        ? error.message
        : this.t('login.loginError')
    } finally {
      this.loginInProgress = false
    }
  },
  methods: {
    ...mapActions({
      triggerLogin: 'triggerLogin',
      handleLogin: 'handleLogin',
      createTssLogin: 'createTssLogin',
      recoverTssLogin: 'recoverTssLogin',
      checkPendingTssSetup: 'checkPendingTssSetup',
      logOut: 'logOut',
      setUserTheme: 'setUserTheme',
    }),
    ...mapMutations(['setUserInfo']),
    setThemeMode(dark) {
      if (this.$vuetify.theme.dark === dark) return
      this.setUserTheme(dark ? THEME_DARK_BLACK_NAME : THEME_LIGHT_BLUE_NAME)
    },
    async startLogin(verifier) {
      try {
        this.loginInProgress = true
        await this.triggerLogin({ verifier, calledFromEmbed: false })
      } catch (error) {
        if (error.code === 'TSS_CREATE_REQUIRED') {
          log.info('Manual TSS wallet creation required after login')
          this.createError = ''
          this.createDialog = true
          return
        }
        if (error.code === 'TSS_RECOVERY_REQUIRED') {
          log.info('TSS recovery required on this device')
          this.recoveryError = error.message
          this.recoveryDialog = true
          return
        }
        log.error(error)
        this.snackbar = true
        this.snackbarColor = 'error'
        this.snackbarText = error.message?.includes('email_verified')
          ? this.t('login.errorVerifyEmail')
          : config.localCluster && error.message
          ? error.message
          : this.t('login.loginError')
      } finally {
        this.loginInProgress = false
      }
    },
    async submitTssCreate() {
      this.createError = ''
      this.createBusy = true
      try {
        await this.createTssLogin({ calledFromEmbed: false })
        this.createDialog = false
      } catch (error) {
        log.error('TSS create error:', error)
        this.createError = error.message || this.t('saral.login.createFailed')
      } finally {
        this.createBusy = false
      }
    },
    async cancelTssCreate() {
      this.createDialog = false
      this.createError = ''
      await this.logOut().catch(() => {})
    },
    async submitTssRecovery() {
      const factorKeyHex = this.recoveryFactorKey.trim()
      if (!factorKeyHex) return
      this.recoveryError = ''
      this.recoveryBusy = true
      try {
        await this.recoverTssLogin({ factorKeyHex, calledFromEmbed: false })
        this.recoveryDialog = false
        this.recoveryFactorKey = ''
      } catch (error) {
        log.error('TSS recovery error:', error)
        this.recoveryError = error.message || this.t('saral.login.recoverFailed')
      } finally {
        this.recoveryBusy = false
      }
    },
    async cancelTssRecovery() {
      this.recoveryDialog = false
      this.recoveryFactorKey = ''
      this.recoveryError = ''
      await this.logOut().catch(() => {})
    },
    returnHome() {
      this.$router.push({ path: '/' }).catch((_) => {})
      this.isLogout = false
    },
    formatDescription(verifier) {
      let finalDesc = this.t('dappLogin.continue')
      if (verifier.torusDescription) {
        finalDesc = verifier.torusDescription.includes('.') ? this.t(verifier.torusDescription) : verifier.torusDescription
      }
      return finalDesc.replace(/{verifier}/gi, verifier.name.charAt(0).toUpperCase() + verifier.name.slice(1))
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'Login.scss';
</style>
