<template>
  <div class="select-theme-container py-5 px-4">
    <div class="caption font-weight-medium text_2--text mb-3">{{ t('walletSettings.selectTheme') }}</div>
    <div class="saral-segmented-theme" role="group" :aria-label="t('saral.settings.appearance')">
      <button
        v-for="theme in themes"
        :key="theme.name"
        type="button"
        class="saral-segmented-theme__option gmt-display-change"
        :class="{ 'is-active': theme.name === activeTheme }"
        :aria-pressed="theme.name === activeTheme"
        @click="saveTheme(theme)"
      >
        <svg
          v-if="theme.name.startsWith('dark')"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
        <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="12" cy="12" r="4.5" />
          <line x1="12" y1="2" x2="12" y2="4.5" />
          <line x1="12" y1="19.5" x2="12" y2="22" />
          <line x1="4.93" y1="4.93" x2="6.7" y2="6.7" />
          <line x1="17.3" y1="17.3" x2="19.07" y2="19.07" />
          <line x1="2" y1="12" x2="4.5" y2="12" />
          <line x1="19.5" y1="12" x2="22" y2="12" />
          <line x1="4.93" y1="19.07" x2="6.7" y2="17.3" />
          <line x1="17.3" y1="6.7" x2="19.07" y2="4.93" />
        </svg>
        <span>{{ t(theme.label) }}</span>
      </button>
    </div>
  </div>
</template>

<script>
import log from 'loglevel'
import { mapActions, mapState } from 'vuex'

import themes from '../../../plugins/themes'

export default {
  name: 'DisplaySettings',
  data() {
    return {
      themes,
    }
  },
  computed: mapState({
    activeTheme: 'theme',
  }),
  methods: {
    ...mapActions(['setUserTheme']),
    async saveTheme(theme) {
      if (this.activeTheme === theme.name) return
      try {
        await this.setUserTheme(theme.name)
      } catch (error) {
        log.error(error)
      }
    },
  },
}
</script>

<style lang="scss" scoped>
@import 'Display.scss';
</style>
