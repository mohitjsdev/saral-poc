const assert = require('node:assert/strict')
const test = require('node:test')

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://unused:unused@127.0.0.1:5432/unused'

const { normalizeOrigin, sanitizeWhiteLabel, validatePartnerPayload, isOriginMatch } = require('../src/services/partner.service')

test('normalizeOrigin rejects wildcards and invalid schemes', () => {
  assert.equal(normalizeOrigin('https://dapp.example/path', { requireHttps: true }), 'https://dapp.example')
  assert.throws(() => normalizeOrigin('https://*.example.com', { requireHttps: true }))
  assert.throws(() => normalizeOrigin('http://dapp.example', { requireHttps: true }))
  assert.throws(() => normalizeOrigin('javascript:alert(1)', { requireHttps: false }))
})

test('validatePartnerPayload sanitizes whiteLabel and deduplicates origins', () => {
  const payload = validatePartnerPayload({
    clientId: 'partner_1',
    appName: 'Partner App',
    allowedOrigins: ['https://dapp.example/', 'https://dapp.example'],
    allowedChains: [4646, -1, 'invalid', 54635],
    whiteLabel: {
      appName: 'Partner',
      logoUrl: 'javascript:evil()',
      theme: { isDark: true, colors: { torusBrand1: '#0b5cd6' } },
    },
  })
  assert.deepEqual(payload.allowedOrigins, ['https://dapp.example'])
  assert.deepEqual(payload.allowedChains, [4646, 54635])
  assert.equal(payload.whiteLabel.logoUrl, undefined)
  assert.equal(payload.whiteLabel.theme.colors.torusBrand1, '#0b5cd6')
})

test('isOriginMatch requires exact scheme, host, and port', () => {
  assert.equal(isOriginMatch(['https://dapp.example'], 'https://dapp.example'), true)
  assert.equal(isOriginMatch(['https://dapp.example'], 'https://dapp.example:8443'), false)
  assert.equal(isOriginMatch(['https://dapp.example'], 'http://dapp.example'), false)
  assert.equal(isOriginMatch(['https://dapp.example'], 'https://evil-dapp.example'), false)
})

test('sanitizeWhiteLabel strips unsafe colors and URLs', () => {
  const clean = sanitizeWhiteLabel({
    logoUrl: 'data:text/html,<script>',
    theme: { isDark: false, colors: { torusBrand1: 'red;background:url(x)' } },
  })
  assert.equal(clean.logoUrl, undefined)
  assert.equal(clean.theme.colors, undefined)
})

