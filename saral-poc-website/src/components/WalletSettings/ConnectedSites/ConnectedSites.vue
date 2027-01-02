<template>
  <div class="pa-4">
    <div v-if="sites.length === 0" class="body-2 text_3--text py-2">No partner apps are currently connected to this wallet.</div>
    <div v-else>
      <div v-for="site in sites" :key="site.origin" class="d-flex align-center justify-space-between py-3 connected-site-row">
        <div class="pr-3" style="min-width: 0">
          <div class="body-2 font-weight-medium text_1--text text-truncate">{{ site.appName || site.origin }}</div>
          <div class="caption text_3--text text-truncate">{{ site.origin }}</div>
          <div class="caption text_3--text">
            {{ site.accounts.length }} account(s)
            <span v-if="site.userInfoApproved">· Profile shared</span>
          </div>
        </div>
        <v-btn small outlined color="error" @click="revoke(site.origin)">Disconnect</v-btn>
      </div>
      <div class="d-flex justify-end pt-3">
        <v-btn small text color="error" @click="revokeAll">Disconnect All</v-btn>
      </div>
    </div>
  </div>
</template>

<script>
import torus from '../../../torus'

export default {
  name: 'ConnectedSites',
  data() {
    return {
      sites: [],
    }
  },
  mounted() {
    this.refresh()
  },
  methods: {
    refresh() {
      const controller = torus?.torusController?.permissionsController
      this.sites = controller ? controller.getPermittedSites() : []
    },
    revoke(origin) {
      const controller = torus?.torusController?.permissionsController
      if (controller) {
        controller.revokeOrigin(origin)
        this.refresh()
      }
    },
    revokeAll() {
      const controller = torus?.torusController?.permissionsController
      if (controller) {
        controller.clearPermissions()
        this.refresh()
      }
    },
  },
}
</script>

<style lang="scss" scoped>
.connected-site-row {
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);

  &:last-child {
    border-bottom: none;
  }
}
</style>
