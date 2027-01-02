<template>
  <v-container class="wallet-settings pt-4" :class="$vuetify.breakpoint.xsOnly ? 'px-2' : ''">
    <div class="mb-6">
      <div class="d-flex align-center justify-space-between" style="gap: 8px">
        <div
          class="font-weight-bold text_1--text page-title"
          :class="$vuetify.breakpoint.width > 420 ? 'display-1' : $vuetify.breakpoint.width > 360 ? 'title' : 'subtitle-1'"
        >
          {{ t('walletSettings.settings') }}
        </div>
        <div class="ml-auto flex-shrink-0">
          <QuickAddress />
        </div>
      </div>
      <div class="caption text_3--text mt-1">{{ t('saral.settings.subtitle') }}</div>
    </div>

    <v-row>
      <v-col cols="12" md="5">
        <v-card class="mb-5">
          <div class="d-flex align-center px-5 py-4" style="cursor: pointer" @click="openNetwork = !openNetwork">
            <div class="font-weight-semibold title text_1--text">{{ t('walletSettings.network') }}</div>
            <v-icon
              small
              class="ml-auto text_3--text"
              :style="{ transform: openNetwork ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
            >
              $vuetify.icons.select
            </v-icon>
          </div>
          <v-expand-transition>
            <div v-show="openNetwork">
              <v-divider />
              <div class="px-1">
                <Network />
              </div>
            </div>
          </v-expand-transition>
        </v-card>

        <v-card class="mb-5">
          <div class="d-flex align-center px-5 py-4" style="cursor: pointer" @click="openDisplay = !openDisplay">
            <div class="font-weight-semibold title text_1--text">{{ t('walletSettings.display') }}</div>
            <v-icon
              small
              class="ml-auto text_3--text"
              :style="{ transform: openDisplay ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
            >
              $vuetify.icons.select
            </v-icon>
          </div>
          <v-expand-transition>
            <div v-show="openDisplay">
              <v-divider />
              <div class="px-1">
                <Display />
              </div>
            </div>
          </v-expand-transition>
        </v-card>

        <v-card>
          <div class="d-flex align-center px-5 py-4" style="cursor: pointer" @click="openSites = !openSites">
            <div class="font-weight-semibold title text_1--text">Connected Apps</div>
            <v-icon
              small
              class="ml-auto text_3--text"
              :style="{ transform: openSites ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
            >
              $vuetify.icons.select
            </v-icon>
          </div>
          <v-expand-transition>
            <div v-show="openSites">
              <v-divider />
              <ConnectedSites />
            </div>
          </v-expand-transition>
        </v-card>
      </v-col>

      <v-col cols="12" md="7">
        <v-card>
          <div class="d-flex align-center px-5 py-4" style="cursor: pointer" @click="openTss = !openTss">
            <div class="font-weight-semibold title text_1--text">{{ t('saral.settings.walletRecovery') }}</div>
            <v-icon
              small
              class="ml-auto text_3--text"
              :style="{ transform: openTss ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }"
            >
              $vuetify.icons.select
            </v-icon>
          </div>
          <v-expand-transition>
            <div v-show="openTss">
              <v-divider />
              <div class="px-2">
                <TssWalletSettings />
              </div>
            </div>
          </v-expand-transition>
        </v-card>
      </v-col>
    </v-row>
  </v-container>
</template>

<script>
import QuickAddress from '../../components/helpers/QuickAddress'
import ConnectedSites from '../../components/WalletSettings/ConnectedSites'
import Display from '../../components/WalletSettings/Display'
import Network from '../../components/WalletSettings/Network'
import TssWalletSettings from '../../components/WalletSettings/TssWalletSettings'

export default {
  name: 'WalletSettings',
  components: {
    Network,
    QuickAddress,
    Display,
    ConnectedSites,
    TssWalletSettings,
  },
  data() {
    return {
      openNetwork: true,
      openDisplay: true,
      openSites: true,
      openTss: true,
    }
  },
  mounted() {
    this.$vuetify.goTo(0)
    if (this.$vuetify.breakpoint.smAndDown) {
      this.openNetwork = false
      this.openDisplay = false
      this.openTss = false
    }
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletSettings.scss';
</style>
