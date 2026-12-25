<template>
  <v-app class="torus-app">
    <router-view />
  </v-app>
</template>

<script>
/* eslint-disable vue-scoped-css/require-scoped */

export default {
  mounted() {
    const pageHtml = document.querySelector('html')
    const pageBody = document.querySelector('body')
    const pageApplication = document.querySelector('.v-application')

    const bg = this.$route.name === 'popup' ? 'none' : ''
    if (pageHtml) pageHtml.style.background = bg
    if (pageBody) pageBody.style.background = bg
    if (pageApplication) pageApplication.style.background = bg
  },
}
</script>

<style lang="scss">
@import 'App.scss';
</style>
