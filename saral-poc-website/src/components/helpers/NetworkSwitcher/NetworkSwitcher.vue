<template>
  <v-menu offset-y>
    <template #activator="{ on, attrs }">
      <div v-bind="attrs" class="d-inline-flex align-center" style="cursor: pointer" v-on="on">
        <NetworkDisplay :network="networkType.networkName" :store-network-type="networkType" show-dropdown></NetworkDisplay>
      </div>
    </template>
    <v-list dense>
      <v-list-item
        v-for="item in availableNetworks"
        :key="item.host"
        :class="{ 'v-list-item--active': networkType && networkType.host === item.host }"
        @click="switchNetwork(item)"
      >
        <v-list-item-title class="caption">{{ item.networkName }}</v-list-item-title>
      </v-list-item>
    </v-list>
  </v-menu>
</template>

<script>
import { mapState } from 'vuex'

import { LOCALHOST, MAINNET, RPC, SUPPORTED_NETWORK_TYPES } from '../../../utils/enums'
import NetworkDisplay from '../NetworkDisplay'

export default {
  name: 'NetworkSwitcher',
  components: { NetworkDisplay },
  computed: {
    ...mapState(['networkType', 'supportedNetworks']),
    availableNetworks() {
      const customRpcs = Object.values(this.supportedNetworks || {}).filter(
        (n) => n && n.host && /^https?:\/\//i.test(n.host) && !SUPPORTED_NETWORK_TYPES[n.host]
      )
      return [...Object.values(SUPPORTED_NETWORK_TYPES), ...customRpcs].filter((n) => n.host !== MAINNET && n.host !== LOCALHOST)
    },
  },
  methods: {
    switchNetwork(network) {
      if (!network || (this.networkType && this.networkType.host === network.host)) return
      const isBuiltIn = Boolean(SUPPORTED_NETWORK_TYPES[network.host])
      this.$store.dispatch('setProviderType', isBuiltIn ? { network } : { network, type: RPC }).catch(() => {})
    },
  },
}
</script>
