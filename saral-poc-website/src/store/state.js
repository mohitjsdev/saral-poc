import clone from 'clone'

import config from '../config'
import { DEFAULT_NETWORK_VERSION, LOCALE_EN, SUPPORTED_NETWORK_TYPES, THEME_LIGHT_BLUE_NAME, USER_INFO_REQUEST_NEW } from '../utils/enums'
import { sanitizeNetworkType } from '../utils/utils'

const defaultNetworkType = sanitizeNetworkType()

const initialState = {
  userInfo: {
    name: '', // first + last name
    profileImage: '', // image url
    email: '',
    verifier: '', // enum like GOOGLE
    verifierId: '', // usually email or facebook id
    verifierParams: {}, // general params
    typeOfLogin: '',
  },
  // loaders
  weiBalanceLoaded: false, // Use on showing spinners
  tokenDataLoaded: false, // Use on showing spinners
  isNewUser: false,
  isRehydrationComplete: false,
  // account handled
  jwtToken: {},
  wallet: {}, // Account specific object
  weiBalance: {}, // Account specific object
  networkId: 0,
  networkType: defaultNetworkType,
  defaultNetworkVersion: DEFAULT_NETWORK_VERSION,
  currencyData: {},
  tokenData: {}, // Account specific object
  customTokens: [], // Local-first custom ERC-20 tokens for active wallet address
  customTokenBalances: {}, // Keyed by "<normalizedNetwork>:<lowerTokenAddress>" -> raw decimal string
  assets: {}, // Account specific object
  tokenRates: {},
  transactions: [],
  unapprovedTypedMessages: {},
  unapprovedPersonalMsgs: {},
  unapprovedMsgs: {},
  unapprovedEncryptionPublicKeyMsgs: {},
  unapprovedDecryptMsgs: {},
  // preferences
  defaultPublicAddress: '',
  selectedAddress: '',
  supportedNetworks: { ...SUPPORTED_NETWORK_TYPES },
  selectedCurrency: 'USD',
  pastTransactions: [],
  paymentTx: [],
  theme: THEME_LIGHT_BLUE_NAME,
  crashReport: true,
  locale: LOCALE_EN,
  billboard: {},
  contacts: [],
  permissions: [],
  userInfoAccess: USER_INFO_REQUEST_NEW, // deprecate
  errorMsg: '',
  successMsg: '',
  iframeMetadata: { origin: '', name: '', icon: '' },
  embedState: {
    loginConfig: clone(config.loginConfig),
    isOAuthModalVisible: false,
    buttonPosition: 'bottom-left',
    torusWidgetVisibility: true,
    apiKey: 'torus-default',
  },
  whiteLabel: {
    isActive: false,
    theme: {},
    logoDark: '',
    logoLight: '',
    topupHide: config.hideTopup,
    featuredBillboardHide: false,
  },
  etherscanTx: [],
  badgesCompletion: {},
  wcConnectorSession: {},
  confirmModals: [],
  postboxKey: {},
  sessionExpiresAt: 0,
  lastActivityAt: 0,
  ethTransferOnly: config.ethTransferOnly,
  tssState: {
    initialized: false,
    tssAddress: '',
    tssPublicKeyHex: '',
    tssNonce: 0,
    tssTag: 'default',
    activeFactorPubHex: '',
    factors: [],
  },
}

export default initialState
