import BigNumber from 'bignumber.js'

import config from '../config'
import { makeCustomTokenId, normalizeNetworkHost } from '../utils/customTokens'
import { ETH, MAINNET, SUPPORTED_NETWORK_TYPES, THEME_DARK_BLACK_NAME, THEME_LIGHT_BLUE_NAME } from '../utils/enums'
import { significantDigits } from '../utils/utils'

const fallBackLogoDark = require('#/assets/images/saral-logo-blue.svg')
const fallBackLogoLight = require('#/assets/images/saral-logo-white.svg')

const fallBackIconDark = require('#/assets/img/icons/saral-icon-light.svg')

const getLogo = (state) => {
  const { whiteLabel, theme } = state
  const { logoDark, logoLight, isActive } = whiteLabel
  let finalLogo = theme === THEME_DARK_BLACK_NAME ? fallBackLogoLight : fallBackLogoDark
  let isExternal = false
  if (isActive) {
    if (theme === THEME_DARK_BLACK_NAME && logoLight) {
      finalLogo = logoLight
      isExternal = true
    }
    if (theme === THEME_LIGHT_BLUE_NAME && logoDark) {
      finalLogo = logoDark
      isExternal = true
    }
  }
  return { logo: finalLogo, isExternal }
}

const getIcon = (state) => {
  const { whiteLabel } = state
  const { logoLight, isActive } = whiteLabel
  const finalLogo = logoLight || fallBackIconDark
  const isExternal = isActive && logoLight
  return { logo: finalLogo, isExternal }
}

const unApprovedTransactions = (state) => {
  const transactions = []
  for (const id in state.transactions) {
    if (state.transactions[id].status === 'unapproved') {
      transactions.push(state.transactions[id])
    }
  }
  return transactions
}

const currencyMultiplier = (state) => {
  const currencyMultiplierNumber =
    state.selectedCurrency !== state.networkType.ticker ? state.currencyData[state.selectedCurrency.toLowerCase()] || 1 : 1
  return new BigNumber(currencyMultiplierNumber)
}

const tokenBalances = (state) => {
  const { finalBalancesArray, totalPortfolioValueReturn } = calculateBalances(state, state.selectedAddress)
  return { finalBalancesArray, totalPortfolioValue: totalPortfolioValueReturn }
}

const collectibleBalances = (state) => {
  const { networkType, assets, selectedAddress } = state || {}
  if (networkType.host !== MAINNET) {
    assets[selectedAddress] = []
  }
  return assets[selectedAddress] || []
}

const walletBalances = (state) => {
  const walletsFinal = Object.keys(state.wallet).reduce((accts, y) => {
    const { finalBalancesArray, totalPortfolioValueReturn } = calculateBalances(state, y)
    const { accountType } = state.wallet[y]
    accts.push({ address: y, accountType, finalBalancesArray, totalPortfolioValue: totalPortfolioValueReturn })
    return accts
  }, [])

  return walletsFinal
}

const loginButtonsArray = (state) => {
  const loginButtons = Object.entries(state.embedState.loginConfig)
    .reduce((newArray, [key, value]) => {
      value.verifier = key
      value.name = value.name || value.typeOfLogin
      if (value.showOnModal) newArray.push(value)
      return newArray
    }, [])
    .sort((a, b) => {
      const aPriority = a.priority >= 0 ? a.priority : 99
      const bPriority = b.priority >= 0 ? b.priority : 99
      return aPriority - bPriority
    })

  return loginButtons
}

const supportedCurrencies = (state) => {
  const returnArr = ['ETH', ...config.supportedCurrencies]
  if (state.networkType.ticker !== 'ETH') returnArr.unshift(state.networkType.ticker)
  return returnArr
}

const filteredContacts = (state) =>
  state.contacts.filter((contact) => {
    if (config.ethTransferOnly) {
      if (contact.verifier === ETH) return true
    } else {
      return true
    }
    return false
  })

function calculateBalances(state, y) {
  const {
    weiBalance,
    tokenData: tokenDataState,
    tokenRates: tokenRatesState,
    customTokens: customTokensState,
    customTokenBalances: customTokenBalancesState,
    selectedCurrency,
    networkType,
  } = state || {}
  const tokenData = tokenDataState
  const tokenRates = tokenRatesState
  const activeHost = normalizeNetworkHost(networkType && networkType.host)
  const formatter = selectedCurrency !== networkType.ticker ? 2 : 3
  const canonicalLogo = (SUPPORTED_NETWORK_TYPES[networkType.host] && SUPPORTED_NETWORK_TYPES[networkType.host].logo) || networkType.logo
  const full = [
    {
      balance: weiBalance[y] || '0',
      decimals: 18,
      erc20: false,
      logo: canonicalLogo,
      name: networkType.tickerName || '',
      symbol: networkType.ticker,
      tokenAddress: '0x',
      network: activeHost,
      isCustom: false,
    },
  ]

  const mergedByAddr = new Map()
  if (tokenData && tokenData[y] && Object.keys(tokenData[y]).length > 0) {
    tokenData[y]
      .filter((x) => x && normalizeNetworkHost(x.network) === activeHost && x.tokenAddress && x.tokenAddress !== '0x')
      .forEach((x) => {
        mergedByAddr.set(x.tokenAddress.toLowerCase(), x)
      })
  }

  if (y === state.selectedAddress && Array.isArray(customTokensState)) {
    customTokensState
      .filter((x) => x && normalizeNetworkHost(x.network) === activeHost && x.tokenAddress && x.tokenAddress !== '0x')
      .forEach((x) => {
        const lowerAddr = x.tokenAddress.toLowerCase()
        const existing = mergedByAddr.get(lowerAddr)
        const tokenId = x.id || makeCustomTokenId(activeHost, lowerAddr)
        const liveBalance =
          customTokenBalancesState && Object.prototype.hasOwnProperty.call(customTokenBalancesState, tokenId)
            ? customTokenBalancesState[tokenId]
            : undefined
        mergedByAddr.set(lowerAddr, {
          ...(existing || {}),
          decimals: x.decimals,
          erc20: true,
          logo: x.logo || (existing && existing.logo) || 'eth-badge.svg',
          name: x.name || x.symbol,
          symbol: x.symbol,
          tokenAddress: x.tokenAddress,
          balance: liveBalance !== undefined ? liveBalance : (existing && existing.balance) || '0',
          network: activeHost,
          isCustom: true,
          customTokenId: tokenId,
        })
      })
  }

  mergedByAddr.forEach((entry) => {
    full.push(entry)
  })

  let totalPortfolioValue = new BigNumber(0)
  const finalBalancesArray = full.map((x) => {
    const rawBalance = new BigNumber(x.balance || '0')
    const safeDecimals = x.decimals === undefined || x.decimals === null ? 18 : Number(x.decimals)
    const computedRaw = rawBalance.dividedBy(new BigNumber(10).pow(new BigNumber(safeDecimals)))
    const computedBalance = computedRaw.isFinite() ? computedRaw : new BigNumber(0)
    let tokenRateMultiplierNumber = 1
    if (x.tokenAddress !== '0x') tokenRateMultiplierNumber = tokenRates[x.tokenAddress.toLowerCase()] || 0
    const tokenRateMultiplier = new BigNumber(tokenRateMultiplierNumber)
    const currencyRate = currencyMultiplier(state).times(tokenRateMultiplier)
    const currencyBalance = computedBalance.times(currencyRate) || new BigNumber(0)
    totalPortfolioValue = totalPortfolioValue.plus(currencyBalance)
    const uniqueId = x.tokenAddress === '0x' ? `${activeHost}:0x` : makeCustomTokenId(activeHost, x.tokenAddress)
    return {
      ...x,
      id: uniqueId,
      computedBalance,
      computedBalanceRounded: significantDigits(computedBalance, false, formatter + 1),
      formattedBalance: `${x.symbol} ${significantDigits(computedBalance, false, formatter + 1)}`,
      currencyBalanceRounded: significantDigits(currencyBalance, false, formatter + 1),
      currencyBalance: `${selectedCurrency} ${significantDigits(currencyBalance, false, formatter + 1)}`,
      currencyRateText: `1 ${x.symbol} = ${currencyRate.toFormat(formatter)} ${selectedCurrency}`,
    }
  })
  const totalPortfolioValueReturn = significantDigits(totalPortfolioValue, false, formatter + 1)
  return { finalBalancesArray, totalPortfolioValueReturn }
}

export default {
  unApprovedTransactions,
  tokenBalances,
  collectibleBalances,
  walletBalances,
  currencyMultiplier,
  loginButtonsArray,
  getLogo,
  getIcon,
  supportedCurrencies,
  filteredContacts,
}
