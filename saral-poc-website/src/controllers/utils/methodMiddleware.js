import { ethErrors } from 'eth-rpc-errors'
import { createAsyncMiddleware } from 'json-rpc-engine'

async function handleRequestAccounts({ getAccounts, requestAccountsPermission, res }) {
  let accounts = await getAccounts()
  if (accounts.length > 0) {
    res.result = accounts
    return
  }
  try {
    await requestAccountsPermission()
  } catch (error) {
    res.error = error
    return
  }
  accounts = await getAccounts()
  if (accounts.length > 0) {
    res.result = accounts
  } else {
    res.error = ethErrors.provider.unauthorized('No permitted accounts available for this origin.')
  }
}

/**
 * Enforces per-origin permissions for account-reading RPC methods.
 */
export default function createMethodMiddleware({ getAccounts, requestAccountsPermission, setSiteMetadata }) {
  return createAsyncMiddleware(async (request, res, next) => {
    if (typeof request.method !== 'string') {
      res.error = ethErrors.rpc.invalidRequest({ data: request, message: 'Invalid rpc request' })
      return
    }

    switch (request.method) {
      case 'eth_accounts':
        res.result = await getAccounts()
        return
      case 'eth_requestAccounts':
        await handleRequestAccounts({ getAccounts, requestAccountsPermission, res })
        return
      case 'wallet_sendDomainMetadata':
        if (request.domainMetadata && typeof request.domainMetadata.name === 'string') {
          setSiteMetadata(request.origin, request.domainMetadata)
        }
        res.result = true
        return
      default:
        break
    }

    next()
  })
}
