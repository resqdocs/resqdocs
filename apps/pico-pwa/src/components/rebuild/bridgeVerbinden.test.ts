// Ohne verbundene Bridge zeigt der Einsatz unten keinen gesperrten Hauptknopf „An Zielgerät senden“, sondern
// „Mit ResQDocs-Bridge verbinden“; ein Tipp öffnet ein schlankes Fenster: drei Schritte als Symbole (einstecken,
// WLAN, fertig) und der Hauptknopf „Mit Bridge-WLAN verbinden“, mit dem das Handy dem WLAN der Bridge direkt
// beitritt. WLAN-Name und Passwort stehen unter „Von Hand verbinden“, von dort „Weitere Einstellungen“ →
// Einstellungen → Bridge. Der Protokolltext soll die App nur über die Bridge verlassen, deshalb gibt es an
// dieser Stelle bewusst keinen Ersatz wie Kopieren. Einzige Ausnahme: Zielgerät „Dieses Gerät“ (zielgeraet.test.ts).
// Struktur-Test (kein DOM-Setup für .vue-Dateien in der App).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bridgeConnectRequest, bridgeConnectSend, bridgePageRequest, openBridgeConnect, openBridgePage } from '../../composables/useBridgePage.ts'

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const einsatz = read('./EinsatzView.vue')

test('ohne Bridge: Knopf „Mit ResQDocs-Bridge verbinden“ statt gesperrtem Senden', () => {
  const at = einsatz.indexOf('data-connect-bridge')
  assert.ok(at > 0, 'Knopf ist markiert')
  const tag = einsatz.slice(einsatz.lastIndexOf('<button', at), einsatz.indexOf('</button>', at))
  assert.match(tag, /v-if="reachable === false && !sending && !typing\.busy\.value"/, 'nur wenn sicher nicht verbunden')
  assert.match(tag, /@click="openBridgeConnect\(senden\)"/, 'öffnet die kurze Anleitung')
  assert.match(tag, /Mit ResQDocs-Bridge verbinden/)
  assert.doesNotMatch(tag, /:disabled/, 'der Weg zur Bridge ist nie gesperrt')
  assert.doesNotMatch(einsatz, /Bridge nicht verbunden — Senden gesperrt/, "kein toter Hinweis mehr")
})

test('kein Kopieren als Ersatz-Hauptaktion im Einsatz, außer bei Zielgerät „Dieses Gerät“', () => {
  const unten = einsatz.slice(einsatz.indexOf('Untere Aktionen'))
  const nurHier = unten.slice(unten.indexOf('<template v-if="thisDevice">'), unten.indexOf('<template v-else>'))
  assert.match(nurHier, /Protokolltext kopieren/, 'Kopieren steht im Zweig für „Dieses Gerät“')
  assert.doesNotMatch(unten.replace(nurHier, ''), /Protokolltext kopieren|copyToClipboard|kopieren\b/, 'sonst nirgends')
})

test('„Weitere Einstellungen“ führt in die Einstellungen und dort auf die Bridge-Seite', () => {
  const before = bridgePageRequest.value
  openBridgePage()
  assert.equal(bridgePageRequest.value, before + 1)
  const app = read('../../App.vue')
  assert.match(app, /watch\(bridgePageRequest, \(\) => \{[\s\S]*?selectTab\('einstellungen'\)/)
  const settings = read('../settings/SettingsTab.vue')
  assert.match(settings, /watch\(bridgePageRequest, \(\) => \{[^}]*page\.value = 'device'/)
})

const connect = read('../BridgeConnectDialog.vue')

test('Fenster: drei Schritte als Symbole, schließt sich bei Verbindung von selbst', () => {
  const before = bridgeConnectRequest.value
  openBridgeConnect()
  assert.equal(bridgeConnectRequest.value, before + 1)
  assert.match(connect, /watch\(bridgeConnectRequest/)
  const steps = connect.slice(connect.indexOf('data-bridge-steps'), connect.indexOf('</ol>'))
  assert.equal((steps.match(/<li\b/g) ?? []).length, 3, 'drei Schritte')
  assert.equal((steps.match(/<svg\b/g) ?? []).length, 3, 'jeder Schritt hat ein Symbol')
  for (const step of ['Bridge einstecken', 'WLAN verbinden', 'Fertig']) assert.ok(steps.includes(step), step)
  // Je Schritt höchstens eine kurze Zeile, kein Fließtext darunter.
  for (const p of steps.match(/<p\b[^>]*>[\s\S]*?<\/p>/g) ?? []) assert.ok(p.replace(/<[^>]+>|\{\{[^}]*\}\}/g, '').trim().length <= 20, p)
  assert.match(steps, /M8\.75 16\.75h6\.5v5\.5h-6\.5z/, 'Stick-Icon der Bridge')
  // Sobald die Bridge erreichbar ist: „Verbunden“. Aus dem Einsatz geöffnet (mit Senden-Auftrag) bleibt das Fenster
  // offen und bietet „An Zielgerät senden“ an (Maintainer 2026-12-07); sonst schließt es nach kurzer Zeit.
  assert.match(connect, /watch\(reachable, \(ok\) => \{\s*if \(ok === true && dialog\.value\?\.open\) closeSoon\(\)/)
  assert.match(connect, /function closeSoon\(\): void \{[\s\S]*?phase\.value = 'connected'[\s\S]*?if \(bridgeConnectSend\.value\) \{[\s\S]*?return[\s\S]*?setTimeout\(\(\) => dialog\.value\?\.close\(\), \d{3}\)/)
  const at = connect.indexOf('data-bridge-send')
  const send = connect.slice(connect.lastIndexOf('<button', at), connect.indexOf('</button>', at))
  assert.match(send, /v-if="canSend"/)
  // Nur solange die Bridge sicher erreichbar ist und nicht noch tippt; verschwindet sie, kein stehendes „Verbunden“.
  assert.match(connect, /const canSend = computed\(\(\) => phase\.value === 'connected' && !!bridgeConnectSend\.value && reachable\.value === true && !typing\.busy\.value && !sendingNow\.value\)/)
  // Doppeltipp: Fenster sperrt sich während des Sendens, und der Einsatz sendet nie zweimal gleichzeitig.
  assert.match(connect, /async function sendNow\(\): Promise<void> \{\s*if \(sendingNow\.value\) return\s*sendingNow\.value = true/)
  assert.match(read('./EinsatzView.vue'), /async function senden\(\): Promise<void> \{\s*if \(sending\.value\) return/)
  assert.match(connect, /if \(ok === false && phase\.value === 'connected'\) phase\.value = 'idle'/)
  assert.match(send, /btn-primary/)
  assert.match(send, /min-h-12/, 'Trefferfläche')
  assert.match(send, /An Zielgerät senden/)
  // Vor dem Senden noch einmal prüfen; erst dann schließen und senden.
  assert.match(connect, /async function sendNow\(\): Promise<void> \{[\s\S]*?if \(!\(await check\(true\)\)\)[\s\S]*?return[\s\S]*?dialog\.value\?\.close\(\)[\s\S]*?send\?\.\(\)/)
  assert.match(read('./EinsatzView.vue'), /data-connect-bridge\s+@click="openBridgeConnect\(senden\)"/)
  const auftrag = (): void => {}
  openBridgeConnect(auftrag)
  assert.equal(bridgeConnectSend.value, auftrag)
  openBridgeConnect()
  assert.equal(bridgeConnectSend.value, null, 'ohne Auftrag schließt das Fenster wie bisher')
  assert.match(connect, /@click="moreSettings"[^>]*>Weitere Einstellungen</)
  assert.match(read('../../App.vue'), /<BridgeConnectDialog \/>/)
})

test('Hauptknopf „Mit Bridge-WLAN verbinden“ löst den Beitritt aus, der Zustand ist sichtbar', () => {
  const at = connect.indexOf('data-bridge-join')
  const btn = connect.slice(connect.lastIndexOf('<button', at), connect.indexOf('</button>', at))
  assert.match(btn, /@click="join"/)
  assert.match(btn, /\{\{ knownTried \? BRIDGE_PAGE_TEXT\.searchAny : BRIDGE_PAGE_TEXT\.connectWlan \}\}/)
  assert.match(btn, /btn-primary/)
  assert.match(btn, /min-h-12/, 'Trefferfläche')
  assert.match(connect, /const result = await joinBridgeWifi\(\{ choose: knownTried\.value \}\)/)
  // „Wird verbunden …“ (Bluetooth) heißt seit 2026-12-08 wie beim Senden „Verbinde mit Bridge …“ (BRIDGE_SEND_TEXT.connecting).
  for (const state of ['BRIDGE_SEND_TEXT.connecting', 'Verbunden', 'Nicht verbunden.']) assert.ok(connect.includes(state), state)
  assert.match(connect, /role="status" aria-live="polite" data-bridge-state/, 'Zustand auch für Vorleser')
  // Kann das Gerät nicht direkt beitreten, gibt es den Knopf nicht und „Von Hand verbinden“ ist offen.
  assert.match(btn, /v-else-if="canJoin"/)
  assert.match(connect, /const canJoin = computed\(\(\) => supported\.value !== false\)/)
  assert.match(connect, /manualOpen\.value = !canJoin\.value/)
  assert.match(connect, /result\.status === 'unsupported'\) \{\s*manualOpen\.value = true/)
})

test('WLAN-Name und Passwort bleiben erreichbar: „Von Hand verbinden“ zum Aufklappen', () => {
  const manual = connect.slice(connect.indexOf('<details'), connect.indexOf('</details>'))
  assert.match(manual, /<summary[^>]*min-h-11[^>]*>\s*Von Hand verbinden/)
  assert.match(manual, /ResQDocs-…/)
  assert.match(manual, /<dd><BridgePasswordCopy \/><\/dd>/, 'Passwort: antippen kopiert, bleibt markierbar')
  assert.match(manual, /data-open-wifi/)
  assert.match(manual, /data-bridge-recheck[^>]*@click="recheck"[^>]*>[\s\S]*?Verbindung prüfen/)
})

test('Fenster bleibt schlank und im Stil der App', () => {
  const template = connect.slice(connect.indexOf('<template>'))
  const text = template.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\{\{[^}]*\}\}/g, ' ').replace(/\s+/g, ' ').trim()
  assert.ok(text.length < 330, `sichtbarer Text: ${text.length} Zeichen`)
  assert.doesNotMatch(template, /[✕✓✔→←▸▾ⓘ]|\p{Extended_Pictographic}/u, 'Symbole als SVG, keine Zeichen-Icons')
  const stacks = [...template.matchAll(/class="([^"]*)"/g)].map((m) => m[1]).filter((c) => /(^|\s)flex-col(\s|$)/.test(c) && /(^|\s)gap-(\d|\[)/.test(c))
  assert.deepEqual(stacks, [], 'vertikale Stapel mit space-y-* (WebKit-Abstandsfehler)')
  assert.doesNotMatch(connect, /<style/, 'Farben aus dem Thema, keine eigenen Stile')
  assert.doesNotMatch(connect, /#[0-9a-f]{3,8}\b/i, 'keine festen Farben (dunkles Thema)')
  assert.doesNotMatch(connect, /clipboard|Share\.share|navigator\.share/i, 'kein Kopieren oder Teilen von Inhalten im Fenster selbst')
  for (const m of template.matchAll(/<button\b[^>]*?\sclass="([^"]*)"/g)) assert.match(m[1], /min-h-1[12]/, `Trefferfläche: ${m[1]}`)
  assert.match(template, /aria-label="Mit ResQDocs-Bridge verbinden"/)
  assert.match(template, /aria-label="Schließen"/)
  assert.match(connect, /\(isBle\.value \? bleButton\.value : canJoin\.value \? joinButton\.value : recheckButton\.value\)\?\.focus\(/, 'Fokus beim Öffnen auf der Hauptaktion (je Weg)')
})

test('Einstellungen → Bridge: Hauptknopf öffnet dasselbe Verbinden-Fenster, dazu „Bridge-WLAN trennen“', async () => {
  const { BRIDGE_PAGE_TEXT } = await import('../../../../../packages/protocol-core-ui/terms.ts')
  const device = read('../settings/bridge/BridgePage.vue')
  const at = device.indexOf('data-bridge-connect-main')
  const btn = device.slice(device.lastIndexOf('<button', at), device.indexOf('</button>', at))
  // Nur solange nicht verbunden; Beschriftung je Weg, ohne Bridge „Bridge koppeln“ (Prototyp 2026-12-08).
  // Build 43 (Prototyp „Bridge-Einrichtung 3.0“): über WLAN ohne Kopplung „Bridge koppeln“ in den Ablauf „Bridge
  // einrichten“, auch wenn die Bridge schon antwortet.
  assert.match(btn, /v-if="showMain"/)
  assert.match(device, /const setupMain = computed\(\(\) => !isBle\.value && !setup\.paired\.value\)/)
  assert.match(device, /const showMain = computed\(\(\) => !connected\.value \|\| setupMain\.value\)/)
  assert.match(btn, /@click="onConnect"/)
  assert.match(btn, /btn-primary/)
  assert.match(btn, /min-h-13/)
  assert.match(device, /const connectLabel = computed\(\(\) => \(viaSetup\.value \|\| !namedBridge\.value \? T\.pair : isBle\.value \? T\.connectBle : T\.connectWlan\)\)/)
  assert.equal(BRIDGE_PAGE_TEXT.connectWlan, 'Mit Bridge-WLAN verbinden')
  assert.equal(BRIDGE_PAGE_TEXT.connectBle, 'Mit Bridge verbinden')
  // Verbinden selbst läuft im Verbinden-Fenster (bekannte Bridges zuerst, Auswahl als Rückfall), keine zweite Logik.
  assert.match(device, /function onConnect\(\): void \{\s*if \(viaSetup\.value\) void runSetup\(\)\s*else if \(!namedBridge\.value\) pairDialog\.value\?\.start\(\)\s*else openBridgeConnect\(\)\s*\}/)
  assert.match(device, /data-bridge-leave @click="onLeaveWifi">\{\{ T\.leaveWifi \}\}</)
  assert.equal(BRIDGE_PAGE_TEXT.leaveWifi, 'Bridge-WLAN trennen')
  // Auf Android läuft der Netzverkehr der App über das Bridge-WLAN, solange sie es hält: Hinweis und Ausweg.
  assert.match(device, /const showLeave = computed\(\(\) => !isBle\.value && wifiHeld\.value && \(platform === 'android' \|\| connected\.value\)\)/)
  // Der Hinweis steht auf beiden Plattformen, sobald die Verbindung über WLAN steht, und schon im Fenster davor.
  assert.match(device, /const showNoInternet = computed\(\(\) => showLeave\.value \|\| \(!isBle\.value && connected\.value\)\)/)
  assert.match(device, /v-if="showNoInternet"[^>]*>\{\{ T\.noInternet \}\}</)
  assert.equal(BRIDGE_PAGE_TEXT.noInternet, 'Solange die App mit dem Bridge-WLAN verbunden ist, hat sie kein Internet.')
  const note = connect.match(/<p[^>]*data-bridge-no-internet[^>]*>([^<]*)</)
  assert.ok(note, 'Hinweis im Fenster')
  assert.equal(note[1], 'Solange verbunden, hat die App kein Internet.')
  assert.doesNotMatch(note[0], /platform/, 'nicht nach Plattform unterschieden')
  // Nur der Weg entscheidet: über Bluetooth behält die App ihr Internet, dort steht der Bluetooth-Hinweis.
  assert.match(note[0], /v-if="!isBle"/)
})

test('WLAN-Einstellungen öffnen nur auf Android (iOS erlaubt den Sprung nicht)', () => {
  const btn = connect.slice(connect.lastIndexOf('<button', connect.indexOf('data-open-wifi')), connect.indexOf('</button>', connect.indexOf('data-open-wifi')))
  assert.match(btn, /v-if="platform === 'android'"/)
  assert.doesNotMatch(connect, /App-Prefs|app-prefs/i, 'kein privates Einstellungen-Schema')
})

test('Passwort antippen kopiert nur das öffentliche WLAN-Passwort, nie etwas anderes', () => {
  const pw = read('../BridgePasswordCopy.vue')
  // Genau ein Schreibzugriff auf die Zwischenablage, und zwar mit der festen Konstante.
  assert.deepEqual(pw.match(/clipboard\.writeText\(([^)]*)\)/g), ['clipboard.writeText(BRIDGE_WIFI_PASSWORD)'])
  assert.doesNotMatch(pw, /defineProps|defineModel|useSlots|<slot/, 'nimmt keinen Text von außen an')
  assert.doesNotMatch(pw, /Share\.share|navigator\.share|readText/, 'kein Teilen, kein Lesen der Zwischenablage')
  const btn = pw.slice(pw.indexOf('<template>')).match(/<button[^>]*>/)?.[0] ?? ''
  assert.match(btn, /aria-label="Passwort kopieren"/)
  assert.match(btn, /class="[^"]*\bmin-h-11\b/, 'Trefferfläche')
  assert.match(pw, /<code class="select-text font-mono">\{\{ BRIDGE_WIFI_PASSWORD \}\}<\/code>/, 'bleibt markierbar')
  assert.match(pw, /role="status" aria-live="polite"/, 'Rückmeldung „Kopiert“ wird vorgelesen')
  // Beide Stellen, an denen das Passwort steht, nutzen dasselbe Bauteil.
  assert.match(read('../settings/bridge/BridgePage.vue'), /<dd><BridgePasswordCopy \/><\/dd>/)
})

test('Weg Bluetooth: Fenster bietet Bluetooth statt WLAN-Beitritt, Senden bleibt', () => {
  const connect = read('../BridgeConnectDialog.vue')
  assert.match(connect, /const isBle = computed\(\(\) => storage\.settings\.bridgeTransport === 'ble'\)/)
  const at = connect.indexOf('data-bridge-ble')
  const btn = connect.slice(connect.lastIndexOf('<button', at), connect.indexOf('</button>', at))
  assert.match(btn, /v-else-if="isBle"/, 'vor dem WLAN-Knopf, nach „An Zielgerät senden“')
  assert.match(btn, /@click="connectBle"/)
  assert.match(btn, /btn-primary/)
  assert.match(btn, /min-h-12/)
  assert.ok(connect.indexOf('data-bridge-send') < at && at < connect.indexOf('data-bridge-join'), 'Reihenfolge Senden, Bluetooth, WLAN')
  assert.match(connect, /await pairing\.chooseBle\(\)/, 'ohne gewählte Bridge erst suchen')
  assert.match(connect, /<details v-if="!isBle"[^>]*data-bridge-manual/, 'kein WLAN-Name/Passwort im Bluetooth-Weg')
  assert.match(connect, /\{einstellungen\} > Bridge/, 'Umstellen mit Tab-Verweis')
  assert.match(connect, /<TermText :text="BLE_HINT" \/>/)
  // Beim Öffnen bekommt im Bluetooth-Weg dessen Knopf den Fokus (WebKit setzt ihn nicht von selbst).
  assert.match(btn, /ref="bleButton"/)
  assert.match(connect, /isBle\.value \? bleButton\.value : canJoin\.value \? joinButton\.value : recheckButton\.value/)
})

test('WLAN-Weg: während des Beitritts steht „Suche Bridge …“ (Schritt und Vorleser), im Bluetooth-Weg „Verbinde mit Bridge …“', async () => {
  const { BRIDGE_SEND_TEXT } = await import('../../../../../packages/protocol-core-ui/terms.ts')
  const connect = read('../BridgeConnectDialog.vue')
  // Schritt-Beschriftung und Zustand für Vorleser: WLAN-Zweig sucht (bis zu 8 s gezielte Suche), Bluetooth verbindet.
  // Bluetooth (Maintainer 2026-12-08): Schritt „Bridge suchen“, beim Suchen „Suche Bridge …“, gesehen „Verbinde mit
  // Bridge …“ wie beim Senden im Einsatz (vorher „Bluetooth“ bzw. „Wird verbunden …“).
  assert.match(connect, /\{\{ isBle \? bleStep : phase === 'joining' \? 'Suche Bridge …' : 'WLAN verbinden' \}\}/)
  assert.match(connect, /const bleStep = computed\(\(\) => \(phase\.value === 'joining' \? 'Verbinde …' : phase\.value === 'searching' \? 'Suche Bridge …' : BRIDGE_SEND_TEXT\.search\)\)/)
  assert.match(connect, /:title="phase === 'searching' \? BRIDGE_PAGE_TEXT\.searching : BRIDGE_SEND_TEXT\.connecting"/, 'unter dem Ring der ganze Satz')
  assert.match(connect, /phase\.value === 'joining' \? \(isBle\.value \? BRIDGE_SEND_TEXT\.connecting : 'Suche Bridge …'\)/)
  assert.match(connect, /phase\.value === 'searching' \? BRIDGE_PAGE_TEXT\.searching/)
  assert.match(connect, /phase\.value === 'notFound' \? BRIDGE_SEND_TEXT\.notFoundAsk/)
  assert.equal(BRIDGE_SEND_TEXT.connecting, 'Verbinde mit Bridge …')
  assert.equal(BRIDGE_SEND_TEXT.search, 'Bridge suchen')
})

// Maintainer 2026-12-08: „Mit ResQDocs-Bridge verbinden soll grundsätzlich gleich sein. Bei WLAN kommt das, was wir
// jetzt haben, und bei Bluetooth kommt dann Bridge suchen und die sucht dann auch direkt los.“ Ersetzt den eigenen
// Knopf „Bridge suchen“ im Einsatz (Commit ee98c7a1).
test('Einsatz: derselbe Knopf und dasselbe Fenster für WLAN und Bluetooth, kein eigener Knopf „Bridge suchen“', () => {
  const einsatz = read('./EinsatzView.vue')
  // Bluetooth: senden ohne Fenster nur bei verbunden oder „Bridge bereit“; nicht gefunden und ohne Bridge = false.
  assert.match(einsatz, /const reachable = computed<boolean \| null>\(\(\) => \{\s*if \(!isBle\.value\) return linkReachable\.value\s*if \(presence\.value === 'unknown'\) return null\s*return presenceSendable\(presence\.value\)\s*\}\)/)
  // Genau ein Weg zur Bridge: derselbe Knopf, derselbe Aufruf, kein Unterschied nach Weg.
  const vorlage = einsatz.slice(einsatz.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')
  assert.equal((vorlage.match(/data-connect-bridge/g) ?? []).length, 1)
  assert.equal((vorlage.match(/Mit ResQDocs-Bridge verbinden/g) ?? []).length, 1)
  const at = einsatz.indexOf('data-connect-bridge')
  const tag = einsatz.slice(einsatz.lastIndexOf('<button', at), einsatz.indexOf('</button>', at))
  assert.doesNotMatch(tag, /isBle|bleNotFound|presence/, 'nicht nach Weg unterschieden')
  assert.doesNotMatch(einsatz, /data-ble-search|BRIDGE_SEND_TEXT\.search\b/, 'kein roter Knopf „Bridge suchen“ mehr')
  // Der Stand bleibt als Text unter dem Knopf („Bridge nicht gefunden. Ist sie eingesteckt?“), vor „nicht verbunden“.
  const notFound = einsatz.indexOf('data-ble-state="notFound"')
  assert.ok(notFound > 0 && notFound < einsatz.indexOf('>Bridge nicht verbunden.<'), 'Bluetooth-Stand vor dem allgemeinen Text')
  // Dasselbe Fenster entscheidet innen nach dem Weg: dieselbe Überschrift, derselbe Schließen-Knopf.
  const connect = read('../BridgeConnectDialog.vue')
  assert.equal((connect.match(/<h3\b/g) ?? []).length, 1)
  assert.match(connect, /<h3 class="pr-10 text-base font-semibold">Mit ResQDocs-Bridge verbinden<\/h3>/)
  assert.match(read('../settings/bridge/BridgePage.vue'), /else openBridgeConnect\(\)/, 'auch die Seite Bridge öffnet dasselbe Fenster')
})

// Maintainer 2026-12-08: Senden bei „bereit“, die Bridge ist inzwischen weg. Statt „Bridge nicht gefunden. Ist sie
// eingesteckt?“ unter dem Knopf öffnet sich gleich das Verbinden-Fenster und sucht weiter; gefunden geht es dort bis
// Senden. Ersetzt die Meldung unter dem Knopf nach dem Senden (Commit ee98c7a1).
test('Senden über Bluetooth, nicht gefunden: gleich das Verbinden-Fenster, das weitersucht und danach sendet', async () => {
  const fn = einsatz.slice(einsatz.indexOf('async function senden()'), einsatz.indexOf('sendStage.value = \'sending\'\n    await pico.typeText'))
  // Nicht gefunden und ohne bekannte Bridge: dasselbe Fenster mit Senden-Auftrag, keine Meldung, Text bleibt.
  assert.match(fn, /if \(ready\.reason === 'noBridge' \|\| ready\.reason === 'notFound'\) \{\s*openBridgeConnect\(senden\)\s*return\s*\}/)
  assert.doesNotMatch(fn, /BRIDGE_SEND_TEXT\.notFoundAsk/, 'keine Meldung „nicht gefunden“ unter dem Knopf aus dem Senden')
  assert.doesNotMatch(fn, /text\.value\s*=|caseValues\.reset/, 'Protokolltext bleibt')
  // Bluetooth aus oder nicht erlaubt: weiter die Meldung, was zu tun ist (das Fenster könnte nicht suchen).
  assert.match(fn, /text: ready\.reason === 'off' \? BRIDGE_PAIRING_TEXT\.bleSearchOff : BRIDGE_PAIRING_TEXT\.bleSearchPermission,/)
  // Die kurze Suche des Sendens ist vorbei (await), bevor das Fenster sucht: nie zwei Suchen zugleich (scanGate).
  assert.ok(fn.indexOf('await prepareSend(') < fn.indexOf('openBridgeConnect(senden)'))
  const connect = read('../BridgeConnectDialog.vue')
  const open = connect.slice(connect.indexOf('watch(bridgeConnectRequest'), connect.indexOf('\n})', connect.indexOf('watch(bridgeConnectRequest')))
  assert.match(open, /if \(isBle\.value\) \{\s*void searchBle\(\)/, 'das Fenster sucht beim Öffnen sofort')
  const search = connect.slice(connect.indexOf('async function searchBle('), connect.indexOf('function stopBleSearch'))
  assert.match(search, /if \(searchRunning\) await searchRunning/)
  // Gefunden: „Verbunden“ mit „An Zielgerät senden“ im Fenster (closeSoon mit Senden-Auftrag), das sendet über senden.
  assert.match(connect, /if \(bridgeConnectSend\.value\) \{\s*void nextTick\(\(\) => sendButton\.value\?\.focus/)
  assert.match(connect, /dialog\.value\?\.close\(\)\s*send\?\.\(\)/)
  // Doppelt senden geht nicht: senden() kehrt bei laufendem Senden sofort zurück.
  assert.match(einsatz, /async function senden\(\): Promise<void> \{\s*if \(sending\.value\) return/)
  // Wirklich nur aus dem Senden: openBridgeConnect setzt den Auftrag, das Fenster öffnet (Zähler).
  const before = bridgeConnectRequest.value
  const send = () => {}
  openBridgeConnect(send)
  assert.equal(bridgeConnectRequest.value, before + 1)
  assert.equal(bridgeConnectSend.value, send)
})

test('Fenster über Bluetooth: Suche startet beim Öffnen, wie beim Senden (bekannte Bridges, zuletzt genutzte zuerst)', async () => {
  const connect = read('../BridgeConnectDialog.vue')
  const open = connect.slice(connect.indexOf('watch(bridgeConnectRequest'), connect.indexOf('\n})', connect.indexOf('watch(bridgeConnectRequest')))
  assert.match(open, /if \(failure\) \{\s*void startGuest\(failure\)[\s\S]*?return\s*\}\s*\/\/[^\n]*\n\s*if \(isBle\.value\) \{\s*void searchBle\(\)\s*return\s*\}/, 'Gast-Ablauf zuerst, sonst sofort suchen')
  // Derselbe Ablauf wie Senden (prepareSend → bleSend.ts), nur länger gelauscht und erst nach dem Sehen „Verbinde …“.
  const search = connect.slice(connect.indexOf('async function searchBle('), connect.indexOf('function stopBleSearch'))
  assert.match(search, /if \(busy\.value\) return/, 'nie zwei Suchen aus einem Doppeltipp')
  assert.match(search, /phase\.value = 'searching'/)
  assert.match(search, /if \(searchRunning\) await searchRunning/, 'nach Schließen und Wiederöffnen erst die alte Suche abwarten')
  assert.match(search, /prepareSend\(\(\) => \{\}, \{\s*listenMs: SEARCH_LISTEN_MS,\s*stop: stopped,\s*onFound: \(\) => \{\s*if \(gen === searchGen\) phase\.value = 'joining'/)
  assert.match(search, /if \(r\?\.ok\) \{\s*await connectedNow\(\)/, 'gefunden: verbinden, dann wie bisher „Verbunden“ mit Senden im Fenster')
  assert.doesNotMatch(search, /chooseBle|dialog\.value\?\.close\(\)/, 'beim Öffnen kein Auswahlfenster, nie selbst schließen')
  const { SEARCH_LISTEN_MS, SEND_LISTEN_MS } = await import('../../pico/ble/bleSend.ts')
  assert.ok(SEARCH_LISTEN_MS >= 4 * SEND_LISTEN_MS, 'die Suche im Fenster lauscht länger als Senden')
  // Ohne bekannte Bridge: erst ein Tipp öffnet die Auswahl des Systems.
  assert.match(search, /if \(r\.reason === 'noBridge'\) \{\s*phase\.value = 'idle'\s*if \(o\.tapped\) await connectBleWith\(\{ choose: true \}\)/)
  // Schließen beendet die Suche; ihr Ergebnis zählt dann nicht mehr (kein Verbinden nach dem Schließen).
  assert.match(connect, /@close="onClose"/)
  assert.match(connect, /function onClose\(\): void \{\s*stopCloseTimer\(\)\s*stopBleSearch\(\)/)
  assert.match(connect, /function stopBleSearch\(\): void \{\s*searchGen\+\+\s*stopSearch\?\.\(\)/)
  // Such-Animation: dieselbe wie beim Koppeln (ein Baustein), während Suchen und Verbinden.
  assert.match(connect, /<BridgeSearching\s+v-else-if="isBle && \(phase === 'searching' \|\| phase === 'joining'\)"/)
  assert.match(read('../settings/bridge/BridgePairDialog.vue'), /<BridgeSearching v-if="searchState === 'scanning' \|\| searchState === 'wifi'"/)
})

test('Fenster über Bluetooth: nicht gefunden bleibt im Fenster, „Nochmal suchen“ sucht sofort neu, Schließen', async () => {
  const { BRIDGE_SEND_TEXT, BRIDGE_PAGE_TEXT } = await import('../../../../../packages/protocol-core-ui/terms.ts')
  const connect = read('../BridgeConnectDialog.vue')
  const search = connect.slice(connect.indexOf('async function searchBle('), connect.indexOf('function stopBleSearch'))
  assert.match(search, /if \(r\.reason === 'notFound'\) \{\s*phase\.value = 'notFound'\s*void nextTick\(\(\) => retryButton\.value\?\.focus\(/)
  const at = connect.indexOf('data-bridge-not-found')
  const block = connect.slice(connect.lastIndexOf('<div', at), connect.indexOf('<div v-else-if="canJoin', at))
  assert.match(block, /v-else-if="isBle && phase === 'notFound'"/)
  assert.match(block, /\{\{ BRIDGE_SEND_TEXT\.notFoundAsk \}\}/)
  assert.match(block, /\{\{ BRIDGE_SEND_TEXT\.notFoundHint \}\}/)
  assert.equal(BRIDGE_SEND_TEXT.notFoundAsk, 'Bridge nicht gefunden. Ist sie eingesteckt?')
  // Ruhig: kein Fehlerrot, keine Bewegung.
  assert.doesNotMatch(block, /text-error|animate-/)
  const retry = block.slice(block.lastIndexOf('<button', block.indexOf('data-bridge-search-again')), block.indexOf('</button>', block.indexOf('data-bridge-search-again')))
  assert.match(retry, /@click="connectBle"/)
  assert.match(retry, /\{\{ BRIDGE_PAGE_TEXT\.searchAgain \}\}/)
  assert.match(retry, /min-h-12/)
  assert.equal(BRIDGE_PAGE_TEXT.searchAgain, 'Nochmal suchen', 'derselbe Wortlaut wie beim Koppeln')
  assert.match(connect, /async function connectBle\(\): Promise<void> \{\s*await searchBle\(\{ tapped: true \}\)/, 'Nochmal suchen startet sofort neu')
  const close = block.slice(block.lastIndexOf('<button', block.indexOf('data-bridge-close')), block.indexOf('</button>', block.indexOf('data-bridge-close')))
  assert.match(close, /@click="dialog\?\.close\(\)"[^>]*>Schließen/)
  assert.doesNotMatch(close, /btn-primary/)
  // Der allgemeine Bluetooth-Knopf heißt jetzt „Bridge suchen“ (nach einem Fehler „Nochmal suchen“).
  const bleAt = connect.indexOf('data-bridge-ble\n')
  const ble = connect.slice(connect.lastIndexOf('<button', bleAt), connect.indexOf('</button>', bleAt))
  assert.match(ble, /\{\{ phase === 'failed' \? BRIDGE_PAGE_TEXT\.searchAgain : BRIDGE_SEND_TEXT\.search \}\}/)
})

test('Such-Animation: ein Baustein, nur transform, bei „Bewegung reduzieren“ still', () => {
  const s = read('../settings/bridge/BridgeSearching.vue')
  const t = s.slice(s.indexOf('<template>'))
  assert.match(t, /animate-spin/)
  assert.match(t, /motion-reduce:animate-none/)
  assert.doesNotMatch(t, /animate-(ping|bounce|pulse)|transition-(all|\[)/, 'keine Größen- oder Abstandsanimation')
  assert.doesNotMatch(read('../settings/bridge/BridgePairDialog.vue'), /animate-spin rounded-full border-4/, 'Koppeln nutzt denselben Baustein')
  // Im Bluetooth-Weg pulsiert der Schritt nicht zusätzlich zum Ring.
  assert.match(read('../BridgeConnectDialog.vue'), /'animate-pulse motion-reduce:animate-none': phase === 'joining' && !isBle/)
})

test('Gast für diese Schicht aus dem normalen Ablauf: Wortlaut, immer Gast, nach dem Koppeln senden (Maintainer 2026-12-08)', async () => {
  const { BRIDGE_PAIRING_TEXT } = await import('../../../../../packages/protocol-core-ui/terms.ts')
  assert.equal(BRIDGE_PAIRING_TEXT.guestStepTitle, 'Für diese Schicht koppeln')
  // Wortlaut aus dem freigegebenen Prototyp „Einsatz: fremde Bridge“ (Maintainer 2026-12-08).
  assert.equal(BRIDGE_PAIRING_TEXT.guestStepHold, 'Halte den Knopf an der Bridge gedrückt, bis das Licht dauerhaft leuchtet. Dann loslassen.')
  assert.equal(BRIDGE_PAIRING_TEXT.guestStepWhy, 'Warum? Damit nur Handys, die die Bridge in der Hand hatten, darüber tippen können. Gilt 14 Stunden, danach einfach wieder den Knopf halten.')
  assert.equal(BRIDGE_PAIRING_TEXT.guestStepWaiting, 'Wartet auf den Knopf …')
  const connect = read('../BridgeConnectDialog.vue')
  const step = connect.slice(connect.indexOf('data-bridge-guest'), connect.indexOf('</div>', connect.indexOf('data-bridge-guest')))
  for (const k of ['guestStepTitle', 'guestStepHold', 'guestStepWhy']) assert.match(step, new RegExp(`BRIDGE_PAIRING_TEXT\\.${k}`), k)
  // Aus diesem Ablauf immer als Gast; Verwalter nur bewusst über Einstellungen > Bridge.
  assert.match(connect, /await pairing\.pair\(true\)/)
  assert.doesNotMatch(connect, /pairing\.pair\(false\)|pairing\.pair\(\)/)
  // Die Kopplung startet das Fenster selbst; kam es vom Senden, sendet es danach selbst.
  assert.match(connect, /if \(failure\) \{\s*void startGuest\(failure\)/)
  assert.match(connect, /sendAfterPairing\.value = !!failure && !!bridgeConnectSend\.value/)
  assert.match(connect, /if \(sendAfterPairing\.value && bridgeConnectSend\.value\) \{[\s\S]*?void sendNow\(\)/)
  // Nach „Verbunden“ im Einsatz: einmal nachsehen, ob die Bridge das Handy kennt, sonst derselbe Schritt.
  assert.match(connect, /if \(r\?\.need !== 'guest' \|\| !dialog\.value\?\.open\) return false\s*void startGuest\(\)/)
  // Verwalter wird nie still zum Gast: Meldung mit Tab-Verweis statt Gast-Koppeln.
  assert.match(connect, /r\.need === 'admin' \? \(failure === 'unknown' \? BRIDGE_PAIRING_TEXT\.unknownPhone : BRIDGE_PAIRING_TEXT\.expired\)/)
  assert.match(connect, /data-bridge-message><TermText :text="message" \/>/)
  // Einsatz: scheitert Senden an der Kopplung, öffnet sich gleich dieser Schritt (nicht direkt nach einer Kopplung).
  const einsatz = read('./EinsatzView.vue')
  assert.match(einsatz, /if \(e instanceof BridgePairingError && Date\.now\(\) - bridgeGuestPaired\.at > 15_000\) \{\s*openBridgeConnect\(senden, \{ pairing: e\.kind \}\)\s*return/)
  const { bridgeConnectPairing } = await import('../../composables/useBridgePage.ts')
  openBridgeConnect(() => {}, { pairing: 'expired' })
  assert.equal(bridgeConnectPairing.value, 'expired')
  openBridgeConnect(() => {})
  assert.equal(bridgeConnectPairing.value, null)
})

test('Meine Bridges im Fenster: bekannte Bridge verbindet beim Öffnen ohne Auswahl, die Auswahl nur als Rückfall', () => {
  const connect = read('../BridgeConnectDialog.vue')
  // Beim Öffnen nur bekannte Bridges, nie ein Auswahlfenster ohne Tipp.
  assert.match(connect, /if \(yes && dialog\.value\?\.open && phase\.value === 'idle' && reachable\.value !== true\) void autoConnect\(\)/)
  assert.match(connect, /await joinBridgeWifi\(\{ onlyKnown: true \}\)/)
  // Wurde die bekannte Bridge nicht verbunden (abgebrochen, nicht da), fragt der Hauptknopf nicht wieder nur nach ihr:
  // Er heißt dann „Bridge in der Nähe suchen“ und sucht jede Bridge (auch eine fremde, die man danach koppelt).
  // Am iPhone fragte das Fenster sonst zweimal nach derselben abwesenden Bridge und suchte nie eine andere.
  assert.match(connect, /if \(phase\.value === 'idle' && dialog\.value\?\.open\) await knownMissed\(\)/)
  assert.match(connect, /if \(known && result\.status === 'cancelled'\) await knownMissed\(\)\s*else if \(known && result\.status !== 'connected'\) knownTried\.value = true/)
  assert.match(connect, /async function knownMissed\(\): Promise<void> \{\s*knownTried\.value = true\s*messageIsError\.value = false\s*message\.value = knownMissedMessage\(/)
  // Jedes Öffnen beginnt wieder bei der bekannten Bridge.
  assert.match(connect, /watch\(bridgeConnectRequest, \(\) => \{\s*stopCloseTimer\(\)\s*knownTried\.value = false/)
  assert.match(read('../../../../../packages/protocol-core-ui/terms.ts'), /searchAny: 'Bridge in der Nähe suchen',/)
  // „Andere Bridge wählen“ geht immer zur Auswahl des Systems (WLAN und Bluetooth).
  assert.match(connect, /finishJoin\(await joinBridgeWifi\(\{ choose: true \}\)\)/)
  assert.match(connect, /await connectBleWith\(\{ choose: true \}\)/)
  const at = connect.indexOf('data-bridge-choose-other')
  const btn = connect.slice(connect.lastIndexOf('<button', at), connect.indexOf('</button>', at))
  assert.match(btn, /BRIDGE_PAIRING_TEXT\.chooseOther/)
  assert.match(btn, /min-h-11/)
})

test('Einsatz, fremde Bridge (Prototyp 2026-12-08): vier Schritte, „Neue Bridge: …“, Senden wartet, andere Bridge wählbar', async () => {
  const { BRIDGE_PAGE_TEXT } = await import('../../../../../packages/protocol-core-ui/terms.ts')
  const connect = read('../BridgeConnectDialog.vue')
  // Beim Koppeln statt der drei Verbinden-Schritte: Eingesteckt, Verbunden (erledigt), Koppeln (jetzt), Senden.
  assert.match(connect, /<ol v-if="phase !== 'pairing'" class="flex items-start" data-bridge-steps>/)
  assert.match(connect, /<BridgeSteps v-else :steps="guestSteps" \/>/)
  const steps = connect.slice(connect.indexOf('const guestSteps'), connect.indexOf('])', connect.indexOf('const guestSteps')))
  assert.deepEqual([...steps.matchAll(/BRIDGE_PAGE_TEXT\.(\w+), icon: '(\w+)', state: '(\w+)'/g)].map((m) => [m[1], m[3]]), [
    ['stepPlugged', 'done'], ['stepConnected', 'done'], ['stepPair', 'active'], ['stepSend', 'todo'],
  ])
  assert.deepEqual([BRIDGE_PAGE_TEXT.stepPlugged, BRIDGE_PAGE_TEXT.stepConnected, BRIDGE_PAGE_TEXT.stepPair, BRIDGE_PAGE_TEXT.stepSend], ['Eingesteckt', 'Verbunden', 'Koppeln', 'Senden'])
  const step = connect.slice(connect.indexOf('data-bridge-guest>'), connect.indexOf('</div>', connect.indexOf('data-bridge-guest>')))
  assert.match(step, /BRIDGE_PAGE_TEXT\.newBridge\(guestName\)/)
  assert.equal(BRIDGE_PAGE_TEXT.newBridge('ResQDocs-77B310'), 'Neue Bridge: ResQDocs-77B310')
  // Vom Senden: „An Zielgerät senden“ steht gesperrt da, bis die Kopplung durch ist (dann sendet das Fenster selbst).
  assert.match(step, /v-else-if="bridgeConnectSend" type="button" class="btn btn-primary min-h-12 w-full" disabled data-bridge-wait-send>\{\{ BRIDGE_PAGE_TEXT\.testSend \}\}</)
  assert.equal(BRIDGE_PAGE_TEXT.testSend, 'An Zielgerät senden')
  // Andere Bridge wählen: auch im Schritt Koppeln, aber nicht, solange die Bridge auf den Knopf wartet (sonst liefe
  // die Kopplung gegen die neue Bridge weiter).
  assert.match(connect, /v-if="\(isBle \|\| canJoin\) && phase !== 'connected' && !\(phase === 'pairing' && guestRunning\)"/)
  assert.match(connect, /async function chooseOther\(\): Promise<void> \{\s*if \(busy\.value \|\| guestRunning\.value\) return\s*if \(phase\.value === 'pairing'\) \{[^}]*guestGen\+\+\s*needChecked = false/)
  assert.match(connect, /if \(!dialog\.value\?\.open \|\| gen !== guestGen\) return/)
  // Im Schritt Koppeln keine WLAN-Anleitung und kein Hinweis zum Weg: Die Verbindung steht schon.
  assert.match(connect, /<template v-if="phase !== 'pairing'">\s*<p v-if="!isBle"[^>]*data-bridge-no-internet/)
})
