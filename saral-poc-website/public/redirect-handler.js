/* eslint-disable */
;(function () {
  function storageAvailable(type) {
    var storage
    try {
      storage = window[type]
      var x = '__storage_test__'
      storage.setItem(x, x)
      storage.removeItem(x)
      return true
    } catch (e) {
      return (
        e &&
        (e.code === 22 || e.code === 1014 || e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') &&
        storage &&
        storage.length !== 0
      )
    }
  }

  function showCloseText() {
    var closeText = document.getElementById('closeText')
    var spinner = document.getElementById('spinner')
    if (closeText) closeText.style.display = 'block'
    if (spinner) spinner.style.display = 'none'
  }

  function applyTheme() {
    var theme = 'dark'
    if (storageAvailable('localStorage')) {
      var torusTheme = localStorage.getItem('torus-theme')
      if (torusTheme) theme = torusTheme.split('-')[0]
    }
    if (storageAvailable('sessionStorage')) {
      var torusWhiteLabel = sessionStorage.getItem('torus-white-label')
      if (torusWhiteLabel !== null) {
        try {
          var whiteLabelData = JSON.parse(torusWhiteLabel)
          if (whiteLabelData.theme) {
            theme = whiteLabelData.theme.isDark ? 'dark' : 'light'
            if (whiteLabelData.theme.colors && whiteLabelData.theme.colors.torusBrand1) {
              var beats = document.querySelectorAll('.spinner .beat')
              for (var i = 0; i < beats.length; i += 1) {
                beats[i].style.backgroundColor = whiteLabelData.theme.colors.torusBrand1
              }
            }
          }
        } catch (_err) {
          // ignore malformed theme cache
        }
      }
    }
    if (theme === 'dark') {
      document.body.style.backgroundColor = '#040a18'
      var title = document.querySelector('h1.title')
      if (title) title.style.color = '#eaf1ff'
    }
  }

  function parseRedirectPayload(url) {
    var hash = url.hash ? url.hash.slice(1) : ''
    var hashParams = {}
    if (hash) {
      hash.split('&').forEach(function (item) {
        var idx = item.indexOf('=')
        if (idx > 0) hashParams[item.slice(0, idx)] = item.slice(idx + 1)
      })
    }
    var queryParams = {}
    url.searchParams.forEach(function (value, key) {
      queryParams[key] = value
    })
    var instanceParams = {}
    var error = ''
    try {
      var rawState = hashParams.state || queryParams.state
      if (rawState) {
        instanceParams = JSON.parse(window.atob(decodeURIComponent(decodeURIComponent(rawState)))) || {}
      }
      error = hashParams.error_description || hashParams.error || queryParams.error_description || queryParams.error || ''
    } catch (_err) {
      error = ''
    }
    return { instanceParams: instanceParams, hashParams: hashParams, queryParams: queryParams, error: error }
  }

  applyTheme()

  var url = new URL(window.location.href)
  var preopenInstanceId = url.searchParams.get('preopenInstanceId')
  var bc

  if (!preopenInstanceId) {
    var msgContainer = document.getElementById('message')
    if (msgContainer) msgContainer.style.visibility = 'visible'

    try {
      var parsed = parseRedirectPayload(url)
      if (!window.opener) {
        window.location.replace(url.origin + window.location.search + window.location.hash)
        return
      }

      var envelope = {
        data: {
          instanceParams: parsed.instanceParams,
          hashParams: parsed.hashParams,
          queryParams: parsed.queryParams,
        },
        error: parsed.error,
      }

      // Direct same-origin postMessage works even when BroadcastChannel is storage-partitioned
      try {
        window.opener.postMessage(
          { type: 'saral:oauth-redirect', instanceId: parsed.instanceParams.instanceId || '', payload: envelope },
          url.origin
        )
      } catch (_pmErr) {
        // ignore postMessage failure when opener is cross-origin
      }

      if (typeof window.BroadcastChannel === 'function' && parsed.instanceParams.instanceId) {
        var redirectFallbackTimer
        bc = new window.BroadcastChannel('redirect_channel_' + parsed.instanceParams.instanceId)
        bc.addEventListener('message', function (ev) {
          clearTimeout(redirectFallbackTimer)
          if (bc) bc.close()
          window.close()
          showCloseText()
        })
        bc.postMessage(envelope)
        redirectFallbackTimer = setTimeout(function () {
          window.location.href = url.origin + window.location.search + window.location.hash
        }, 5000)
      } else {
        setTimeout(function () {
          window.close()
          showCloseText()
        }, 300)
      }
    } catch (_err) {
      if (bc) bc.close()
      window.close()
      showCloseText()
    }
    return
  }

  try {
    if (typeof window.BroadcastChannel === 'function') {
      bc = new window.BroadcastChannel('preopen_channel_' + preopenInstanceId)
      bc.onmessage = function (ev) {
        var data = ev.data || {}
        if (data.preopenInstanceId === preopenInstanceId && data.payload && data.payload.url) {
          window.location.href = data.payload.url
        } else if (data.preopenInstanceId === preopenInstanceId && data.message === 'setup_complete') {
          bc.postMessage({
            data: {
              preopenInstanceId: preopenInstanceId,
              message: 'popup_loaded',
            },
          })
        }
        if (data.error) {
          bc.close()
        }
      }
    }
  } catch (_err) {
    if (bc) bc.close()
    window.close()
    showCloseText()
  }
})()

