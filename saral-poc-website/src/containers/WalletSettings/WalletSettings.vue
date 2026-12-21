<template>
  <v-container class="wallet-settings pt-6" :class="$vuetify.breakpoint.xsOnly ? 'px-3' : ''">
    <div class="d-flex align-center flex-wrap mb-6">
      <div>
        <div class="font-weight-bold text_1--text page-title" :class="$vuetify.breakpoint.width > 390 ? 'display-1' : 'headline'">
          {{ t('walletSettings.settings') }}
        </div>
        <div class="caption text_3--text mt-1">Network, theme, and 3-cluster TSS factor management</div>
      </div>
      <div class="ml-auto mt-2 mt-sm-0">
        <QuickAddress />
      </div>
    </div>

    <v-row>
      <v-col cols="12" md="5">
        <v-card class="pa-5 mb-5">
          <div class="d-flex align-center mb-1">
            <v-icon small class="mr-3 text_2--text">$vuetify.icons.globe</v-icon>
            <div class="font-weight-bold title text_1--text">{{ t('walletSettings.network') }}</div>
          </div>
          <Network />
        </v-card>

        <v-card class="pa-5">
          <div class="d-flex align-center mb-1">
            <v-icon small class="mr-3 text_2--text">$vuetify.icons.server</v-icon>
            <div class="font-weight-bold title text_1--text">{{ t('walletSettings.display') }}</div>
          </div>
          <Display />
        </v-card>
      </v-col>

      <v-col cols="12" md="7">
        <v-card class="pa-5">
          <div class="d-flex align-center mb-1">
            <v-icon small class="mr-3 text_2--text">$vuetify.icons.wallet</v-icon>
            <div class="font-weight-bold title text_1--text">TSS Threshold Wallet</div>
          </div>
          <TssWalletSettings />
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script>
import QuickAddress from '../../components/helpers/QuickAddress'
import Display from '../../components/WalletSettings/Display'
import Network from '../../components/WalletSettings/Network'
import TssWalletSettings from '../../components/WalletSettings/TssWalletSettings'

export default {
  name: 'WalletSettings',
  components: {
    Network,
    QuickAddress,
    Display,
    TssWalletSettings,
  },
  mounted() {
    this.$vuetify.goTo(0)
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletSettings.scss';
</style>
