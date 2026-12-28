<template>
  <v-container class="wallet-transfer pt-4" :class="$vuetify.breakpoint.xsOnly ? 'px-2 mobile-view' : ''">
    <div class="d-flex align-center flex-wrap mb-6">
      <div>
        <div class="font-weight-bold text_1--text page-title" :class="$vuetify.breakpoint.width > 390 ? 'display-1' : 'headline'">
          {{ t('walletTransfer.transferDetails') }}
        </div>
        <div class="caption text_3--text mt-1">{{ t('saral.transfer.subtitle') }}</div>
      </div>
      <div v-if="tssState.initialized" class="ml-auto mt-2 mt-sm-0">
        <QuickAddress />
      </div>
    </div>

    <v-card v-if="!tssState.initialized" id="transfer-no-tss-card" flat class="saral-no-wallet-card pa-6 pa-sm-7">
      <div class="title font-weight-bold text_1--text mb-2">{{ t('saral.transfer.noWalletTitle') }}</div>
      <p class="body-2 text_2--text mb-6" style="line-height: 1.5">
        {{ t('saral.transfer.noWalletDesc') }}
      </p>
      <v-btn
        id="transfer-go-home-btn"
        depressed
        height="42"
        class="saral-go-home-btn px-7"
        @click="$router.push({ name: 'walletHome' }).catch(() => {})"
      >
        {{ t('saral.transfer.goHome') }}
      </v-btn>
    </v-card>

    <v-row v-else>
      <v-col v-if="contractType !== CONTRACT_TYPE_ERC721 && $vuetify.breakpoint.smAndDown" cols="12" class="pb-2">
        <v-card class="pa-5">
          <div class="d-flex align-center">
            <span class="saral-section-label">{{ t('walletTransfer.accountBalance') }}</span>
            <div class="ml-auto">
              <NetworkSwitcher />
            </div>
          </div>
          <div class="d-flex mt-3">
            <ComponentLoader v-if="!weiBalanceLoaded || !tokenDataLoaded" class="mt-2" />
            <div v-else class="d-flex align-baseline">
              <span id="account-balance" class="display-2 text_1--text tabular-nums mr-2">
                {{ selectedItem && selectedItem.computedBalanceRounded }}
              </span>
              <span class="title text_3--text">{{ selectedItem && selectedItem.symbol }}</span>
            </div>
          </div>
        </v-card>
      </v-col>
      <v-col cols="12" md="7">
        <v-form ref="form" v-model="formValid" lazy-validation aria-autocomplete="off" autocomplete="off" @submit.prevent="sendCoin">
          <v-card class="form-container pa-6" :class="$vuetify.breakpoint.xsOnly ? 'mobile pa-4' : ''">
            <v-layout wrap>
              <v-flex xs12>
                <div class="body-2 mb-2">{{ t('walletTransfer.selectItem') }}</div>
                <div v-if="selectedItemDisplay">
                  <v-menu transition="slide-y-transition" bottom>
                    <template #activator="{ on }">
                      <v-chip class="select-coin" label large :outlined="$vuetify.theme.dark" v-on="on">
                        <img
                          v-if="selectedItemDisplay.logo"
                          :src="resolveAssetLogo(selectedItemDisplay.logo)"
                          width="20"
                          height="20"
                          class="mr-2 flex-shrink-0"
                          style="object-fit: contain; border-radius: 50%"
                          onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                          :alt="selectedItemDisplay.name"
                        />
                        <span class="select-coin-name">{{ selectedItemDisplay.name }}</span>
                        <div class="flex-grow-1 text-right pr-2">
                          <v-icon right>$vuetify.icons.select</v-icon>
                        </div>
                      </v-chip>
                    </template>
                    <v-list class="select-item-list">
                      <v-list-item v-for="token in allNetworkNativeItems" :key="token.id" class="select-coin-eth" @click="selectNetworkAsset(token)">
                        <v-list-item-icon class="mr-2">
                          <img
                            :src="resolveAssetLogo(token.logo)"
                            width="22"
                            height="22"
                            style="object-fit: contain; border-radius: 50%"
                            onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                            :alt="token.name"
                          />
                        </v-list-item-icon>
                        <v-list-item-content>
                          <v-list-item-title class="body-2 d-flex align-center justify-space-between">
                            <span>{{ token.name }} ({{ token.symbol }})</span>
                            <span class="caption text_3--text ml-3 tabular-nums">
                              {{ token.computedBalanceRounded }} {{ token.symbol }} · {{ token.networkName }}
                            </span>
                          </v-list-item-title>
                        </v-list-item-content>
                      </v-list-item>
                      <v-divider v-if="allNetworkTokenItems.length > 0" class="mx-3"></v-divider>
                      <v-subheader v-if="allNetworkTokenItems.length > 0" class="body-2">
                        <v-icon small left class="mr-2">$vuetify.icons.token</v-icon>
                        {{ t('walletTransfer.tokens') }}
                      </v-subheader>
                      <v-list-item v-for="token in allNetworkTokenItems" :key="token.id" @click="selectNetworkAsset(token)">
                        <v-list-item-icon class="ml-8 mr-1">
                          <img
                            :src="resolveAssetLogo(token.logo)"
                            width="22"
                            height="22"
                            style="object-fit: contain; border-radius: 50%"
                            onerror="if (!this.src.includes('images/logos/eth-badge.svg')) this.src = '/images/logos/eth-badge.svg';"
                            :alt="token.name"
                          />
                        </v-list-item-icon>
                        <v-list-item-content>
                          <v-list-item-title class="body-2 d-flex align-center justify-space-between">
                            <span>{{ token.name }} ({{ token.symbol }})</span>
                            <span class="caption text_3--text ml-3 tabular-nums">
                              {{ token.computedBalanceRounded }} {{ token.symbol }} · {{ token.networkName }}
                            </span>
                          </v-list-item-title>
                        </v-list-item-content>
                      </v-list-item>
                      <v-divider class="mx-3"></v-divider>
                      <v-subheader v-if="collectibles.length > 0" class="body-2">
                        <v-icon small left class="mr-2">$vuetify.icons.collectibles</v-icon>
                        {{ t('walletTransfer.collectibles') }}
                      </v-subheader>
                      <v-list-item v-for="collectible in collectibles" :key="collectible.address" @click="selectedItemChanged(collectible.address)">
                        <v-list-item-icon class="ml-8 mr-1">
                          <img :src="collectible.logo" height="20px" :alt="`${collectible.name} Logo`" />
                        </v-list-item-icon>
                        <v-list-item-content>
                          <v-list-item-title class="body-2">{{ collectible.name }}</v-list-item-title>
                        </v-list-item-content>
                      </v-list-item>
                      <v-list-item id="transfer-add-custom-token-item" @click="addTokenModalOpen = true">
                        <v-list-item-icon class="ml-4 mr-2">
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2.2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                        </v-list-item-icon>
                        <v-list-item-content>
                          <v-list-item-title class="body-2 font-weight-medium">{{ t('saral.tokens.addCustomShortcut') }}</v-list-item-title>
                        </v-list-item-content>
                      </v-list-item>
                    </v-list>
                  </v-menu>
                </div>
              </v-flex>
              <v-flex xs12 mt-6>
                <div class="body-2 mb-2">{{ t('walletTransfer.transferMode') }}</div>
                <v-layout wrap class="mx-n2">
                  <v-flex xs12 sm8 class="recipient-address-container px-2">
                    <v-combobox
                      id="recipient-address"
                      ref="contactSelected"
                      :name="randomName"
                      class="recipient-address"
                      :class="{ hasQrError: qrErrorMsg !== '' }"
                      :value="contactSelected"
                      :items="contactList"
                      :placeholder="verifierPlaceholder"
                      required
                      :rules="[contactRule, rules.contactRequired, ensRule, unstoppableDomainsRule]"
                      outlined
                      item-text="name"
                      item-value="value"
                      :aria-label="t('saral.transfer.recipientAddress')"
                      :return-object="false"
                      @input="contactChanged"
                    >
                      <template v-if="apiStreamSupported" #append>
                        <v-btn
                          icon
                          small
                          color="torusBrand1"
                          :title="t('saral.common.scanQr')"
                          tabindex="-1"
                          :aria-label="t('saral.common.scanQr')"
                          @click="startQrScanning"
                        >
                          <v-icon small>$vuetify.icons.scan</v-icon>
                        </v-btn>
                      </template>
                      <template #message="props">
                        {{ t(props.message) }}
                      </template>
                    </v-combobox>
                    <v-dialog v-model="showQrScanner" width="600" @click:outside="closeQRScanner">
                      <div v-if="showQrScanner" class="qr-scan-container">
                        <QrcodeStream :camera="camera" :style="camera === 'off' && { display: 'none' }" @decode="onDecodeQr" @init="onInit" />
                        <v-btn
                          class="close-btn"
                          icon
                          :aria-label="t('saral.common.closeQrScanner')"
                          :title="t('saral.common.closeQrScanner')"
                          @click="closeQRScanner"
                        >
                          <v-icon>$vuetify.icons.close</v-icon>
                        </v-btn>
                      </div>
                    </v-dialog>
                    <div v-if="qrErrorMsg !== ''" class="v-text-field__details torus-hint">
                      <div class="v-messages">
                        <div class="v-messages__wrapper">
                          <div class="v-messages__message d-flex error--text px-3">{{ qrErrorMsg }}</div>
                        </div>
                      </div>
                    </div>
                  </v-flex>
                  <v-flex xs12 sm4 class="recipient-verifier-container px-2">
                    <v-select
                      id="recipient-verifier"
                      v-model="selectedVerifier"
                      outlined
                      append-icon="$vuetify.icons.select"
                      :items="verifierOptions"
                      item-text="name"
                      item-value="value"
                      :rules="[rules.contactRequired]"
                      :aria-label="t('saral.transfer.recipientType')"
                      @blur="verifierChangedManual"
                    >
                      <template #selection="{ item }">
                        <div class="v-select__selection v-select__selection--comma">
                          {{ t(item.name) }}
                        </div>
                      </template>
                      <template #item="{ item }">{{ t(item.name) }}</template>
                      <template #message="props">
                        {{ t(props.message) }}
                      </template>
                    </v-select>
                  </v-flex>
                </v-layout>
              </v-flex>
              <v-flex xs12 class="you-send-container">
                <div class="mb-2">
                  <span class="body-2">{{ t('walletTransfer.youSend') }}</span>
                  <a
                    v-if="contractType !== CONTRACT_TYPE_ERC721 && !isSendAll"
                    id="send-all-btn"
                    class="float-right torusBrand1--text body-2"
                    @click="sendAll"
                  >
                    {{ t('walletTransfer.sendAll') }}
                  </a>
                  <a v-if="isSendAll" id="send-all-reset-btn" class="float-right torusBrand1--text body-2" @click="resetSendAll">
                    {{ t('walletTransfer.reset') }}
                  </a>
                </div>
                <v-select
                  v-if="contractType === CONTRACT_TYPE_ERC721"
                  v-model="assetSelected"
                  :items="collectibleSelected.assets"
                  outlined
                  item-text="name"
                  append-icon="$vuetify.icons.select"
                  return-object
                  :aria-label="t('saral.transfer.assetSelector')"
                >
                  <template #prepend-inner>
                    <img :src="assetSelected.image" height="24px" :alt="assetSelected.name" />
                  </template>
                  <template #item="{ item }">
                    <img class="mr-2" :src="item.image" height="24px" :alt="item.name" />
                    {{ item.name }}
                  </template>
                </v-select>
                <v-text-field
                  v-if="contractType !== CONTRACT_TYPE_ERC721"
                  id="you-send"
                  ref="youSend"
                  type="number"
                  outlined
                  required
                  :value="displayAmount"
                  :readonly="isSendAll"
                  :rules="[rules.required, lesserThan, moreThanZero]"
                  :aria-label="t('saral.transfer.amountYouSend')"
                  :error-messages="sendAmountError"
                  class="tabular-nums"
                  @change="onChangeDisplayAmount"
                >
                  <template #append>
                    <span id="coin-mode-btn" class="send-mode active">
                      {{ (selectedItem && selectedItem.symbol) || networkType.ticker }}
                    </span>
                  </template>
                  <template #message="props">
                    {{ $refs.youSend && $refs.youSend.errorBucket.length === 0 ? props.message : t(props.message) }}
                  </template>
                </v-text-field>
              </v-flex>
              <TransactionSpeedSelect
                :reset-speed="resetSpeed"
                :symbol="contractType !== CONTRACT_TYPE_ERC721 ? selectedItem.symbol : networkType.ticker"
                :contract-type="contractType"
                :network-ticker="networkType.ticker"
                :gas="gas"
                :display-amount="displayAmount"
                :selected-currency="selectedCurrency"
                :currency-multiplier="getCurrencyTokenRate"
                :currency-multiplier-eth="currencyMultiplier"
                :nonce="nonce"
                :network-host="networkType.host"
                @onSelectSpeed="onSelectSpeed"
              />
              <v-flex xs12 class="mt-2">
                <v-divider class="mb-4" />
                <div class="d-flex align-baseline justify-space-between mb-5">
                  <span class="caption font-weight-medium text_2--text">{{ t('walletTransfer.totalCost') }}</span>
                  <span class="headline text_1--text tabular-nums">
                    {{
                      contractType === CONTRACT_TYPE_ERC721
                        ? `${getEthAmount(gas, activeGasPrice)} ${networkType.ticker}`
                        : `${totalCost || 0} ${totalCostSuffix || networkType.ticker}`
                    }}
                  </span>
                </div>
                <v-btn
                  id="wallet-transfer-submit"
                  large
                  block
                  depressed
                  color="torusBrand1"
                  :loading="isPreparingTransfer || isSendingTransfer"
                  :disabled="!formValid || speedSelected === '' || selectedVerifier === '' || isPreparingTransfer || isSendingTransfer"
                  class="white--text gmt-wallet-transfer"
                  @click="onTransferClick"
                >
                  {{ isSendingTransfer ? 'Sending...' : t('walletTransfer.transfer') }}
                </v-btn>
                <v-dialog v-model="confirmDialog" max-width="375" persistent>
                  <TransferConfirm
                    :converted-verifier-id="convertedVerifierId"
                    :to-address="toEthAddress"
                    :to-verifier-id="toAddress"
                    :to-verifier="selectedVerifier"
                    :from-address="selectedAddress"
                    :from-verifier-id="userInfo.verifierId"
                    :from-verifier="fromVerifier"
                    :network-type="networkType"
                    :converted-amount="
                      convertedAmount
                        ? `~ ${convertedAmount} ${
                            !!toggle_exclusive ? (contractType === CONTRACT_TYPE_ERC721 ? '' : selectedItem.symbol) : selectedCurrency
                          }`
                        : ''
                    "
                    :display-amount="`${displayAmount} ${
                      !toggle_exclusive ? (contractType === CONTRACT_TYPE_ERC721 ? '' : selectedItem.symbol) : selectedCurrency
                    }`"
                    :asset-selected="contractType === CONTRACT_TYPE_ERC721 ? assetSelected : {}"
                    :is-non-fungible-token="contractType === CONTRACT_TYPE_ERC721"
                    :speed-selected="timeTaken"
                    :transaction-fee="gasPriceInCurrency"
                    :transaction-fee-eth="getEthAmount(gas, activeGasPrice)"
                    :selected-currency="selectedCurrency"
                    :send-eth-to-contract-error="sendEthToContractError"
                    :total-cost="`${totalCost || 0} ${totalCostSuffix}`"
                    :total-cost-converted="convertedTotalCost ? convertedTotalCostDisplay : `~ 0 ${selectedCurrency}`"
                    :total-cost-bn="totalCostBn"
                    :item-balance="selectedItemBalance"
                    :contract-type="contractType"
                    :eth-balance="ethBalance"
                    @onClose="confirmDialog = false"
                    @onConfirm="sendCoin"
                  ></TransferConfirm>
                </v-dialog>
              </v-flex>
            </v-layout>
          </v-card>
        </v-form>
      </v-col>
      <v-col v-if="contractType !== CONTRACT_TYPE_ERC721 && !$vuetify.breakpoint.smAndDown" cols="12" md="5">
        <v-card class="pa-6">
          <div class="d-flex align-center">
            <span class="saral-section-label">{{ t('walletTransfer.accountBalance') }}</span>
            <div class="ml-auto">
              <NetworkSwitcher />
            </div>
          </div>
          <div class="d-flex mt-4 mb-5">
            <ComponentLoader v-if="!weiBalanceLoaded || !tokenDataLoaded" class="mt-2" />
            <div v-else class="d-flex align-baseline">
              <span id="account-balance" class="display-2 text_1--text tabular-nums mr-2">
                {{ selectedItem && selectedItem.computedBalanceRounded }}
              </span>
              <span class="title text_3--text">{{ selectedItem && selectedItem.symbol }}</span>
            </div>
          </div>
          <v-divider class="mb-4" />
          <div class="d-flex align-center justify-space-between caption mb-2">
            <span class="text_3--text">{{ t('saral.transfer.network') }}</span>
            <span class="font-weight-medium text_1--text">{{ networkType.networkName }}</span>
          </div>
          <div class="d-flex align-center justify-space-between caption mb-2">
            <span class="text_3--text">{{ t('saral.transfer.estimatedFee') }}</span>
            <span class="font-weight-medium text_1--text tabular-nums">
              {{ getEthAmount(gas, activeGasPrice).toString() }} {{ networkType.ticker }}
            </span>
          </div>
          <div class="d-flex align-center justify-space-between caption">
            <span class="text_3--text">{{ t('saral.transfer.signingMode') }}</span>
            <span class="font-weight-medium text_1--text">{{ t('saral.common.wallet') }}</span>
          </div>
        </v-card>
      </v-col>
    </v-row>
    <v-dialog v-model="isSendingTransfer" max-width="375" persistent>
      <v-card id="transfer-sending-modal" class="pa-8 text-center">
        <v-progress-circular indeterminate color="torusBrand1" size="52" width="4" class="mb-5" />
        <div class="headline font-weight-bold text_1--text mb-2">{{ t('saral.transfer.sendingTitle') }}</div>
        <p class="body-2 text_2--text mb-0">{{ t('saral.transfer.sendingDesc', networkType.networkName || t('saral.transfer.theNetwork')) }}</p>
      </v-card>
    </v-dialog>
    <v-dialog v-model="messageModalShow" max-width="375" persistent>
      <MessageModal
        :detail-text="messageModalDetails.replace(/\{time\}/gi, timeTaken)"
        go-to="walletHistory"
        :modal-type="messageModalType"
        :title="messageModalTitle"
        @onClose="messageModalShow = false"
      >
        <template v-if="selectedVerifier === TWITTER && messageModalType === MESSAGE_MODAL_TYPE_SUCCESS" #link>
          <div class="mb-4">
            <div class="mb-4 text_2--text body-2">{{ t('walletTransfer.transferShare') }}</div>
            <v-btn text class="share-btn" :href="tweetData" target="_blank">
              <v-icon size="20" class="mr-1">$vuetify.icons.twitter</v-icon>
              <span class="body-2 font-weight-bold">{{ t('saral.transfer.tweet') }}</span>
            </v-btn>
          </div>
        </template>
      </MessageModal>
    </v-dialog>
    <AddTokenModal v-model="addTokenModalOpen" @added="onCustomTokenAdded" />
  </v-container>
</template>

<script>
import randomId from '@chaitanyapotti/random-id'
import BigNumber from 'bignumber.js'
import erc721TransferABI from 'human-standard-collectible-abi'
import erc20TransferABI from 'human-standard-token-abi'
import log from 'loglevel'
import { QrcodeStream } from 'vue-qrcode-reader'
import { mapGetters, mapState } from 'vuex'
import { isAddress, toChecksumAddress } from 'web3-utils'

import TransferConfirm from '../../components/Confirm/TransferConfirm'
import ComponentLoader from '../../components/helpers/ComponentLoader'
import NetworkSwitcher from '../../components/helpers/NetworkSwitcher'
import QuickAddress from '../../components/helpers/QuickAddress'
import TransactionSpeedSelect from '../../components/helpers/TransactionSpeedSelect'
import AddTokenModal from '../../components/WalletHome/AddTokenModal'
import MessageModal from '../../components/WalletTransfer/MessageModal'
import config from '../../config'
import torus from '../../torus'
import { formatTokenAmount } from '../../utils/customTokens'
import {
  CONTRACT_TYPE_ERC20,
  CONTRACT_TYPE_ERC721,
  CONTRACT_TYPE_ETH,
  ENS,
  ETH,
  GITHUB,
  GOOGLE,
  MESSAGE_MODAL_TYPE_FAIL,
  MESSAGE_MODAL_TYPE_SUCCESS,
  OLD_ERC721_LIST,
  RPC,
  TWITTER,
  UNSTOPPABLE_DOMAINS,
} from '../../utils/enums'
import { get } from '../../utils/httpHelpers'
import { fetchAllNetworkAssets } from '../../utils/multiNetworkAssets'
import { apiStreamSupported, getEtherScanHashLink, getUserIcon, getVerifierOptions, significantDigits, validateVerifierId } from '../../utils/utils'

export default {
  name: 'WalletTransfer',
  components: {
    TransactionSpeedSelect,
    MessageModal,
    QrcodeStream,
    ComponentLoader,
    TransferConfirm,
    QuickAddress,
    NetworkSwitcher,
    AddTokenModal,
  },
  data() {
    return {
      sendEthToContractError: false,
      contractType: CONTRACT_TYPE_ETH,
      isContract: false,
      collectibleSelected: {},
      assetSelected: {},
      tokenAddress: '0x',
      toEthAddress: '',
      amount: new BigNumber('0'),
      displayAmount: new BigNumber('0'),
      convertedAmount: '',
      contactSelected: '',
      toAddress: '',
      formValid: false,
      ensError: '',
      unstoppableDomainsError: '',
      toggle_exclusive: 0,
      gas: new BigNumber('21000'),
      activeGasPrice: new BigNumber('0'),
      gasPriceInCurrency: new BigNumber('0'),
      isFastChecked: false,
      speedSelected: '',
      totalCost: '',
      totalCostBn: new BigNumber('0'),
      timeTaken: '',
      convertedTotalCost: '',
      resetSpeed: false,
      hasCustomGasLimit: false,
      qrErrorMsg: '',
      autoSelectVerifier: true,
      selectedVerifier: ETH,
      rules: {
        required: (value) => !!value || 'walletTransfer.required',
        contactRequired: (value) => !!value || 'walletTransfer.required',
      },
      nodeDetails: {},
      messageModalShow: false,
      messageModalType: '',
      messageModalTitle: '',
      messageModalDetails: '',
      isSendAll: false,
      confirmDialog: false,
      CONTRACT_TYPE_ETH,
      CONTRACT_TYPE_ERC20,
      CONTRACT_TYPE_ERC721,
      logosUrl: config.logosUrl,
      sendAmountError: '',
      convertedVerifierId: '',
      existingTwitterAccount: false,
      TWITTER,
      etherscanLink: '',
      MESSAGE_MODAL_TYPE_SUCCESS,
      nonce: -1,
      camera: 'off',
      showQrScanner: false,
      isPreparingTransfer: false,
      isSendingTransfer: false,
      allNetworkAssets: { nativeItems: [], tokenItems: [] },
      selectedExternalAsset: null,
      addTokenModalOpen: false,
    }
  },
  computed: {
    ...mapGetters({
      tokenBalances: 'tokenBalances',
      collectibles: 'collectibleBalances',
      currencyMultiplier: 'currencyMultiplier',
      contacts: 'filteredContacts',
    }),
    ...mapState([
      'selectedCurrency',
      'weiBalanceLoaded',
      'tokenDataLoaded',
      'currencyData',
      'tokenRates',
      'selectedAddress',
      'userInfo',
      'networkType',
      'supportedNetworks',
      'tokenData',
      'customTokens',
      'customTokenBalances',
      'wallet',
      'tssState',
    ]),
    verifierOptions() {
      return getVerifierOptions().filter((verifier) => verifier.value === ETH)
    },
    randomName() {
      return `torus-${torus.instanceId}`
    },
    finalBalancesArray() {
      return this.tokenBalances.finalBalancesArray || []
    },
    finalBalancesArrayTokens() {
      return this.tokenBalances.finalBalancesArray.filter((token) => token.tokenAddress !== '0x') || []
    },
    finalBalancesArrayEthOnly() {
      return this.tokenBalances.finalBalancesArray.filter((token) => token.tokenAddress === '0x') || []
    },
    allNetworkNativeItems() {
      return this.allNetworkAssets.nativeItems.length > 0 ? this.allNetworkAssets.nativeItems : this.finalBalancesArrayEthOnly
    },
    allNetworkTokenItems() {
      return this.allNetworkAssets.tokenItems.length > 0 ? this.allNetworkAssets.tokenItems : this.finalBalancesArrayTokens
    },
    selectedItem() {
      return (
        this.finalBalancesArray.find((x) => x.tokenAddress === this.selectedTokenAddress) ||
        (this.selectedExternalAsset &&
        this.selectedExternalAsset.networkHost === this.networkType.host &&
        this.selectedExternalAsset.tokenAddress.toLowerCase() === this.selectedTokenAddress.toLowerCase()
          ? this.selectedExternalAsset
          : undefined)
      )
    },
    selectedItemDisplay() {
      if (this.contractType !== CONTRACT_TYPE_ERC721) return this.selectedItem

      return this.collectibleSelected
    },
    selectedTokenAddress() {
      if (this.tokenAddress === '0x' || !isAddress(this.tokenAddress)) return '0x'
      return toChecksumAddress(this.tokenAddress)
    },
    getCurrencyTokenRate() {
      let tokenRateMultiplierNumber = 1
      if (this.contractType === CONTRACT_TYPE_ERC20) tokenRateMultiplierNumber = this.tokenRates[this.selectedTokenAddress.toLowerCase()] || 0
      const tokenRateMultiplier = new BigNumber(tokenRateMultiplierNumber)
      return this.currencyMultiplier.times(tokenRateMultiplier)
    },
    convertedTotalCostDisplay() {
      return `~ ${significantDigits(this.convertedTotalCost)} ${this.selectedCurrency}`
    },
    currencyBalanceDisplay() {
      // = 390.00 USD
      // USD 4,138.16
      const getNumber = this.selectedItem.currencyBalance.split(' ')[1]
      return `= ${getNumber} ${this.selectedCurrency}`
    },
    totalCostSuffix() {
      return this.contractType === CONTRACT_TYPE_ETH ? (this.toggle_exclusive === 0 ? this.selectedItem.symbol : this.selectedCurrency) : ''
    },
    verifierPlaceholder() {
      return this.selectedVerifier
        ? `${this.t('walletSettings.enter')} ${this.t(this.verifierOptions.find((verifier) => verifier.value === this.selectedVerifier).name)}`
        : ''
    },
    contactList() {
      return this.contacts.reduce((mappedObject, contact) => {
        if (contact.verifier === this.selectedVerifier || this.selectedVerifier === '') {
          mappedObject.push({
            name: `${contact.name} (${contact.contact})`,
            value: contact.contact,
            verifier: contact.verifier,
          })
        }
        return mappedObject
      }, [])
    },
    newContact() {
      if (!this.contactSelected) return false

      const targetContact = this.contactSelected
      const addressFound = this.contactList.find((contact) => contact.value.toLowerCase() === targetContact.toLowerCase())
      return addressFound === undefined
    },
    tweetData() {
      const share = new URL('https://twitter.com/intent/tweet')
      const selectedAsset = this.contractType === CONTRACT_TYPE_ERC721 ? this.assetSelected.name : this.selectedItem.symbol
      const amount = `${this.contractType === CONTRACT_TYPE_ERC721 ? '' : this.displayAmount} ${
        !this.toggle_exclusive ? selectedAsset : this.selectedCurrency
      }`
      const message = this.t('walletTransfer.transferTweet')
        .replace(/{address}/gi, this.toAddress)
        .replace(/{amount}/gi, amount)
      share.searchParams.append('text', message)
      return share.href
    },
    ethBalance() {
      const ethBalance = this.tokenBalances.finalBalancesArray.find((token) => token.tokenAddress === '0x')
      return (ethBalance && ethBalance.computedBalance) || new BigNumber(0)
    },
    selectedItemBalance() {
      return (this.selectedItem && this.selectedItem.computedBalance) || new BigNumber(0)
    },
    fromVerifier() {
      const accountType = this.wallet[this.selectedAddress]?.accountType || ''
      return getUserIcon(accountType, this.userInfo.typeOfLogin)
    },
    apiStreamSupported() {
      return apiStreamSupported()
    },
  },
  watch: {
    selectedAddress(newValue, oldValue) {
      if (newValue !== oldValue && this.toEthAddress) this.calculateGas(this.toEthAddress)
    },
    customTokens: {
      deep: true,
      handler() {
        this.loadAllNetworkAssets()
      },
    },
    customTokenBalances: {
      deep: true,
      handler(nextBalances) {
        if (!nextBalances || !Array.isArray(this.allNetworkAssets.tokenItems) || this.allNetworkAssets.tokenItems.length === 0) return
        const updatedItems = this.allNetworkAssets.tokenItems.map((item) => {
          if (!item || !item.isCustom) return item
          const key = item.customTokenId || item.id
          if (!key || !Object.prototype.hasOwnProperty.call(nextBalances, key)) return item
          const raw = String(nextBalances[key])
          if (raw === String(item.balance)) return item
          const decimals = item.decimals === undefined || item.decimals === null ? 18 : Number(item.decimals)
          const num = new BigNumber(raw).dividedBy(new BigNumber(10).pow(decimals))
          return {
            ...item,
            balance: raw,
            computedBalance: num.isFinite() ? num : new BigNumber(0),
            computedBalanceRounded: formatTokenAmount(raw, decimals),
          }
        })
        this.allNetworkAssets = { ...this.allNetworkAssets, tokenItems: updatedItems }
      },
    },
  },
  mounted() {
    if (Object.prototype.hasOwnProperty.call(this.$route.query, 'to')) {
      this.toAddress = this.$route.query.to
      this.setSelectedVerifierFromToAddress(this.toAddress)
    } else {
      this.toAddress = ''
    }

    this.setRandomId()

    this.contactSelected = this.toAddress

    this.$watch('collectibles', (newValue, oldValue) => {
      if (newValue !== oldValue && newValue?.length > 0) {
        this.updateFieldsBasedOnRoute()
        this.loadAllNetworkAssets()
      }
    })

    const tokensUnwatch = this.$watch('finalBalancesArray', (newValue, oldValue) => {
      if (newValue !== oldValue && newValue?.length > 0) {
        this.updateFieldsBasedOnRoute()
        this.loadAllNetworkAssets()
        tokensUnwatch()
      }
    })

    this.updateFieldsBasedOnRoute()
    this.loadAllNetworkAssets()

    torus.nodeDetailManager
      .getNodeDetails()
      .then((nodeDetails) => {
        this.nodeDetails = nodeDetails
      })
      .catch((error) => log.error(error))

    this.$vuetify.goTo(0)
  },
  methods: {
    startQrScanning() {
      this.camera = 'auto'
      this.showQrScanner = true
    },
    setSelectedVerifierFromToAddress(toAddress) {
      if (toAddress.startsWith('0x')) {
        this.selectedVerifier = ETH
      } else if (toAddress.startsWith('@')) {
        this.selectedVerifier = TWITTER
      } else if (/@/.test(toAddress)) {
        this.selectedVerifier = GOOGLE
      } else if (/.eth$/.test(toAddress) || /.xyz$/.test(toAddress) || /.kred$/i.test(toAddress)) {
        this.selectedVerifier = ENS
      } else if (/.crypto$/.test(toAddress)) {
        this.selectedVerifier = UNSTOPPABLE_DOMAINS
      }
    },
    async getIdFromNick(nick, typeOfLogin) {
      if (typeOfLogin === GITHUB) {
        if (config.localCluster) return `${typeOfLogin.toLowerCase()}|${nick}`
        const userData = await get(`https://api.github.com/users/${nick}`)
        return `${typeOfLogin.toLowerCase()}|${userData.id.toString()}`
      }
      if (typeOfLogin === TWITTER) {
        return this.$store.dispatch('getTwitterId', { nick, typeOfLogin })
      }
      return nick
    },
    async onChangeDisplayAmount(value) {
      this.sendAmountError = ''
      if ((BigNumber.isBigNumber(value) && !this.displayAmount.eq(value)) || !BigNumber.isBigNumber(value)) {
        this.displayAmount = BigNumber.isBigNumber(value) ? value : new BigNumber(value || '0')
        if (this.toggle_exclusive === 0) {
          this.amount = this.displayAmount
        } else {
          this.amount = this.getCurrencyTokenRate.gt(new BigNumber('0'))
            ? this.displayAmount.div(this.getCurrencyTokenRate)
            : this.displayAmount.times(this.getCurrencyTokenRate)
        }

        this.convertedAmount = this.toggle_exclusive
          ? significantDigits(this.displayAmount.div(this.getCurrencyTokenRate), false, 4)
          : significantDigits(this.displayAmount.times(this.getCurrencyTokenRate), false, 4)

        log.info(this.toEthAddress, 'address')
        if (this.toEthAddress) {
          this.gas = await this.calculateGas(this.toEthAddress)
        }
        this.updateTotalCost()
      }
    },
    updateFieldsBasedOnRoute() {
      if (Object.prototype.hasOwnProperty.call(this.$route.query, 'contract')) {
        this.selectedItemChanged(
          this.$route.query.contract,
          Object.prototype.hasOwnProperty.call(this.$route.query, 'asset') ? this.$route.query.asset : ''
        )
      }
    },
    sendEmail(typeToken, transactionHash) {
      if (/\S+@\S+\.\S+/.test(this.toAddress)) {
        const etherscanLink = getEtherScanHashLink(transactionHash, this.networkType.host)
        const emailObject = {
          from_name: this.userInfo.name,
          to_email: this.toAddress,
          total_amount: significantDigits(this.amount.toFormat(5), false, 5).toString(),
          token: typeToken.toString(),
          etherscanLink,
          currency: this.selectedCurrency,
          currencyAmount: significantDigits(this.amount.times(this.getCurrencyTokenRate).toFormat(2)) || '',
          tokenImageUrl:
            this.contractType !== CONTRACT_TYPE_ERC721 ? `${this.logosUrl}/${this.selectedItemDisplay.logo}` : this.selectedItemDisplay.logo,
        }
        this.$store
          .dispatch('sendEmail', { emailObject })
          .then((response) => log.info('email response', response))
          .catch((error) => log.error(error))
      }
    },
    moreThanZero(value) {
      if (this.selectedItem) {
        return new BigNumber(value || '0').gt(new BigNumber('0')) || 'walletTransfer.invalidAmount'
      }
      return ''
    },
    lesserThan(value) {
      if (this.selectedItem) {
        let amount = new BigNumber(value || '0')
        if (this.toggle_exclusive === 1) {
          amount = amount.div(this.getCurrencyTokenRate)
        }
        return amount.lte(this.selectedItem.computedBalance) || 'walletTransfer.insufficient'
      }
      return ''
    },
    contactRule(contact) {
      let value = ''
      if (contact && typeof contact === 'string') value = contact
      else if (contact && contact.value) value = contact.value
      return validateVerifierId(this.selectedVerifier, value)
    },
    ensRule() {
      return this.selectedVerifier === ENS && this.ensError ? this.ensError : true
    },
    unstoppableDomainsRule() {
      return this.selectedVerifier === UNSTOPPABLE_DOMAINS && this.unstoppableDomainsError ? this.unstoppableDomainsError : true
    },
    async verifierChangedManual() {
      this.setRandomId()
      this.autoSelectVerifier = false
      this.$refs.form.validate()
      if (this.selectedVerifier && this.toAddress) {
        this.toEthAddress = await this.calculateEthAddress()
      }
    },
    async contactChanged(contact) {
      this.contactSelected = contact
      if (contact) this.toAddress = contact
      log.info(contact, 'contactChanged')

      // Autoupdate selected verifier
      if (this.autoSelectVerifier) {
        const contactFound = this.contactList.find((item) => item.value === contact)
        if (contactFound) {
          this.selectedVerifier = contactFound.verifier
        } else {
          this.setSelectedVerifierFromToAddress(this.toAddress)
        }
      }
      this.ensError = ''
      this.unstoppableDomainsError = ''

      if (this.selectedVerifier && this.toAddress) {
        this.toEthAddress = await this.calculateEthAddress()
      }
    },
    calculateGas(toAddress) {
      this.sendEthToContractError = false
      if (isAddress(toAddress)) {
        // eslint-disable-next-line no-unused-vars
        return new Promise((resolve, reject) => {
          if (this.contractType === CONTRACT_TYPE_ETH) {
            const value = `0x${this.amount
              .times(new BigNumber(10).pow(new BigNumber(18)))
              .dp(0, BigNumber.ROUND_DOWN)
              .toString(16)}`
            torus.web3.eth
              .estimateGas({ to: toAddress, value, from: this.selectedAddress })
              .then((response) => {
                let resolved = new BigNumber(response || '0')
                if (!resolved.eq(new BigNumber('21000'))) {
                  resolved = new BigNumber(resolved.times(new BigNumber('1.1')).toFixed(0))
                  this.sendEthToContractError = this.isSendAll
                }
                log.info(resolved, 'gas')
                resolve(resolved)
              })
              .catch((error) => {
                log.error(error)
                resolve(new BigNumber('0'))
              })
          } else if (this.contractType === CONTRACT_TYPE_ERC20) {
            const value = `0x${this.amount
              .times(new BigNumber(10).pow(new BigNumber(this.selectedItem.decimals)))
              .dp(0, BigNumber.ROUND_DOWN)
              .toString(16)}`
            this.getTransferMethod(this.contractType, this.selectedAddress, toAddress, value)
              .estimateGas({ from: this.selectedAddress })
              .then((response) => {
                log.info(response, 'gas')
                resolve(new BigNumber(response || '0'))
              })
              .catch((error) => {
                log.error(error)
                resolve(new BigNumber('0'))
              })
          } else if (this.contractType === CONTRACT_TYPE_ERC721) {
            this.getTransferMethod(this.contractType, this.selectedAddress, toAddress, this.assetSelected.tokenId)
              .estimateGas({ from: this.selectedAddress })
              .then((response) => {
                resolve(new BigNumber(response || '0'))
              })
              .catch((error) => {
                log.error(error)
                resolve(new BigNumber('0'))
              })
          }
        })
      }
      return Promise.resolve(new BigNumber('0'))
    },
    getTransferMethod(contractType, selectedAddress, toAddress, value) {
      // For support of older ERC721
      if (Object.prototype.hasOwnProperty.call(OLD_ERC721_LIST, this.selectedTokenAddress.toLowerCase()) || contractType === CONTRACT_TYPE_ERC20) {
        const contractInstance = new torus.web3.eth.Contract(erc20TransferABI, this.selectedTokenAddress)
        return contractInstance.methods.transfer(toAddress, value)
      }
      if (contractType === CONTRACT_TYPE_ERC721) {
        const contractInstance = new torus.web3.eth.Contract(erc721TransferABI, this.selectedTokenAddress)
        return contractInstance.methods.safeTransferFrom(selectedAddress, toAddress, value)
      }
      throw new Error('Invalid Contract Type')
    },
    async loadAllNetworkAssets() {
      if (!this.selectedAddress) return
      try {
        this.allNetworkAssets = await fetchAllNetworkAssets(
          this.selectedAddress,
          this.supportedNetworks,
          this.tokenData,
          this.customTokens,
          this.customTokenBalances
        )
      } catch (error) {
        log.warn('Failed to load multi-network assets:', error)
      }
    },
    async onCustomTokenAdded(addedToken) {
      await this.loadAllNetworkAssets()
      if (addedToken) {
        await this.selectNetworkAsset(addedToken)
      }
    },
    async selectNetworkAsset(asset) {
      if (!asset) return
      if (asset.networkHost && asset.networkHost !== this.networkType.host && asset.networkObj) {
        const isBuiltIn = Boolean(asset.networkObj.host && !/^https?:\/\//i.test(asset.networkObj.host))
        await this.$store.dispatch('setProviderType', isBuiltIn ? { network: asset.networkObj } : { network: asset.networkObj, type: RPC })
      }
      this.selectedExternalAsset = asset.erc20 ? asset : null
      await this.selectedItemChanged(asset.tokenAddress)
    },
    async selectedItemChanged(address, tokenId) {
      const foundInBalances = this.finalBalancesArray.find((token) => token.tokenAddress.toLowerCase() === address.toLowerCase())
      const foundInCollectibles = this.collectibles.find((token) => token.address.toLowerCase() === address.toLowerCase())
      if (foundInBalances) {
        this.selectedExternalAsset = null
        this.tokenAddress = foundInBalances.tokenAddress
        this.contractType = foundInBalances.erc20 ? CONTRACT_TYPE_ERC20 : CONTRACT_TYPE_ETH
        this.collectibleSelected = {}
        this.assetSelected = {}
      } else if (this.selectedExternalAsset && this.selectedExternalAsset.tokenAddress.toLowerCase() === address.toLowerCase()) {
        this.tokenAddress = this.selectedExternalAsset.tokenAddress
        this.contractType = CONTRACT_TYPE_ERC20
        this.collectibleSelected = {}
        this.assetSelected = {}
      } else if (foundInCollectibles) {
        this.tokenAddress = foundInCollectibles.address
        this.contractType = CONTRACT_TYPE_ERC721
        this.collectibleSelected = foundInCollectibles
        if (foundInCollectibles.assets && foundInCollectibles.assets.length > 0) {
          this.assetSelected = tokenId
            ? foundInCollectibles.assets.find((asset) => asset.tokenId.toString() === tokenId.toString()) || foundInCollectibles.assets[0]
            : foundInCollectibles.assets[0]
        }
        // Reset you send
        this.resetSendAll()
      }
      if (this.toEthAddress) {
        this.gas = await this.calculateGas(this.toEthAddress)
        this.updateTotalCost()
      }
    },
    getUnstoppableDomains() {
      return Promise.reject(new Error('Unstoppable Domains is not enabled'))
    },
    getEnsAddress(ens) {
      return torus.web3.eth.ens.getAddress(ens)
    },
    async calculateEthAddress() {
      let toAddress
      log.info(this.toAddress, this.selectedVerifier)
      if (isAddress(this.toAddress)) {
        toAddress = toChecksumAddress(this.toAddress)
      } else if (this.selectedVerifier === ENS) {
        try {
          const ethAddr = await this.getEnsAddress(this.toAddress)
          log.info(ethAddr)
          toAddress = ethAddr
        } catch (error) {
          log.error(error)
          this.ensError = 'walletSettings.invalidEns'
          this.$refs.form.validate()
        }
      } else if (this.selectedVerifier === UNSTOPPABLE_DOMAINS) {
        try {
          const ethAddr = await this.getUnstoppableDomains(this.toAddress)
          log.info(ethAddr)
          toAddress = toChecksumAddress(ethAddr)
        } catch (error) {
          log.error(error)
          this.unstoppableDomainsError = 'walletSettings.invalidUnstoppable'
          this.$refs.form.validate()
        }
      } else {
        try {
          const { loginConfig } = this.$store.state.embedState
          const foundLoginConfig = Object.keys(loginConfig).find((x) => loginConfig[x].typeOfLogin === this.selectedVerifier)
          const validVeriferId = await this.getIdFromNick(this.toAddress, this.selectedVerifier)
          this.convertedVerifierId = validVeriferId
          if (foundLoginConfig) {
            toAddress = await torus.getPublicAddress(this.nodeDetails.torusNodeEndpoints, this.nodeDetails.torusNodePub, {
              verifier: foundLoginConfig,
              verifierId: validVeriferId.startsWith('@') ? validVeriferId.replace('@', '').toLowerCase() : validVeriferId.toLowerCase(),
            })
          }
        } catch (error) {
          log.error(error)
        }
      }
      return toAddress
    },
    async onTransferClick() {
      if (this.isPreparingTransfer || this.isSendingTransfer) return
      if (this.$refs.form.validate()) {
        this.isPreparingTransfer = true
        try {
          const toAddress = await this.calculateEthAddress()
          if (!isAddress(toAddress)) {
            // Show error body
            this.messageModalShow = true
            this.messageModalType = MESSAGE_MODAL_TYPE_FAIL
            this.messageModalTitle = this.t('walletTransfer.transferFailTitle')
            this.messageModalDetails = this.t('walletTransfer.transferFailMessage')
            log.error('Invalid to Address')
            return
          }
          this.toEthAddress = toAddress
          if (!this.hasCustomGasLimit) {
            this.gas = await this.calculateGas(toAddress)
          }
          this.updateTotalCost()
          this.confirmDialog = true
        } finally {
          this.isPreparingTransfer = false
        }
      }
    },
    changeSelectedToCurrency(value) {
      if (this.toggle_exclusive === value) return
      this.toggle_exclusive = value
      const currencyRate = this.getCurrencyTokenRate
      if (value === 0) {
        this.onChangeDisplayAmount(!currencyRate.eq(new BigNumber('0')) ? this.displayAmount.div(currencyRate) : this.displayAmount)
      } else if (value === 1) {
        this.onChangeDisplayAmount(this.displayAmount.times(currencyRate))
      }
    },
    sendAll() {
      const ethBalance = this.selectedItem.computedBalance
      const currencyBalance = ethBalance.times(this.getCurrencyTokenRate)
      const ethGasPrice = this.getEthAmount(this.gas, this.activeGasPrice)
      const currencyGasPrice = ethGasPrice.times(this.getCurrencyTokenRate)

      if (ethBalance.minus(ethGasPrice).lt(new BigNumber(0))) {
        this.sendAmountError = this.t('walletTransfer.insufficient')
        return
      }

      this.isSendAll = true

      if (this.toggle_exclusive === 0) {
        this.onChangeDisplayAmount(this.contractType === CONTRACT_TYPE_ETH ? ethBalance.minus(ethGasPrice) : ethBalance)
      } else {
        this.onChangeDisplayAmount(this.contractType === CONTRACT_TYPE_ETH ? currencyBalance.minus(currencyGasPrice) : currencyBalance)
      }
    },
    resetSendAll() {
      this.onChangeDisplayAmount(new BigNumber('0'))
      this.resetSpeed = true
      this.isSendAll = false
      this.changeSelectedToCurrency(0)
    },
    handleTransferCallback(error, transactionHash, emailSymbol) {
      this.isSendingTransfer = false
      if (error) {
        const regEx = /user denied transaction signature/i
        const errorMessage = (error && error.message) || ''
        if (!errorMessage.match(regEx)) {
          this.messageModalShow = true
          this.messageModalType = MESSAGE_MODAL_TYPE_FAIL
          if (/oauth session/i.test(errorMessage)) {
            this.messageModalTitle = this.t('saral.transfer.sessionExpiredTitle')
            this.messageModalDetails = this.t('saral.transfer.sessionExpiredDesc')
          } else {
            this.messageModalTitle = this.t('walletTransfer.transferFailTitle')
            this.messageModalDetails = this.t('walletTransfer.transferFailMessage')
          }
        }
        log.error(error)
      } else {
        // Send email to the user
        this.sendEmail(emailSymbol, transactionHash)
        this.etherscanLink = getEtherScanHashLink(transactionHash, this.networkType.host)

        this.messageModalShow = true
        this.messageModalType = MESSAGE_MODAL_TYPE_SUCCESS
        this.messageModalTitle = this.t('walletTransfer.transferSuccessTitle')
        this.messageModalDetails = this.t('walletTransfer.transferSuccessMessage')
      }
    },
    async sendCoin() {
      if (this.isSendingTransfer) return
      const toAddress = this.toEthAddress
      const fastGasPrice = `0x${this.activeGasPrice.times(new BigNumber(10).pow(new BigNumber(9))).toString(16)}`
      const customNonceValue = this.nonce >= 0 ? `0x${this.nonce.toString(16)}` : undefined
      this.isSendingTransfer = true
      try {
        let txPromiEvent = null
        if (this.contractType === CONTRACT_TYPE_ETH) {
          const value = `0x${this.amount
            .times(new BigNumber(10).pow(new BigNumber(18)))
            .dp(0, BigNumber.ROUND_DOWN)
            .toString(16)}`
          log.info(this.gas.toString())
          txPromiEvent = torus.web3.eth.sendTransaction(
            {
              from: this.selectedAddress,
              to: toAddress,
              value,
              gas: this.gas.eq(new BigNumber('0')) ? undefined : `0x${this.gas.toString(16)}`,
              gasPrice: fastGasPrice,
              customNonceValue,
            },
            (error, transactionHash) => this.handleTransferCallback(error, transactionHash, this.selectedItem.symbol)
          )
        } else if (this.contractType === CONTRACT_TYPE_ERC20) {
          const value = `0x${this.amount
            .times(new BigNumber(10).pow(new BigNumber(this.selectedItem.decimals)))
            .dp(0, BigNumber.ROUND_DOWN)
            .toString(16)}`
          txPromiEvent = this.getTransferMethod(this.contractType, this.selectedAddress, toAddress, value).send(
            {
              from: this.selectedAddress,
              gas: this.gas.eq(new BigNumber('0')) ? undefined : `0x${this.gas.toString(16)}`,
              gasPrice: fastGasPrice,
              customNonceValue,
            },
            (error, transactionHash) => this.handleTransferCallback(error, transactionHash, this.selectedItem.symbol)
          )
        } else if (this.contractType === CONTRACT_TYPE_ERC721) {
          txPromiEvent = this.getTransferMethod(this.contractType, this.selectedAddress, toAddress, this.assetSelected.tokenId).send(
            {
              from: this.selectedAddress,
              gas: this.gas.eq(new BigNumber('0')) ? undefined : `0x${this.gas.toString(16)}`,
              gasPrice: fastGasPrice,
              customNonceValue,
            },
            (error, transactionHash) => this.handleTransferCallback(error, transactionHash, this.assetSelected.name)
          )
        } else {
          this.isSendingTransfer = false
        }
        // Prevent web3 PromiEvent rejections from triggering unhandled runtime overlays
        // (errors are already handled by handleTransferCallback).
        if (txPromiEvent && typeof txPromiEvent.catch === 'function') {
          txPromiEvent.catch(() => {})
        }
      } catch (error) {
        this.handleTransferCallback(error, null, '')
      }
    },
    getEthAmount(gas, gasPrice) {
      return gas.times(gasPrice).div(new BigNumber(10).pow(new BigNumber(9)))
    },
    goBack() {
      this.$router.go(-1)
    },
    updateTotalCost() {
      if (this.displayAmount.isZero() || this.activeGasPrice === '') {
        this.totalCost = '0'
        this.convertedTotalCost = '0'

        if (this.activeGasPrice !== '') {
          const gasPriceInEth = this.getEthAmount(this.gas, this.activeGasPrice)
          this.gasPriceInCurrency = gasPriceInEth.times(this.currencyMultiplier)
        }
        return
      }

      this.totalCost = '0'
      this.convertedTotalCost = '0'

      // Updated you send value if send all
      if (this.isSendAll) {
        this.sendAll()
      }

      const gasPriceInEth = this.getEthAmount(this.gas, this.activeGasPrice)
      const gasPriceInCurrency = gasPriceInEth.times(this.currencyMultiplier)
      const toSend = this.amount
      const toSendConverted = toSend.times(this.getCurrencyTokenRate)

      this.gasPriceInCurrency = gasPriceInCurrency

      if (this.contractType === CONTRACT_TYPE_ETH) {
        this.totalCost = this.toggle_exclusive === 0 ? toSend.plus(gasPriceInEth) : toSendConverted.plus(gasPriceInCurrency)
        this.totalCostBn = toSend.plus(gasPriceInEth)
      } else if (this.contractType === CONTRACT_TYPE_ERC20) {
        const displayedCurrency = this.toggle_exclusive === 0 ? this.selectedItem.symbol : this.selectedCurrency
        const nativeTicker = (this.networkType && this.networkType.ticker) || 'ETH'
        this.totalCost = `${this.displayAmount.toString()} ${displayedCurrency} + ${significantDigits(
          this.getEthAmount(this.gas, this.activeGasPrice),
          false,
          18
        )} ${nativeTicker}`
      }

      this.convertedTotalCost = gasPriceInCurrency.plus(toSendConverted)
    },
    async onSelectSpeed(data) {
      log.info('SET DATA: ', data)
      this.speedSelected = data.speedSelected
      this.activeGasPrice = data.activeGasPrice
      this.timeTaken = data.speed
      this.gas = data.gas
      this.hasCustomGasLimit = data.isAdvanceOption
      this.nonce = data.nonce || -1

      if (data.isReset) {
        this.activeGasPrice = this.speedSelected === '' ? '' : this.activeGasPrice
        this.nonce = -1
        if (this.toEthAddress) {
          this.gas = await this.calculateGas(this.toEthAddress)
        }
      }

      this.updateTotalCost()

      this.resetSpeed = false
    },
    onDecodeQr(result) {
      try {
        const qrUrl = new URL(result)
        if (qrUrl.href.includes('ethereum:') && isAddress(qrUrl.pathname)) {
          this.toAddress = qrUrl.pathname
          this.selectedVerifier = ETH
          this.qrErrorMsg = ''
        } else if (qrUrl.searchParams.has('to')) {
          this.selectedVerifier = ETH
          this.toAddress = qrUrl.searchParams.get('to')
          this.qrErrorMsg = ''
        } else {
          this.toAddress = ''
          this.qrErrorMsg = this.t('walletTransfer.incorrectQR')
        }
      } catch {
        const parsedResult = result.replace('ethereum:', '')
        if (isAddress(parsedResult)) {
          this.selectedVerifier = ETH
          this.toAddress = parsedResult
          this.qrErrorMsg = ''
        } else {
          this.toAddress = ''
          this.qrErrorMsg = this.t('walletTransfer.incorrectQR')
        }
      } finally {
        this.camera = 'off'
        this.showQrScanner = false
        this.contactSelected = this.toAddress
      }
    },
    async onInit(promise) {
      try {
        await promise
      } catch (error) {
        log.error(error)
        if (error.name === 'NotAllowedError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraPermission')
          log.error('ERROR: you need to grant camera access permisson')
        } else if (error.name === 'NotFoundError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraNotFound')
          log.error('ERROR: no camera on this device')
        } else if (error.name === 'NotSupportedError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraSecureContext')
          log.error('ERROR: secure context required (HTTPS, localhost)')
        } else if (error.name === 'NotReadableError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraInUse')
          log.error('ERROR: is the camera already in use?')
        } else if (error.name === 'OverconstrainedError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraNotSuitable')
          log.error('ERROR: installed cameras are not suitable')
        } else if (error.name === 'StreamApiNotSupportedError') {
          this.qrErrorMsg = this.t('saral.transfer.cameraUnsupported')
          log.error('ERROR: Stream Api Not Supported')
        }
      }
    },
    closeQRScanner() {
      this.camera = 'off'
      this.showQrScanner = false
    },
    setRandomId() {
      // patch fix because vuetify stopped passing attributes to underlying component
      if (this.$refs.contactSelected && this.$refs.contactSelected.$refs && this.$refs.contactSelected.$refs.input) {
        this.$refs.contactSelected.$refs.input.name = randomId()
      }
    },
    resolveAssetLogo(logo) {
      if (!logo) return `${this.logosUrl}/eth-badge.svg`
      if (/^https?:\/\//i.test(logo) || logo.startsWith('data:')) return logo
      return `${this.logosUrl}/${logo}`
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'WalletTransfer.scss';

.saral-no-wallet-card {
  max-width: 560px;
  border-radius: 18px !important;
  border: 1px solid #d7e0d9 !important;
  background: #ffffff !important;
}

.saral-go-home-btn {
  border-radius: 12px !important;
  background: #046c32 !important;
  color: #ffffff !important;
  font-size: 14px !important;
  font-weight: 600 !important;
  text-transform: none !important;
  letter-spacing: 0.01em !important;

  &:hover {
    background: #065f46 !important;
  }
}

.theme--dark .saral-no-wallet-card {
  border-color: rgba(255, 255, 255, 0.12) !important;
  background: #181b1a !important;
}

.theme--dark .saral-go-home-btn {
  background: #6ee787 !important;
  color: #0b1f13 !important;

  &:hover {
    background: #86ef9b !important;
  }
}
</style>
