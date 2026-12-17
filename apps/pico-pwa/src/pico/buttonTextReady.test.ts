// Läuft mit:  node --test --experimental-strip-types
//
// Text für den Knopf (Maintainer 2026-12-08): Verbindung und Sitzung beim Öffnen des Fensters, nicht erst beim Tipp
// mit gedrücktem Knopf; Fehler früh; Verbindung gehalten, solange das Fenster offen ist.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BUTTON_TEXT_WARM_MS, prepareButtonText } from './buttonTextReady.ts'
import { BLE_IDLE_RELEASE_MS } from './ble/idleRelease.ts'
import type { SendReady } from './ble/bleSend.ts'

test('Öffnen: erst verbinden, dann Sitzung (GET /stored mit Anmeldung); ohne Verbindung keine Abfrage, Grund sofort', async () => {
  const log: string[] = []
  const run = (ready: SendReady) => prepareButtonText({
    connect: async () => { log.push('verbinden'); return ready },
    session: async () => { log.push('sitzung') },
  })
  assert.deepEqual(await run({ ok: true }), { kind: 'ready' })
  assert.deepEqual(log, ['verbinden', 'sitzung'])
  log.length = 0
  assert.deepEqual(await run({ ok: false, reason: 'notFound' }), { kind: 'notReachable', reason: 'notFound' })
  assert.deepEqual(await run({ ok: false, reason: 'off' }), { kind: 'notReachable', reason: 'off' })
  assert.deepEqual(await run({ ok: false, reason: 'cancelled' }), { kind: 'cancelled' })
  assert.deepEqual(log, ['verbinden', 'verbinden', 'verbinden'], 'keine Sitzung ohne Verbindung')
})

test('Fenster offen: Verbindung gehalten, bevor die Ruhezeit sie trennt; beim Öffnen vorbereiten, beim Schließen aufhören', () => {
  assert.ok(BUTTON_TEXT_WARM_MS < BLE_IDLE_RELEASE_MS)
  const dialog = readFileSync(fileURLToPath(new URL('../components/BridgeButtonTextDialog.vue', import.meta.url)), 'utf8')
  const recheck = dialog.slice(dialog.indexOf('async function recheck()'), dialog.indexOf('let warmTimer'))
  assert.match(recheck, /await prepare\(\)/, 'Öffnen und „Erneut prüfen“ bauen Verbindung und Sitzung auf')
  const open = dialog.slice(dialog.indexOf('watch(buttonTextRequest'), dialog.indexOf('function close()'))
  assert.match(open, /void recheck\(\)/)
  assert.match(open, /setInterval\([\s\S]*keepWarm\(\)[\s\S]*BUTTON_TEXT_WARM_MS\)/)
  assert.match(open, /!busy\.value/, 'nie mitten in einem Auftrag')
  assert.match(dialog.slice(dialog.indexOf('function close()')), /^\s*stopWarm\(\)/m)
  const status = readFileSync(fileURLToPath(new URL('./useButtonTextStatus.ts', import.meta.url)), 'utf8')
  assert.match(status, /connect: \(\) => conn\.prepareSend\(/, 'Bluetooth: dieselbe Suche wie beim Senden (Scan-Sperre)')
})
