import { ethErrors } from 'eth-rpc-errors'
import { JsonRpcEngine } from 'json-rpc-engine'

import { normalizeOrigin } from '../utils/embedProtocol'
import { CAVEAT_NAMES, WALLET_PREFIX } from '../utils/enums'
import createMethodMiddleware from './utils/methodMiddleware'
import getRestrictedMethods from './utils/restrictedMethods'

const PERMISSIONS_STORAGE_KEY = 'saral_connected_sites_v1'

function loadPersistedPermissions() {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(PERMISSIONS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function savePersistedPermissions(map) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(PERMISSIONS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // ignore storage quota errors
  }
}

export default class PermissionsController {
  constructor({ getKeyringAccounts, setSiteMetadata } = {}) {
    this.getKeyringAccounts = getKeyringAccounts || (() => Promise.resolve([]))
    this.setSiteMetadata = setSiteMetadata || (() => {})
    this._restrictedMethods = getRestrictedMethods(this)
    this.pendingApprovals = {}
    this.permissionsByOrigin = loadPersistedPermissions()
  }

  createMiddleware({ origin }) {
    const normalizedOrigin = normalizeOrigin(origin) || String(origin || '')
    const engine = new JsonRpcEngine()

    engine.push(
      createMethodMiddleware({
        getAccounts: this.getAccounts.bind(this, normalizedOrigin),
        requestAccountsPermission: this._requestPermissions.bind(this, normalizedOrigin, { eth_accounts: {} }),
        setSiteMetadata: this.setSiteMetadata.bind(this),
      })
    )

    return engine.asMiddleware()
  }

  hasOriginPermission(origin) {
    const normalized = normalizeOrigin(origin)
    if (!normalized) return false
    const entry = this.permissionsByOrigin[normalized]
    return Boolean(entry && Array.isArray(entry.accounts) && entry.accounts.length > 0)
  }

  getPermittedSites() {
    return Object.entries(this.permissionsByOrigin).map(([origin, entry]) => ({
      origin,
      accounts: Array.isArray(entry.accounts) ? [...entry.accounts] : [],
      appName: entry.appName || origin,
      userInfoApproved: Boolean(entry.userInfoApproved),
      connectedAt: entry.connectedAt || 0,
      lastUsedAt: entry.lastUsedAt || entry.connectedAt || 0,
    }))
  }

  isUserInfoApproved(origin) {
    const normalized = normalizeOrigin(origin)
    if (!normalized) return false
    return Boolean(this.permissionsByOrigin[normalized]?.userInfoApproved)
  }

  grantOrigin(origin, accounts, { appName = '', userInfoApproved = false } = {}) {
    const normalized = normalizeOrigin(origin)
    if (!normalized) {
      throw new Error('Invalid origin for permission grant')
    }
    if (!Array.isArray(accounts) || accounts.length === 0) {
      throw new Error('Must provide non-empty array of account(s).')
    }
    const existing = this.permissionsByOrigin[normalized] || {}
    const now = Date.now()
    this.permissionsByOrigin[normalized] = {
      accounts: accounts.map((addr) => String(addr).toLowerCase()),
      appName: appName || existing.appName || normalized,
      userInfoApproved: Boolean(userInfoApproved || existing.userInfoApproved),
      connectedAt: existing.connectedAt || now,
      lastUsedAt: now,
    }
    savePersistedPermissions(this.permissionsByOrigin)
    return this.permissionsByOrigin[normalized]
  }

  setUserInfoConsent(origin, approved) {
    const normalized = normalizeOrigin(origin)
    if (!normalized || !this.permissionsByOrigin[normalized]) return
    this.permissionsByOrigin[normalized].userInfoApproved = Boolean(approved)
    this.permissionsByOrigin[normalized].lastUsedAt = Date.now()
    savePersistedPermissions(this.permissionsByOrigin)
  }

  async getAccounts(origin) {
    const normalized = normalizeOrigin(origin)
    if (!normalized) return []
    const entry = this.permissionsByOrigin[normalized]
    if (!entry || !Array.isArray(entry.accounts) || entry.accounts.length === 0) return []
    const keyringAccounts = (await this.getKeyringAccounts()).map((addr) => String(addr).toLowerCase())
    if (keyringAccounts.length === 0) return []
    return entry.accounts.filter((addr) => keyringAccounts.includes(addr.toLowerCase()))
  }

  async _requestPermissions(origin) {
    const normalized = normalizeOrigin(origin)
    if (!normalized) {
      throw ethErrors.rpc.invalidRequest({ message: 'Invalid requesting origin' })
    }
    const existing = await this.getAccounts(normalized)
    if (existing.length > 0) {
      return [{ parentCapability: 'eth_accounts', caveats: [{ type: 'filterResponse', value: existing, name: CAVEAT_NAMES.exposedAccounts }] }]
    }
    throw ethErrors.provider.unauthorized({ message: `Origin ${normalized} has not been approved. Call connect() first.` })
  }

  async approvePermissionsRequest(approved, accounts) {
    const { id, origin, appName } = approved.metadata || {}
    const approval = this.pendingApprovals[id]
    if (!approval) return
    try {
      await this.validatePermittedAccounts(accounts)
      if (origin) {
        this.grantOrigin(origin, accounts, { appName })
      }
      approval.resolve(approved.permissions)
    } catch (error) {
      approval.reject(ethErrors.rpc.invalidRequest({ message: error.message, data: error }))
    } finally {
      delete this.pendingApprovals[id]
    }
  }

  async rejectPermissionsRequest(id) {
    const approval = this.pendingApprovals[id]
    if (!approval) return
    approval.reject(ethErrors.provider.userRejectedRequest('User rejected permissions request'))
    delete this.pendingApprovals[id]
  }

  async validatePermittedAccounts(accounts) {
    if (!Array.isArray(accounts) || accounts.length === 0) {
      throw new Error('Must provide non-empty array of account(s).')
    }
    const allAccounts = new Set((await this.getKeyringAccounts()).map((addr) => String(addr).toLowerCase()))
    accounts.forEach((account) => {
      if (!allAccounts.has(String(account).toLowerCase())) {
        throw new Error(`Unknown account: ${account}`)
      }
    })
  }

  revokeOrigin(origin) {
    const normalized = normalizeOrigin(origin)
    if (!normalized || !this.permissionsByOrigin[normalized]) return false
    delete this.permissionsByOrigin[normalized]
    savePersistedPermissions(this.permissionsByOrigin)
    return true
  }

  removePermissionsFor(domains) {
    Object.keys(domains || {}).forEach((origin) => {
      this.revokeOrigin(origin)
    })
  }

  clearPermissions() {
    this.permissionsByOrigin = {}
    savePersistedPermissions(this.permissionsByOrigin)
  }
}

export function addInternalMethodPrefix(method) {
  return WALLET_PREFIX + method
}
