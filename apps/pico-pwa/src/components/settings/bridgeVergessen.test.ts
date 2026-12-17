// node --test --experimental-strip-types
// Abgegebene oder entfernte Bridge (Maintainer 2026-12-16): Die Karte „Deine Bridge“ nennt sie nicht mehr, auch nach
// einem Neustart; eine nur gemerkte, ungekoppelte Bridge lässt sich mit „Nicht mehr anzeigen“ vergessen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const wifi = readFileSync(new URL('../../pico/bridgeWifi.ts', import.meta.url), 'utf8')
const page = readFileSync(new URL('./bridge/BridgePage.vue', import.meta.url), 'utf8')

test('vergessen bleibt über den Neustart (localStorage), nicht nur für die Sitzung', () => {
  assert.match(wifi, /const FORGOTTEN_KEY = 'resqdocs\.bridgeWifi\.forgotten'/)
  assert.doesNotMatch(wifi, /const givenAway = new Set/)
  assert.match(wifi, /return readForgotten\(\)\.includes\(name\) \? '' : name/)
  assert.match(wifi, /export function forgetKnownWifiBridge\(b: \{ name: string; bssid\?: string \}\): void \{\n\s*if \(b\.name\) ignoreWifiBridgeNames\(\[b\.name\]\)/)
  assert.match(wifi, /unforgetWifiBridgeName\(b\.ssid\)/, 'bewusst wieder verbunden: zählt wieder')
})

test('Karte: „Nicht mehr anzeigen“ nur für eine gemerkte Bridge, „Diese Bridge“ entfällt dann', () => {
  assert.match(page, /const onlyRemembered = computed\(\(\) => !isBle\.value && !liveName\.value && !current\.value && !!lastWifiName\.value\)/)
  assert.match(page, /<button v-if="onlyRemembered"[^>]*data-bridge-forget-remembered @click="forgetRemembered">/)
  assert.match(page, /<section v-if="!onlyRemembered" class="space-y-2\.5" :aria-label="T\.thisBridge" data-this-bridge>/)
})
