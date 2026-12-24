/* eslint-disable */
import assert from 'assert'
import {
  clampWarningMs,
  computeSessionExpiresAt,
  evaluateSessionStatus,
  formatRemainingTime,
  parsePositiveNumber,
} from '../../../src/utils/sessionTimer'

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${header}.${body}.sig`
}

describe('sessionTimer', () => {
  it('parsePositiveNumber returns fallback for invalid or non-positive values', () => {
    assert.strictEqual(parsePositiveNumber('15', 10), 15)
    assert.strictEqual(parsePositiveNumber('0', 10), 10)
    assert.strictEqual(parsePositiveNumber('-5', 10), 10)
    assert.strictEqual(parsePositiveNumber('abc', 10), 10)
    assert.strictEqual(parsePositiveNumber(undefined, 10), 10)
  })

  it('clampWarningMs caps warning window to half of shortest timeout', () => {
    assert.strictEqual(clampWarningMs(60000, 15 * 60000, 60 * 60000), 60000)
    assert.strictEqual(clampWarningMs(120000, 100000, 60 * 60000), 50000)
  })

  it('computeSessionExpiresAt picks min(jwt.exp, jwt.iat + maxDurationMs)', () => {
    const nowSec = 1700000000
    const maxMs = 60 * 60 * 1000

    // Auth0 exp is 10h, Go freshness window is 1h -> 1h wins
    const longToken = makeJwt({ iat: nowSec, exp: nowSec + 10 * 3600 })
    assert.strictEqual(computeSessionExpiresAt({ idToken: longToken, nowMs: nowSec * 1000, maxDurationMs: maxMs }), (nowSec + 3600) * 1000)

    // Auth0 exp is 15m, Go freshness window is 1h -> 15m wins
    const shortToken = makeJwt({ iat: nowSec, exp: nowSec + 900 })
    assert.strictEqual(computeSessionExpiresAt({ idToken: shortToken, nowMs: nowSec * 1000, maxDurationMs: maxMs }), (nowSec + 900) * 1000)

    // Non-JWT local bypass token falls back to nowMs + maxDurationMs
    assert.strictEqual(computeSessionExpiresAt({ idToken: 'blublu', nowMs: nowSec * 1000, maxDurationMs: maxMs }), nowSec * 1000 + maxMs)
  })

  it('evaluateSessionStatus reports active, warning, idle expiry, and token expiry priority', () => {
    const now = 1000000
    const idleMs = 15 * 60 * 1000
    const warnMs = 60 * 1000

    // Active
    let st = evaluateSessionStatus({
      nowMs: now,
      sessionExpiresAt: now + 30 * 60 * 1000,
      lastActivityAt: now - 60 * 1000,
      idleTimeoutMs: idleMs,
      warningMs: warnMs,
    })
    assert.strictEqual(st.expired, false)
    assert.strictEqual(st.warning, false)

    // Idle warning
    st = evaluateSessionStatus({
      nowMs: now,
      sessionExpiresAt: now + 30 * 60 * 1000,
      lastActivityAt: now - (idleMs - 30000),
      idleTimeoutMs: idleMs,
      warningMs: warnMs,
    })
    assert.strictEqual(st.expired, false)
    assert.strictEqual(st.warning, true)
    assert.strictEqual(st.warningReason, 'idle')
    assert.strictEqual(st.remainingMs, 30000)

    // Token warning beats idle warning when sooner
    st = evaluateSessionStatus({
      nowMs: now,
      sessionExpiresAt: now + 15000,
      lastActivityAt: now - (idleMs - 45000),
      idleTimeoutMs: idleMs,
      warningMs: warnMs,
    })
    assert.strictEqual(st.warning, true)
    assert.strictEqual(st.warningReason, 'expired')

    // Token expired beats idle expired
    st = evaluateSessionStatus({
      nowMs: now,
      sessionExpiresAt: now - 1000,
      lastActivityAt: now - idleMs - 1000,
      idleTimeoutMs: idleMs,
      warningMs: warnMs,
    })
    assert.strictEqual(st.expired, true)
    assert.strictEqual(st.reason, 'expired')

    // Idle expired
    st = evaluateSessionStatus({
      nowMs: now,
      sessionExpiresAt: now + 60000,
      lastActivityAt: now - idleMs,
      idleTimeoutMs: idleMs,
      warningMs: warnMs,
    })
    assert.strictEqual(st.expired, true)
    assert.strictEqual(st.reason, 'idle')
  })

  it('formatRemainingTime formats seconds and mm:ss cleanly', () => {
    assert.strictEqual(formatRemainingTime(0), '0s')
    assert.strictEqual(formatRemainingTime(45100), '46s')
    assert.strictEqual(formatRemainingTime(65000), '01:05')
  })
})

