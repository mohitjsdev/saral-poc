import './registerServiceWorker'
import './reset.css'

import log from 'loglevel'
import Vue from 'vue'

import App from './App.vue'
import { vuetify } from './plugins'
import router from './router'
import store from './store'
import { installSentry } from './utils/sentry'

Vue.config.productionTip = false

// Loglevel init (keep error-only in production; warn-only in dev/testing)
const buildEnvironment = process.env.VUE_APP_TORUS_BUILD_ENV
let logLevel = 'error'
switch (buildEnvironment) {
  case 'testing':
  case 'development':
  case 'lrc':
    logLevel = process.env.NODE_ENV === 'production' ? 'error' : 'warn'
    break
  case 'binance':
  case 'production':
  default:
    logLevel = 'error'
    break
}

log.setDefaultLevel(logLevel)
log.setLevel(logLevel)

Vue.mixin({
  methods: {
    // t('saral.history.showing', 1, 10, 42) fills {0}, {1}, {2} in the translated text
    t(data, ...params) {
      if (data === '') return data
      const translated = vuetify.framework.lang.t(`$vuetify.${data}`, ...params)
      return translated.replace('$vuetify.', '')
    },
    // Splits a translation around its {0} placeholder, so markup (e.g. <strong>) can sit in between
    tParts(data) {
      const marker = '\u0000'
      return this.t(data, marker).split(marker)
    },
  },
})

installSentry(Vue)

Vue.config.errorHandler = (err, _vm, info) => {
  log.error('Unhandled Vue error:', info, err)
}

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    log.error('Unhandled promise rejection:', event.reason)
  })
  window.addEventListener('error', (event) => {
    log.error('Unhandled window error:', event.error || event.message)
  })
}

router.onError((err) => {
  log.error('Router navigation error:', err)
})

new Vue({
  router,
  store,
  render: (h) => h(App),
  vuetify,
}).$mount('#app')

// window.Vue = vue
