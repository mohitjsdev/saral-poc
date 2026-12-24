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
    t(data) {
      if (data === '') return data
      const translated = vuetify.framework.lang.t(`$vuetify.${data}`)
      return translated.replace('$vuetify.', '')
    },
  },
})

installSentry(Vue)

new Vue({
  router,
  store,
  render: (h) => h(App),
  vuetify,
}).$mount('#app')

// window.Vue = vue
