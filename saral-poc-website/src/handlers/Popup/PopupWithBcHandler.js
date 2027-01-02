import { BroadcastChannel } from 'broadcast-channel'

import { POPUP_LOADED, POPUP_RESULT } from '../../utils/enums'
import { broadcastChannelOptions } from '../../utils/utils'
import PopupHandler from './PopupHandler'

class PopupWithBcHandler extends PopupHandler {
  constructor({ url, target, features, preopenInstanceId, channelName }) {
    super({ url, target, features, preopenInstanceId })
    this.channelName = channelName
    this.bc = new BroadcastChannel(channelName, broadcastChannelOptions)
  }

  handle(successExtraFn) {
    return new Promise((resolve, reject) => {
      let settled = false
      let onWindowMessage
      const cleanup = () => {
        if (onWindowMessage) window.removeEventListener('message', onWindowMessage)
        this.bc.close()
      }
      const processResult = async (payload) => {
        if (settled) return
        settled = true
        try {
          const { error, data } = payload || {}
          if (error) {
            reject(new Error(error))
            return
          }
          if (successExtraFn) await successExtraFn.call(this, data)
          resolve(data)
        } catch (error) {
          reject(error)
        } finally {
          cleanup()
          this.close()
        }
      }
      onWindowMessage = (event) => {
        if (event.origin !== window.location.origin) return
        const msg = event.data
        if (!msg || msg.type !== 'saral:oauth-redirect' || !msg.payload) return
        if (this.channelName && msg.instanceId && !this.channelName.endsWith(msg.instanceId)) return
        processResult(msg.payload)
      }
      this.once('close', () => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('user closed popup'))
      })
      window.addEventListener('message', onWindowMessage)
      this.bc.addEventListener('message', async (ev) => {
        await processResult(ev)
      })
      return this.open()
    })
  }

  handleWithHandshake({ payload, successExtraFn }) {
    return new Promise((resolve, reject) => {
      this.once('close', () => {
        this.bc.close()
        reject(new Error('user closed popup'))
      })
      this.bc.addEventListener('message', async (ev) => {
        try {
          const { error, data } = ev
          if (error) {
            reject(new Error(error))
            return
          }
          const { type = '' } = data || {}
          if (type === POPUP_LOADED) {
            await this.bc.postMessage({
              data: payload,
            })
          } else if (type === POPUP_RESULT) {
            if (successExtraFn) await successExtraFn.call(this, data)
            resolve(data)
            this.bc.close()
            this.close()
          }
        } catch (error) {
          reject(error)
          this.bc.close()
          this.close()
        }
      })
      return this.open()
    })
  }
}
export default PopupWithBcHandler
