<template>
  <div class="d-inline-flex network-chip align-center" :class="[chipClass, minimal ? 'network-chip--minimal' : '']">
    <span class="network-chip__dot" aria-hidden="true"></span>
    <span class="network-chip__name text-clamp-one" :class="{ 'network-chip__name--mobile': $vuetify.breakpoint.xsOnly }">
      {{ $vuetify.breakpoint.xsOnly && !minimal ? shortSelectedNetwork : selectedNetwork }}
    </span>
    <v-icon v-if="showDropdown" x-small class="ml-1 text_3--text">$vuetify.icons.select</v-icon>
  </div>
</template>

<script>
import { MAINNET, SUPPORTED_NETWORK_TYPES } from '../../../utils/enums'

export default {
  props: {
    network: {
      type: String,
      default: '',
    },
    storeNetworkType: {
      type: Object,
      default() {
        return { host: MAINNET, networkName: '', chainId: '' }
      },
    },
    isPlain: {
      type: Boolean,
      default: false,
    },
    minimal: {
      type: Boolean,
      default: false,
    },
    showDropdown: {
      type: Boolean,
      default: false,
    },
  },
  computed: {
    selectedNetwork() {
      if (this.network && SUPPORTED_NETWORK_TYPES[this.network]) {
        return SUPPORTED_NETWORK_TYPES[this.network].networkName
      }

      if (this.storeNetworkType) {
        const { host, networkName } = this.storeNetworkType
        return networkName || host
      }

      return ''
    },
    shortSelectedNetwork() {
      return this.selectedNetwork.replace(' Network', '')
    },
    host() {
      return this.storeNetworkType.host
    },
    isUrlNetwork() {
      return /^((?:http(s)?:\/\/)?([\w-.]+(?:\.[\w-.]+)+|localhost?)[\w!#$&'()*+,./:;=?@[\]~-]+)$/.test(this.selectedNetwork)
    },
    chipClass() {
      const classArray = []
      if (!this.isUrlNetwork && this.host) {
        classArray.push(`network-chip--${this.host.toLowerCase()}`)
      }
      if (this.$vuetify.theme.isDark) classArray.push('theme--dark')
      if (this.isPlain) classArray.push('is-plain')
      return classArray
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'NetworkDisplay.scss';
</style>
