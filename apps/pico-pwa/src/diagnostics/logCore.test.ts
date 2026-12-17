// node --test --experimental-strip-types
// Fehlerprotokoll (Maintainer 2026-12-11): Standard aus, ohne Einschalten wird nichts gespeichert; Aufbewahrung und
// Obergrenze; Ausschalten löscht; absturzfest (Datei, sofort bei Fehlern, angeschnittene Zeilen schaden nicht);
// Datenschutz: nur feste Ereignisnamen und kurze Codes, Fehlertexte entschärft.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLogger, FLUSH_MS, lastSessionEnd, MAX_ENTRIES, parseLines, prune, rejectReason, sanitizeCrashText, sanitizeErrorText, sanitizeTrace, tailText, type LogEntry, type LogStore } from './logCore.ts'

const DAY = 86_400_000

function fakeStore(initial = '') {
  let file = initial
  const calls: string[] = []
  const store: LogStore = {
    async read() {
      calls.push('read')
      return file
    },
    async append(t) {
      calls.push('append')
      file += t
    },
    async write(t) {
      calls.push('write')
      file = t
    },
    async remove() {
      calls.push('remove')
      file = ''
    },
  }
  return { store, calls, file: () => file, writes: () => calls.filter((c) => c === 'append' || c === 'write') }
}

function setup(initial = '', start = 1_800_000_000_000) {
  const s = fakeStore(initial)
  let now = start
  const timers: (() => void)[] = []
  const logger = createLogger({ store: s.store, now: () => now, setTimer: (fn) => timers.push(fn), clearTimer: () => {} })
  return {
    ...s,
    logger,
    advance(ms: number) {
      now += ms
    },
    runTimers() {
      timers.splice(0).forEach((fn) => fn())
    },
  }
}

const ON = { enabled: true, extended: false, retentionDays: 7 }
const OFF = { enabled: false, extended: false, retentionDays: 7 }

test('Standard aus: ohne Einschalten wird nichts gespeichert, kein Ereignis schreibt', async () => {
  const t = setup()
  t.logger.log('app', 'start') // vor dem Laden der Einstellungen: nur im Arbeitsspeicher
  t.logger.logError('window', new Error('kaputt'))
  await t.logger.configure(OFF)
  for (let i = 0; i < 20; i++) t.logger.log('app', 'tab', { from: 'einsatz', to: 'protokolle' })
  t.logger.logError('vue', new Error('nochmal'))
  t.runTimers()
  await t.logger.flush()
  await t.logger.idle()
  assert.deepEqual(t.writes(), [], 'weder angehängt noch geschrieben')
  assert.equal(t.logger.count(), 0)
  assert.equal(t.logger.recording(), false)
  assert.equal(t.file(), '')
})

test('Start mit ausgeschalteter Aufzeichnung räumt eine alte Datei weg', async () => {
  const t = setup('{"t":1,"lvl":"info","cat":"app","msg":"start"}\n')
  await t.logger.configure(OFF)
  assert.equal(t.file(), '')
})

test('eingeschaltet: frühe Ereignisse und neue werden gespeichert, gebündelt alle FLUSH_MS, Fehler sofort', async () => {
  const t = setup()
  t.logger.log('app', 'start', { version: '3.0.0' })
  await t.logger.configure(ON)
  assert.equal(parseLines(t.file()).length, 1, 'frühes Ereignis nach dem Einschalten in der Datei')
  t.logger.log('app', 'tab', { from: 'einsatz', to: 'bausteine' })
  await t.logger.idle()
  assert.equal(parseLines(t.file()).length, 1, 'noch im Puffer')
  t.runTimers()
  await t.logger.idle()
  assert.equal(parseLines(t.file()).length, 2, `nach ${FLUSH_MS} ms in der Datei`)
  t.logger.logError('promise', new Error('x'))
  await t.logger.idle()
  assert.equal(parseLines(t.file()).at(-1)?.cat, 'error', 'Fehler ohne Wartezeit')
})

test('flush beim Verlassen der App schreibt sofort', async () => {
  const t = setup()
  await t.logger.configure(ON)
  t.logger.log('app', 'background')
  await t.logger.flush()
  assert.equal(parseLines(t.file()).at(-1)?.msg, 'background')
})

test('absturzfest: eine angeschnittene letzte Zeile schadet nicht, der Rest ist nach dem Neustart da', async () => {
  const good = '{"t":1800000000000,"lvl":"info","cat":"app","msg":"start"}\n'
  const t = setup(good + '{"t":18000000000')
  await t.logger.configure(ON)
  assert.equal(t.logger.count(), 1)
  assert.equal(t.logger.entries()[0].msg, 'start')
})

test('Aufbewahrung: Älteres fällt beim Start und laufend beim Schreiben heraus', async () => {
  const start = 1_800_000_000_000
  const old = JSON.stringify({ t: start - 8 * DAY, lvl: 'info', cat: 'app', msg: 'start' })
  const fresh = JSON.stringify({ t: start - 2 * DAY, lvl: 'info', cat: 'app', msg: 'foreground' })
  const t = setup(old + '\n' + fresh + '\n', start)
  await t.logger.configure(ON)
  assert.deepEqual(t.logger.entries().map((e) => e.msg), ['foreground'], 'beim Start')
  assert.equal(parseLines(t.file()).length, 1, 'auch in der Datei')
  t.advance(6 * DAY) // der Eintrag von vor 2 Tagen ist jetzt 8 Tage alt
  t.logger.log('app', 'tab', { to: 'einsatz' })
  await t.logger.idle()
  assert.deepEqual(t.logger.entries().map((e) => e.msg), ['tab'], 'beim Schreiben')
  assert.deepEqual(parseLines(t.file()).map((e) => e.msg), ['tab'])
  await t.logger.configure({ ...ON, retentionDays: 1 })
  assert.equal(t.logger.settings()?.retentionDays, 1)
  await t.logger.configure({ ...ON, retentionDays: 99 })
  assert.equal(t.logger.settings()?.retentionDays, 7, 'nur Werte der Auswahl')
})

test('Obergrenze: normal 500, erweitert 3000 Einträge', async () => {
  const t = setup()
  await t.logger.configure(ON)
  for (let i = 0; i < MAX_ENTRIES.normal + 120; i++) t.logger.log('app', 'tab', { count: i })
  await t.logger.flush()
  assert.ok(t.logger.count() <= MAX_ENTRIES.normal + 50)
  await t.logger.configure({ ...ON, retentionDays: 3 })
  assert.equal(t.logger.count(), MAX_ENTRIES.normal)
  assert.equal(t.logger.entries().at(-1)?.data?.count, MAX_ENTRIES.normal + 119, 'die neuesten bleiben')
  assert.equal(parseLines(t.file()).length, MAX_ENTRIES.normal)
  const e = prune(Array.from({ length: 4000 }, (_, i) => ({ t: 1_800_000_000_000, lvl: 'info' as const, cat: 'app' as const, msg: 'tab', data: { count: i } })), { enabled: true, extended: true, retentionDays: 7 }, 1_800_000_000_000)
  assert.equal(e.length, MAX_ENTRIES.extended)
})

test('Ausschalten löscht Datei und Einträge; danach schreibt nichts mehr', async () => {
  const t = setup()
  await t.logger.configure(ON)
  t.logger.log('app', 'start')
  await t.logger.flush()
  assert.ok(t.file().length > 0)
  await t.logger.configure(OFF)
  assert.equal(t.file(), '')
  assert.equal(t.logger.count(), 0)
  const before = t.writes().length
  t.logger.log('app', 'tab', { to: 'einsatz' })
  t.runTimers()
  await t.logger.flush()
  assert.equal(t.writes().length, before)
})

test('Löschen leert, die Aufzeichnung läuft weiter', async () => {
  const t = setup()
  await t.logger.configure(ON)
  t.logger.log('app', 'start')
  await t.logger.flush()
  await t.logger.clear()
  assert.equal(t.file(), '')
  assert.equal(t.logger.recording(), true)
  t.logger.log('app', 'tab', { to: 'einsatz' })
  await t.logger.flush()
  assert.equal(parseLines(t.file()).length, 1)
})

test('erweiterte Einträge nur in der zweiten Stufe; Abschalten der Stufe löscht sie', async () => {
  const t = setup()
  await t.logger.configure(ON)
  t.logger.log('bridge', 'request', { status: 200 }, { extended: true })
  assert.equal(t.logger.count(), 0, 'normal: verworfen')
  await t.logger.configure({ ...ON, extended: true })
  t.logger.log('bridge', 'request', { status: 200 }, { extended: true })
  t.logger.log('app', 'tab', { to: 'einsatz' })
  await t.logger.flush()
  assert.equal(t.logger.count(), 2)
  await t.logger.configure(ON)
  assert.deepEqual(t.logger.entries().map((e) => e.msg), ['tab'])
  assert.deepEqual(parseLines(t.file()).map((e) => e.msg), ['tab'])
  await t.logger.configure({ enabled: false, extended: true, retentionDays: 7 })
  assert.equal(t.logger.settings()?.extended, false, 'zweite Stufe nie ohne die erste')
})

test('Datenschutz: nur feste Ereignisnamen, erlaubte Schlüssel und kurze Codes', async () => {
  const t = setup()
  await t.logger.configure({ ...ON, extended: true })
  const bad: [string, string, Record<string, unknown>?][] = [
    ['app', 'Protokolltext gesendet'], // Leerzeichen: Text statt Ereignisname
    ['app', 'tab', { text: 'RR 120/80' }],
    ['app', 'tab', { value: 'x' }],
    ['app', 'tab', { title: 'Vorlage A' }],
    ['app', 'tab', { name: 'Max' }],
    ['scan', 'native', { pzn: '01234567' }],
    ['transfer', 'request', { url: 'https://transfer.resqdocs.app/#id.key' }],
    ['transfer', 'request', { key: 'abc' }],
    ['transfer', 'request', { path: '/v1/blob#id.schluessel' }],
    ['transfer', 'request', { path: '/v1/blob?x=1' }],
    ['scan', 'native', { result: 'Ibuprofen 400 mg' }],
    ['scan', 'native', { result: 'a'.repeat(41) }],
    ['bridge', 'send', { code: { nested: true } }],
    ['app', 'tab', { errMsg: 'Freitext außerhalb von error' }],
    ['patient', 'tab'],
  ]
  for (const [cat, msg, data] of bad) {
    assert.notEqual(rejectReason(cat, msg, data), null, `${cat} ${msg} ${JSON.stringify(data)}`)
    t.logger.log(cat as 'app', msg, data as Record<string, string>)
  }
  assert.equal(t.logger.count(), 0)
  assert.equal(t.logger.rejected(), bad.length)
  t.logger.log('bridge', 'send', { ok: false, transport: 'ble', code: 'BridgePairingError:required', ms: 812 })
  t.logger.log('transfer', 'request', { method: 'POST', path: '/v1/blob', status: 201, ms: 300 })
  assert.equal(t.logger.count(), 2)
})

test('Fehlertexte: Zitate, Adressen mit Fragment, lange Ziffern und E-Mail-Adressen werden entfernt', () => {
  const msg = sanitizeErrorText(`Unexpected token 'R', "RR 120/80 Patient Max" is not valid JSON at https://x.de/a?k=1#id.key 01234567 max@example.org`)
  assert.doesNotMatch(msg, /RR 120|Patient Max|k=1|id\.key|01234567|max@example/)
  assert.match(msg, /is not valid JSON/)
  assert.ok(sanitizeErrorText('x'.repeat(1000)).length <= 301)
  const crash = sanitizeCrashText('java.lang.IllegalStateException: Feld "Anamnese: Sturz" kaputt\n\tat app.resqdocs.X.y(X.kt:12)\n\tat 0x0000000104a8c000', 2000)
  assert.doesNotMatch(crash, /Sturz/)
  assert.match(crash, /X\.kt:12/)
  assert.match(crash, /0x0000000104a8c000/, 'Adressen im Stack bleiben lesbar')
})

test('logError speichert Name, entschärfte Meldung und gekürzten Stack, nie die rohe Meldung', async () => {
  const t = setup()
  await t.logger.configure(ON)
  const err = new SyntaxError('Unexpected token, "Patientin 82 J." is not valid JSON')
  t.logger.logError('window', err, { line: 3, col: 7 })
  const e = t.logger.entries()[0]
  assert.equal(e.cat, 'error')
  assert.equal(e.data?.errName, 'SyntaxError')
  assert.doesNotMatch(JSON.stringify(e), /Patientin/)
  assert.ok(String(e.data?.stack).split('\n').length <= 12)
})

test('Absturztexte: jede Meldungszeile wird entschärft, nicht nur die erste; Rahmen der Aufrufliste bleiben lesbar', () => {
  const raw = [
    'java.lang.RuntimeException: Unable to start activity: Patient Herr Mueller',
    '\tat app.resqdocs.MainActivity.onCreate(MainActivity.java:42)',
    '\tat android.app.Activity.performCreate(Activity.java:8000)',
    'Caused by: org.json.JSONException: Value Herr Mueller RR 120/80 of type java.lang.String cannot be converted to JSONObject',
    '\tat org.json.JSON.typeMismatch(JSON.java:112)',
    '\t... 12 more',
    'Suppressed: java.io.IOException: Datei Anamnese Sturz von Leiter',
    'thread=main',
  ].join('\n')
  const out = sanitizeCrashText(raw, 6000)
  assert.doesNotMatch(out, /Herr|Mueller|RR 120|120\/80|Anamnese|Sturz|Leiter|Patient/)
  assert.match(out, /^java\.lang\.RuntimeException: …/)
  assert.match(out, /Caused by: org\.json\.JSONException: … java\.lang\.String …/, 'Art und technische Wörter bleiben')
  assert.match(out, /Suppressed: java\.io\.IOException: …/)
  assert.match(out, /\tat app\.resqdocs\.MainActivity\.onCreate\(MainActivity\.java:42\)/)
  assert.match(out, /\t\.\.\. 12 more/)
  assert.match(out, /thread=main/)
  // Fortsetzungszeilen einer mehrzeiligen Meldung sind keine Rahmen: ebenfalls entschärft.
  const objc = sanitizeCrashText('NSInvalidArgumentException: -[__NSCFString objectForKey:]: unrecognized selector sent to instance 0x600000c04\nName Herr Mueller\n0   CoreFoundation  0x00000001804b0c3c __exceptionPreprocess + 164', 2000)
  assert.match(objc, /^NSInvalidArgumentException: -\[__NSCFString objectForKey:\]: …/)
  assert.doesNotMatch(objc, /Herr|Mueller/)
  assert.match(objc, /0   CoreFoundation  0x00000001804b0c3c __exceptionPreprocess \+ 164/)
})

test('Absturztexte ohne Aufrufliste (Stufe normal): nur die Kurzbeschreibung der ersten Zeile', () => {
  const out = sanitizeCrashText('java.lang.IllegalStateException: Wert 4711 Patient\n\tat app.resqdocs.X.y(X.kt:12)', 6000, false)
  assert.equal(out, 'java.lang.IllegalStateException: …')
})

test('JS-Stacks: Zeile:Spalte bleibt stehen, auch mit langen Spaltennummern; andere lange Ziffern nicht', () => {
  const stack = 'TypeError: x is undefined\n    at render (capacitor://localhost/assets/index-abc.js:1:123456)\n    at https://localhost/assets/index.js:12:345678\n    at f@capacitor://localhost/assets/vendor.js:2:99999'
  const out = sanitizeErrorText(stack, 1500)
  assert.match(out, /index-abc\.js:1:123456\)/)
  assert.match(out, /index\.js:12:345678/)
  assert.match(out, /vendor\.js:2:99999$/)
  assert.equal(sanitizeErrorText('PZN 01234567 Telefon 0301234567'), 'PZN # Telefon #')
})

test('System-Spuren: MAC-Adressen werden maskiert', () => {
  const out = sanitizeTrace('BluetoothGatt: connect() - device: AA:BB:CC:11:22:33, auto: false; wlan 0a-1b-2c-3d-4e-5f', 1000)
  assert.doesNotMatch(out, /AA:BB:CC|0a-1b-2c/)
  assert.equal((out.match(/XX:XX:XX:XX:XX:XX/g) ?? []).length, 2)
})

// Review 2026-12-12: Einträge, die während des Einlesens der Datei ankommen (Fehler beim Start, erste Bridge-Ereignisse),
// gingen verloren: configure() überschrieb entries mit Datei + Frühem und rewrite() leerte pending.
test('Start mit Aufzeichnung: was während des Einlesens der Datei ankommt, bleibt in Speicher und Datei', async () => {
  const t = setup('{"t":1799999990000,"lvl":"info","cat":"app","msg":"background"}\n') // innerhalb der Aufbewahrung
  t.logger.log('app', 'start') // vor den Einstellungen: nur im Arbeitsspeicher (early)
  const p = t.logger.configure(ON) // settings stehen sofort, die Datei wird asynchron gelesen
  t.logger.logError('window', new Error('beim Start kaputt')) // kommt währenddessen
  t.logger.log('bridge', 'reachable', { ok: false })
  await p
  const msgs = t.logger.entries().map((e) => e.msg)
  assert.deepEqual(msgs, ['background', 'start', 'uncaught', 'reachable'], 'Datei, Frühes, dann das Zwischenzeitliche')
  await t.logger.flush()
  assert.deepEqual(parseLines(t.file()).map((e) => e.msg), ['background', 'start', 'uncaught', 'reachable'], 'auch in der Datei, ohne Doppelung')
})

test('Ende der letzten Sitzung: nur Lebenszyklus-Ereignisse zählen, nicht network oder reportSent', () => {
  const e = (msg: string, cat: LogEntry['cat'] = 'app', t = 1): LogEntry => ({ t, lvl: 'info', cat, msg })
  assert.equal(lastSessionEnd([]), null)
  assert.equal(lastSessionEnd([e('request', 'bridge')]), null)
  assert.deepEqual(lastSessionEnd([e('start'), e('foreground', 'app', 2)]), { lastEv: 'foreground', t: 2, unexpected: true })
  assert.equal(lastSessionEnd([e('start'), e('background')])?.unexpected, false)
  assert.equal(lastSessionEnd([e('start'), e('pagehide')])?.unexpected, false)
  assert.equal(lastSessionEnd([e('recordOn')])?.unexpected, false)
  // Nach „background“ kam noch network (erweitert) und reportSent: kein Absturz.
  const r = lastSessionEnd([e('start'), e('background', 'app', 5), e('network', 'app', 6), e('reportSent', 'app', 7)])
  assert.deepEqual(r, { lastEv: 'background', t: 5, unexpected: false })
  assert.equal(lastSessionEnd([e('background'), e('foreground', 'app', 3), e('network', 'app', 4)])?.unexpected, true)
})

test('tailText: das Ende bleibt, höchstens max Zeichen, Schnitt an einem Zeilenanfang mit „…“', () => {
  assert.equal(tailText('kurz', 10), 'kurz')
  assert.equal(tailText(undefined, 10), '')
  const lines = Array.from({ length: 50 }, (_, i) => `Zeile ${String(i).padStart(2, '0')} xxxxxxxx`).join('\n')
  const out = tailText(lines, 100)
  assert.ok(out.length <= 100)
  assert.ok(out.startsWith('…\nZeile '), out.slice(0, 12))
  assert.ok(out.endsWith('Zeile 49 xxxxxxxx'))
  assert.equal(tailText('abcdefghij', 4), '…hij')
})
