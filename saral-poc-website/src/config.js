import log from 'loglevel'

import {
  APPLE,
  APPLE_VERIFIER,
  DISCORD,
  DISCORD_VERIFIER,
  // EMAIL_PASSWORD,
  FACEBOOK,
  FACEBOOK_VERIFIER,
  GITHUB,
  GITHUB_VERIFIER,
  GOOGLE,
  GOOGLE_VERIFIER,
  HOSTED_EMAIL_PASSWORDLESS_VERIFIER,
  JWT,
  // JWT,
  KAKAO,
  KAKAO_VERIFIER,
  LINE,
  LINE_VERIFIER,
  LINKEDIN,
  LINKEDIN_VERIFIER,
  LOCAL_TEST,
  REDDIT,
  REDDIT_VERIFIER,
  TEST_VERIFIER,
  TWITCH,
  TWITCH_VERIFIER,
  TWITTER,
  TWITTER_VERIFIER,
  WECHAT,
  WECHAT_VERIFIER,
  // WEIBO,
  // WEIBO_VERIFIER,
} from './utils/enums'
import { resolveLocalOriginUrl } from './utils/localOrigin'
import {
  clampWarningMs,
  DEFAULT_IDLE_TIMEOUT_MIN,
  DEFAULT_SESSION_MAX_MIN,
  DEFAULT_SESSION_WARNING_SEC,
  parsePositiveNumber,
} from './utils/sessionTimer'

const {
  VUE_APP_ALLOW_HOST,
  VUE_APP_API_HOST,
  VUE_APP_BASE_ROUTE,
  VUE_APP_BYPASS_OAUTH,
  VUE_APP_COMMON_API_HOST,
  VUE_APP_GOOGLE_CLIENT_ID,
  VUE_APP_APPLE_CLIENT_ID,
  VUE_APP_DISCORD_CLIENT_ID,
  VUE_APP_FACEBOOK_CLIENT_ID,
  VUE_APP_GITHUB_CLIENT_ID,
  VUE_APP_LINE_CLIENT_ID,
  VUE_APP_LINKEDIN_CLIENT_ID,
  VUE_APP_REDDIT_CLIENT_ID,
  VUE_APP_TWITCH_CLIENT_ID,
  VUE_APP_TWITTER_CLIENT_ID,
  VUE_APP_LOGIN_DOMAIN,
  VUE_APP_HOSTED_EMAIL_PASSWORDLESS_CLIENT_ID,
  VUE_APP_USE_AUTH0_FOR_GOOGLE,
  VUE_APP_WECHAT_CLIENT_ID,
  VUE_APP_KAKAO_CLIENT_ID,
  VUE_APP_LOCAL_CLUSTER,
  VUE_APP_METADATA_HOST,
  VUE_APP_HIDE_TOPUP,
  VUE_APP_INFURA_KEY,
  VUE_APP_ETH_TRANSFER_ONLY,
  VUE_APP_SHOW_SPRING_FESTIVAL,
  VUE_APP_IDLE_TIMEOUT_MIN,
  VUE_APP_SESSION_MAX_MIN,
  VUE_APP_SESSION_WARNING_SEC,
  VUE_APP_TSS_NETWORK,
  VUE_APP_WEB3AUTH_CLIENT_ID,
  VUE_APP_PARTNER_REGISTRY_URL,
  VUE_APP_ALLOWED_EMBED_ORIGINS,
  VUE_APP_TERMS_URL,
  VUE_APP_PRIVACY_URL,
  VUE_APP_DOCS_URL,
} = process.env

const baseUrl = resolveLocalOriginUrl('', VUE_APP_BASE_ROUTE || 'https://localhost:3000')

const baseRoute = baseUrl + process.env.BASE_URL

const redirectURI = `${baseUrl}/redirect`

const LOGIN_DOMAIN = VUE_APP_LOGIN_DOMAIN

// no legacy provider overrides

const isLocalCluster = VUE_APP_LOCAL_CLUSTER === 'true'
const isProduction = process.env.NODE_ENV === 'production'
const localApiBase = `${baseUrl}/local-api`
const bypassOAuth = VUE_APP_BYPASS_OAUTH === 'true' && !(isProduction && !isLocalCluster)

if (VUE_APP_BYPASS_OAUTH === 'true' && isProduction && !isLocalCluster) {
  log.error('Security guard: VUE_APP_BYPASS_OAUTH=true is ignored in production builds.')
}

const useAuth0ForGoogle =
  VUE_APP_USE_AUTH0_FOR_GOOGLE === 'true' &&
  Boolean(HOSTED_EMAIL_PASSWORDLESS_VERIFIER && VUE_APP_HOSTED_EMAIL_PASSWORDLESS_CLIENT_ID && LOGIN_DOMAIN)

const idleTimeoutMs = parsePositiveNumber(VUE_APP_IDLE_TIMEOUT_MIN, DEFAULT_IDLE_TIMEOUT_MIN) * 60 * 1000
const sessionMaxMs = parsePositiveNumber(VUE_APP_SESSION_MAX_MIN, DEFAULT_SESSION_MAX_MIN) * 60 * 1000
const sessionWarningMs = clampWarningMs(
  parsePositiveNumber(VUE_APP_SESSION_WARNING_SEC, DEFAULT_SESSION_WARNING_SEC) * 1000,
  idleTimeoutMs,
  sessionMaxMs
)

// In Modal, show 6 by default (view more)
export default {
  baseUrl,
  baseRoute,
  commonApiHost: VUE_APP_COMMON_API_HOST || (isLocalCluster ? localApiBase : ''),
  metadataHost: resolveLocalOriginUrl('/local-meta', VUE_APP_METADATA_HOST || ''),
  allowHost: resolveLocalOriginUrl('/local-allow', VUE_APP_ALLOW_HOST || ''),
  localCluster: isLocalCluster,
  bypassOAuth,
  idleTimeoutMs,
  sessionMaxMs,
  sessionWarningMs,
  api: VUE_APP_API_HOST || (isLocalCluster ? localApiBase : ''),
  infuraKey: VUE_APP_INFURA_KEY || '',
  supportUrl: process.env.VUE_APP_SUPPORT_URL || '',
  tssNetwork: VUE_APP_TSS_NETWORK || (isLocalCluster ? 'testnet' : 'mainnet'),
  web3AuthClientId: VUE_APP_WEB3AUTH_CLIENT_ID || (isLocalCluster ? 'local-test' : ''),
  partnerRegistryUrl: VUE_APP_PARTNER_REGISTRY_URL || resolveLocalOriginUrl('/local-meta', VUE_APP_METADATA_HOST || ''),
  allowedEmbedOrigins: String(VUE_APP_ALLOWED_EMBED_ORIGINS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean),
  termsUrl: VUE_APP_TERMS_URL || `${baseUrl}/terms`,
  privacyUrl: VUE_APP_PRIVACY_URL || `${baseUrl}/privacy`,
  docsUrl: VUE_APP_DOCS_URL || `${baseUrl}/docs`,

  // show spring festival slide
  showSpringFestival: VUE_APP_SHOW_SPRING_FESTIVAL === 'true',

  hideTopup: true || VUE_APP_HIDE_TOPUP === 'true' || isLocalCluster,
  ethTransferOnly: VUE_APP_ETH_TRANSFER_ONLY === 'true',

  redirect_uri: redirectURI,
  supportedCurrencies: ['USD', 'AUD', 'BTC', 'CAD', 'DAI', 'ETC', 'EUR', 'GBP', 'HKD', 'IDR', 'INR', 'JPY', 'PHP', 'RUB', 'SGD', 'UAH'],
  additionalCurrencies: ['ANT', 'BAT', 'DASH', 'DGD', 'GNO', 'LTC', 'QTUM', 'REP', 'SAI', 'XEM', 'XLM', 'XMR', 'XRP', 'ZEC'],
  logosUrl: isLocalCluster ? `${baseUrl}/images/logos` : `${baseUrl}/images/logos`,

  // key is the verifier
  loginConfig: {
    ...(GOOGLE_VERIFIER && {
      [GOOGLE_VERIFIER]: {
        typeOfLogin: useAuth0ForGoogle ? JWT : GOOGLE,
        ...(useAuth0ForGoogle && { targetVerifier: HOSTED_EMAIL_PASSWORDLESS_VERIFIER }),
        name: GOOGLE,
        description: 'dappLogin.continue',
        clientId: useAuth0ForGoogle ? VUE_APP_HOSTED_EMAIL_PASSWORDLESS_CLIENT_ID : VUE_APP_GOOGLE_CLIENT_ID,
        ...(useAuth0ForGoogle && {
          jwtParameters: {
            domain: LOGIN_DOMAIN,
            verifierIdField: 'email',
            connection: 'google-oauth2',
            isVerifierIdCaseSensitive: false,
          },
        }),
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        mainOption: true,
        showOnDesktop: true,
        showOnMobile: true,
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(FACEBOOK_VERIFIER && {
      [FACEBOOK_VERIFIER]: {
        description: '',
        typeOfLogin: FACEBOOK,
        name: FACEBOOK,
        clientId: VUE_APP_FACEBOOK_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        mainOption: true,
        showOnDesktop: true,
        showOnMobile: true,
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(TWITTER_VERIFIER && {
      [TWITTER_VERIFIER]: {
        description: '',
        typeOfLogin: TWITTER,
        name: TWITTER,
        clientId: VUE_APP_TWITTER_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        mainOption: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'twitter',
          isVerifierIdCaseSensitive: false,
        },
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(DISCORD_VERIFIER && {
      [DISCORD_VERIFIER]: {
        description: '',
        typeOfLogin: DISCORD,
        name: DISCORD,
        clientId: VUE_APP_DISCORD_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        mainOption: true,
        showOnDesktop: true,
        showOnMobile: true,
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(LINE_VERIFIER && {
      [LINE_VERIFIER]: {
        description: '',
        typeOfLogin: LINE,
        name: 'LINE',
        clientId: VUE_APP_LINE_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'line',
        },
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(REDDIT_VERIFIER && {
      [REDDIT_VERIFIER]: {
        description: '',
        typeOfLogin: REDDIT,
        name: REDDIT,
        clientId: VUE_APP_REDDIT_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(APPLE_VERIFIER && {
      [APPLE_VERIFIER]: {
        description: '',
        typeOfLogin: APPLE,
        name: APPLE,
        clientId: VUE_APP_APPLE_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'apple',
        },
        // For torus only
        hasLightLogo: true,
        torusDescription: '',
      },
    }),
    ...(GITHUB_VERIFIER && {
      [GITHUB_VERIFIER]: {
        description: '',
        typeOfLogin: GITHUB,
        name: 'GitHub',
        clientId: VUE_APP_GITHUB_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'github',
          isVerifierIdCaseSensitive: false,
        },
        // For torus only
        hasLightLogo: true,
        torusDescription: '',
      },
    }),
    ...(TWITCH_VERIFIER && {
      [TWITCH_VERIFIER]: {
        description: '',
        typeOfLogin: TWITCH,
        name: TWITCH,
        clientId: VUE_APP_TWITCH_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(LINKEDIN_VERIFIER && {
      [LINKEDIN_VERIFIER]: {
        description: '',
        typeOfLogin: LINKEDIN,
        name: 'LinkedIn',
        clientId: VUE_APP_LINKEDIN_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'linkedin',
        },
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(WECHAT_VERIFIER && {
      [WECHAT_VERIFIER]: {
        description: '',
        typeOfLogin: WECHAT,
        name: 'WeChat',
        clientId: VUE_APP_WECHAT_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: false,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'Wechat',
        },
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(KAKAO_VERIFIER && {
      [KAKAO_VERIFIER]: {
        description: '',
        typeOfLogin: KAKAO,
        name: 'Kakao',
        clientId: VUE_APP_KAKAO_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          connection: 'Kakao',
        },
        // For torus only
        hasLightLogo: false,
        torusDescription: '',
      },
    }),
    ...(HOSTED_EMAIL_PASSWORDLESS_VERIFIER && {
      [HOSTED_EMAIL_PASSWORDLESS_VERIFIER]: {
        description: 'dappLogin.continue',
        typeOfLogin: JWT,
        name: 'email',
        clientId: VUE_APP_HOSTED_EMAIL_PASSWORDLESS_CLIENT_ID,
        logoHover: '',
        logoLight: '',
        logoDark: '',
        showOnModal: true,
        showOnDesktop: true,
        showOnMobile: true,
        jwtParameters: {
          domain: LOGIN_DOMAIN,
          verifierIdField: 'email',
          connection: 'email',
          isVerifierIdCaseSensitive: false,
        },
        // For torus only
        hasLightLogo: true,
        torusDescription: 'login.signUpEmail',
      },
    }),
    ...(TEST_VERIFIER &&
      (!isProduction || isLocalCluster || bypassOAuth) && {
        [TEST_VERIFIER]: {
          description: '',
          typeOfLogin: LOCAL_TEST,
          name: 'jwt',
          clientId: 'local-test',
          logoHover: '',
          logoLight: '',
          logoDark: '',
          showOnModal: true,
          mainOption: true,
          showOnDesktop: true,
          showOnMobile: true,
          hasLightLogo: false,
          priority: 0,
          torusDescription: 'Local Dev Login (Bypass OAuth)',
        },
      }),
    // ...(WEIBO_VERIFIER && {
    //   [WEIBO_VERIFIER]: {
    //     description: '',
    //     typeOfLogin: WEIBO,
    //     clientId: VUE_APP_WEIBO_CLIENT_ID,
    //     logoHover: '',
    //     logoLight: '',
    //     logoDark: '',
    //     showOnModal: true,
    //     jwtParameters: {
    //       domain: LOGIN_DOMAIN,
    //       connection: 'weibo',
    //       isVerifierIdCaseSensitive: false,
    //     },
    //     // For torus only
    //     hasLightLogo: false,
    //     torusDescription: '',
    //   },
    // }),
  },
}
