<template>
  <div :class="$vuetify.breakpoint.xsOnly ? 'pt-5' : 'py-5 px-4'">
    <v-form ref="networkForm" v-model="formValid" lazy-validation @submit.prevent="">
      <div class="body-2 mb-2">{{ t('walletSettings.selectNetwork') }}</div>
      <v-layout wrap>
        <v-flex xs12>
          <v-select
            id="select-network"
            v-model="selectedNetwork"
            class="select-network-container gmt-network-change"
            outlined
            :items="networks"
            item-text="networkName"
            item-value="host"
            return-object
            append-icon="$vuetify.icons.select"
            :aria-label="t('saral.common.selectNetwork')"
            @change="changeNetwork"
          >
            <template #selection="{ item }">
              <div class="d-flex align-center" style="min-width: 0">
                <span v-if="item.host === RPC_HOST" class="saral-rpc-icon-dot mr-2 flex-shrink-0" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </span>
                <img
                  v-else
                  :src="getNetworkLogoSrc(item)"
                  width="20"
                  height="20"
                  class="mr-2 flex-shrink-0"
                  style="object-fit: contain; border-radius: 50%"
                  onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                  :alt="item.networkName"
                />
                <span class="text-truncate">{{ item.networkName }}</span>
              </div>
            </template>
            <template #item="{ item }">
              <div class="d-flex align-center py-1" style="min-width: 0">
                <span v-if="item.host === RPC_HOST" class="saral-rpc-icon-dot mr-3 flex-shrink-0" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </span>
                <img
                  v-else
                  :src="getNetworkLogoSrc(item)"
                  width="22"
                  height="22"
                  class="mr-3 flex-shrink-0"
                  style="object-fit: contain; border-radius: 50%"
                  onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                  :alt="item.networkName"
                />
                <span class="text-truncate">{{ item.networkName }}</span>
              </div>
            </template>
          </v-select>
        </v-flex>
      </v-layout>

      <template v-if="isRPCSelected">
        <v-flex xs12>
          <v-text-field
            v-model="rpc.networkName"
            :placeholder="t('walletSettings.enterNetworkName')"
            :rules="[rules.required]"
            outlined
          ></v-text-field>
        </v-flex>

        <v-flex xs12>
          <v-text-field
            v-model="rpc.host"
            :placeholder="t('walletSettings.enterRpc')"
            :rules="[rules.required, rules.validUrl]"
            outlined
          ></v-text-field>
        </v-flex>

        <v-flex xs12>
          <v-text-field v-model="rpc.chainId" :placeholder="t('walletSettings.enterChainId')" outlined></v-text-field>
        </v-flex>

        <v-flex xs12>
          <v-text-field v-model="rpc.ticker" :placeholder="t('walletSettings.enterSymbol')" outlined></v-text-field>
        </v-flex>

        <v-flex xs12>
          <v-text-field v-model="rpc.blockExplorer" :placeholder="t('walletSettings.enterBlockExplorer')" outlined></v-text-field>
        </v-flex>

        <v-flex xs12>
          <v-text-field v-model="rpc.logoUrl" :placeholder="t('saral.settings.logoUrlPlaceholder')" :rules="[rules.validOptionalUrl]" outlined>
            <template v-if="rpc.logoUrl && isValidHttpUrl(rpc.logoUrl)" #append>
              <img
                :src="rpc.logoUrl.trim()"
                width="22"
                height="22"
                style="object-fit: contain; border-radius: 50%"
                onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                :alt="t('saral.settings.logoPreview')"
              />
            </template>
          </v-text-field>
        </v-flex>

        <v-flex xs12 :class="!$vuetify.breakpoint.xsOnly ? 'pl-2' : ''">
          <v-layout>
            <v-spacer></v-spacer>
            <v-flex xs4>
              <v-tooltip bottom :disabled="formValid">
                <template #activator="{ on }">
                  <span v-on="on">
                    <v-btn
                      large
                      class="torus-btn1 py-1"
                      :class="$store.state.whiteLabel.isActive ? 'white--text' : 'torusBrand1--text'"
                      :color="$store.state.whiteLabel.isActive ? 'torusBrand1' : ''"
                      block
                      :disabled="!formValid"
                      depressed
                      @click="setRPC"
                    >
                      {{ t('walletSettings.save') }}
                    </v-btn>
                  </span>
                </template>
                <span>{{ t('walletSettings.resolveErrors') }}</span>
              </v-tooltip>
            </v-flex>
          </v-layout>
        </v-flex>
      </template>
    </v-form>
  </div>
</template>

<script>
import { BroadcastChannel } from 'broadcast-channel'
import log from 'loglevel'
import { mapState } from 'vuex'

import config from '../../../config'
import { LOCALHOST, MAINNET, RPC, RPC_DISPLAY_NAME, SUPPORTED_NETWORK_TYPES } from '../../../utils/enums'
import { broadcastChannelOptions, isValidHttpUrl } from '../../../utils/utils'

export default {
  name: 'NetworkSettings',
  data() {
    return {
      RPC_HOST: RPC,
      logosUrl: config.logosUrl,
      selectedNetwork: {},
      rpc: { chainId: '', networkName: '', host: '', blockExplorer: '', ticker: '', logoUrl: '' },
      formValid: true,
      rules: {
        required: (value) => !!value || this.t('saral.common.required'),
        validUrl: (value) => isValidHttpUrl(value) || this.t('saral.settings.invalidRpcUrl'),
        validOptionalUrl: (value) => !value || !value.trim() || isValidHttpUrl(value.trim()) || this.t('saral.settings.invalidLogoUrl'),
      },
    }
  },
  computed: {
    ...mapState(['networkType', 'supportedNetworks']),
    networks() {
      const customRpcs = Object.values(this.supportedNetworks).filter(
        (n) => n && n.host && /^https?:\/\//i.test(n.host) && !SUPPORTED_NETWORK_TYPES[n.host]
      )
      const list = [...Object.values(SUPPORTED_NETWORK_TYPES), ...customRpcs].filter((n) => n.host !== MAINNET && n.host !== LOCALHOST)
      return [
        ...list,
        {
          networkName: RPC_DISPLAY_NAME,
          host: RPC,
          chainId: '',
          blockExplorer: '',
          ticker: '',
        },
      ]
    },
    isRPCSelected() {
      return this.selectedNetwork.host === RPC
    },
  },
  mounted() {
    this.selectedNetwork = this.networkType
    this.rpc = {
      ...this.networkType,
      logoUrl: this.networkType && /^https?:\/\//i.test(this.networkType.logo || '') ? this.networkType.logo : '',
    }
  },
  methods: {
    isValidHttpUrl,
    getNetworkLogoSrc(item) {
      if (!item) return `${this.logosUrl}/eth-badge.svg`
      const canonical = SUPPORTED_NETWORK_TYPES[item.host] && SUPPORTED_NETWORK_TYPES[item.host].logo
      const logo = canonical || item.logo || 'eth-badge.svg'
      if (/^https?:\/\//i.test(logo) || logo.startsWith('data:')) return logo
      return `${this.logosUrl}/${logo}`
    },
    showNotification(success) {
      this.$store.dispatch(
        success ? 'setSuccessMessage' : 'setErrorMessage',
        success ? 'walletSettings.updatedProvider' : 'walletSettings.somethingWrong'
      )
    },
    changeNetwork(value) {
      if (value && value.host === RPC) {
        this.rpc = { chainId: '', networkName: '', host: '', blockExplorer: '', ticker: '', logoUrl: '' }
      } else if (value && value.host !== RPC) {
        const payload = { network: this.selectedNetwork }
        this.$store
          .dispatch('setProviderType', payload)
          .then(() => {
            this.sendToIframe(payload)
            this.showNotification(true)
          })
          .catch((error) => {
            this.showNotification(false)
            log.error(error)
          })
      }
    },
    setRPC() {
      if (this.$refs.networkForm.validate()) {
        const logoUrl = (this.rpc.logoUrl || '').trim()
        const cleanRpc = {
          chainId: this.rpc.chainId || 1,
          networkName: this.rpc.networkName,
          host: this.rpc.host.trim(),
          blockExplorer: this.rpc.blockExplorer || '',
          ticker: this.rpc.ticker || 'ETH',
          tickerName: this.rpc.ticker || this.rpc.networkName || 'ETH',
          logo: logoUrl || 'eth-badge.svg',
        }
        const payload = { network: cleanRpc, type: RPC }
        this.$store
          .dispatch('setProviderType', payload)
          .then(() => {
            this.selectedNetwork = this.networks.find((x) => x.host === cleanRpc.host) || cleanRpc
            this.showNotification(true)
            this.sendToIframe(payload)
          })
          .catch((error) => {
            this.showNotification(false)
            log.error(error)
          })
      }
    },
    async sendToIframe(payload) {
      const urlInstance = new URLSearchParams(window.location.search).get('instanceId')
      if (urlInstance && urlInstance !== '') {
        const providerChangeChannel = new BroadcastChannel(`provider_change_${urlInstance}`, broadcastChannelOptions)
        await providerChangeChannel.postMessage({
          data: {
            name: 'provider_change',
            payload,
          },
        })
        providerChangeChannel.close()
      }
    },
  },
}
</script>

<style lang="scss" scoped>
.saral-rpc-icon-dot {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed rgba(15, 81, 50, 0.4);
  color: #0f5132;
  background: rgba(15, 81, 50, 0.06);
}

.theme--dark .saral-rpc-icon-dot {
  border-color: rgba(110, 231, 135, 0.45);
  color: #6ee787;
  background: rgba(110, 231, 135, 0.1);
}
</style>
