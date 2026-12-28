<template>
  <v-container class="wallet-activity pt-4" :class="$vuetify.breakpoint.xsOnly ? 'px-2' : ''">
    <div class="d-flex flex-column flex-md-row align-start align-md-center mb-6">
      <div>
        <div class="text_1--text font-weight-bold page-title" :class="$vuetify.breakpoint.width > 390 ? 'display-1' : 'headline'">
          {{ t('walletActivity.transactionActivities') }}
        </div>
        <!-- prettier-ignore -->
        <div class="caption text_3--text mt-1">
          {{ subtitleParts[0] }}<span class="font-weight-semibold text_2--text">{{ networkType.networkName }}</span>{{ subtitleParts[1] }}
        </div>
      </div>
      <div class="ml-md-auto d-flex align-center flex-wrap mt-3 mt-md-0" style="gap: 6px; max-width: 100%">
        <NetworkSwitcher class="flex-shrink-0" />
        <v-menu offset-y>
          <template #activator="{ on }">
            <div class="d-flex align-center filter-selector px-2 px-sm-3" v-on="on">
              <v-icon x-small class="text_3--text mr-1 mr-sm-2">$vuetify.icons.activities</v-icon>
              <span class="text_1--text caption text-sm-body-2 font-weight-medium mr-1 mr-sm-2 text-truncate">{{ t(selectedAction) }}</span>
              <v-icon class="text_3--text" small>$vuetify.icons.select</v-icon>
            </div>
          </template>
          <v-card flat class="pa-1">
            <v-list min-width="180" dense>
              <v-list-item-group color="torusBrand1">
                <v-list-item
                  v-for="actionType in actionTypes"
                  :key="actionType.value"
                  :class="selectedAction === actionType.value ? 'active' : ''"
                  @click="selectedAction = actionType.value"
                >
                  <v-list-item-content>
                    <v-list-item-title>{{ actionType.text }}</v-list-item-title>
                  </v-list-item-content>
                </v-list-item>
              </v-list-item-group>
            </v-list>
          </v-card>
        </v-menu>

        <v-menu offset-y>
          <template #activator="{ on }">
            <div class="d-flex align-center filter-selector px-2 px-sm-3" v-on="on">
              <v-icon class="text_3--text mr-1 mr-sm-2" small>$vuetify.icons.calendar</v-icon>
              <span class="text_1--text caption text-sm-body-2 font-weight-medium mr-1 mr-sm-2 text-truncate">{{ t(selectedPeriod) }}</span>
              <v-icon class="text_3--text" small>$vuetify.icons.select</v-icon>
            </div>
          </template>
          <v-card flat class="pa-1">
            <v-list min-width="180" dense>
              <v-list-item-group color="torusBrand1">
                <v-list-item
                  v-for="period in periods"
                  :key="period.value"
                  :class="selectedPeriod === period.value ? 'active' : ''"
                  @click="selectedPeriod = period.value"
                >
                  <v-list-item-content>
                    <v-list-item-title>{{ period.text }}</v-list-item-title>
                  </v-list-item-content>
                </v-list-item>
              </v-list-item-group>
            </v-list>
          </v-card>
        </v-menu>

        <v-btn
          id="refresh-activity-btn"
          outlined
          small
          :icon="$vuetify.breakpoint.xsOnly"
          class="torus-btn1"
          :class="$vuetify.breakpoint.xsOnly ? 'flex-shrink-0' : 'px-3'"
          style="height: 36px; min-width: 36px"
          :loading="loadingTx"
          :aria-label="t('saral.common.refresh')"
          @click="fetchExplorerTx"
        >
          <v-icon :left="!$vuetify.breakpoint.xsOnly" :small="$vuetify.breakpoint.xsOnly" :x-small="!$vuetify.breakpoint.xsOnly">
            $vuetify.icons.refresh
          </v-icon>
          <span v-if="!$vuetify.breakpoint.xsOnly">{{ t('saral.common.refresh') }}</span>
        </v-btn>
      </div>
    </div>

    <v-alert v-if="explorerError" type="warning" dense text border="left" class="mb-4 body-2">
      <div class="d-flex align-center flex-wrap">
        <span>{{ explorerError }}</span>
        <v-btn x-small text color="warning" class="font-weight-bold ml-auto" @click="fetchExplorerTx">{{ t('saral.common.retry') }}</v-btn>
      </div>
    </v-alert>

    <v-card class="saral-ledger-card">
      <div v-if="loadingTx && calculatedFinalTx.length === 0" class="py-12 text-center">
        <v-progress-circular indeterminate color="torusBrand1" size="28" width="2.5" class="mb-3" />
        <div class="caption text_3--text">{{ t('saral.history.loading') }}</div>
      </div>
      <TxHistoryTable v-else :selected-action="selectedAction" :selected-period="selectedPeriod" :transactions="paginatedTx" />
      <div
        v-if="calculatedFinalTx.length > pageSize"
        class="d-flex flex-column flex-sm-row align-center justify-sm-space-between px-4 py-3"
        style="gap: 8px"
      >
        <span class="caption text_3--text">{{ t('saral.history.showing', paginationStart, paginationEnd, calculatedFinalTx.length) }}</span>
        <v-pagination v-model="currentPage" :length="totalPages" :total-visible="5" color="torusBrand1" circle />
      </div>
    </v-card>
  </v-container>
</template>

<script>
import { mapState } from 'vuex'
import { fromWei, toBN } from 'web3-utils'

import NetworkSwitcher from '../../components/helpers/NetworkSwitcher'
import TxHistoryTable from '../../components/WalletHistory/TxHistoryTable'
import {
  ACTIVITY_ACTION_ALL,
  ACTIVITY_ACTION_RECEIVE,
  ACTIVITY_ACTION_SEND,
  ACTIVITY_ACTION_TOPUP,
  ACTIVITY_PERIOD_ALL,
  ACTIVITY_PERIOD_MONTH_ONE,
  ACTIVITY_PERIOD_MONTH_SIX,
  ACTIVITY_PERIOD_WEEK_ONE,
  ACTIVITY_STATUS_PENDING,
  ACTIVITY_STATUS_SUCCESSFUL,
  ACTIVITY_STATUS_UNSUCCESSFUL,
  CONTRACT_INTERACTION_KEY,
  CONTRACT_TYPE_ERC20,
  CONTRACT_TYPE_ERC721,
  CONTRACT_TYPE_ETH,
  DEPLOY_CONTRACT_ACTION_KEY,
  MAINNET,
  TOKEN_METHOD_APPROVE,
} from '../../utils/enums'
import { getExplorerApiConfig } from '../../utils/networkExplorer'
import { formatDate, formatPastTx } from '../../utils/utils'

export default {
  name: 'WalletHistory',
  components: { NetworkSwitcher, TxHistoryTable },
  data() {
    return {
      selectedAction: ACTIVITY_ACTION_ALL,
      selectedPeriod: ACTIVITY_PERIOD_ALL,
      explorerTx: [],
      loadingTx: false,
      explorerError: '',
      currentPage: 1,
      pageSize: 10,
    }
  },
  computed: {
    ...mapState({
      pastTx: 'pastTransactions',
      etherscanTx: (state) => (state.networkType.host === MAINNET ? state.etherscanTx : []),
      networkType: 'networkType',
      selectedAddress: 'selectedAddress',
    }),
    subtitleParts() {
      return this.tParts('saral.history.subtitle')
    },
    actionTypes() {
      return [
        { text: this.t(ACTIVITY_ACTION_ALL), value: ACTIVITY_ACTION_ALL },
        { text: this.t(ACTIVITY_ACTION_SEND), value: ACTIVITY_ACTION_SEND },
        { text: this.t(ACTIVITY_ACTION_RECEIVE), value: ACTIVITY_ACTION_RECEIVE },
      ]
    },
    periods() {
      return [
        { text: this.t(ACTIVITY_PERIOD_ALL), value: ACTIVITY_PERIOD_ALL },
        { text: this.t(ACTIVITY_PERIOD_WEEK_ONE), value: ACTIVITY_PERIOD_WEEK_ONE },
        { text: this.t(ACTIVITY_PERIOD_MONTH_ONE), value: ACTIVITY_PERIOD_MONTH_ONE },
        { text: this.t(ACTIVITY_PERIOD_MONTH_SIX), value: ACTIVITY_PERIOD_MONTH_SIX },
      ]
    },
    calculatedFinalTx() {
      const currentHost = this.networkType && this.networkType.host
      const scopedPastTx = (this.pastTx || []).filter((tx) => !tx.networkType || !currentHost || tx.networkType === currentHost)
      let finalTx = [...this.explorerTx, ...this.etherscanTx, ...scopedPastTx]
      finalTx = finalTx.reduce((accumulator, x) => {
        x.actionIcon = this.getIcon(x)
        x.actionText = this.getActionText(x)
        x.statusText = this.getStatusText(x.status)
        x.dateFormatted = formatDate(x.date)
        x.timeFormatted = this.formatTime(x.date)
        const dedupeKey = (x.transaction_hash || x.etherscanLink || '').toLowerCase()
        if (!dedupeKey || accumulator.findIndex((y) => (y.transaction_hash || y.etherscanLink || '').toLowerCase() === dedupeKey) === -1) {
          accumulator.push(x)
        }
        return accumulator
      }, [])
      return finalTx.sort((a, b) => b.date - a.date) || []
    },
    totalPages() {
      return Math.max(1, Math.ceil(this.calculatedFinalTx.length / this.pageSize))
    },
    paginatedTx() {
      const start = (this.currentPage - 1) * this.pageSize
      return this.calculatedFinalTx.slice(start, start + this.pageSize)
    },
    paginationStart() {
      if (this.calculatedFinalTx.length === 0) return 0
      return (this.currentPage - 1) * this.pageSize + 1
    },
    paginationEnd() {
      return Math.min(this.currentPage * this.pageSize, this.calculatedFinalTx.length)
    },
  },
  watch: {
    selectedAction() {
      this.currentPage = 1
    },
    selectedPeriod() {
      this.currentPage = 1
    },
    'networkType.host': function onNetworkChange() {
      this.currentPage = 1
      this.fetchExplorerTx()
    },
    'networkType.blockExplorer': function onExplorerChange() {
      this.currentPage = 1
      this.fetchExplorerTx()
    },
    selectedAddress() {
      this.currentPage = 1
      this.fetchExplorerTx()
    },
  },
  mounted() {
    this.$vuetify.goTo(0)
    this.fetchExplorerTx()
  },
  methods: {
    async fetchExplorerTx() {
      const explorer = getExplorerApiConfig(this.networkType)
      if (!explorer || !this.selectedAddress) {
        this.explorerTx = []
        this.explorerError = ''
        return
      }
      this.loadingTx = true
      this.explorerError = ''
      try {
        const lowerAddr = this.selectedAddress.toLowerCase()
        let rawList = []
        if (explorer.provider === 'moralis') {
          const url = `${explorer.apiUrl}/${encodeURIComponent(this.selectedAddress)}?chain=${encodeURIComponent(explorer.chain)}&order=DESC&limit=50`
          const res = await fetch(url, {
            headers: {
              Accept: 'application/json',
              'X-API-Key': explorer.apiKey,
            },
          })
          if (!res.ok) throw new Error(`Explorer returned HTTP ${res.status}`)
          const json = await res.json()
          rawList = (Array.isArray(json?.result) ? json.result : []).map((tx) => ({
            value: tx.value || '0',
            timeStampMs: tx.block_timestamp ? new Date(tx.block_timestamp).getTime() : 0,
            from: tx.from_address || '',
            to: tx.to_address || '',
            hash: tx.hash || '',
            status: String(tx.receipt_status) === '0' ? 'failed' : 'confirmed',
            input: tx.input || '',
            contractAddress: tx.receipt_contract_address || '',
          }))
        } else {
          const params = new URLSearchParams({
            module: 'account',
            action: 'txlist',
            address: this.selectedAddress,
            sort: 'desc',
          })
          if (explorer.provider === 'etherscan_v2') {
            params.set('chainid', String(explorer.chainId))
            params.set('apikey', explorer.apiKey)
          }
          const res = await fetch(`${explorer.apiUrl}?${params.toString()}`)
          if (!res.ok) throw new Error(`Explorer returned HTTP ${res.status}`)
          const json = await res.json()
          if (
            explorer.provider === 'etherscan_v2' &&
            json?.status === '0' &&
            typeof json?.result === 'string' &&
            !/no transactions/i.test(json.result)
          ) {
            throw new Error(json.result)
          }
          rawList = (Array.isArray(json?.result) ? json.result : []).map((tx) => ({
            value: tx.value || '0',
            timeStampMs: Number(tx.timeStamp || 0) * 1000,
            from: tx.from || '',
            to: tx.to || '',
            hash: tx.hash || '',
            status: tx.isError === '0' && tx.txreceipt_status !== '0' ? 'confirmed' : 'failed',
            input: tx.input || '',
            contractAddress: tx.contractAddress || '',
          }))
        }

        this.explorerTx = rawList.map((tx) =>
          formatPastTx(
            {
              type: CONTRACT_TYPE_ETH,
              type_image_link: 'n/a',
              type_name: explorer.ticker,
              symbol: explorer.ticker,
              total_amount: tx.value ? fromWei(toBN(tx.value)) : '0',
              created_at: tx.timeStampMs || 0,
              from: tx.from,
              to: tx.to,
              transaction_hash: tx.hash,
              network: explorer.network,
              status: tx.status,
              isEtherscan: true,
              input: tx.input,
              contract_address: tx.contractAddress,
            },
            lowerAddr
          )
        )
      } catch {
        this.explorerTx = []
        this.explorerError = this.t('saral.history.explorerError', this.networkType.networkName)
      } finally {
        this.loadingTx = false
      }
    },
    getStatusText(status) {
      switch (status) {
        case 'rejected':
        case 'denied':
        case 'unapproved':
        case 'failed':
          return ACTIVITY_STATUS_UNSUCCESSFUL
        case 'confirmed':
        case 'completed':
        case 'complete':
        case 'success':
          return ACTIVITY_STATUS_SUCCESSFUL
        case 'pending':
        case 'submitted':
        case 'processing':
          return ACTIVITY_STATUS_PENDING
        default:
          return ''
      }
    },
    getActionText(activity) {
      if (activity.type === CONTRACT_TYPE_ERC721) return `${this.t(activity.action)} ${activity.type_name}`
      if (activity.type === CONTRACT_TYPE_ERC20) return `${this.t(activity.action)} ${activity.type_name}`
      if (activity.type === CONTRACT_INTERACTION_KEY) return this.t('walletActivity.contractInteraction')
      if (activity.type === DEPLOY_CONTRACT_ACTION_KEY) return this.t('walletActivity.contractDeployment')
      if (activity.transaction_category === TOKEN_METHOD_APPROVE) return this.t('walletActivity.approved')
      return this.t(activity.action)
    },
    getIcon(activity) {
      if (activity.action === ACTIVITY_ACTION_TOPUP) {
        return `provider-${activity.type_image_link}.svg`
      }
      if (activity.type === CONTRACT_TYPE_ERC721) {
        return activity.type_image_link
      }
      if (activity.type === CONTRACT_TYPE_ERC20) {
        return activity.type_image_link
      }
      return 'eth.svg'
    },
    formatTime(date) {
      return new Date(date).toTimeString().slice(0, 8)
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletHistory.scss';
</style>
