// node --test --experimental-strip-types
// Bridge umbenennen (Maintainer 2026-12-16): Das Handy übernimmt den neuen Namen sofort („meine Bridges“, zuletzt
// verbundene Bridge) und verbindet über WLAN von selbst mit dem neuen WLAN, statt weiter das alte zu suchen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sheet = readFileSync(new URL('./bridge/BridgeNameSheet.vue', import.meta.url), 'utf8')
const wifi = readFileSync(new URL('../../pico/bridgeWifi.ts', import.meta.url), 'utf8')
const page = readFileSync(new URL('./bridge/BridgePage.vue', import.meta.url), 'utf8')

test('neuer Name wird überall übernommen', () => {
  assert.match(wifi, /export async function adoptBridgeRename\(oldName: string, newName: string\)/)
  assert.match(wifi, /await pairings\.update\(p\.bridgeId, \{ name: newName \}\)/)
  assert.match(wifi, /writeKnown\(\{ ssid: newName, bssid: k\.bssid \}\)/)
  assert.match(wifi, /localStorage\.setItem\(LAST_NAME_KEY, newName\)/)
})

test('nach dem Speichern: Fenster zu, die Seite bestätigt, übernimmt den Namen und verbindet selbst neu', () => {
  assert.match(sheet, /sheet\.value\?\.close\(\)\s*emit\('renamed', \{ oldName: oldName\.value, newName: `ResQDocs-\$\{id\}` \}\)/)
  assert.match(page, /<BridgeNameSheet ref="nameSheet" @renamed="onRenamed" \/>/)
  assert.match(page, /const target = await adoptBridgeRename\(v\.oldName, v\.newName\)/)
  assert.match(page, /setTimeout\(resolve, RENAME_RESTART_WAIT_MS\)[\s\S]*?joinBridgeWifi\(\{ target \}\)/)
  assert.match(page, /data-bridge-rename-status/)
})

test('entfernen geht immer: „Nur von diesem Handy entfernen“ gleich am Anfang, auch als Gast', () => {
  const leave = readFileSync(new URL('./bridge/BridgeLeaveSheet.vue', import.meta.url), 'utf8')
  assert.equal((leave.match(/data-leave-only-here @click="onlyHere"/g) ?? []).length, 2)
  assert.match(leave, /await pairing\.forget\(bridge\.value\.bridgeId\)/)
  const pairing = readFileSync(new URL('../../pico/useBridgePairing.ts', import.meta.url), 'utf8')
  assert.match(pairing, /if \(\(await currentBridge\(\)\)\?\.bridgeId === bridgeId\) await wifi\.leaveBridgeWifi\(\)/)
})
