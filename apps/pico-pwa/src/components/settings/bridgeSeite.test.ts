// Wächter Einstellungen > Bridge (Prototyp Maintainer 2026-12-08, Version 3.0). Hält die Entscheidungen der neuen
// Seite fest: Aufbau und Wortlaut aus terms.ts, Zustand ohne „unbekannt“, Anleitung nur zum gewählten Weg, gewählte
// Kacheln nie als Hauptknopf, Stapel mit space-y (WebKit), Koppeln mit Suche ohne Auswahlfenster, keine Rückfrage als
// zweites Fenster über einem Blatt. Struktur-Test (kein DOM-Setup für .vue-Dateien in der App).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { BRIDGE_PAGE_TEXT, BRIDGE_PAIRING_TEXT, BRIDGE_SEND_TEXT, INFO } from '../../../../../packages/protocol-core-ui/terms.ts'

const DIR = fileURLToPath(new URL('./bridge/', import.meta.url))
const read = (f: string): string => readFileSync(join(DIR, f), 'utf8')
const template = (s: string): string => s.slice(s.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')
const files = readdirSync(DIR).filter((f) => f.endsWith('.vue'))
const page = read('BridgePage.vue')
const pair = read('BridgePairDialog.vue')

test('alle Bausteine: Stapel mit space-y statt flex-col + gap (WebKit), keine festen Farben außer der Zeichnung', () => {
  for (const f of files) {
    const t = template(read(f))
    const stacks = [...t.matchAll(/class="([^"]*)"/g)].map((m) => m[1]).filter((c) => /(^|\s)flex-col(\s|$)/.test(c) && /(^|\s)gap-(\d|\[)/.test(c))
    assert.deepEqual(stacks, [], `${f}: space-y-* statt flex-col + gap-*`)
    if (f !== 'BridgeStick.vue') assert.doesNotMatch(read(f), /#[0-9a-f]{3,8}\b/i, `${f}: Farben aus dem Thema (dunkles Thema)`)
    assert.doesNotMatch(t, /[✕✓✔→←▸▾ⓘ]|\p{Extended_Pictographic}/u, `${f}: Symbole als SVG`)
  }
  assert.doesNotMatch(read('../SettingsTab.vue'), /DeviceSection|BridgeButtonTextSection/)
  assert.match(read('../SettingsTab.vue'), /<BridgePage \/>/)
})

test('Knöpfe: mindestens 44 px, gewählte Kacheln und Knopfgruppen nie btn-primary', () => {
  for (const f of files) {
    const t = template(read(f))
    for (const m of t.matchAll(/<button\b[^>]*?\sclass="([^"]*)"/g)) assert.match(m[1], /min-h-(11|12|13|14|\[\d+px\])|size-11/, `${f}: Trefferfläche ${m[1]}`)
  }
  // Gewählt: Rand in Textfarbe und helle Fläche (Prototyp), so auch im dunklen Thema.
  const SELECTED = "'border-2 border-base-content bg-base-200'"
  assert.ok(page.includes(`storage.settings.bridgeTransport === t ? ${SELECTED.slice(0, -1)}`), 'Weg-Kachel')
  assert.ok(pair.includes(`kind === k ? ${SELECTED.slice(0, -1)}`), 'Art-Kachel')
  for (const t of [page, pair, read('BridgeTargetPicker.vue')]) {
    for (const m of template(t).matchAll(/:class="[^"]*\?\s*'([^']*)'/g)) assert.doesNotMatch(m[1], /btn-primary/, 'gewählt nie btn-primary')
  }
  assert.match(page, /:aria-pressed="storage\.settings\.bridgeTransport === t"/)
  assert.match(pair, /role="radio"[\s\S]*?:aria-checked="kind === k"/)
})

test('Karte „Deine Bridge“: grünes Licht und grüner Zustand nur verbunden, kein „unbekannt“ (Maintainer 2026-12-08)', () => {
  assert.match(page, /<BridgeStick size="small" :lit="connected" \/>/)
  assert.match(page, /const connected = computed\(\(\) => reachable\.value === true\)/)
  // Über Bluetooth ohne Leitung der Stand aus dem Lauschen (Maintainer 2026-12-08): „Bridge bereit“ bzw. „Bridge nicht
  // gefunden“, nie grün; verbunden heißt nur eine stehende Leitung (presenceReachable).
  // Seite und Kachel reden gleich (Maintainer 2026-12-08): beide über bridgeShown, „nicht gefunden“ nur nach echter
  // Suche, ohne bekannte Bridge oder noch nicht gesucht „Nicht verbunden“.
  const status = page.slice(page.indexOf('const statusText = computed('), page.indexOf('\n})', page.indexOf('const statusText = computed(')))
  assert.match(status, /const shown = bridgeShown\(\{ reachable: reachable\.value, ble: isBle\.value, presence: presence\.value \}\)\s+if \(shown === 'connected'\) return T\.connectedVia\(isBle\.value \? 'ble' : 'wlan'\)\s+if \(requested\.value\) return T\.checking\s+if \(shown === 'ready'\) return S\.ready\s+if \(shown === 'notFound'\) return S\.notFound\s+return T\.notConnected$/)
  assert.equal(BRIDGE_SEND_TEXT.ready, 'Bridge bereit')
  assert.equal(BRIDGE_SEND_TEXT.notFound, 'Bridge nicht gefunden')
  assert.match(read('BridgeStick.vue'), /:fill="lit \? '#4cd47a' : '#3a4560'" data-bridge-led/)
  for (const f of [...files.map(read), read('../SettingsTab.vue')]) assert.doesNotMatch(template(f), /unbekannt/)
  // Kachel in der Übersicht (Maintainer 2026-12-08): WLAN „verbunden“/„nicht verbunden“ wie bisher, Bluetooth zusätzlich
  // „bereit“ (gehört) und „nicht gefunden“ nur nach echter Suche (ersetzt „sonst nicht gefunden“); ohne bekannte Bridge
  // oder bei unbekanntem Stand „nicht verbunden“. Grün nur bei verbunden. Abzeichen einzeilig, Untertitel bricht links um.
  const tab = read('../SettingsTab.vue')
  assert.match(tab, /const BRIDGE_BADGE: Record<BridgeShown, string> = \{ connected: 'verbunden', ready: 'bereit', notFound: 'nicht gefunden', notConnected: 'nicht verbunden' \}/)
  assert.match(tab, /const bridgeBadge = computed\(\(\) => BRIDGE_BADGE\[bridgeShown\(\{ reachable: reachable\.value, ble: storage\.settings\.bridgeTransport === 'ble', presence: presence\.value \}\)\]\)/)
  const badge = tab.slice(tab.lastIndexOf('<span', tab.indexOf('data-bridge-nav-badge')), tab.indexOf('</span>', tab.indexOf('data-bridge-nav-badge')))
  assert.match(badge, /class="badge badge-sm shrink-0 whitespace-nowrap" :class="reachable === true \? 'badge-success' : 'badge-ghost'"/)
  assert.match(badge, /\{\{ bridgeBadge \}\}/)
  const row = tab.slice(tab.indexOf('aria-label="Bridge öffnen"'), tab.indexOf('data-bridge-nav-badge'))
  assert.match(row, /<div class="min-w-0 flex-1 space-y-0\.5">/, 'Untertitel darf links vom Abzeichen umbrechen')
  assert.match(row, /<div class="flex shrink-0 items-center gap-2">/)
  assert.equal(BRIDGE_PAGE_TEXT.roleOwn, 'Eigene Bridge')
  assert.equal(BRIDGE_PAGE_TEXT.connectedVia('ble'), 'Verbunden über Bluetooth')
})

// Maintainer 2026-12-08: „nicht gefunden“ nur, wenn wirklich gesucht und nichts gefunden wurde (bzw. Trennung durch
// die Bridge, Herzschlag weg). Ohne bekannte Bridge oder bei unbekanntem Stand „nicht verbunden“.
test('Stand für Kachel und Seite (Tabelle): nicht gefunden nur nach echter Suche, sonst nicht verbunden', async () => {
  const { bridgeShown, nextPresence } = await import('../../pico/ble/bleReachability.ts')
  const ble = (presence: Parameters<typeof bridgeShown>[0]['presence'], reachable: boolean | null = null) => bridgeShown({ reachable, ble: true, presence })
  assert.equal(ble('unknown'), 'notConnected', 'frisch gestartet, noch nicht gesucht')
  assert.equal(ble('noBridge', false), 'notConnected', 'keine bekannte Bridge')
  assert.equal(ble('notFound', false), 'notFound')
  assert.equal(ble('ready', false), 'ready')
  assert.equal(ble('connected', true), 'connected')
  // WLAN wie bisher: nur verbunden oder nicht verbunden, der Bluetooth-Stand zählt dort nicht.
  assert.equal(bridgeShown({ reachable: true, ble: false, presence: 'notFound' }), 'connected')
  assert.equal(bridgeShown({ reachable: false, ble: false, presence: 'notFound' }), 'notConnected')
  assert.equal(bridgeShown({ reachable: null, ble: false, presence: 'ready' }), 'notConnected')
  // Woher „nicht gefunden“ kommt: Lauschen ohne Fund, Verbinden/Senden ohne Fund, Trennung durch die Bridge. Eine eigene
  // Trennung (Ruhezeit) und Lauschen ohne bekannte Bridge führen nie dorthin.
  assert.equal(nextPresence('unknown', { kind: 'listened', result: { kind: 'none' } }, false), 'notFound')
  assert.equal(nextPresence('unknown', { kind: 'connectFailed' }, false), 'notFound')
  assert.equal(nextPresence('connected', { kind: 'lost' }, false), 'notFound')
  assert.equal(nextPresence('unknown', { kind: 'released' }, false), 'unknown')
  assert.equal(nextPresence('unknown', { kind: 'listened', result: { kind: 'noCandidates' } }, false), 'noBridge')
  assert.equal(nextPresence('notFound', { kind: 'reset' }, false), 'unknown', 'anderer Weg oder andere Bridge: wieder unbekannt')
})

test('Verbindungsweg: Anleitung nur zum gewählten Weg; WLAN-Einstellungen nur auf Android', () => {
  // Der WLAN-Block stand vorher auch bei Bluetooth da (Maintainer 2026-12-08).
  assert.match(page, /<section v-if="!isBle"[^>]*data-bridge-manual>/)
  assert.match(page, /<section v-else[^>]*data-bridge-ble-how>/)
  assert.match(page, /<button v-if="platform === 'android'"[^>]*data-open-wifi/)
  assert.match(page, /<InfoTip :info="INFO\.bridgeTransport" \/>/)
  assert.deepEqual(INFO.bridgeTransport.items?.map((i) => i.term), ['WLAN', 'Bluetooth'])
  // Bluetooth erst ab Android 12: Kachel bleibt sichtbar, Wahl geht nicht, Erklärung im ⓘ.
  assert.match(page, /if \(t === 'ble' && !pairing\.bleOk\.value\) return/)
  assert.match(page, /<InfoTip :info="INFO\.bridgeBluetoothAndroid" \/>/)
})

test('Meine Bridges: Legende, Eigene/Gast/abgelaufen, Aktionen je Art, Rückfragen auf der Seite', () => {
  assert.match(page, /\{\{ T\.legendOwnTerm \}\}<\/b>: \{\{ T\.legendOwn \}\}/)
  assert.match(page, /\{\{ T\.legendGuestTerm \}\}<\/b>: \{\{ T\.legendGuest \}\}/)
  assert.match(page, /function rowKind\(p: BridgePairing\): RowKind \{\s*if \(!p\.temp\) return 'own'\s*return hasUsableKey\(p, now\.value\) \? 'guest' : 'old'/)
  const own = page.slice(page.indexOf(`<template v-if="rowKind(b) === 'own'">`), page.indexOf('<template v-else>', page.indexOf(`<template v-if="rowKind(b) === 'own'">`)))
  assert.match(own, /data-bridge-guests @click="guestsSheet\?\.open\(b\)"/)
  assert.match(own, /\{\{ T\.leaveOwn \}\}/)
  const guest = page.slice(page.indexOf('<template v-else>', page.indexOf(`<template v-if="rowKind(b) === 'own'">`)))
  assert.match(guest, /@click="pairDialog\?\.start\(\{ target: b \}\)"/)
  // Gast: „Als Gast abmelden“ als geführter Ablauf statt Rückfrage auf der Seite (Maintainer 2026-12-15).
  assert.match(guest, /data-bridge-forget @click="leaveSheet\?\.openGuest\(b\)">\{\{ G\.guestTitle \}\}/)
  assert.doesNotMatch(page, /askForget/)
  assert.equal(BRIDGE_PAGE_TEXT.leaveOwn, 'Nicht mehr verwalten')
  assert.equal(BRIDGE_PAIRING_TEXT.myBridges, 'Meine Bridges')
})

test('Bridge abgeben und als Gast abmelden: geführt wie die Einrichtung, ohne Fehlermeldungen (Maintainer 2026-12-15)', () => {
  const leave = read('BridgeLeaveSheet.vue')
  const own = page.slice(page.indexOf(`<template v-if="rowKind(b) === 'own'">`), page.indexOf('<template v-else>', page.indexOf(`<template v-if="rowKind(b) === 'own'">`)))
  assert.match(own, /data-bridge-leave-admin @click="leaveSheet\?\.open\(b\)"/)
  assert.match(page, /<BridgeLeaveSheet ref="leaveSheet" @removed="onLeft" \/>/)
  assert.doesNotMatch(page, /leaveMsg|leaveAdmin\(/)
  // Ablauf: Was passiert, Verbinden, Freigeben, Fertig; Schrittleiste wie in der Einrichtung.
  assert.match(leave, /<BridgeSteps v-if="showSteps" :steps="steps" \/>/)
  assert.match(leave, /await pairing\.giveAwayFully\(bridge\.value\.bridgeId, \{/)
  assert.match(leave, /await pairing\.leaveAsGuest\(bridge\.value\.bridgeId, stop\)/)
  // Keine Fehlermeldung: weder Text des Systems noch roter Fehlertext; nicht erreichbar führt in die Prüfliste.
  assert.doesNotMatch(leave, /\.message\b|leaveFailureText|text-error/)
  assert.match(leave, /else if \(r === 'unreachable'\) phase\.value = 'notfound'/)
  assert.match(leave, /else if \(r === 'needsReset'\) phase\.value = 'resetChoose'/)
  // Ohne Verbindung: in der Hand (Knopf 10 s mit Zähler, dann loslassen) oder weg/kaputt, danach nur hier entfernen.
  assert.match(leave, /:data-leave-reset-way="w"/)
  assert.match(leave, /G\.holdCount\(holdLeft\) : G\.holdRelease/)
  assert.match(leave, /async function removeHere\(\): Promise<void> \{\s*stopHold\(\)\s*await pairing\.forget\(bridge\.value\.bridgeId\)/)
  // Abbrechen ist ehrlich, Schließen stoppt.
  assert.match(leave, /function cancel\(\): void \{\s*stopRun\?\.\(\)/)
  assert.match(leave, /@close="onClose"/)
  const comp = readFileSync(fileURLToPath(new URL('../../pico/useBridgePairing.ts', import.meta.url)), 'utf8')
  assert.match(comp, /await connection\.prepareSend\(\(\) => \{\}, \{ listenMs: SEARCH_LISTEN_MS/)
  assert.match(comp, /async function forget\(bridgeId: string\): Promise<void> \{\s*await removeLocal\(bridgeId\)/)
  // Nach dem Abgeben: Name nicht wieder merken, im Handy vergessen, WLAN der Bridge verlassen (Review W3).
  assert.match(comp, /ignoreWifiBridgeNames\(\[oldName, `ResQDocs-\$\{newId\}`\]\)\s*await removeLocal\(bridgeId\)\s*if \(!ble\) await wifi\.leaveBridgeWifi\(\)/)
  assert.ok(INFO.bridgePairing.items?.some((i) => i.term === BRIDGE_PAGE_TEXT.leaveOwn), 'ⓘ Meine Bridges erklärt das Abgeben')
})

test('Diese Bridge: je Zeile ein Fenster; Knopf-Text über den einen Dialog; Name nach der Regel der Firmware', async () => {
  // Firmware-Zeile (Build 43, Prototyp „Bridge-Einrichtung 3.0“): alte Firmware (vor 0.6.0) in den Ablauf „Bridge
  // einrichten“ (Firmware vor Koppeln), sonst wie bisher das Fenster „Firmware“.
  for (const [attr, call] of [['data-row-name', 'nameSheet?.open(cardName)'], ['data-row-button-text', 'requestButtonText()'], ['data-row-firmware', 'onFirmwareRow'], ['data-row-test', 'testSheet?.open()']]) {
    assert.ok(page.includes(`${attr} @click="${call}"`), attr)
  }
  assert.match(page, /function onFirmwareRow\(\): void \{\s*if \(!isBle\.value && notice\.updateAvailable\.value && setup\.firmware\.value === 'old'\) void runSetup\(\{ at: 'firmware' \}\)\s*else firmwareSheet\.value\?\.open\(\)/)
  const name = read('BridgeNameSheet.vue')
  assert.match(name, /const valid = computed\(\(\) => isValidSsidId\(draft\.value\.trim\(\)\)\)/)
  assert.match(name, /maxlength="23"/)
  const { isValidSsidId } = await import('../../pico/picoClient.ts')
  for (const ok of ['RTW1', 'NEF_2', 'a-b', 'x'.repeat(23)]) assert.equal(isValidSsidId(ok), true, ok)
  for (const bad of ['', 'RTW 1', 'Ölkanne', 'x'.repeat(24)]) assert.equal(isValidSsidId(bad), false, bad)
  assert.match(BRIDGE_PAGE_TEXT.nameRule, /ohne Umlaute.*höchstens 23 Zeichen/)
  assert.match(read('BridgeFirmwareSheet.vue'), /const r = await fw\.start\(\)/, 'Update über den bisherigen Ablauf')
})

test('Koppeln: Schritte, Suche startet von selbst, Bluetooth ohne Auswahlfenster, Art wählen, Knopf mit Restzeit', () => {
  assert.match(pair, /\{ label: at > 0 \? T\.stepFound : T\.stepSearch, icon: 'search'/)
  assert.match(pair, /T\.stepKind/)
  assert.match(pair, /T\.stepHold/)
  assert.match(pair, /T\.stepPaired : T\.stepDone/)
  // Ohne Ziel beginnt die Suche gleich beim Öffnen, mit Ziel (Jetzt neu koppeln) gleich beim Knopf.
  assert.match(pair, /if \(o\.target\) \{\s*await pairing\.focusBridge\(o\.target\.bridgeId\)\s*void startHold\(\)\s*\} else \{\s*void search\(\)/)
  // Bluetooth: Suche der App (scanNearby), Entscheidung in pairSearch.ts, schon gekoppelte zählen nicht.
  assert.match(pair, /await pairing\.scanNearby\(PAIR_SEARCH_MS,/)
  assert.match(pair, /searchOutcome\(newBridges\(seen, knownIds\(\)\)\)/)
  assert.match(pair, /if \(outcome\.kind === 'one'\) void choose\(outcome\.bridge\)/)
  assert.doesNotMatch(pair, /chooseBle\(/, 'kein Auswahlfenster des Systems beim Koppeln über Bluetooth')
  // WLAN: antwortet schon eine ungekoppelte Bridge, ist sie gefunden; sonst Auswahl des Systems (Android beim ersten Mal).
  assert.match(pair, /if \(now && !isKnown\(now\.bridgeId\)\) \{/)
  assert.match(pair, /await joinBridgeWifi\(\{ choose: true \}\)/)
  // Art: Gast = pair(true), Eigene = pair(false), wie bisher.
  assert.match(pair, /await pairing\.pair\(kind\.value === 'guest'\)/)
  assert.match(pair, /secondsLeft\.value = Math\.max\(0, Math\.round\(\(PAIR_WAIT_MS - \(Date\.now\(\) - started\)\) \/ 1000\)\)/)
  assert.equal(BRIDGE_PAGE_TEXT.holdTitle, 'Knopf an der Bridge gedrückt halten, bis das Licht dauerhaft leuchtet. Dann loslassen.')
  assert.equal(BRIDGE_PAGE_TEXT.searchingHint, 'Bridge ins Zielgerät stecken und das Handy daneben halten. Du musst nichts tun.')
  assert.match(pair, /<BridgeStick size="large"/)
})

test('über einem Blatt keine zweite Rückfrage als Fenster (läge unter der obersten Ebene des Browsers)', () => {
  for (const f of files.filter((x) => x !== 'BridgePage.vue')) assert.doesNotMatch(read(f), /<ConfirmDialog/, f)
  // Die Rückfrage „alte Kopplung entfernen?“ aus dem Ablauf steht im Koppeln-Fenster selbst.
  assert.match(pair, /v-if="pairing\.staleQuestion\.value"[^>]*role="alertdialog"/)
  assert.match(pair, /@click="pairing\.answerStaleOwn\(true\)"/)
  // Fenster zu ohne Antwort: als „behalten“ beantworten, sonst hinge die Kopplung (cleanup läuft beim Schließen).
  assert.match(pair.slice(pair.indexOf('function cleanup()'), pair.indexOf('function onClose()')), /pairing\.answerStaleOwn\(false\)/)
  assert.match(pair.slice(pair.indexOf('function onClose()')), /^\s*cleanup\(\)/m)
  // Jedes Blatt hat den Rand zum Schließen (Zurück, Tipp daneben).
  assert.match(read('BridgeSheet.vue'), /<form method="dialog" class="modal-backdrop">/)
})

test('Zeichnung der Bridge: Licht unten links, U-förmige Knopfzunge, Doppelschlitz, Waben, Beschriftung, kein Kabel', () => {
  const s = read('BridgeStick.vue')
  const large = s.slice(s.indexOf('v-else'))
  assert.match(large, /<circle cx="132" cy="84" r="4\.2" fill="#4cd47a" \/>/, 'Licht unten links, grün')
  assert.match(large, /<path d="M160 38 V 70 A 12 12 0 0 0 184 70 V 38"/, 'Knopfzunge')
  assert.equal((large.match(/<rect x="2\d\d" y="40" width="4" height="40"/g) ?? []).length, 2, 'Doppelschlitz')
  assert.match(large, /<polygon v-for="\(p, i\) in HEXES"/, 'Waben')
  assert.match(large, />Licht<\/text>/)
  assert.match(large, />Knopf<\/text>/)
  assert.doesNotMatch(template(s), /Kabel|cable|usb/i)
})
