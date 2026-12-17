// Wächter „Bridge einrichten“ nach dem Update auf 3.0 (Build 43, Prototyp „Bridge-Einrichtung 3.0“, Maintainer
// 2026-12-09). Hält fest: Starthinweis nur für bisherige Nutzer und nach der Tour, Karte auf der Seite Bridge einmal,
// Ablauf Verbinden → Firmware → Koppeln → Verbindungsweg, Bluetooth-Kachel ohne toten Zustand, Erinnerung nach „Später“,
// Wiederverbinden nach dem Neustart der Bridge, Wortlaut aus terms.ts. Struktur-Test (kein DOM-Setup für .vue-Dateien).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BRIDGE_SETUP_TEXT as S } from '../../../../../packages/protocol-core-ui/terms.ts'

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const template = (s: string): string => s.slice(s.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')
const hint = read('../BridgeSetupHint.vue')
const app = read('../../App.vue')
const page = read('./bridge/BridgePage.vue')
const pair = read('./bridge/BridgePairDialog.vue')
const card = read('./bridge/BridgeSetupCard.vue')
const bleSheet = read('./bridge/BridgeBleSheet.vue')
const banner = read('../FirmwareNoticeBanner.vue')
const connect = read('../BridgeConnectDialog.vue')
const tab = read('./SettingsTab.vue')
const fwUpdate = read('../../pico/useFirmwareUpdate.ts')
const setupComp = read('../../composables/useBridgeSetup.ts')

test('Starthinweis: nach Haftungshinweis und Tour, nur fällig für bisherige Nutzer, Später / Jetzt einrichten', () => {
  assert.ok(app.indexOf('<TabGuide />') < app.indexOf('<BridgeSetupHint />'), 'eingehängt nach der Tour')
  assert.match(hint, /const visible = computed\(\(\) => setup\.hintPending\.value && disclaimer\.ready\.value && !disclaimer\.needsAck\.value && tourClosed\.value\)/)
  assert.match(hint, /TEST_PHASE \? testNoticeClosed\.value : storage\.settings\.dismissedHints\.includes\(TAB_GUIDE_HINT_ID\)/)
  assert.match(setupComp, /hintDue\(\{ hints: hints\.value, thisDevice: thisDevice\.value \}\)/)
  // Jetzt einrichten: Ablauf mit „Eigene Bridge“ vorgewählt; beide Knöpfe merken den Hinweis.
  assert.match(hint, /function now\(\): void \{\s*setup\.dismissHint\(\)\s*openBridgeSetup\(\{ kind: 'own' \}\)/)
  assert.match(hint, /function later\(\): void \{\s*setup\.dismissHint\(\)/)
  // Deutlich: ohne Firmware-Update bringen Kopplung und Bluetooth nichts; per WLAN wie bisher.
  assert.match(template(hint), /\{\{ S\.hintFirmwareStrong \}\}/)
  assert.equal(S.hintFirmwareStrong, 'Ohne das Firmware-Update bringen Kopplung und Bluetooth nichts.')
  assert.equal(S.hintFirmwareRest, 'Per WLAN tippt die Bridge auch ohne Update weiter wie bisher.')
  assert.equal(S.hintTitle, 'Neu in 3.0: Bridge koppeln')
  assert.equal(S.hintSteps.length, 3)
  // Schon gekoppelt: kurze Fassung ohne Firmware-Kasten.
  assert.match(template(hint), /<div v-if="!done" class="alert alert-info/)
  // Die Import-Nachfrage wartet, solange der Hinweis zu sehen ist.
  // Links warten auch, solange der Bridge-Hinweis steht (danach folgt der Hinweis „Fehler melden“, bugReportHint.test.ts).
  assert.match(app, /setupHintShown\.value \|\|/)
  // Stapel mit space-y (WebKit), keine eigenen Farben.
  assert.doesNotMatch(template(hint), /class="[^"]*\bflex-col\b[^"]*\bgap-/)
  assert.doesNotMatch(hint, /#[0-9a-f]{3,8}\b/i)
})

test('Karte „Neu in 3.0“ auf der Seite Bridge: einmal, Knopf in den offenen Schritt, Verstanden', () => {
  assert.match(page, /<BridgeSetupCard\s+v-if="setup\.cardShown\.value"/)
  assert.match(page, /@ok="setup\.confirmCard\(\)"/)
  assert.match(page, /function onCardStep\(at: SetupStep\): void \{\s*void runSetup\(\{ at, kind: 'own' \}\)/)
  assert.match(card, /if \(!s1\.value\) return \{ at: 'connect', label: T\.connectWlan \}\s*if \(!s2\.value\) return \{ at: 'firmware', label: S\.cardCheckFirmware \}\s*if \(!s3\.value\) return \{ at: 'pair', label: T\.pair \}/)
  // Fertig im Ablauf bestätigt die Karte ebenfalls.
  assert.match(pair, /step\.value = 'finished'\s*\/\/[^\n]*\n\s*setupState\.confirmCard\(\)/)
  assert.equal(S.cardIntro, 'Du öffnest die Bridge-Einstellungen zum ersten Mal seit dem Update.')
  assert.equal(S.cardStepFirmware, 'Firmware-Update auf 0.6.0')
})

test('Ablauf „Bridge einrichten“: Verbinden über WLAN, Firmware mit Kasten, Koppeln ab Art wählen, Verbindungsweg', () => {
  assert.match(pair, /:title="setup \? S\.title : T\.pairTitle"/)
  assert.match(pair, /const list = setupSteps\(pairing\.bleOk\.value\)/)
  assert.match(pair, /const at = fw\.running\.value \? 'firmware' : startStep\(facts, o\.setup\.at\)/)
  assert.match(pair, /connected: reachable\.value === true && !isBle\.value/)
  // Verbinden wie im Verbinden-Fenster, dann Firmware.
  assert.match(pair, /const r = await joinBridgeWifi\(o\.onlyKnown \? \{ onlyKnown: true \} : \{\}\)/)
  assert.match(pair, /void goSetup\('firmware'\)/)
  // Firmware: derselbe Update-Ablauf; alte Firmware mit Kasten „Update nötig“ und Später.
  assert.match(pair, /async function updateFirmware\(\): Promise<void> \{\s*fwMsg\.value = null\s*await fw\.start\(\)/)
  assert.match(pair, /<section v-if="fwTooOld"[^>]*data-setup-fw-needed>/)
  assert.equal(S.fwNeededTitle, 'Update nötig für Kopplung und Bluetooth')
  // Koppeln mit alter Firmware nie: erst die Firmware.
  assert.match(pair, /if \(s === 'pair'\) return setupPair\(gen\)/)
  assert.match(pair, /<div v-if="setup"[^>]*data-setup-only-paired>/)
  assert.match(S.pairOnlyPaired, /nur noch von gekoppelten Handys mit ResQDocs 3\.0/)
  // Koppeln selbst wie bisher (dieselben Funktionen und Ansichten).
  assert.match(pair, /await pairing\.pair\(kind\.value === 'guest'\)/)
  // Verbindungsweg: WLAN vorgewählt, Bluetooth nur über die Kachel; Bluetooth gewählt: Handy zurück ins eigene WLAN.
  assert.match(pair, /way\.value = preselectedTransport\(\{ bleOk: pairing\.bleOk\.value, wantBle: setup\.value\?\.wantBle === true \}\)/)
  assert.match(pair, /if \(wifiHeld\.value\) await leaveBridgeWifi\(\)\s*await pairing\.setTransport\('ble'\)/)
  // Gewählte Kachel wie auf der Seite Bridge, nie btn-primary.
  assert.ok(pair.includes(`way === t ? 'border-2 border-base-content bg-base-200'`))
})

test('Wiederverbinden nach dem Neustart der Bridge: automatisch, sonst Knopf, sonst Version nach dem Verbinden prüfen', () => {
  // Gemeinsamer Stand: nie zwei Updates parallel, alle Ansichten zeigen denselben Fortschritt.
  assert.match(fwUpdate, /^const phase = ref<UpdatePhase \| 'idle' \| 'error'>\('idle'\)/m)
  assert.match(fwUpdate, /if \(running\.value\) return \{ ok: false, error: 'Das Update läuft schon\.' \}/)
  // Nur wenn die App das Bridge-WLAN selbst verbunden hat. Ohne Auswahlfenster: iOS immer, Android nur mit bekannter
  // BSSID (ab 0.6.0 gemeldet; nativ lesen bräuchte die Standortberechtigung).
  assert.match(fwUpdate, /const viaApp = storage\.settings\.bridgeTransport === 'wlan' && wifi\.held\.value/)
  assert.match(fwUpdate, /const quiet = viaApp && \(platform === 'ios' \|\| \(await wifi\.knownWithoutChooser\(\)\.catch\(\(\) => false\)\)\)/)
  assert.match(fwUpdate, /wifi\.joinBridgeWifi\(platform === 'android' \? \{ onlyKnown: true \} : \{\}\)/)
  // Android von 0.5.x (keine BSSID): der Knopf gleich zu Beginn des Neustarts, kein wirkungsloser Versuch.
  assert.match(fwUpdate, /if \(p === 'rebooting' && viaApp && !quiet\) needsTap\.value = true/)
  assert.match(fwUpdate, /\.\.\.\(quiet \? \{/)
  assert.match(fwUpdate, /lost\.value = e instanceof FirmwareRebootTimeout/)
  // Ein Tipp während des automatischen Wiederverbindens wartet es ab, statt sofort „abgebrochen“ zu bekommen.
  assert.match(fwUpdate, /async function rejoin\(\): Promise<void> \{\s*if \(autoJoin\) await autoJoin\.catch/)
  // Knopf in der Neustart-Phase (Ablauf und Fenster „Firmware“), Prüfen nach dem Verbinden über den gemeinsamen Ablauf.
  const sheet = read('./bridge/BridgeFirmwareSheet.vue')
  for (const [file, rejoin] of [[pair, 'data-setup-fw-rejoin @click="rejoinDuringUpdate"'], [sheet, 'data-bridge-fw-rejoin @click="rejoin"']] as const) {
    assert.ok(file.includes(`<template v-if="fw.phase.value === 'rebooting' && (fw.needsTap.value || fw.waiting.value)">`), 'Knopf nur im Neustart')
    assert.ok(file.includes(rejoin))
    assert.ok(file.includes(`{{ fw.needsTap.value ? S.fwRejoinTap : S.fwWaiting }}`))
    // „Bridge eingesteckt lassen. Danach startet sie kurz neu.“ nicht mehr, wenn sie schon neu startet.
    assert.ok(file.includes(`<span v-if="fw.phase.value !== 'rebooting'" class="block text-sm text-base-content/75">{{ T.fwRunningNote }}</span>`))
  }
  assert.match(pair, /data-setup-fw-verify @click="verifyAfterReboot"/)
  assert.match(sheet, /<template v-else-if="fw\.lost\.value">[\s\S]*?data-bridge-fw-verify @click="verify"/)
  assert.doesNotMatch(S.fwWaiting, /startet neu/, 'keine Dopplung mit „Die Bridge startet neu …“')
  // Ergebnis aus dem gemeinsamen Zustand: auch wenn das Fenster erst während des Updates geöffnet wurde (Review 1).
  assert.match(pair, /watch\(\(\) => fw\.phase\.value, \(\) => \{ void applyFirmwareResult\(\) \}\)/)
  assert.match(pair, /if \(p === 'done'\) \{\s*fwMsg\.value = \{ ok: true, text: T\.fwDone\(fw\.manifest\?\.version \?\? ''\) \}\s*await fetchStatus\(\)/)
  assert.match(sheet, /watch\(\(\) => fw\.phase\.value, async \(p\) => \{/)
  // Keine ASCII-Umlaute in Meldungen des Updates.
  for (const f of ['../../pico/firmwareUpdate.ts', '../../pico/useFirmwareUpdate.ts']) {
    for (const m of read(f).matchAll(/(?:new Error|super)\(([`'][^`']*[`'])/g)) assert.doesNotMatch(m[1], /ae|oe|ue|pruef|manuell/, m[1])
  }
})

test('Bluetooth-Kachel: alte oder unbekannte Firmware ohne Kopplung erklärt statt still umzustellen', () => {
  assert.match(page, /bleTileAction\(\{ bleOk: true, paired: setup\.paired\.value, firmware: setup\.firmware\.value \}\) === 'explain'\) \{\s*bleSheet\.value\?\.open\(\)\s*return/)
  assert.match(page, /<BridgeBleSheet ref="bleSheet"[^>]*@setup="runSetup\(\{ wantBle: true \}\)"[^>]*\/>/)
  assert.match(template(bleSheet), /\{\{ S\.bleStaysWlan \}\}/)
  assert.equal(S.bleTitle, 'Bluetooth einrichten')
  assert.equal(S.bleStaysWlan, 'Bis dahin bleibt der Verbindungsweg WLAN. Senden geht wie bisher.')
})

test('Hauptknopf, Firmware-Zeile und Bridge koppeln führen ohne Kopplung über WLAN in den Ablauf', () => {
  assert.match(page, /function onPairNew\(\): void \{\s*if \(viaSetup\.value\) void runSetup\(\{ at: 'pair' \}\)\s*else pairDialog\.value\?\.start\(\)/)
  // Über Bluetooth ohne Kopplung und ohne bekannte 0.6.0 kein toter Zustand: ebenfalls in den Ablauf (über WLAN).
  assert.match(page, /const viaSetup = computed\(\(\) => setupMain\.value \|\| \(isBle\.value && !setup\.paired\.value && setup\.firmware\.value !== 'ok'\)\)/)
  assert.match(page, /data-bridge-pair @click="onPairNew"/)
  // Bluetooth mit alter oder unbekannter Firmware ohne Kopplung: zurück auf WLAN, am Ende Bluetooth vorgewählt.
  assert.match(page, /await pairing\.setTransport\('wlan'\)\s*req = \{ \.\.\.o, wantBle: true, restoreBle: true \}/)
  // Abgebrochen: vorigen Weg wiederherstellen, nie während eines Updates (Review 5).
  assert.match(pair, /if \(setup\.value\?\.restoreBle && step\.value !== 'finished' && !fw\.running\.value && storage\.settings\.bridgeTransport === 'wlan'\) void pairing\.setTransport\('ble'\)/)
  // Statt „Noch keine Bridge“ die zuletzt per WLAN verbundene Bridge; ohne bekannte Bridge bleibt es dabei (Review 7d).
  assert.match(page, /const hasBridge = computed\(\(\) => namedBridge\.value\)/)
  // Hauptknopf wie bisher nach einer Bridge mit Namen (über Bluetooth unverändert).
  assert.match(page, /const namedBridge = computed\(\(\) => !!cardName\.value\)/)
  // Hinweis oben: Satz zur Kopplung (nur vor 0.6.0), Jetzt aktualisieren im Ablauf beim Schritt Firmware.
  assert.match(banner, /<template v-if="forPairing">\{\{ BRIDGE_SETUP_TEXT\.bannerWhy \}\}<\/template>/)
  // Vor 0.6.0 der Ablauf, künftige Updates nur das Fenster „Firmware“ (Review 7c); während des Updates ausgeblendet (3).
  assert.match(banner, /openBridgeSetup\(forPairing\.value \? \{ at: 'firmware', autoStart: true \} : \{ firmwareOnly: true, autoStart: true \}\)/)
  assert.match(banner, /const shown = computed\(\(\) => notice\.visible\.value && !fw\.running\.value\)/)
  assert.match(banner, /<div v-if="shown"/)
  assert.match(page, /if \(o\.firmwareOnly\) \{\s*await firmwareSheet\.value\?\.open\(\{ autoStart: o\.autoStart === true \}\)/)
  assert.equal(S.bannerWhy, 'Nötig für Kopplung und Bluetooth.')
})

test('Erinnerung nach „Später“: Punkt am Tab, Abzeichen an der Zeile Bridge, Kasten im Verbinden-Fenster', () => {
  assert.match(app, /<span v-if="bridgeSetup\.reminder\.value" class="absolute [^"]*h-2 w-2 rounded-full bg-primary"[^>]*data-bridge-setup-dot>/)
  assert.match(tab, /<span v-if="bridgeSetup\.reminder\.value" class="badge badge-primary badge-sm[^"]*" data-bridge-setup-badge>\{\{ BRIDGE_SETUP_TEXT\.badge \}\}<\/span>/)
  assert.match(connect, /const showSetupBox = computed\(\(\) => phase\.value === 'connected' && !!bridgeConnectSend\.value && bridgeSetup\.reminder\.value\)/)
  // Senden geht vor: der Kasten steht unter „An Zielgerät senden“.
  assert.ok(connect.indexOf('data-bridge-send') < connect.indexOf('data-bridge-setup-box'))
  assert.match(setupComp, /reminderActive\(\{ hints: hints\.value, paired: paired\.value, thisDevice: thisDevice\.value \}\)/)
  // Eingerichtet nur mit gültiger eigener Kopplung oder gültiger Kopplung der zuletzt genutzten Bridge (Review 4).
  assert.match(setupComp, /const paired = computed\(\(\) => setupPaired\(pairing\.known\.value\.map\(\(p\) => \(\{ temp: p\.temp, usable: hasUsableKey\(p, Date\.now\(\)\) \}\)\)\)\)/)
  assert.match(setupComp, /cardDue\(\{ hints: hints\.value, thisDevice: thisDevice\.value \}\)/)
  assert.equal(S.badge, 'einrichten')
})

test('Tour für neue Nutzer: ein Satz zu Kopplung und Bluetooth, mehr nicht', () => {
  const guide = read('../TabGuide.vue')
  const bridgePage = guide.slice(guide.indexOf(`page === 'bridge'`), guide.indexOf(`page === 'einsatz'`))
  assert.equal((bridgePage.match(/data-guide-pairing/g) ?? []).length, 1)
  assert.match(bridgePage, /koppeln \(Knopf an der Bridge halten\), dann geht auch Bluetooth/)
})
