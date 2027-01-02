#!/usr/bin/env node
const { initDb, closeDb } = require('../src/config/db')
const partnerService = require('../src/services/partner.service')

function usage() {
  console.log(`Usage:
  node scripts/register-partner.js list
  node scripts/register-partner.js upsert --client-id=<id> --name=<name> --origins=<url1,url2> [--chains=4646,54635] [--providers=google,saral-auth0-email-passwordless] [--logo=<https-url>] [--dark=true|false]
  node scripts/register-partner.js delete --client-id=<id>`)
}

function getArg(name) {
  const prefix = `--${name}=`
  const found = process.argv.find((arg) => arg.startsWith(prefix))
  return found ? found.slice(prefix.length).trim() : ''
}

async function main() {
  const cmd = process.argv[2]
  if (!cmd || cmd === '-h' || cmd === '--help') {
    usage()
    return
  }
  await initDb()
  try {
    if (cmd === 'list') {
      const partners = await partnerService.listPartners()
      console.log(JSON.stringify(partners, null, 2))
    } else if (cmd === 'upsert') {
      const clientId = getArg('client-id')
      const appName = getArg('name')
      const originsRaw = getArg('origins')
      const chainsRaw = getArg('chains')
      const providersRaw = getArg('providers')
      const logoUrl = getArg('logo')
      const darkRaw = getArg('dark')
      const payload = {
        clientId,
        appName,
        allowedOrigins: originsRaw ? originsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [],
        allowedChains: chainsRaw ? chainsRaw.split(',').map((s) => Number(s.trim())).filter(Boolean) : [],
        allowedLoginProviders: providersRaw ? providersRaw.split(',').map((s) => s.trim()).filter(Boolean) : [],
        whiteLabel: {
          ...(logoUrl ? { logoUrl } : {}),
          ...(darkRaw ? { theme: { isDark: darkRaw === 'true' } } : {}),
        },
        enabled: true,
      }
      const saved = await partnerService.upsertPartner(payload)
      console.log('Registered partner app:')
      console.log(JSON.stringify(saved, null, 2))
    } else if (cmd === 'delete') {
      const clientId = getArg('client-id')
      const deleted = await partnerService.deletePartner(clientId)
      console.log(deleted ? `Deleted ${clientId}` : `Not found: ${clientId}`)
    } else {
      usage()
      process.exitCode = 1
    }
  } finally {
    await closeDb()
  }
}

main().catch((err) => {
  console.error('Partner CLI error:', err.message)
  process.exit(1)
})

