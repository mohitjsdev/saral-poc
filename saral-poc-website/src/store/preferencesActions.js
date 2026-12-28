import BigNumber from 'bignumber.js'
import log from 'loglevel'
import { fromWei, isAddress, toBN, toChecksumAddress } from 'web3-utils'

import torus from '../torus'
import {
  fetchCustomTokenBalancesForAddress,
  loadCustomTokens,
  makeCustomTokenId,
  removeCustomToken as removeLocalCustomToken,
  upsertCustomToken,
} from '../utils/customTokens'
import { COLLECTIBLE_METHOD_SAFE_TRANSFER_FROM, TOKEN_METHOD_TRANSFER_FROM } from '../utils/enums'
import { storageAvailable, USER_LOCALE_STORAGE_KEY } from '../utils/utils'

const { torusController } = torus || {}
const { prefsController } = torusController || {}

export default {
  setTKeyOnboardingStatus({ state }, payload) {
    if (state.selectedAddress) return prefsController.setTKeyOnboardingStatus(payload, state.selectedAddress)
    return undefined
  },
  setUserBadge(_, payload) {
    prefsController.setUserBadge(payload)
  },
  getTwitterId(_, payload) {
    return prefsController.getTwitterId(payload)
  },
  sendEmail(_, payload) {
    return prefsController.sendEmail(payload)
  },
  getOpenseaCollectibles(_, payload) {
    return prefsController.getOpenSeaCollectibles(payload.tokenURI)
  },
  setSuccessMessage(context, payload) {
    prefsController.handleSuccess(payload)
  },
  setErrorMessage(context, payload) {
    prefsController.handleError(payload)
  },
  setUserTheme({ state, commit }, payload) {
    commit('setTheme', payload)
    if (state.selectedAddress) {
      return prefsController.setUserTheme(payload)
    }
    return undefined
  },
  setCrashReport(context, payload) {
    return prefsController.setCrashReport(payload)
  },
  setUserLocale({ commit }, payload) {
    // Switch the UI right away and remember the choice; the backend save must not hold it up
    commit('setLocale', payload)
    if (storageAvailable('localStorage')) localStorage.setItem(USER_LOCALE_STORAGE_KEY, payload)
    return prefsController.setUserLocale(payload)
  },
  addContact(_, payload) {
    return prefsController.addContact(payload)
  },
  deleteContact(_, payload) {
    return prefsController.deleteContact(payload)
  },
  addCustomToken(_, payload) {
    return prefsController.addCustomToken(payload)
  },
  deleteCustomToken(_, payload) {
    return prefsController.deleteCustomToken(payload)
  },
  hydrateCustomTokens({ state, commit }, addressOverride) {
    const targetAddress = addressOverride || state.selectedAddress
    if (!targetAddress) {
      commit('setCustomTokens', [])
      commit('setCustomTokenBalances', {})
      return []
    }
    const tokens = loadCustomTokens(targetAddress)
    commit('setCustomTokens', tokens)
    return tokens
  },
  async refreshCustomTokenBalances({ state, commit }) {
    const targetAddress = state.selectedAddress
    const tokens = Array.isArray(state.customTokens) ? state.customTokens : []
    if (!targetAddress || tokens.length === 0) return {}
    const balancesMap = await fetchCustomTokenBalancesForAddress({
      customTokens: tokens,
      userAddress: targetAddress,
      supportedNetworks: state.supportedNetworks,
    })
    if (Object.keys(balancesMap).length > 0) {
      commit('mergeCustomTokenBalances', balancesMap)
    }
    return balancesMap
  },
  async addCustomTokenLocal({ state, commit, dispatch }, tokenPayload) {
    const targetAddress = state.selectedAddress
    if (!targetAddress) {
      throw new Error('No active wallet address')
    }
    const updated = upsertCustomToken(targetAddress, tokenPayload)
    commit('setCustomTokens', updated)
    const tokenId = tokenPayload.id || makeCustomTokenId(tokenPayload.network, tokenPayload.tokenAddress)
    if (tokenPayload && tokenPayload.balance !== undefined) {
      commit('mergeCustomTokenBalances', { [tokenId]: String(tokenPayload.balance) })
    }
    commit('setSuccessMsg', 'saral.tokens.addedSuccess')
    await dispatch('refreshCustomTokenBalances').catch((error) => log.warn('refreshCustomTokenBalances:', error))
    return updated.find((item) => item.id === tokenId) || updated[updated.length - 1]
  },
  removeCustomTokenLocal({ state, commit }, tokenId) {
    const targetAddress = state.selectedAddress
    if (!targetAddress) return []
    const updated = removeLocalCustomToken(targetAddress, tokenId)
    commit('setCustomTokens', updated)
    const nextBalances = { ...(state.customTokenBalances || {}) }
    delete nextBalances[String(tokenId || '').toLowerCase()]
    commit('setCustomTokenBalances', nextBalances)
    commit('setSuccessMsg', 'saral.tokens.removedSuccess')
    return updated
  },
  async setDefaultPublicAddress({ state, dispatch }, payload) {
    const { wallet } = state
    await Promise.all(Object.keys(wallet).map((x) => prefsController.setDefaultPublicAddress(x, payload)))
    dispatch('updateSelectedAddress', { selectedAddress: payload })
  },
  updateCalculatedTx({ state, getters }, payload) {
    for (const id in payload) {
      const txOld = payload[id]
      if (txOld.metamaskNetworkId.toString() === state.networkId.toString() && id >= 0) {
        const { methodParams, contractParams, txParams, transactionCategory, time, hash, status } = txOld
        let amountTo
        let amountValue
        let assetName
        let totalAmount
        let finalTo
        let tokenRate = 1
        let type
        let typeName
        let typeImageLink
        let symbol

        if (contractParams.erc721) {
          // Handling cryptokitties
          if (contractParams.isSpecial) {
            ;[amountTo, amountValue] = methodParams || []
          } else {
            // Rest of the 721s
            ;[, amountTo, amountValue] = methodParams || []
          }
          const { name = '', logo } = contractParams
          // Get asset name of the 721
          const selectedAddressAssets = state.assets[state.selectedAddress]
          if (selectedAddressAssets) {
            const contract = selectedAddressAssets.find((x) => x.address.toLowerCase() === txParams.to.toLowerCase()) || {}
            log.info(contract, amountValue)
            if (contract) {
              const { name: foundAssetName } = (contract.assets || []).find((x) => x.tokenId.toString() === amountValue.value.toString()) || {}
              assetName = foundAssetName || ''
              symbol = assetName
              type = 'erc721'
              typeName = contract.name || name
              typeImageLink = contract.logo || logo
              totalAmount = fromWei(toBN(txParams.value || 0))
              finalTo = amountTo && isAddress(amountTo.value) && toChecksumAddress(amountTo.value)
            }
          } else {
            tokenRate = 1
            symbol = state.networkType.ticker
            type = 'eth'
            typeName = state.networkType.ticker
            typeImageLink = 'n/a'
            totalAmount = fromWei(toBN(txParams.value || 0))
            finalTo = toChecksumAddress(txParams.to)
          }
        } else if (contractParams.erc20) {
          // ERC20 transfer
          tokenRate = state.tokenRates[txParams.to]
          if (methodParams && Array.isArray(methodParams)) {
            if (transactionCategory === TOKEN_METHOD_TRANSFER_FROM || transactionCategory === COLLECTIBLE_METHOD_SAFE_TRANSFER_FROM) {
              ;[, amountTo, amountValue] = methodParams || []
            } else {
              ;[amountTo, amountValue] = methodParams || []
            }
          }
          const { symbol: contractSymbol, name, logo, decimals } = contractParams
          symbol = contractSymbol
          type = 'erc20'
          typeName = name || 'ERC20'
          typeImageLink = logo
          const bnAmount = new BigNumber(amountValue && amountValue.value ? amountValue.value : txParams.value || 0)
          totalAmount = bnAmount.div(new BigNumber(10).pow(new BigNumber(decimals || 18))).toString()
          finalTo = amountTo && isAddress(amountTo.value) && toChecksumAddress(amountTo.value)
        } else {
          tokenRate = 1
          symbol = state.networkType.ticker
          type = 'eth'
          typeName = state.networkType.ticker
          typeImageLink = 'n/a'
          totalAmount = fromWei(toBN(txParams.value || 0))
          finalTo = toChecksumAddress(txParams.to)
        }
        // Goes to db
        const txObject = {
          created_at: new Date(time),
          from: toChecksumAddress(txParams.from),
          to: finalTo,
          total_amount: totalAmount,
          gas: txParams.gas,
          gasPrice: txParams.gasPrice,
          symbol,
          nonce: txParams.nonce,
          type,
          type_name: typeName,
          type_image_link: typeImageLink,
          currency_amount: (getters.currencyMultiplier * Number.parseFloat(totalAmount) * tokenRate).toString(),
          selected_currency: state.selectedCurrency,
          status,
          network: state.networkType.host,
          transaction_hash: hash,
          transaction_category: transactionCategory,
        }
        prefsController.patchNewTx(txObject, state.selectedAddress)
      }
    }
  },
}
