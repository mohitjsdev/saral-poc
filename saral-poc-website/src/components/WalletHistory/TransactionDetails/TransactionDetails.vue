<template>
  <div class="saral-ledger-row" :class="{ 'is-expanded': showDetails }">
    <div class="saral-ledger-row__main" @click="showDetails = !showDetails">
      <div class="col-date">
        <div class="caption font-weight-medium text_1--text tabular-nums">{{ transaction.dateFormatted }}</div>
        <div class="caption-2 text_3--text tabular-nums">{{ transaction.timeFormatted }}</div>
      </div>

      <div class="col-action d-flex align-center">
        <span class="saral-dir-icon mr-2" :class="transaction.action === ACTIVITY_ACTION_SEND ? 'is-send' : 'is-receive'" aria-hidden="true">
          <svg
            v-if="transaction.action === ACTIVITY_ACTION_SEND"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
          >
            <line x1="7" y1="17" x2="17" y2="7" />
            <polyline points="7 7 17 7 17 17" />
          </svg>
          <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <line x1="17" y1="7" x2="7" y2="17" />
            <polyline points="17 17 7 17 7 7" />
          </svg>
        </span>
        <div>
          <div class="caption font-weight-semibold text_1--text d-flex align-center flex-wrap">
            <span>{{ transaction.actionText }}</span>
            <span v-if="transaction.isEtherscan" class="saral-ext-tag ml-2">{{ t('saral.history.external') }}</span>
          </div>
          <div v-if="$vuetify.breakpoint.xsOnly" class="caption-2 text_3--text saral-mono">
            {{
              transaction.action === ACTIVITY_ACTION_SEND
                ? `${t('walletActivity.to')} ${transaction.slicedTo}`
                : `${t('walletActivity.from')} ${transaction.slicedFrom}`
            }}
          </div>
        </div>
      </div>

      <div v-if="!$vuetify.breakpoint.xsOnly" class="col-peer caption text_2--text saral-mono">
        {{ transaction.action === ACTIVITY_ACTION_SEND ? transaction.slicedTo : transaction.slicedFrom }}
      </div>

      <div class="col-amount">
        <div class="caption font-weight-bold text_1--text tabular-nums">
          <span v-if="transaction.type !== CONTRACT_TYPE_ERC721 && transaction.action === ACTIVITY_ACTION_SEND">-</span>
          {{ transaction.totalAmountString }}
        </div>
      </div>

      <div class="col-status text-right">
        <span class="saral-status-pill" :class="statusClass">
          <span class="saral-status-pill__dot" />
          {{ t(transaction.statusText) }}
        </span>
      </div>
    </div>

    <div v-if="showDetails" class="saral-ledger-row__details">
      <div class="saral-detail-grid caption">
        <div class="saral-detail-label">{{ t('walletActivity.startedAt') }}</div>
        <div class="saral-detail-value text_1--text tabular-nums">{{ transaction.timeFormatted }} · {{ transaction.dateFormatted }}</div>

        <div class="saral-detail-label">
          {{ transaction.action === ACTIVITY_ACTION_SEND ? t('walletActivity.sendTo') : t('walletActivity.receiveFrom') }}
        </div>
        <div class="saral-detail-value text_1--text saral-mono" style="word-break: break-all">
          {{ transaction.action === ACTIVITY_ACTION_SEND ? transaction.to : transaction.from }}
        </div>

        <template v-if="transaction.type !== CONTRACT_TYPE_ERC721">
          <div class="saral-detail-label">{{ t('walletActivity.amount') }}</div>
          <div class="saral-detail-value text_1--text tabular-nums">{{ transaction.totalAmountString }}</div>
        </template>

        <div class="saral-detail-label">{{ t('walletActivity.network') }}</div>
        <div class="saral-detail-value">
          <NetworkDisplay :minimal="true" :network="transaction.networkType" :store-network-type="networkType"></NetworkDisplay>
        </div>

        <template v-if="transaction.transaction_hash">
          <div class="saral-detail-label">{{ t('saral.history.txHash') }}</div>
          <div class="saral-detail-value text_2--text saral-mono" style="word-break: break-all">
            {{ transaction.transaction_hash }}
          </div>
        </template>
      </div>

      <div v-if="transaction.etherscanLink" class="d-flex justify-end mt-4">
        <v-btn outlined height="36" class="saral-explorer-btn px-5" :href="transaction.etherscanLink" target="_blank" rel="noreferrer noopener">
          {{ explorerButtonLabel }}
        </v-btn>
      </div>
    </div>
  </div>
</template>

<script>
import { mapState } from 'vuex'

import {
  ACTIVITY_ACTION_RECEIVE,
  ACTIVITY_ACTION_SEND,
  ACTIVITY_STATUS_PENDING,
  ACTIVITY_STATUS_SUCCESSFUL,
  ACTIVITY_STATUS_UNSUCCESSFUL,
  CONTRACT_TYPE_ERC721,
} from '../../../utils/enums'
import NetworkDisplay from '../../helpers/NetworkDisplay'

export default {
  components: {
    NetworkDisplay,
  },
  props: {
    transaction: {
      type: Object,
      default() {
        return {}
      },
    },
  },
  data() {
    return {
      showDetails: false,
      ACTIVITY_ACTION_SEND,
      ACTIVITY_ACTION_RECEIVE,
      ACTIVITY_STATUS_SUCCESSFUL,
      ACTIVITY_STATUS_UNSUCCESSFUL,
      ACTIVITY_STATUS_PENDING,
      CONTRACT_TYPE_ERC721,
    }
  },
  computed: {
    ...mapState(['networkType']),
    statusClass() {
      if (this.transaction.statusText === ACTIVITY_STATUS_SUCCESSFUL) return 'is-success'
      if (this.transaction.statusText === ACTIVITY_STATUS_UNSUCCESSFUL) return 'is-error'
      return 'is-pending'
    },
    explorerButtonLabel() {
      const link = (this.transaction && this.transaction.etherscanLink) || ''
      if (/mstscan\.com/i.test(link)) return this.t('saral.history.viewOn', 'MSTScan')
      if (/bscscan\.com/i.test(link)) return this.t('saral.history.viewOn', 'BscScan')
      if (/etherscan\.io/i.test(link)) return this.t('saral.history.viewOn', 'Etherscan')
      return this.t('walletActivity.viewOnEtherscan')
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'TransactionDetails.scss';
</style>
