// node --test --experimental-strip-types
// „Im Handy speichern“ (Android ab 11): Die Verbindung aus der App gehört nur ResQDocs, Android zeigt dafür kein
// WLAN-Zeichen und verbindet später nicht von selbst. Nach dem Umbenennen passte das gespeicherte WLAN eines Testers
// nicht mehr (3.0.0, Build 47). Gespeichert über die Rückfrage des Systems ist es ein normales WLAN.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BRIDGE_WIFI_PASSWORD, canSaveInSystem, saveBridgeWifiWith } from './bridgeWifiJoin.ts'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('nur Android ab 11 (API 30); iOS speichert beim Verbinden selbst', () => {
  assert.equal(canSaveInSystem('android', 30), true)
  assert.equal(canSaveInSystem('android', 29), false)
  assert.equal(canSaveInSystem('android', null), false)
  assert.equal(canSaveInSystem('ios', 99), false)
  assert.equal(canSaveInSystem('web', 99), false)
})

test('speichern: Name und gemeinsames Passwort ans System, gespeichert oder vorhanden wird gemerkt', async () => {
  for (const [reply, expected, remembered] of [['saved', 'saved', true], ['exists', 'exists', true], ['cancelled', 'cancelled', false], ['weird', 'failed', false]] as const) {
    const calls: unknown[] = []
    const kept: string[] = []
    const s = await saveBridgeWifiWith({
      platform: 'android',
      sdkInt: 34,
      ssid: 'ResQDocs-RTW1',
      native: { save: async (o) => (calls.push(o), { status: reply }) },
      remember: (x) => kept.push(x),
    })
    assert.equal(s, expected)
    assert.deepEqual(calls, [{ ssid: 'ResQDocs-RTW1', passphrase: BRIDGE_WIFI_PASSWORD }])
    assert.deepEqual(kept, remembered ? ['ResQDocs-RTW1'] : [])
  }
})

test('nichts ans System: alte Android-Version, fremder Name, Fehler wirft nicht', async () => {
  let called = 0
  const native = { save: async () => (called++, { status: 'saved' }) }
  const base = { platform: 'android', ssid: 'ResQDocs-RTW1', native, remember: () => {} }
  assert.equal(await saveBridgeWifiWith({ ...base, sdkInt: 29 }), 'unsupported')
  assert.equal(await saveBridgeWifiWith({ ...base, sdkInt: 34, ssid: 'Wache' }), 'failed')
  assert.equal(await saveBridgeWifiWith({ ...base, sdkInt: 34, ssid: 'ResQDocs-' }), 'failed')
  assert.equal(called, 0)
  assert.equal(await saveBridgeWifiWith({ ...base, sdkInt: 34, native: { save: async () => { throw new Error('x') } } }), 'failed')
})

test('nativ: Rückfrage des Systems (ACTION_WIFI_ADD_NETWORKS), ab API 30, Ergebnis ohne Absturz', () => {
  const k = read('../../android/app/src/main/java/app/resqdocs/BridgeWifiPlugin.kt')
  const save = k.slice(k.indexOf('fun save(call: PluginCall)'), k.indexOf('fun status(call: PluginCall)'))
  assert.match(save, /Build\.VERSION\.SDK_INT < Build\.VERSION_CODES\.R\) \{\s*call\.resolve\(reply\("unsupported"\)\)/)
  assert.match(save, /WifiNetworkSuggestion\.Builder\(\)\.setSsid\(ssid\)\.setWpa2Passphrase\(passphrase\)/)
  assert.match(save, /Intent\(Settings\.ACTION_WIFI_ADD_NETWORKS\)/)
  assert.match(save, /Settings\.EXTRA_WIFI_NETWORK_LIST/)
  assert.match(save, /startActivityForResult\(call, intent, "saveResult"\)/)
  assert.match(save, /catch \(e: RuntimeException\)/, 'fehlt das Fenster, nie abstürzen')
  assert.match(save, /@ActivityCallback\s*private fun saveResult\(pending: PluginCall\?, result: ActivityResult\)/)
  assert.match(k, /Settings\.ADD_WIFI_RESULT_ALREADY_EXISTS -> "exists"/)
})

test('Oberfläche: Bridge-Seite (nur WLAN, Android ab 11) und nach dem Umbenennen; Hinweis beim Umbenennen für alle', () => {
  const page = read('../components/settings/bridge/BridgePage.vue')
  assert.match(page, /v-if="!isBle && wifiCanSave && wifiSsid"[^>]*data-bridge-wifi-save>/)
  assert.match(page, /<InfoTip :info="INFO\.bridgeWifiSave" \/>/)
  // Nach dem Umbenennen steht das Angebot auf der Seite (das Fenster schließt beim Speichern, Maintainer 2026-12-16).
  assert.match(page, /v-if="wifiCanSave && renameState\.phase !== 'connecting' && !isBle && !savedInSystem\(renameState\.name\)"[^>]*data-bridge-rename-wifi-save/)
  const terms = read('../../../../packages/protocol-core-ui/terms.ts')
  assert.match(terms, /nameNote: '[^']*wähl es dort danach unter dem neuen Namen neu aus\.'/)
})
