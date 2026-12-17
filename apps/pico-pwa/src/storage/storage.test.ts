// Läuft mit:  node --test --experimental-strip-types
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createFakeKeyValueAdapter } from './keyValueAdapter.ts'
import { createSettingsRepository, SETTINGS_KEY } from './settingsRepository.ts'
import { createMemoryLibraryRepository } from './memoryLibraryRepository.ts'
import { DEFAULT_SETTINGS } from './types.ts'

// --- Settings (gegen Fake-Adapter) ---

test('Default-Settings laden, wenn nichts gespeichert ist', async () => {
  const repo = createSettingsRepository(createFakeKeyValueAdapter())
  assert.deepEqual(await repo.loadSettings(), DEFAULT_SETTINGS)
})

test('Neuinstallation: Design=ResQDocs, Erscheinung=System, Scanner=WebView Standard', async () => {
  const repo = createSettingsRepository(createFakeKeyValueAdapter())
  const s = await repo.loadSettings()
  assert.equal(s.themeFamily, 'resqdocs') // App-Design: ResQDocs-Logofarben
  assert.equal(s.theme, 'system') // Erscheinung folgt dem System
  assert.equal(s.scannerMode, 'webview_standard')
})

test('Reset setzt die neuen Defaults (ResQDocs / System / WebView Standard)', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  // vorher bewusst abweichend speichern (native_zxingcpp != neuer Default webview_standard)
  await repo.saveSettings({ ...DEFAULT_SETTINGS, theme: 'dark', scannerMode: 'native_zxingcpp' })
  await repo.resetSettings()
  const s = await repo.loadSettings()
  assert.equal(s.themeFamily, 'resqdocs')
  assert.equal(s.theme, 'system')
  assert.equal(s.scannerMode, 'webview_standard')
})

test('Bestehende Installation: gueltige Werte bleiben erhalten; das fruehere Design „classic“ wird zu „resqdocs“', async () => {
  // So liegt es bei jemandem im Speicher, der früher „Klassisch“ gewählt hatte (auch in alten Sicherungen).
  const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, themeFamily: 'classic', theme: 'light', scannerMode: 'webview_optimized' }) })
  const repo = createSettingsRepository(adapter)
  const s = await repo.loadSettings()
  assert.equal(s.themeFamily, 'resqdocs', 'es gibt nur noch das Design ResQDocs')
  assert.equal(s.theme, 'light', 'hell/dunkel/System bleibt, wie es gewählt war')
  assert.equal(s.scannerMode, 'webview_optimized')
})

test('Update-Szenario: fehlender neuer Key bekommt Default, vorhandene bleiben', async () => {
  // aelterer Storage OHNE den neuen Key scannerMode, aber mit eigenen Werten:
  const stored: Record<string, unknown> = { ...DEFAULT_SETTINGS, defaultOs: 'mac_de', theme: 'dark', themeFamily: 'classic' }
  delete stored.scannerMode
  const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })
  const s = await createSettingsRepository(adapter).loadSettings()
  assert.equal(s.scannerMode, 'webview_standard', 'fehlender neuer Key -> Default')
  assert.equal(s.defaultOs, 'mac_de', 'vorhandener Key bleibt unveraendert')
  assert.equal(s.theme, 'dark')
  assert.equal(s.themeFamily, 'resqdocs', 'früheres „classic“ wird umgestellt')
})

test('caseDraftTtlHours: Default 3, gueltig 1–5, sonst geklemmt/gerundet', async () => {
  const repo = createSettingsRepository(createFakeKeyValueAdapter())
  assert.equal((await repo.loadSettings()).caseDraftTtlHours, 3, 'Default 3 h')

  for (const [input, expected] of [[1, 1], [5, 5], [0, 1], [9, 5], [2.4, 2]] as const) {
    const a = createFakeKeyValueAdapter()
    const r = createSettingsRepository(a)
    await r.saveSettings({ ...DEFAULT_SETTINGS, caseDraftTtlHours: input })
    assert.equal((await r.loadSettings()).caseDraftTtlHours, expected, `${input} -> ${expected}`)
  }
})

test('caseDraftTtlHours: Update laesst bestehende Settings unberuehrt, fehlender Key -> 3', async () => {
  const stored: Record<string, unknown> = { ...DEFAULT_SETTINGS, defaultOs: 'mac_de' }
  delete stored.caseDraftTtlHours
  const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })
  const s = await createSettingsRepository(adapter).loadSettings()
  assert.equal(s.caseDraftTtlHours, 3, 'fehlender neuer Key -> Default 3')
  assert.equal(s.defaultOs, 'mac_de', 'bestehende Settings bleiben')
})

test('caseDraftTtlHours: Reset setzt auf 3 h zurueck', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  await repo.saveSettings({ ...DEFAULT_SETTINGS, caseDraftTtlHours: 5 })
  await repo.resetSettings()
  assert.equal((await repo.loadSettings()).caseDraftTtlHours, 3)
})

test('Ungueltige Werte werden weiterhin sanitizt (-> neue Defaults)', async () => {
  const adapter = createFakeKeyValueAdapter({
    [SETTINGS_KEY]: JSON.stringify({ themeFamily: 'bogus', theme: 'neon', scannerMode: 'quantum' }),
  })
  const s = await createSettingsRepository(adapter).loadSettings()
  assert.equal(s.themeFamily, 'resqdocs')
  assert.equal(s.theme, 'system')
  assert.equal(s.scannerMode, 'webview_standard')
})

test('Migration: entfernter Wert scannerMode "auto" wird auf den Default webview_standard abgebildet', async () => {
  const stored: Record<string, unknown> = { ...DEFAULT_SETTINGS, scannerMode: 'auto' }
  const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })
  const s = await createSettingsRepository(adapter).loadSettings()
  assert.equal(s.scannerMode, 'webview_standard', '"auto" existiert nicht mehr -> neuer Default')
})

test('Settings speichern und laden (Round-Trip)', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  await repo.saveSettings({ defaultOs: 'ios', theme: 'dark', lastSelectedProtocolId: 'p1', defaultProtocolId: 'p2', privacyNoticeAccepted: true, picoBaseUrl: 'http://10.0.0.5', bridgeTransport: 'ble', bleDeviceId: 'F1A2-UUID', bleDeviceName: 'ResQDocs-RTW1', themeFamily: 'resqdocs' as const, dismissedHints: ['tristate'], headingPattern: '## {titel} ', headingFill: '-', headingWidth: 40, pznAutoCheck: true, appUpdateCheck: false, scannerMode: 'webview_standard', scannerDiagnostics: true, scannerZoom: { packung: 1.5, qr: 0.6 }, caseDraftTtlHours: 4, typingDelayMs: 30, hapticsLevel: 1, optionSearchPosition: 'top', diagLog: true, diagLogExtended: true, diagRetentionDays: 30 })
  assert.deepEqual(await repo.loadSettings(), { defaultOs: 'ios', theme: 'dark', lastSelectedProtocolId: 'p1', defaultProtocolId: 'p2', privacyNoticeAccepted: true, picoBaseUrl: 'http://10.0.0.5', bridgeTransport: 'ble', bleDeviceId: 'F1A2-UUID', bleDeviceName: 'ResQDocs-RTW1', themeFamily: 'resqdocs' as const, dismissedHints: ['tristate'], headingPattern: '## {titel} ', headingFill: '-', headingWidth: 40, pznAutoCheck: true, appUpdateCheck: false, scannerMode: 'webview_standard', scannerDiagnostics: true, scannerZoom: { packung: 1.5, qr: 0.6 }, caseDraftTtlHours: 4, typingDelayMs: 30, hapticsLevel: 1, optionSearchPosition: 'top', diagLog: true, diagLogExtended: true, diagRetentionDays: 30 })
})

test('bridgeTransport: Bestandsnutzer und Unbekanntes bleiben beim WLAN; nur „ble“ wählt Bluetooth', async () => {
  for (const [stored, expected] of [[undefined, 'wlan'], ['wlan', 'wlan'], ['ble', 'ble'], ['usb', 'wlan'], [1, 'wlan']] as const) {
    const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify({ defaultOs: 'win_de', bridgeTransport: stored }) })
    const s = await createSettingsRepository(adapter).loadSettings()
    assert.equal(s.bridgeTransport, expected, String(stored))
    assert.equal(s.bleDeviceId, null)
  }
})

test('Settings zurücksetzen', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  await repo.saveSettings({ ...DEFAULT_SETTINGS, defaultOs: 'mac_de' })
  await repo.resetSettings()
  assert.deepEqual(await repo.loadSettings(), DEFAULT_SETTINGS)
  assert.equal(adapter.dump()[SETTINGS_KEY], undefined)
})

test('Settings-Repository speichert NUR die bekannten Felder (kein Protokoll/Fremddaten)', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  // Fremddaten (z. B. versehentlich ein Protokoll/Patientenfeld) werden verworfen.
  await repo.saveSettings({
    defaultOs: 'win_de', theme: 'system', lastSelectedProtocolId: null, privacyNoticeAccepted: false,
    // @ts-expect-error absichtlich unerlaubte Felder
    protocols: [{ id: 'x' }], patientName: 'Mustermann',
  })
  const stored = JSON.parse(adapter.dump()[SETTINGS_KEY])
  assert.deepEqual(Object.keys(stored).sort(), ['appUpdateCheck', 'bleDeviceId', 'bleDeviceName', 'bridgeTransport', 'caseDraftTtlHours', 'defaultOs', 'defaultProtocolId', 'diagLog', 'diagLogExtended', 'diagRetentionDays', 'dismissedHints', 'hapticsLevel', 'headingFill', 'headingPattern', 'headingWidth', 'lastSelectedProtocolId', 'optionSearchPosition', 'picoBaseUrl', 'privacyNoticeAccepted', 'pznAutoCheck', 'scannerDiagnostics', 'scannerMode', 'scannerZoom', 'theme', 'themeFamily', 'typingDelayMs'])
  assert.ok(!('protocols' in stored) && !('patientName' in stored))
})

test('hapticsLevel: Standard „Normal“, auch für alte Speicherstände und Sicherungen; nur die Stufen 0 bis 3', async () => {
  assert.equal(DEFAULT_SETTINGS.hapticsLevel, 2)
  const load = async (stored: unknown): Promise<number> =>
    (await createSettingsRepository(createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })).loadSettings()).hapticsLevel
  // Alter Speicherstand ohne das Feld: lädt vollständig, mit dem Standard.
  const { hapticsLevel: _, ...ohneFeld } = DEFAULT_SETTINGS
  assert.equal(await load(ohneFeld), 2)
  assert.deepEqual(await createSettingsRepository(createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify({ ...ohneFeld, defaultOs: 'ios' }) })).loadSettings(), { ...DEFAULT_SETTINGS, defaultOs: 'ios' })
  // Jede gültige Stufe bleibt, auch „Aus“.
  for (const level of [0, 1, 2, 3]) assert.equal(await load({ ...DEFAULT_SETTINGS, hapticsLevel: level }), level)
  // Ungültiges wird zum Standard, nicht zur nächsten Stufe.
  for (const bad of [4, -1, 1.5, '3', null, true, {}, []]) assert.equal(await load({ ...DEFAULT_SETTINGS, hapticsLevel: bad }), 2, JSON.stringify(bad))
  // Speichern schreibt nur gültige Stufen.
  const adapter = createFakeKeyValueAdapter()
  await createSettingsRepository(adapter).saveSettings({ ...DEFAULT_SETTINGS, hapticsLevel: 99 })
  assert.equal(JSON.parse(adapter.dump()[SETTINGS_KEY]).hapticsLevel, 2)
})

test('appUpdateCheck: Default an, auch fuer Bestandsdaten ohne Feld; bewusstes Aus bleibt', async () => {
  assert.equal(DEFAULT_SETTINGS.appUpdateCheck, true)
  const { appUpdateCheck: _, ...ohneFeld } = DEFAULT_SETTINGS
  const alt = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(ohneFeld) })
  assert.equal((await createSettingsRepository(alt).loadSettings()).appUpdateCheck, true)
  const aus = createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, appUpdateCheck: false }) })
  assert.equal((await createSettingsRepository(aus).loadSettings()).appUpdateCheck, false)
})

test('Fehlerprotokoll: Standard aus, auch für alte Stände; zweite Stufe nur mit der ersten; Aufbewahrung aus der Auswahl', async () => {
  assert.equal(DEFAULT_SETTINGS.diagLog, false)
  assert.equal(DEFAULT_SETTINGS.diagLogExtended, false)
  assert.equal(DEFAULT_SETTINGS.diagRetentionDays, 7)
  const load = async (stored: unknown) =>
    createSettingsRepository(createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })).loadSettings()
  const { diagLog: _a, diagLogExtended: _b, diagRetentionDays: _c, ...ohneFeld } = DEFAULT_SETTINGS
  assert.deepEqual(await load(ohneFeld), DEFAULT_SETTINGS, 'alter Stand: aus')
  for (const bad of ['true', 1, null, {}]) assert.equal((await load({ ...DEFAULT_SETTINGS, diagLog: bad })).diagLog, false, JSON.stringify(bad))
  assert.equal((await load({ ...DEFAULT_SETTINGS, diagLog: false, diagLogExtended: true })).diagLogExtended, false, 'erweitert nie ohne Aufzeichnung')
  assert.equal((await load({ ...DEFAULT_SETTINGS, diagLog: true, diagLogExtended: true })).diagLogExtended, true)
  for (const d of [1, 3, 7, 30]) assert.equal((await load({ ...DEFAULT_SETTINGS, diagRetentionDays: d })).diagRetentionDays, d)
  for (const bad of [0, 2, 365, '30x', null]) assert.equal((await load({ ...DEFAULT_SETTINGS, diagRetentionDays: bad })).diagRetentionDays, 7, JSON.stringify(bad))
})

test('scannerZoom: Standard leer, auch für alte Stände ohne Feld; nur bekannte Scan-Arten mit gültigem Zoom', async () => {
  assert.deepEqual(DEFAULT_SETTINGS.scannerZoom, {})
  const load = async (stored: unknown) =>
    createSettingsRepository(createFakeKeyValueAdapter({ [SETTINGS_KEY]: JSON.stringify(stored) })).loadSettings()
  // Alter Speicherstand (vor dem Update) ohne Feld: lädt unverändert, Scanner startet wie bisher mit Start-Zoom.
  const { scannerZoom: _, ...ohneFeld } = DEFAULT_SETTINGS
  assert.deepEqual(await load({ ...ohneFeld, defaultOs: 'mac_de', scannerDiagnostics: true }), { ...DEFAULT_SETTINGS, defaultOs: 'mac_de', scannerDiagnostics: true })
  // Gültige Werte bleiben, auf zwei Stellen gerundet.
  assert.deepEqual((await load({ ...DEFAULT_SETTINGS, scannerZoom: { packung: 2.345, medikationsplan: 1, qr: 0.6 } })).scannerZoom, { packung: 2.35, medikationsplan: 1, qr: 0.6 })
  // Unbekannte Scan-Arten und unbrauchbare Werte fallen weg.
  assert.deepEqual((await load({ ...DEFAULT_SETTINGS, scannerZoom: { packung: '2', qr: -1, medikationsplan: null, fremd: 3 } })).scannerZoom, {})
  for (const bad of [null, 'x', 3, [], true]) assert.deepEqual((await load({ ...DEFAULT_SETTINGS, scannerZoom: bad })).scannerZoom, {}, JSON.stringify(bad))
})

test('picoBaseUrl: nur http(s) erlaubt, sonst Default', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  await repo.saveSettings({ ...DEFAULT_SETTINGS, picoBaseUrl: 'javascript:alert(1)' })
  assert.equal((await repo.loadSettings()).picoBaseUrl, DEFAULT_SETTINGS.picoBaseUrl)
  await repo.saveSettings({ ...DEFAULT_SETTINGS, picoBaseUrl: 'http://10.0.0.9' })
  assert.equal((await repo.loadSettings()).picoBaseUrl, 'http://10.0.0.9')
})

test('defekter Settings-JSON ⇒ Defaults', async () => {
  const adapter = createFakeKeyValueAdapter({ [SETTINGS_KEY]: '{ kaputt' })
  const repo = createSettingsRepository(adapter)
  assert.deepEqual(await repo.loadSettings(), DEFAULT_SETTINGS)
})

// --- Library (In-Memory-Fake) ---

const proto = (id: string, title = id) => ({ schemaVersion: '0.1.0', id, title, blocks: [], variables: [] })

test('Library-Fake: Protokolle laden (Kopien, keine Mutation)', async () => {
  const repo = createMemoryLibraryRepository([proto('a'), proto('b')])
  const list = await repo.loadProtocols()
  assert.deepEqual(list.map((p) => p.id), ['a', 'b'])
  list[0].title = 'verändert'
  assert.equal((await repo.loadProtocols())[0].title, 'a')
})

test('Library-Fake: Protokoll speichern (anlegen + aktualisieren)', async () => {
  const repo = createMemoryLibraryRepository()
  await repo.saveProtocol(proto('a', 'A'))
  await repo.saveProtocol(proto('a', 'A2'))
  await repo.saveProtocol(proto('b', 'B'))
  const list = await repo.loadProtocols()
  assert.equal(list.length, 2)
  assert.equal(list.find((p) => p.id === 'a').title, 'A2')
})

test('Library-Fake: Protokoll löschen', async () => {
  const repo = createMemoryLibraryRepository([proto('a'), proto('b')])
  await repo.deleteProtocol('a')
  assert.deepEqual((await repo.loadProtocols()).map((p) => p.id), ['b'])
})

test('Library-Fake: reset', async () => {
  const repo = createMemoryLibraryRepository([proto('a')])
  await repo.resetLibrary()
  assert.deepEqual(await repo.loadProtocols(), [])
})

// --- Bausteine + Snippets im Memory-Fake ---

const libBlock = (id: string, title = id) => ({
  id, title, block: { id: `blk-${id}`, title, points: [] }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})
const libSnippet = (id: string, title = id, text = 'Neutraler Text') => ({
  id, title, text, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

test('Library-Fake: Bausteine speichern/laden/löschen', async () => {
  const repo = createMemoryLibraryRepository()
  await repo.saveBlock(libBlock('a', 'Mitfahrtverweigerung'))
  await repo.saveBlock(libBlock('b'))
  assert.deepEqual((await repo.loadBlocks()).map((b) => b.id).sort(), ['a', 'b'])
  await repo.deleteBlock('a')
  assert.deepEqual((await repo.loadBlocks()).map((b) => b.id), ['b'])
})

test('Library-Fake: ungültiger Baustein wird abgelehnt', async () => {
  const repo = createMemoryLibraryRepository()
  await assert.rejects(() => repo.saveBlock({ id: 'x', title: '', block: { id: 'b', title: '', points: [] }, createdAt: '', updatedAt: '' }), /ungültig/)
  assert.deepEqual(await repo.loadBlocks(), [])
})

test('Library-Fake: Snippets speichern/bearbeiten/löschen', async () => {
  const repo = createMemoryLibraryRepository()
  await repo.saveSnippet(libSnippet('s1', 'Hinweis', 'Text A'))
  await repo.saveSnippet(libSnippet('s1', 'Hinweis', 'Text B')) // update
  assert.equal((await repo.loadSnippets()).find((s) => s.id === 's1').text, 'Text B')
  await repo.deleteSnippet('s1')
  assert.deepEqual(await repo.loadSnippets(), [])
})

test('Library-Fake: resetLibrary löscht Protokolle, Blöcke UND Snippets', async () => {
  const repo = createMemoryLibraryRepository([proto('p')], { blocks: [libBlock('b')], snippets: [libSnippet('s')] })
  await repo.resetLibrary()
  assert.deepEqual(await repo.loadProtocols(), [])
  assert.deepEqual(await repo.loadBlocks(), [])
  assert.deepEqual(await repo.loadSnippets(), [])
})

// --- Reset-Trennung (Library vs. Settings) ---

test('Library-Reset lässt Settings unberührt; Settings-Reset lässt Library unberührt', async () => {
  const adapter = createFakeKeyValueAdapter()
  const settingsRepo = createSettingsRepository(adapter)
  await settingsRepo.saveSettings({ defaultOs: 'ios', theme: 'dark', lastSelectedProtocolId: null, privacyNoticeAccepted: true })

  // Library-Reset → Settings bleiben
  const lib = createMemoryLibraryRepository([proto('p')], { blocks: [libBlock('b')], snippets: [libSnippet('s')] })
  await lib.resetLibrary()
  assert.deepEqual(await lib.loadProtocols(), [])
  assert.equal((await settingsRepo.loadSettings()).defaultOs, 'ios', 'Settings unberührt nach Library-Reset')

  // Settings-Reset → Library bleibt
  const lib2 = createMemoryLibraryRepository([proto('p')])
  await settingsRepo.resetSettings()
  assert.deepEqual(await settingsRepo.loadSettings(), DEFAULT_SETTINGS, 'nur Settings zurückgesetzt')
  assert.equal((await lib2.loadProtocols()).length, 1, 'Library unberührt nach Settings-Reset')
})

test('Einstellungen-UI nutzt keinen direkten Storage/Browser-Storage (Quelltext-Check)', () => {
  const dir = new URL('../components/settings/', import.meta.url)
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.vue'))) {
    const src = readFileSync(new URL(file, dir), 'utf8')
    assert.ok(
      !/@capacitor\/preferences|@capacitor-community\/sqlite|localStorage\.|sessionStorage\.|indexedDB\.|\.setItem\(/.test(src),
      `${file} darf keinen direkten Storage nutzen (nur über useStorage)`,
    )
  }
})

// --- Datenschutz / Kapselung ---

test('kein caseState im gespeicherten Settings-Wert', async () => {
  const adapter = createFakeKeyValueAdapter()
  await createSettingsRepository(adapter).saveSettings(DEFAULT_SETTINGS)
  const raw = adapter.dump()[SETTINGS_KEY] ?? ''
  assert.ok(!/values|activeBlocks|variableValues|caseState/.test(raw))
})

// Match echte NUTZUNG (dotted/call), nicht Erwähnungen in Kommentaren.
const RAW_STORAGE = /localStorage\.|sessionStorage\.|indexedDB\.|caches\.|window\.localStorage|window\.indexedDB/

test('Storage-Code nutzt KEIN localStorage/sessionStorage/IndexedDB direkt (außer Preferences-Adapter)', () => {
  const dir = new URL('./', import.meta.url)
  const files = readdirSync(dir).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'preferencesAdapter.ts',
  )
  for (const file of files) {
    const src = readFileSync(new URL(file, dir), 'utf8')
    assert.ok(!RAW_STORAGE.test(src), `${file} darf keinen direkten Browser-Storage nutzen`)
  }
})

test('preferencesAdapter nutzt @capacitor/preferences (nicht rohen Browser-Storage)', () => {
  const src = readFileSync(new URL('./preferencesAdapter.ts', import.meta.url), 'utf8')
  assert.ok(/@capacitor\/preferences/.test(src))
  assert.ok(!RAW_STORAGE.test(src))
})

test('Einstellungen: Auswahl „Design“ bleibt, mit ResQDocs als einziger Möglichkeit (kein „Klassisch“)', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../components/settings/AppSettingsSection.vue', import.meta.url), 'utf8')
  const at = src.indexOf('data-design-select')
  assert.ok(at > 0, 'Auswahl ist da')
  const select = src.slice(src.lastIndexOf('<select', at), src.indexOf('</select>', at))
  assert.match(select, /v-model="settings\.themeFamily"/)
  assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['resqdocs'])
  assert.doesNotMatch(src, /Klassisch|value="classic"/)
})

test('optionSearchPosition: Standard unten, auch für alte Speicherstände; nur „top“ weicht ab', async () => {
  const adapter = createFakeKeyValueAdapter()
  const repo = createSettingsRepository(adapter)
  assert.equal((await repo.loadSettings()).optionSearchPosition, 'bottom')
  await adapter.set(SETTINGS_KEY, JSON.stringify({ defaultOs: 'ios' }))
  assert.equal((await repo.loadSettings()).optionSearchPosition, 'bottom', 'alter Stand ohne Wert')
  await adapter.set(SETTINGS_KEY, JSON.stringify({ optionSearchPosition: 'links' }))
  assert.equal((await repo.loadSettings()).optionSearchPosition, 'bottom', 'ungültiger Wert')
  await adapter.set(SETTINGS_KEY, JSON.stringify({ optionSearchPosition: 'top' }))
  assert.equal((await repo.loadSettings()).optionSearchPosition, 'top')
})
