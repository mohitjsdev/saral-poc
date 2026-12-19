import AbstractLoginHandler from './AbstractLoginHandler'

class TestHandler extends AbstractLoginHandler {
  constructor(params) {
    super(params)
    this.verifierId = ''
  }

  async handleLoginWindow() {
    if (process.env.NODE_ENV === 'production' && process.env.VUE_APP_BYPASS_OAUTH !== 'true') {
      throw new Error('Local test login bypass is disabled in production builds')
    }
    const presetUser = typeof window !== 'undefined' ? window.__TORUS_TEST_USER_ID__ : ''
    let verifierId = presetUser
    if (!verifierId) {
      // eslint-disable-next-line no-alert
      verifierId = window.prompt('Enter local test user ID (Saral Local Dev):', 'localuser@saral.test')
    }
    if (!verifierId || !verifierId.trim()) {
      throw new Error('User cancelled login')
    }
    this.verifierId = verifierId.trim()
    return {
      accessToken: 'blublu',
      idToken: 'blublu',
      verifierId: this.verifierId,
    }
  }

  async getUserInfo({ verifierId }) {
    const id = verifierId || this.verifierId || 'localuser@saral.test'
    return {
      email: id,
      name: id,
      profileImage: '',
      verifier: this.verifier,
      verifierId: id,
      typeOfLogin: this.typeOfLogin,
    }
  }
}

export default TestHandler
