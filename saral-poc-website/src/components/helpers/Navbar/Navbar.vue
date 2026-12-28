<template>
  <v-app-bar app flat height="64" class="header-container" :color="$vuetify.theme.dark ? '#181B1A' : '#FFFFFF'">
    <div class="header-inner d-flex align-center">
      <div v-if="!showNav" class="d-flex align-center">
        <img
          class="home-link mr-2"
          alt="Saral Logo"
          :width="$store.state.whiteLabel.isActive ? '' : 'auto'"
          :height="$vuetify.breakpoint.xsOnly ? '28' : '32'"
          :src="getLogo.logo"
        />
      </div>
      <div v-else class="d-flex align-center">
        <router-link id="logo-home-lnk" :to="{ name: 'walletHome' }">
          <img
            class="home-link mr-2"
            alt="Saral Logo"
            :width="$store.state.whiteLabel.isActive ? '' : 'auto'"
            :height="$vuetify.breakpoint.xsOnly ? '28' : '32'"
            :src="getLogo.logo"
          />
        </router-link>
      </div>

      <v-tabs v-if="!$vuetify.breakpoint.smAndDown && showNav" class="saral-nav-tabs ml-8" slider-size="2" color="torusBrand1">
        <v-tab
          v-for="headerItem in headerItems"
          :id="`${headerItem.name}-link`"
          :key="headerItem.display"
          class="saral-nav-tab"
          :class="`gmt-page-${headerItem.name === 'history' ? 'activity' : headerItem.name}`"
          :to="headerItem.route"
        >
          {{ headerItem.display }}
        </v-tab>
      </v-tabs>

      <v-spacer></v-spacer>

      <slot name="drawer"></slot>

      <div
        v-if="!$vuetify.breakpoint.smAndDown"
        id="navbar-theme-toggle"
        class="saral-theme-switch saral-nav-theme mr-2"
        role="group"
        :aria-label="t('saral.common.theme')"
      >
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
      </div>

      <LanguageSelector v-if="!$vuetify.breakpoint.smAndDown && showLanguageSelector"></LanguageSelector>

      <v-menu v-if="!$vuetify.breakpoint.smAndDown" offset-y bottom left z-index="20" :close-on-content-click="false">
        <template #activator="{ on }">
          <v-btn id="menu-dropdown-btn" text class="saral-account-pill ml-2" :aria-label="t('saral.nav.viewAccountMenu')" v-on="on">
            <img
              v-if="showProfileImage"
              :src="userInfo.profileImage"
              :alt="accountDisplayName"
              class="saral-account-avatar saral-account-avatar-img"
              referrerpolicy="no-referrer"
              @error="avatarLoadFailed = true"
            />
            <span v-else class="saral-account-avatar">{{ accountInitial }}</span>
            <span class="saral-account-name font-weight-semibold">
              {{ accountDisplayName }}
            </span>
          </v-btn>
        </template>

        <AccountMenu></AccountMenu>
      </v-menu>
    </div>

    <v-system-bar
      v-show="successMsg"
      fixed
      height="36"
      :color="`success ${$vuetify.theme.dark ? '' : 'lighten-5'}`"
      :class="`${$vuetify.theme.dark ? 'white--text' : 'success--text text--darken-1'}`"
    >
      <div class="container d-flex align-center">
        <v-spacer />
        <v-icon small class="mr-2" :class="`${$vuetify.theme.dark ? 'white--text' : 'success--text text--darken-1'}`">
          $vuetify.icons.check_circle
        </v-icon>
        <span class="caption font-weight-medium">
          {{ capitalizeFirstLetter(t(successMsg)) }}
        </span>
        <v-spacer />
        <v-icon small :class="`${$vuetify.theme.dark ? 'white--text' : 'success--text text--darken-1'}`" @click="clearMsg('SuccessMsg')">
          $vuetify.icons.close
        </v-icon>
      </div>
    </v-system-bar>

    <v-system-bar
      v-show="errorMsg"
      fixed
      height="36"
      :color="`error ${$vuetify.theme.dark ? '' : 'lighten-5'}`"
      :class="`${$vuetify.theme.dark ? 'white--text' : 'error--text text--darken-1'}`"
    >
      <div class="container d-flex align-center">
        <v-spacer />
        <v-icon small class="mr-2" :class="`${$vuetify.theme.dark ? 'white--text' : 'error--text text--darken-1'}`">$vuetify.icons.info</v-icon>
        <span class="caption font-weight-medium">
          {{ capitalizeFirstLetter(t(errorMsg)) }}
        </span>
        <v-spacer />
        <v-icon small :class="`${$vuetify.theme.dark ? 'white--text' : 'error--text text--darken-1'}`" @click="clearMsg('ErrorMsg')">
          $vuetify.icons.close
        </v-icon>
      </div>
    </v-system-bar>
  </v-app-bar>
</template>

<script>
import { mapActions, mapGetters, mapState } from 'vuex'

import { THEME_DARK_BLACK_NAME, THEME_LIGHT_BLUE_NAME } from '../../../utils/enums'
import { capitalizeFirstLetter } from '../../../utils/utils'
import AccountMenu from '../../WalletAccount/AccountMenu'
import LanguageSelector from '../LanguageSelector'

export default {
  components: {
    AccountMenu,
    LanguageSelector,
  },
  props: {
    headerItems: {
      type: Array,
      default: () => [],
    },
    showNav: {
      type: Boolean,
      default: true,
    },
    showLanguageSelector: {
      type: Boolean,
      default: true,
    },
  },
  data() {
    return {
      avatarLoadFailed: false,
    }
  },
  computed: {
    ...mapState(['userInfo', 'successMsg', 'errorMsg']),
    ...mapGetters(['getLogo']),
    showProfileImage() {
      return Boolean(this.userInfo && this.userInfo.profileImage && !this.avatarLoadFailed)
    },
    accountDisplayName() {
      return (this.userInfo && this.userInfo.name) || `${this.t('login.your')} ${this.t('accountMenu.account')}`
    },
    accountInitial() {
      const name = (this.userInfo && (this.userInfo.name || this.userInfo.verifierId)) || ''
      const match = name.trim().match(/[\dA-Za-z]/)
      return match ? match[0].toUpperCase() : 'A'
    },
  },
  watch: {
    'userInfo.profileImage': function resetAvatarLoad() {
      this.avatarLoadFailed = false
    },
  },
  methods: {
    ...mapActions(['setUserTheme']),
    capitalizeFirstLetter,
    clearMsg(statusMessage) {
      this.$store.commit(`set${statusMessage}`, '')
    },
    setThemeMode(dark) {
      if (this.$vuetify.theme.dark === dark) return
      this.setUserTheme(dark ? THEME_DARK_BLACK_NAME : THEME_LIGHT_BLUE_NAME)
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'Navbar.scss';
</style>
