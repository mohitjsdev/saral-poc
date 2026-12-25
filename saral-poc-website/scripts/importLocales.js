const fs = require('fs')
const path = require('path')

const i18nDir = path.resolve(__dirname, '../src/plugins/i18n')
const englishPath = path.join(i18nDir, 'english.json')

if (!fs.existsSync(englishPath)) {
  console.error(`Missing local locale file: ${englishPath}`)
  process.exit(1)
}
