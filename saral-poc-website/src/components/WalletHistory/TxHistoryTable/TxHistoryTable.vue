<template>
  <div class="activity-table">
    <div v-if="filteredTransactions.length === 0" class="py-14 px-4 text-center saral-empty-state">
      <div class="saral-empty-icon-wrap">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1z" />
          <path d="M8 7h8" />
          <path d="M8 11h8" />
          <path d="M8 15h5" />
        </svg>
      </div>
      <div class="subtitle-1 font-weight-bold text_1--text mb-2">{{ t('saral.history.emptyTitle') }}</div>
      <div class="body-2 text_3--text saral-empty-desc mx-auto mb-6">
        {{ t('saral.history.emptyDesc', networkName) }}
      </div>
      <div class="d-flex align-center justify-center flex-wrap" style="gap: 12px">
        <v-btn depressed class="saral-send-cta px-5" height="40" @click="$router.push('/wallet/transfer').catch(() => {})">
          <svg
            class="mr-2"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
          {{ t('saral.common.sendSymbol', nativeSymbol) }}
        </v-btn>
        <v-btn outlined class="saral-back-btn torus-btn1 px-5" height="40" @click="$router.push('/wallet/home').catch(() => {})">
          {{ t('saral.history.backToHome') }}
        </v-btn>
      </div>
    </div>

    <template v-else>
      <div v-if="!$vuetify.breakpoint.xsOnly" class="saral-ledger-header">
        <div>{{ t('saral.history.date') }}</div>
        <div>{{ t('saral.history.action') }}</div>
        <div>{{ t('saral.history.counterparty') }}</div>
        <div>{{ t('saral.history.amount') }}</div>
        <div class="text-right">{{ t('saral.history.status') }}</div>
      </div>

      <v-data-iterator
        :disable-pagination="$vuetify.breakpoint.xsOnly"
        :items="filteredTransactions"
        item-key="id"
        :items-per-page.sync="itemsPerPage"
        :page.sync="page"
        hide-default-footer
      >
        <template #default="props">
          <TransactionDetails v-for="transaction in props.items" :key="transaction.transaction_hash || transaction.id" :transaction="transaction" />
        </template>
      </v-data-iterator>

      <div v-if="!$vuetify.breakpoint.xsOnly && pageCount > 1" class="text-center py-4 border-top">
        <v-pagination
          v-model="page"
          class="activity-pagination"
          prev-icon="$vuetify.icons.page_prev"
          next-icon="$vuetify.icons.page_next"
          :length="pageCount"
          color="torusBrand1"
        ></v-pagination>
      </div>
    </template>
  </div>
</template>

<script>
import { mapState } from 'vuex'

import { ACTIVITY_ACTION_ALL, ACTIVITY_PERIOD_ALL, ACTIVITY_PERIOD_MONTH_ONE, ACTIVITY_PERIOD_WEEK_ONE } from '../../../utils/enums'
import TransactionDetails from '../TransactionDetails'

export default {
  components: {
    TransactionDetails,
  },
  props: {
    transactions: {
      type: Array,
      default() {
        return []
      },
    },
    selectedAction: {
      type: String,
      default: '',
    },
    selectedPeriod: {
      type: String,
      default: '',
    },
  },
  data() {
    return {
      page: 1,
      itemsPerPage: 10,
      expanded: [],
      pagination: {},
      defaultSort: 'date',
    }
  },
  computed: {
    ...mapState(['networkType']),
    networkName() {
      return (this.networkType && this.networkType.networkName) || this.t('saral.history.thisNetwork')
    },
    nativeSymbol() {
      return (this.networkType && this.networkType.ticker) || 'ETH'
    },
    showFooter() {
      return this.transactions && this.transactions.length > 5
    },
    pageCount() {
      return Math.ceil(this.filteredTransactions.length / this.itemsPerPage)
    },
    oneWeekAgoDate() {
      const minDate = new Date()
      return minDate.setDate(minDate.getDate() - 7)
    },
    oneMonthAgoDate() {
      const minDate = new Date()
      return minDate.setMonth(minDate.getMonth() - 1)
    },
    sixMonthAgoDate() {
      const minDate = new Date()
      return minDate.setMonth(minDate.getMonth() - 6)
    },
    filteredTransactions() {
      const selectedAction = this.selectedAction === ACTIVITY_ACTION_ALL ? '' : this.selectedAction
      const regExAction = new RegExp(selectedAction, 'i')

      return this.transactions.filter((item) => {
        let isScoped = false
        if (this.selectedPeriod === ACTIVITY_PERIOD_ALL) {
          isScoped = true
        } else {
          let minDate
          const itemDate = new Date(item.date)
          if (this.selectedPeriod === ACTIVITY_PERIOD_WEEK_ONE) {
            minDate = this.oneWeekAgoDate
          } else if (this.selectedPeriod === ACTIVITY_PERIOD_MONTH_ONE) {
            minDate = this.oneMonthAgoDate
          } else {
            minDate = this.sixMonthAgoDate
          }
          isScoped = minDate <= itemDate.getTime()
        }

        if (item.action) {
          return item.action.match(regExAction) && isScoped
        }
        return isScoped
      })
    },
  },
  methods: {
    changeSort(column) {
      if (this.pagination.sortBy === column) {
        this.pagination.descending = !this.pagination.descending
      } else {
        this.pagination.sortBy = column
        this.pagination.descending = false
      }
    },
    rowClicked(item) {
      if (this.expanded.includes(item)) {
        this.expanded = []
      } else {
        this.expanded = [item]
      }
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'TxHistoryTable.scss';

.saral-empty-icon-wrap {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  margin: 0 auto 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.05);
  color: #64748b;
}

.theme--dark .saral-empty-icon-wrap {
  background: rgba(255, 255, 255, 0.06);
  color: #a3b3aa;
}

.saral-empty-desc {
  max-width: 390px;
  line-height: 1.5;
}

.saral-send-cta {
  border-radius: 10px !important;
  background: #0f5132 !important;
  color: #ffffff !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover {
    background: #146c43 !important;
  }
}

.theme--dark .saral-send-cta {
  background: #6ee787 !important;
  color: #0b1f13 !important;

  &:hover {
    background: #86ef9b !important;
  }
}

.saral-back-btn {
  border-radius: 10px !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;
}
</style>
