// Einrichtung der Bridge nach dem Update auf 3.0 (Build 43, Prototyp „Bridge-Einrichtung 3.0“, Maintainer 2026-12-09):
// wer Starthinweis, Karte und Erinnerung bekommt, Reihenfolge des Ablaufs, Bluetooth-Kachel ohne toten Zustand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bleTileAction,
  cardDue,
  setupPaired,
  firmwareState,
  firstOpenStep,
  hintDue,
  nextStep,
  preselectedTransport,
  reminderActive,
  setupSteps,
  startStep,
  SETUP_CARD_ID,
  SETUP_HINT_ID,
  usedBefore,
} from './bridgeSetup.ts'

const OLD = ['tab-guide-2.6.0', 'tab-guide-3.0.0'] // bisheriger Nutzer, Tour 3.0 gesehen
const NEW = ['tab-guide-3.0.0'] // mit 3.0 neu angefangen

test('bisherige Nutzer: Tour einer Version vor 3.0 oder alte Kennung v2 … v6; neu mit 3.0 zählt nicht', () => {
  assert.equal(usedBefore(OLD), true)
  assert.equal(usedBefore(['tab-guide-v6']), true)
  assert.equal(usedBefore(NEW), false)
  assert.equal(usedBefore(['tab-guide-3.0.1', 'tab-guide-3.0.0']), false, 'mit 3.0 begonnen, später aktualisiert')
  assert.equal(usedBefore([]), false, 'Neuinstallation')
  assert.equal(usedBefore(['bridge-setup-3.0', 'andere']), false)
})

test('Starthinweis: nur bisherige Nutzer, einmal (eigene Kennung), nicht bei „Dieses Gerät“', () => {
  assert.equal(SETUP_HINT_ID, 'bridge-setup-3.0')
  assert.equal(hintDue({ hints: OLD, thisDevice: false }), true)
  assert.equal(hintDue({ hints: [...OLD, SETUP_HINT_ID], thisDevice: false }), false, 'einmal')
  assert.equal(hintDue({ hints: NEW, thisDevice: false }), false, 'neue Nutzer bekommen die Tour')
  assert.equal(hintDue({ hints: OLD, thisDevice: true }), false, 'ohne Bridge')
})

test('Karte auf der Seite Bridge: einmal für bisherige Nutzer, bis „Verstanden“ oder Fertig', () => {
  assert.equal(SETUP_CARD_ID, 'bridge-page-3.0')
  assert.equal(cardDue({ hints: OLD, thisDevice: false }), true)
  assert.equal(cardDue({ hints: [...OLD, SETUP_CARD_ID], thisDevice: false }), false)
  assert.equal(cardDue({ hints: NEW, thisDevice: false }), false)
  assert.equal(cardDue({ hints: OLD, thisDevice: true }), false, 'Ziel „Dieses Gerät“: keine Karte (wie der Starthinweis)')
})

test('Erinnerung nach „Später“: bis Kopplung da ist oder die Karte bestätigt ist', () => {
  const later = [...OLD, SETUP_HINT_ID]
  assert.equal(reminderActive({ hints: later, paired: false, thisDevice: false }), true)
  assert.equal(reminderActive({ hints: OLD, paired: false, thisDevice: false }), false, 'Hinweis noch offen: er selbst erinnert')
  assert.equal(reminderActive({ hints: later, paired: true, thisDevice: false }), false, 'gekoppelt = Firmware 0.6.0 und Kopplung da')
  assert.equal(reminderActive({ hints: [...later, SETUP_CARD_ID], paired: false, thisDevice: false }), false, 'Karte bestätigt')
  assert.equal(reminderActive({ hints: later, paired: false, thisDevice: true }), false)
  assert.equal(reminderActive({ hints: [...NEW, SETUP_HINT_ID], paired: false, thisDevice: false }), false)
})

test('Firmware: ab 0.6.0 koppelbar, unbekannt ohne Kontakt', () => {
  assert.equal(firmwareState('0.6.0'), 'ok')
  assert.equal(firmwareState('0.7.1'), 'ok')
  assert.equal(firmwareState('0.5.1'), 'old')
  assert.equal(firmwareState('0.3.4'), 'old')
  assert.equal(firmwareState(null), 'unknown')
  assert.equal(firmwareState(''), 'unknown')
})

test('Ablauf: Verbinden → Firmware → Koppeln → Verbindungsweg (nur mit Bluetooth) → Fertig', () => {
  assert.deepEqual(setupSteps(true), ['connect', 'firmware', 'pair', 'transport'])
  assert.deepEqual(setupSteps(false), ['connect', 'firmware', 'pair', 'done'], 'Android bis 11: ohne Verbindungsweg')
  assert.equal(nextStep('connect', true), 'firmware')
  assert.equal(nextStep('firmware', true), 'pair')
  assert.equal(nextStep('pair', true), 'transport')
  assert.equal(nextStep('pair', false), 'done')
  assert.equal(nextStep('transport', true), 'done')
})

test('Beginn: immer erst verbinden ohne Verbindung, Firmware vor Koppeln, offener Schritt', () => {
  const f = { connected: false, firmware: 'unknown' as const, paired: false, bleOk: true }
  assert.equal(firstOpenStep(f), 'connect')
  assert.equal(startStep(f), 'connect')
  assert.equal(startStep(f, 'firmware'), 'connect', 'ohne Verbindung ist die Firmware unbekannt')
  assert.equal(startStep(f, 'pair'), 'connect')
  const old = { ...f, connected: true, firmware: 'old' as const }
  assert.equal(firstOpenStep(old), 'firmware')
  assert.equal(startStep(old, 'pair'), 'firmware', 'Koppeln mit alter Firmware: erst das Update')
  assert.equal(startStep(old, 'connect'), 'firmware', 'schon verbunden')
  const unknown = { ...f, connected: true }
  assert.equal(startStep(unknown), 'firmware', 'verbunden, Version noch nicht gelesen: Firmware prüfen')
  const ok = { ...f, connected: true, firmware: 'ok' as const }
  assert.equal(startStep(ok), 'pair')
  assert.equal(startStep(ok, 'firmware'), 'firmware')
  const paired = { ...ok, paired: true }
  assert.equal(startStep(paired), 'transport')
  assert.equal(startStep({ ...paired, bleOk: false }), 'done')
  assert.equal(startStep({ ...paired, connected: false, firmware: 'unknown' }), 'transport', 'gekoppelt heißt 0.6.0')
})

test('Bluetooth-Kachel: nie still in einen toten Zustand; mit 0.6.0 oder Kopplung wie bisher', () => {
  assert.equal(bleTileAction({ bleOk: false, paired: false, firmware: 'ok' }), 'none', 'Android bis 11')
  assert.equal(bleTileAction({ bleOk: true, paired: false, firmware: 'unknown' }), 'explain')
  assert.equal(bleTileAction({ bleOk: true, paired: false, firmware: 'old' }), 'explain')
  assert.equal(bleTileAction({ bleOk: true, paired: false, firmware: 'ok' }), 'switch', 'Gast-Koppeln im Verbinden-Fenster wie bisher')
  assert.equal(bleTileAction({ bleOk: true, paired: true, firmware: 'unknown' }), 'switch')
  assert.equal(bleTileAction({ bleOk: true, paired: true, firmware: 'old' }), 'explain', 'alte Firmware: nie still umstellen, auch mit Kopplung anderswo')
})

test('eingerichtet nur mit gültiger eigener Kopplung oder gültiger Kopplung der zuletzt genutzten Bridge', () => {
  assert.equal(setupPaired([]), false)
  assert.equal(setupPaired([{ temp: false, usable: true }]), true)
  assert.equal(setupPaired([{ temp: true, usable: false }]), false, 'abgelaufener Gast (Fahrzeug)')
  assert.equal(setupPaired([{ temp: true, usable: false }, { temp: true, usable: true }]), false, 'gültiger Gast, aber nicht die zuletzt genutzte')
  assert.equal(setupPaired([{ temp: true, usable: true }]), true, 'zuletzt genutzt, gültig')
  assert.equal(setupPaired([{ temp: true, usable: false }, { temp: false, usable: true }]), true)
  assert.equal(setupPaired([{ temp: false, usable: false }]), false, 'eigene, abgelaufen')
})

test('Verbindungsweg im Ablauf: WLAN vorgewählt, Bluetooth nur über die Bluetooth-Kachel', () => {
  assert.equal(preselectedTransport({ bleOk: true, wantBle: false }), 'wlan')
  assert.equal(preselectedTransport({ bleOk: true, wantBle: true }), 'ble')
  assert.equal(preselectedTransport({ bleOk: false, wantBle: true }), 'wlan')
})
