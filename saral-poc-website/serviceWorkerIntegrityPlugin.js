/* eslint-disable import/no-extraneous-dependencies */

const fs = require('fs')
const path = require('path')
const log = require('loglevel')
const ssri = require('ssri')

const getFileName = (compilation, partialName) => Object.keys(compilation.assets).find((name) => name.includes(partialName))

class ServiceWorkerIntegrityPlugin {
  constructor(appPath, stringToReplace, serviceWorkerPath) {
    this.appPath = appPath
    this.stringToReplace = stringToReplace
    this.serviceWorkerPath = serviceWorkerPath
  }

  apply(compiler) {
    const ID = 'service-worker-integrity-plugin'
    const { Compilation, sources } = compiler.webpack
    const { RawSource } = sources

    let appIntegrity = ''

    compiler.hooks.thisCompilation.tap(ID, (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: ID,
          stage: Compilation.PROCESS_ASSETS_STAGE_REPORT,
        },
        () => {
          try {
            const serviceWorkerName = getFileName(compilation, this.serviceWorkerPath || 'service-worker.js')
            const appName = getFileName(compilation, 'js/app.')
            if (!serviceWorkerName || !appName) return

            const precacheManifestName = getFileName(compilation, 'precache-manifest.')
            const serviceWorkerSource = compilation.assets[serviceWorkerName].source().toString()
            if (precacheManifestName) {
              const precacheManifestSource = compilation.assets[precacheManifestName].source().toString()
              const strippedImportServiceWorkerSource = serviceWorkerSource.split('\n').slice(2).join('\n')
              const concatenatedServiceWorkerSource = `${precacheManifestSource.replace(/"/g, `${''}'`)}\n${strippedImportServiceWorkerSource}`
              compilation.updateAsset(serviceWorkerName, new RawSource(concatenatedServiceWorkerSource))
            }

            const finalSwSource = compilation.assets[serviceWorkerName].source().toString()
            const swIntegrity = ssri.fromData(finalSwSource, { algorithms: ['sha384'] }).toString()
            const appSource = compilation.assets[appName].source().toString()
            const patchedAppSource = appSource.replace(this.stringToReplace, swIntegrity)
            appIntegrity = ssri.fromData(patchedAppSource, { algorithms: ['sha384'] }).toString()
            compilation.emitAsset('js/app.js', new RawSource(patchedAppSource))
          } catch (error) {
            log.error('Could not run service worker integrity plugin', error)
          }
        }
      )
    })

    compiler.hooks.done.tap(ID, (stats) => {
      try {
        const appHTMLName = getFileName(stats.compilation, 'index.html')
        if (!appIntegrity || !appHTMLName) return
        const appHTMLPath = path.join(compiler.outputPath, appHTMLName)
        if (!fs.existsSync(appHTMLPath)) return
        const appHTMLFile = fs.readFileSync(appHTMLPath, 'utf8')
        const modifiedFile = appHTMLFile
          .replace(/app\.[\da-z]*\.js/, 'app.js')
          .replace(/(\/js\/app.js.*)(integrity="?sha384-[\d+/=A-Za-z]*"?)( *><\/script>)/, `$1integrity="${appIntegrity}"$3`)
        fs.writeFileSync(appHTMLPath, modifiedFile)
      } catch (error) {
        log.error('Could not run service worker integrity plugin on compilation', error)
      }
    })
  }
}

module.exports = ServiceWorkerIntegrityPlugin
