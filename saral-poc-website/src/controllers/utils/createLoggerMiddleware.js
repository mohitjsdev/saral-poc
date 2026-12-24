import log from 'loglevel'

/**
 * Returns a middleware that logs RPC activity
 * @param {{ origin: string }} opts - The middleware options
 * @returns {Function}
 */
function createLoggerMiddleware() {
  return function loggerMiddleware(/** @type {any} */ request, /** @type {any} */ response, /** @type {Function} */ next) {
    next((callback) => {
      if (response.error) {
        log.error('Error in RPC response:\n', response)
      }
      if (request.isMetamaskInternal) return
      callback()
    })
  }
}

export default createLoggerMiddleware
