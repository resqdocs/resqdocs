// node --test --experimental-strip-types
// Akku (Maintainer 2026-12-15): Die Bridge wird über WLAN im Hintergrund nur im Einsatz und in den Einstellungen abgefragt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { backgroundCheckWanted, disconnectedPollDelay } from './bridgePolling.ts'

test('WLAN: nur Einsatz und Einstellungen, nie bei verdeckter App', () => {
  for (const tab of ['einsatz', 'einstellungen']) assert.equal(backgroundCheckWanted({ visible: true, ble: false, tab }), true, tab)
  for (const tab of ['protokolle', 'vorlagen']) assert.equal(backgroundCheckWanted({ visible: true, ble: false, tab }), false, tab)
  assert.equal(backgroundCheckWanted({ visible: false, ble: false, tab: 'einsatz' }), false)
})

test('Bluetooth bleibt wie bisher (eigene Regel in startMonitorWatch), aber nie bei verdeckter App', () => {
  assert.equal(backgroundCheckWanted({ visible: true, ble: true, tab: 'protokolle' }), true)
  assert.equal(backgroundCheckWanted({ visible: false, ble: true, tab: 'einsatz' }), false)
})

test('verdrahtet: Schleife fragt über backgroundCheckWanted, Tabwechsel prüft sofort in Einsatz und Einstellungen', () => {
  const conn = readFileSync(new URL('./useBridgeConnection.ts', import.meta.url), 'utf8')
  const loop = conn.slice(conn.indexOf('function startPolling'), conn.indexOf('function stopPolling'))
  assert.match(loop, /const wanted = backgroundCheckWanted\(\{ visible: document\.visibilityState === 'visible', ble: isBle\(\), tab: activeTab\.value \}\)/)
  assert.match(loop, /if \(wanted && !wasWanted\) missingSince = null/)
  assert.match(loop, /if \(wanted\) await check\(\)/)
  assert.match(conn, /if \(force\) missingSince = null/)
  assert.match(conn, /return disconnectedPollDelay\(now - missingSince\)/)
  const app = readFileSync(new URL('../App.vue', import.meta.url), 'utf8')
  assert.match(app, /if \(\(t === 'einsatz' \|\| t === 'einstellungen'\) && !thisDevice\.value\) void check\(\)/)
})

test('wachsender Abstand ohne Bridge: 5 s in der ersten Minute, dann 15 s, ab 5 Minuten 30 s', () => {
  assert.equal(disconnectedPollDelay(0), 5_000)
  assert.equal(disconnectedPollDelay(59_999), 5_000)
  assert.equal(disconnectedPollDelay(60_000), 15_000)
  assert.equal(disconnectedPollDelay(299_999), 15_000)
  assert.equal(disconnectedPollDelay(300_000), 30_000)
  assert.equal(disconnectedPollDelay(3_600_000), 30_000)
})
