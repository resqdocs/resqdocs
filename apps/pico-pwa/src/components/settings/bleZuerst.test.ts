// node --test --experimental-strip-types
// Bluetooth einrichten ohne WLAN-Zwang (Maintainer 2026-12-15, Entwurf „Bluetooth einrichten 3.0“): Kennt die App die
// Firmware nicht und ist nichts gekoppelt, sucht sie zuerst über Bluetooth. Gefunden heißt Firmware 0.6.0 (ältere Bridges
// können kein Bluetooth). Nicht gefunden: zwei Gründe zum Antippen statt Fehler; „ältere Bridge“ geht einmal über WLAN.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BRIDGE_SETUP_TEXT as S } from '../../../../../packages/protocol-core-ui/terms.ts'

const read = (f: string): string => readFileSync(new URL(`./bridge/${f}`, import.meta.url), 'utf8')

test('Fenster „Bluetooth einrichten“: bei unbekannter Firmware ohne Kopplung zuerst suchen, sonst wie bisher', () => {
  const s = read('BridgeBleSheet.vue')
  assert.match(s, /const bleFirst = computed\(\(\) => props\.firmware === 'unknown' && !props\.paired\)/)
  assert.match(s, /<div v-if="bleFirst"[^>]*data-bridge-ble-first>/)
  assert.match(s, /function searchBle\(\): void \{\s*sheet\.value\?\.close\(\)\s*emit\('bleFirst'\)/)
  assert.match(S.bleFirstIntro, /WLAN brauchst du dafür nicht/)
})

test('Koppeln über Bluetooth: Weg vorher merken, bei Abbruch zurück; nicht gefunden: zwei Gründe, ältere Bridge über WLAN', () => {
  const d = read('BridgePairDialog.vue')
  assert.match(d, /if \(o\.viaBle\) \{[\s\S]*?viaBle\.value = storage\.settings\.bridgeTransport\s*if \(viaBle\.value !== 'ble'\) await pairing\.setTransport\('ble'\)/)
  assert.match(d, /if \(viaBle\.value === 'wlan' && step\.value !== 'done'\) void pairing\.setTransport\('wlan'\)/)
  assert.match(d, /<div v-else-if="viaBle && !bleProblem"[^>]*data-pair-none-ble-first>/, 'Bluetooth aus oder nicht erlaubt: das sagen, nicht die zwei Gründe')
  assert.match(d, /searchMsg\.value = r\.error \?\? T\.notFound[\s\S]{0,200}?bleProblem\.value = true/)
  assert.match(d, /async function olderBridge\(\): Promise<void> \{[\s\S]*?if \(viaBle\.value === 'wlan'\) await pairing\.setTransport\('wlan'\)\s*viaBle\.value = null\s*sheet\.value\?\.close\(\)\s*emit\('olderBridge'\)/, 'Weg vor dem Schließen zurückstellen')
  assert.match(d, /@click="w === 'away' \? search\(\) : olderBridge\(\)"/)
  const page = read('BridgePage.vue')
  assert.match(page, /@ble-first="pairDialog\?\.start\(\{ viaBle: true \}\)"/)
  assert.match(page, /@older-bridge="runSetup\(\{ wantBle: true \}\)"/)
})
