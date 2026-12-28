<template>
  <v-dialog v-model="dialogOpen" max-width="460" :persistent="saving">
    <v-card class="saral-token-modal pa-5 pa-sm-6">
      <div class="d-flex align-center justify-space-between mb-4">
        <div>
          <h3 class="title font-weight-bold text_1--text mb-0" style="line-height: 1.25">
            {{ t('homeToken.addToken') }}
          </h3>
          <div v-if="step === 2" class="caption text_3--text mt-1">{{ t('saral.tokens.previewSubtitle') }}</div>
        </div>
        <v-btn icon small :disabled="saving" :aria-label="t('homeToken.cancel')" @click="close">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </v-btn>
      </div>

      <v-alert v-if="errorMsg" type="error" dense text class="caption mb-4">
        <div class="d-flex align-center justify-space-between flex-wrap" style="gap: 8px">
          <span>{{ errorMsg }}</span>
          <v-btn v-if="canRetryFetch && step === 1" x-small text color="error" @click="lookupTokenMetadata">
            {{ t('saral.tokens.retry') }}
          </v-btn>
        </div>
      </v-alert>

      <!-- Step 1: Enter contract address & auto-fetch metadata -->
      <div v-if="step === 1">
        <div class="caption font-weight-medium text_2--text mb-1">{{ t('saral.tokens.network') }}</div>
        <v-select
          id="add-token-network-select"
          v-model="selectedNetworkHost"
          :items="networkOptions"
          item-text="networkName"
          item-value="host"
          outlined
          dense
          hide-details="auto"
          class="mb-4"
          @change="onNetworkChange"
        />

        <div class="caption font-weight-medium text_2--text mb-1">{{ t('homeToken.contract') }}</div>
        <v-text-field
          id="add-token-contract-input"
          v-model="contractInput"
          outlined
          dense
          clearable
          autocomplete="off"
          :placeholder="t('saral.tokens.contractPlaceholder')"
          :loading="fetching"
          :disabled="saving"
          hide-details="auto"
          class="saral-mono caption mb-3"
          @input="onContractInput"
        />

        <div v-if="fetching" class="d-flex align-center caption text_3--text mb-4">
          <v-progress-circular indeterminate size="14" width="2" class="mr-2" />
          <span>{{ t('saral.tokens.fetching') }}</span>
        </div>

        <v-alert v-if="metadataFetched && needsManualMetadata" type="info" dense text class="caption mb-3">
          {{ t('saral.tokens.metadataFallbackHint') }}
        </v-alert>

        <template v-if="metadataFetched">
          <div class="caption font-weight-medium text_2--text mb-1">{{ t('homeToken.symbol') }}</div>
          <v-text-field
            id="add-token-symbol-input"
            v-model="tokenSymbol"
            outlined
            dense
            :readonly="!symbolEditable"
            :maxlength="MAX_TOKEN_SYMBOL_LENGTH"
            :placeholder="t('saral.tokens.symbolPlaceholder')"
            hide-details="auto"
            class="mb-3"
          />

          <div class="caption font-weight-medium text_2--text mb-1">{{ t('homeToken.name') }}</div>
          <v-text-field
            id="add-token-name-input"
            v-model="tokenName"
            outlined
            dense
            :readonly="!nameEditable"
            :maxlength="MAX_TOKEN_NAME_LENGTH"
            :placeholder="t('saral.tokens.namePlaceholder')"
            hide-details="auto"
            class="mb-3"
          />

          <div class="caption font-weight-medium text_2--text mb-1">{{ t('homeToken.decimal') }}</div>
          <v-text-field
            id="add-token-decimals-input"
            v-model="tokenDecimals"
            outlined
            dense
            type="number"
            min="0"
            :max="MAX_TOKEN_DECIMALS"
            :readonly="!decimalsEditable"
            :placeholder="t('saral.tokens.decimalsPlaceholder')"
            hide-details="auto"
            class="mb-4"
          />
        </template>

        <div class="d-flex justify-end align-center mt-2" style="gap: 8px">
          <v-btn text class="text_2--text" @click="close">
            {{ t('homeToken.cancel') }}
          </v-btn>
          <v-btn id="add-token-next-btn" depressed class="saral-primary-cta px-6" :disabled="!canProceedToPreview" @click="goToPreview">
            {{ t('homeToken.next') }}
          </v-btn>
        </div>
      </div>

      <!-- Step 2: Confirm Preview -->
      <div v-else>
        <div class="saral-preview-card pa-4 mb-4">
          <div class="d-flex align-center justify-space-between mb-3" style="gap: 12px">
            <div class="d-flex align-center" style="min-width: 0">
              <div class="saral-token-avatar mr-3 flex-shrink-0">
                {{ previewInitial }}
              </div>
              <div style="min-width: 0">
                <div class="subtitle-1 font-weight-bold text_1--text text-truncate">
                  {{ cleanSymbol }}
                </div>
                <div class="caption text_3--text text-truncate">
                  {{ cleanName }}
                </div>
              </div>
            </div>
            <div class="text-right flex-shrink-0">
              <div class="caption text_3--text">{{ t('homeToken.balance') }}</div>
              <div class="subtitle-2 font-weight-bold text_1--text tabular-nums">{{ formattedPreviewBalance }} {{ cleanSymbol }}</div>
            </div>
          </div>

          <v-divider class="mb-3" />

          <div class="d-flex align-center justify-space-between caption mb-2">
            <span class="text_3--text">{{ t('saral.tokens.network') }}</span>
            <span class="font-weight-medium text_1--text">{{ selectedNetworkObj ? selectedNetworkObj.networkName : selectedNetworkHost }}</span>
          </div>
          <div class="d-flex align-center justify-space-between caption mb-2">
            <span class="text_3--text">{{ t('homeToken.decimal') }}</span>
            <span class="font-weight-medium text_1--text tabular-nums">{{ parsedDecimals }}</span>
          </div>
          <div class="d-flex align-center justify-space-between caption" style="gap: 8px">
            <span class="text_3--text flex-shrink-0">{{ t('homeToken.contract') }}</span>
            <span class="saral-mono text_1--text text-truncate" :title="resolvedAddress">
              {{ truncatedAddress }}
            </span>
          </div>
        </div>

        <v-alert v-if="isZeroBalance" type="info" dense text class="caption mb-4">
          {{ t('saral.tokens.zeroBalanceNote') }}
        </v-alert>

        <div class="d-flex justify-end align-center mt-2" style="gap: 8px">
          <v-btn text class="text_2--text" :disabled="saving" @click="step = 1">
            {{ t('homeToken.back') }}
          </v-btn>
          <v-btn id="add-token-confirm-btn" depressed class="saral-primary-cta px-6" :loading="saving" @click="confirmAddToken">
            {{ t('homeToken.addToken') }}
          </v-btn>
        </div>
      </div>
    </v-card>
  </v-dialog>
</template>

<script>
import BigNumber from 'bignumber.js'
import { mapActions, mapState } from 'vuex'
import { isAddress, toChecksumAddress } from 'web3-utils'

import {
  fetchErc20MetadataAndBalance,
  formatTokenAmount,
  getSelectableNetworks,
  makeCustomTokenId,
  MAX_TOKEN_DECIMALS,
  MAX_TOKEN_NAME_LENGTH,
  MAX_TOKEN_SYMBOL_LENGTH,
  normalizeNetworkHost,
  parseDecimalsValue,
  resolveRpcUrlForNetwork,
  sanitizeTokenText,
} from '../../../utils/customTokens'

export default {
  name: 'AddTokenModal',
  props: {
    value: {
      type: Boolean,
      default: false,
    },
    initialNetworkHost: {
      type: String,
      default: '',
    },
  },
  data() {
    return {
      MAX_TOKEN_SYMBOL_LENGTH,
      MAX_TOKEN_NAME_LENGTH,
      MAX_TOKEN_DECIMALS,
      step: 1,
      selectedNetworkHost: '',
      contractInput: '',
      resolvedAddress: '',
      tokenSymbol: '',
      tokenName: '',
      tokenDecimals: '',
      symbolEditable: false,
      nameEditable: false,
      decimalsEditable: false,
      rawBalance: '0',
      fetching: false,
      saving: false,
      metadataFetched: false,
      canRetryFetch: false,
      errorMsg: '',
      lookupTimer: null,
      lookupRequestId: 0,
    }
  },
  computed: {
    ...mapState(['networkType', 'supportedNetworks', 'selectedAddress', 'customTokens']),
    dialogOpen: {
      get() {
        return this.value
      },
      set(val) {
        this.$emit('input', val)
      },
    },
    networkOptions() {
      return getSelectableNetworks(this.supportedNetworks)
    },
    selectedNetworkObj() {
      return this.networkOptions.find((item) => item.host === normalizeNetworkHost(this.selectedNetworkHost)) || null
    },
    cleanSymbol() {
      return sanitizeTokenText(this.tokenSymbol, MAX_TOKEN_SYMBOL_LENGTH)
    },
    cleanName() {
      return sanitizeTokenText(this.tokenName, MAX_TOKEN_NAME_LENGTH) || this.cleanSymbol
    },
    parsedDecimals() {
      return parseDecimalsValue(this.tokenDecimals)
    },
    needsManualMetadata() {
      return this.symbolEditable || this.decimalsEditable
    },
    formattedPreviewBalance() {
      return formatTokenAmount(this.rawBalance, this.parsedDecimals ?? 18)
    },
    isZeroBalance() {
      const bn = new BigNumber(this.rawBalance || '0')
      return !bn.isFinite() || bn.isZero()
    },
    previewInitial() {
      return (this.cleanSymbol || 'T').slice(0, 2).toUpperCase()
    },
    truncatedAddress() {
      if (!this.resolvedAddress || this.resolvedAddress.length < 14) return this.resolvedAddress
      return `${this.resolvedAddress.slice(0, 8)}...${this.resolvedAddress.slice(-6)}`
    },
    canProceedToPreview() {
      return (
        this.metadataFetched &&
        !this.fetching &&
        !this.errorMsg &&
        Boolean(this.resolvedAddress) &&
        Boolean(this.cleanSymbol) &&
        this.parsedDecimals !== null
      )
    },
  },
  watch: {
    value(isOpen) {
      if (isOpen) {
        this.resetState()
      } else {
        this.clearLookupTimer()
      }
    },
  },
  beforeDestroy() {
    this.clearLookupTimer()
  },
  methods: {
    ...mapActions(['addCustomTokenLocal']),
    clearLookupTimer() {
      if (this.lookupTimer) {
        clearTimeout(this.lookupTimer)
        this.lookupTimer = null
      }
    },
    resetState() {
      this.clearLookupTimer()
      this.lookupRequestId += 1
      this.step = 1
      const preferred = normalizeNetworkHost(this.initialNetworkHost || (this.networkType && this.networkType.host))
      const matchesPreferred = this.networkOptions.some((n) => n.host === preferred)
      this.selectedNetworkHost = matchesPreferred ? preferred : (this.networkOptions[0] && this.networkOptions[0].host) || ''
      this.contractInput = ''
      this.resetFetchedMetadata()
      this.saving = false
      this.errorMsg = ''
      this.canRetryFetch = false
    },
    resetFetchedMetadata() {
      this.resolvedAddress = ''
      this.tokenSymbol = ''
      this.tokenName = ''
      this.tokenDecimals = ''
      this.symbolEditable = false
      this.nameEditable = false
      this.decimalsEditable = false
      this.rawBalance = '0'
      this.metadataFetched = false
      this.fetching = false
    },
    close() {
      if (this.saving) return
      this.dialogOpen = false
    },
    onNetworkChange() {
      this.errorMsg = ''
      this.canRetryFetch = false
      this.resetFetchedMetadata()
      if ((this.contractInput || '').trim()) {
        this.scheduleLookup()
      }
    },
    onContractInput() {
      this.errorMsg = ''
      this.canRetryFetch = false
      this.resetFetchedMetadata()
      this.scheduleLookup()
    },
    scheduleLookup() {
      this.clearLookupTimer()
      const raw = String(this.contractInput || '').trim()
      if (!raw) return
      if (!isAddress(raw)) {
        this.errorMsg = this.t('homeToken.invalidContractAddress')
        return
      }
      this.lookupTimer = setTimeout(() => {
        this.lookupTokenMetadata()
      }, 350)
    },
    isDuplicateOnSelectedNetwork(address) {
      const targetId = makeCustomTokenId(this.selectedNetworkHost, address)
      return (this.customTokens || []).some((item) => item && item.id === targetId)
    },
    async lookupTokenMetadata() {
      const raw = String(this.contractInput || '').trim()
      if (!isAddress(raw)) {
        this.errorMsg = this.t('homeToken.invalidContractAddress')
        return
      }
      const checksumAddress = toChecksumAddress(raw)
      if (this.isDuplicateOnSelectedNetwork(checksumAddress)) {
        this.errorMsg = this.t('homeToken.duplicateToken')
        return
      }
      const rpcUrl = resolveRpcUrlForNetwork(this.selectedNetworkObj || this.selectedNetworkHost, this.supportedNetworks)
      if (!rpcUrl) {
        this.errorMsg = this.t('saral.tokens.rpcError')
        this.canRetryFetch = true
        return
      }

      const requestId = this.lookupRequestId + 1
      this.lookupRequestId = requestId
      this.fetching = true
      this.errorMsg = ''
      this.canRetryFetch = false

      try {
        const result = await fetchErc20MetadataAndBalance({
          rpcUrl,
          contractAddress: checksumAddress,
          userAddress: this.selectedAddress,
        })
        if (requestId !== this.lookupRequestId) return

        this.resolvedAddress = result.tokenAddress
        this.tokenSymbol = result.symbol || ''
        this.tokenName = result.name || ''
        this.tokenDecimals = result.decimals !== null ? String(result.decimals) : ''
        this.symbolEditable = !result.symbol
        this.nameEditable = !result.name
        this.decimalsEditable = result.decimals === null
        this.rawBalance = result.balance || '0'
        this.metadataFetched = true
      } catch (error) {
        if (requestId !== this.lookupRequestId) return
        if (error && error.code === 'NOT_CONTRACT') {
          this.errorMsg = this.t('saral.tokens.notContract')
        } else if (error && error.code === 'NOT_ERC20') {
          this.errorMsg = this.t('saral.tokens.notErc20')
        } else if (error && error.code === 'INVALID_ADDRESS') {
          this.errorMsg = this.t('homeToken.invalidContractAddress')
        } else {
          this.errorMsg = this.t('saral.tokens.rpcError')
          this.canRetryFetch = true
        }
      } finally {
        if (requestId === this.lookupRequestId) {
          this.fetching = false
        }
      }
    },
    goToPreview() {
      this.errorMsg = ''
      if (!this.cleanSymbol) {
        this.errorMsg = this.t('saral.tokens.invalidSymbol')
        return
      }
      if (this.parsedDecimals === null) {
        this.errorMsg = this.t('saral.tokens.invalidDecimals')
        return
      }
      if (this.isDuplicateOnSelectedNetwork(this.resolvedAddress)) {
        this.errorMsg = this.t('homeToken.duplicateToken')
        return
      }
      this.step = 2
    },
    async confirmAddToken() {
      if (this.saving) return
      this.saving = true
      this.errorMsg = ''
      try {
        const netHost = normalizeNetworkHost(this.selectedNetworkHost)
        const tokenId = makeCustomTokenId(netHost, this.resolvedAddress)
        const saved = await this.addCustomTokenLocal({
          id: tokenId,
          network: netHost,
          chainId: (this.selectedNetworkObj && this.selectedNetworkObj.chainId) || '',
          tokenAddress: this.resolvedAddress,
          name: this.cleanName,
          symbol: this.cleanSymbol,
          decimals: this.parsedDecimals,
          logo: 'eth-badge.svg',
          balance: this.rawBalance,
        })
        this.$emit('added', {
          ...saved,
          networkHost: netHost,
          networkName: (this.selectedNetworkObj && this.selectedNetworkObj.networkName) || netHost,
          networkObj: this.selectedNetworkObj,
          erc20: true,
          balance: this.rawBalance,
        })
        this.dialogOpen = false
      } catch (error) {
        if (error && error.code === 'DUPLICATE_TOKEN') {
          this.errorMsg = this.t('homeToken.duplicateToken')
        } else {
          this.errorMsg = error?.message || this.t('navBar.snackFailCustomTokenAdd')
        }
      } finally {
        this.saving = false
      }
    },
  },
}
</script>

<style lang="scss" scoped>
.saral-token-modal {
  border-radius: 16px !important;
}

.saral-preview-card {
  border-radius: 12px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.02);
}

.theme--dark .saral-preview-card {
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
}

.saral-token-avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  background: rgba(15, 81, 50, 0.12);
  color: #0f5132;
}

.theme--dark .saral-token-avatar {
  background: rgba(110, 231, 135, 0.16);
  color: #6ee787;
}

.saral-primary-cta {
  border-radius: 10px !important;
  background: #0f5132 !important;
  color: #ffffff !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover:not(:disabled) {
    background: #146c43 !important;
  }

  &:disabled {
    opacity: 0.45 !important;
  }
}

.theme--dark .saral-primary-cta {
  background: #6ee787 !important;
  color: #0b1f13 !important;

  &:hover:not(:disabled) {
    background: #86ef9b !important;
  }
}
</style>
