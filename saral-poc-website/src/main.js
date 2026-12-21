import './registerServiceWorker'
import './reset.css'

import log from 'loglevel'
import Vue from 'vue'

import App from './App.vue'
import { vuetify } from './plugins'
import router from './router'
import store from './store'
import { installSentry } from './utils/sentry'

log.enableAll()
Vue.config.productionTip = false

// Loglevel init
const buildEnvironment = process.env.VUE_APP_TORUS_BUILD_ENV
let logLevel
switch (buildEnvironment) {
  case 'binance':
    logLevel = 'error'
    log.setDefaultLevel(logLevel)
    break
  case 'testing' || 'development' || 'lrc':
    logLevel = 'debug'
    log.setDefaultLevel(logLevel)
    break
  case 'production':
    logLevel = 'error'
    log.setDefaultLevel(logLevel)
    break
  default:
    logLevel = 'error'
    log.setDefaultLevel(logLevel)
    break
}

log.setLevel(logLevel)
log.info('VUE_APP_TORUS_BUILD_ENV', process.env.VUE_APP_TORUS_BUILD_ENV)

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
