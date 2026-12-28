<template>
  <v-card
    :flat="$vuetify.breakpoint.smAndDown"
    :color="$vuetify.breakpoint.smAndDown ? ($vuetify.theme.dark ? '#181B1A' : '#FFFFFF') : undefined"
    :width="$vuetify.breakpoint.smAndDown ? '100%' : 380"
    style="max-width: 100vw"
    class="account-menu pa-1"
    :class="{ 'is-mobile': $vuetify.breakpoint.smAndDown }"
  >
    <v-list class="pb-1">
      <v-list-item>
        <v-list-item-avatar class="ml-1 mr-3" size="40">
          <img
            :src="userInfo.profileImage"
            class="align-start"
            :alt="userName"
            onerror="if (!this.src.includes('/images/person.jpeg')) this.src = '/images/person.jpeg';"
          />
        </v-list-item-avatar>
        <v-list-item-content>
          <v-list-item-title class="font-weight-bold subtitle-1 text_1--text text-truncate">
            <span id="account-name" class="torus-account--name">{{ userName }}</span>
          </v-list-item-title>
          <v-list-item-subtitle v-if="userInfo.verifierId" class="caption text_3--text text-truncate">
            {{ userInfo.verifierId }}
          </v-list-item-subtitle>
        </v-list-item-content>
      </v-list-item>
    </v-list>

    <div class="px-3 pb-2">
      <div class="d-flex align-center px-2 py-2" style="cursor: pointer; border-radius: 8px" @click="showWallets = !showWallets">
        <span class="caption font-weight-semibold text_2--text">{{ t('saral.common.wallet') }}</span>
        <v-icon
          small
          class="ml-auto text_3--text"
          :style="{ transform: showWallets ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
        >
          $vuetify.icons.select
        </v-icon>
      </div>
      <v-expand-transition>
        <div v-show="showWallets" class="account-list pt-1">
          <div
            v-for="(acc, index) in wallets"
            :key="acc.address"
            class="d-flex flex-column account-list__item mb-2 pa-3"
            :class="{ active: acc.address === selectedAddress, 'theme--dark': $vuetify.theme.dark }"
            @click="changeAccount(acc.address)"
          >
            <div class="d-flex align-center">
              <div class="mr-2 d-flex align-center">
                <v-icon :class="$vuetify.theme.dark ? 'torusGray1--text' : 'torusFont2--text'" size="16">
                  $vuetify.icons.{{ userIcon(acc.accountType) }}
                </v-icon>
              </div>
              <div class="caption text_1--text font-weight-bold account-list__user-email text-truncate">
                <span>{{ userEmail() }}</span>
              </div>
              <div class="caption ml-auto text_1--text font-weight-bold tabular-nums text-right">
                <span>{{ formatNativeBalance(acc) }}</span>
              </div>
            </div>
            <div class="d-flex align-center mt-2">
              <div class="account-list__address-container" :style="{ maxWidth: $vuetify.breakpoint.xsOnly ? '115px' : '195px' }">
                <div v-if="userId && index === 0" class="account-list__address">{{ userId }}</div>
                <div class="account-list__address saral-mono">{{ slicedAddress(acc.address) }}</div>
              </div>
              <div class="ml-auto d-flex align-center">
                <ShowToolTip :is-btn="true" :address="acc.address" class="mr-1">
                  <v-icon size="13" class="torusFont2--text" v-text="'$vuetify.icons.copy'" />
                </ShowToolTip>
                <ExportQrCode :custom-address="acc.address" class="mr-1">
                  <v-icon class="torusFont2--text" x-small v-text="'$vuetify.icons.qr'" />
                </ExportQrCode>
                <v-btn
                  v-if="etherscanAddressLink(acc.address)"
                  icon
                  small
                  class="etherscan-lnk"
                  :href="etherscanAddressLink(acc.address)"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <v-icon class="torusFont2--text" x-small v-text="'$vuetify.icons.link'" />
                </v-btn>
              </div>
            </div>
          </div>
        </div>
      </v-expand-transition>
    </div>

    <v-divider></v-divider>

    <v-list v-if="$vuetify.breakpoint.smAndDown && showNav" class="py-1">
      <v-list-item v-for="headerItem in headerItems" :id="`${headerItem.name}-link-mobile`" :key="headerItem.name" link router :to="headerItem.route">
        <v-list-item-action class="mr-3">
          <v-icon :size="headerItem.icon === 'transaction' ? 14 : 16" class="text_2--text" v-text="`$vuetify.icons.${headerItem.icon}`" />
        </v-list-item-action>
        <v-list-item-content>
          <v-list-item-title class="body-2 font-weight-medium text_1--text">{{ headerItem.display }}</v-list-item-title>
        </v-list-item-content>
      </v-list-item>
      <v-list-item @click="toggleTheme">
        <v-list-item-action class="mr-3">
          <v-icon size="16" class="text_2--text">$vuetify.icons.server</v-icon>
        </v-list-item-action>
        <v-list-item-content>
          <v-list-item-title class="body-2 font-weight-medium text_1--text">
            {{ $vuetify.theme.dark ? t('saral.common.switchToLight') : t('saral.common.switchToDark') }}
          </v-list-item-title>
        </v-list-item-content>
      </v-list-item>
    </v-list>

    <v-divider v-if="$vuetify.breakpoint.smAndDown"></v-divider>

    <v-list v-if="supportUrl || ($vuetify.breakpoint.smAndDown && showLanguageSelector)" class="py-1">
      <v-list-item v-if="supportUrl" :href="supportUrl" target="_blank" rel="noreferrer noopener">
        <v-list-item-action class="mr-3 justify-center">
          <v-icon size="18" class="text_2--text" v-text="'$vuetify.icons.info'" />
        </v-list-item-action>
        <v-list-item-content class="caption font-weight-bold">{{ t('accountMenu.infoSupport') }}</v-list-item-content>
      </v-list-item>
      <LanguageSelector v-if="$vuetify.breakpoint.smAndDown && showLanguageSelector"></LanguageSelector>
    </v-list>

    <v-divider v-if="supportUrl || ($vuetify.breakpoint.smAndDown && showLanguageSelector)"></v-divider>

    <div class="d-flex justify-end py-3 px-3">
      <v-btn id="logout-btn" text color="error" class="caption font-weight-bold" @click="logout">
        {{ t('accountMenu.logOut') }}
      </v-btn>
    </div>
  </v-card>
</template>

<script>
import { BroadcastChannel } from 'broadcast-channel'
import { mapActions, mapGetters, mapState } from 'vuex'

import config from '../../../config'
import { DISCORD, GITHUB, THEME_DARK_BLACK_NAME, THEME_LIGHT_BLUE_NAME, TWITTER } from '../../../utils/enums'
import { addressSlicer, broadcastChannelOptions, getEtherScanAddressLink, getUserIcon } from '../../../utils/utils'
import ExportQrCode from '../../helpers/ExportQrCode'
import LanguageSelector from '../../helpers/LanguageSelector'
import ShowToolTip from '../../helpers/ShowToolTip'

export default {
  components: {
    ShowToolTip,
    ExportQrCode,
    LanguageSelector,
  },
  props: {
    headerItems: {
      type: [Array, undefined],
      default: undefined,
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
      showWallets: !this.$vuetify.breakpoint.smAndDown,
    }
  },
  computed: {
    ...mapState({
      userInfo: 'userInfo',
      selectedAddress: 'selectedAddress',
      networkType: 'networkType',
      wallet: 'wallet',
    }),
    ...mapGetters({
      wallets: 'walletBalances',
    }),
    supportUrl() {
      return config.supportUrl
    },
    userId() {
      if (this.userInfo.typeOfLogin === DISCORD) {
        return `Discord ID: ${this.userInfo.verifierId.toString()}`
      }
      if (this.userInfo.typeOfLogin === TWITTER) {
        return `Twitter ID: ${this.userInfo.verifierId.toString()}`
      }
      if (this.userInfo.typeOfLogin === GITHUB) {
        return `GitHub ID: ${this.userInfo.verifierId.toString()}`
      }
      return ''
    },
    userName() {
      if (!this.userInfo.name) return this.t('login.your')
      let userName = this.userInfo.name.charAt(0).toUpperCase() + this.userInfo.name.slice(1)
      userName = userName.length > 20 ? userName.split(' ')[0] : userName
      return userName
    },
  },
  methods: {
    ...mapActions(['logOut', 'updateSelectedAddress', 'setUserTheme']),
    slicedAddress(address) {
      return addressSlicer(address)
    },
    formatNativeBalance(acc) {
      const native = acc && acc.finalBalancesArray && acc.finalBalancesArray[0]
      const bal = (native && native.computedBalanceRounded) || '0'
      const sym = (native && native.symbol) || this.networkType.ticker || 'ETH'
      return `${bal} ${sym}`
    },
    toggleTheme() {
      const next = this.$vuetify.theme.dark ? THEME_LIGHT_BLUE_NAME : THEME_DARK_BLACK_NAME
      this.setUserTheme(next)
    },
    etherscanAddressLink(address) {
      return getEtherScanAddressLink(address, this.networkType.host)
    },
    async logout() {
      const urlInstance = new URLSearchParams(window.location.search).get('instanceId')
      if (urlInstance && urlInstance !== '') {
        const bc = new BroadcastChannel(`torus_logout_channel_${urlInstance}`, broadcastChannelOptions)
        await bc.postMessage({ data: { type: 'logout' } })
        bc.close()
      }
      this.logOut()
    },
    async changeAccount(newAddress) {
      this.updateSelectedAddress({ selectedAddress: newAddress })
      const urlInstance = new URLSearchParams(window.location.search).get('instanceId')
      if (urlInstance && urlInstance !== '') {
        const selectedAddressChannel = new BroadcastChannel(`selected_address_channel_${urlInstance}`, broadcastChannelOptions)
        await selectedAddressChannel.postMessage({
          data: {
            name: 'selected_address',
            payload: newAddress,
          },
        })
        selectedAddressChannel.close()
      }
    },
    userIcon(accountType) {
      return getUserIcon(accountType, this.userInfo.typeOfLogin)
    },
    userEmail() {
      return 'Wallet'
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'AccountMenu.scss';
</style>
