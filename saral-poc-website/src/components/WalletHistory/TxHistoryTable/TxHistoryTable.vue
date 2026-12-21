<template>
  <div class="activity-table">
    <div v-if="filteredTransactions.length === 0" class="py-12 text-center">
      <div class="body-2 font-weight-medium text_2--text mb-1">No transactions recorded</div>
      <div class="caption text_3--text">Transfers and deposits for this network will appear here.</div>
    </div>

    <template v-else>
      <div v-if="!$vuetify.breakpoint.xsOnly" class="saral-ledger-header">
        <div>Date</div>
        <div>Action</div>
        <div>Counterparty</div>
        <div class="text-right">Amount</div>
        <div class="text-right">Status</div>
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
</style>
