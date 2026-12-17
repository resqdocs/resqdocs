// node --test --experimental-strip-types
// Fehlerbericht: keine Inhalte aus Einsatz, Vorlagen oder Einstellungen mit Inhalt; Feldnamen wie vereinbart; Größe;
// Senden nur verschlüsselt an /v1/report, Umschlag ohne weitere Felder, Auswahl und Kommentar nur im Chiffrat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { buildReport, REPORT_MAX_BYTES, REPORT_PUBLIC_KEY, REPORT_SETTINGS_KEYS, ReportSendError, SEND_TIMEOUT_MS, sendReport, summarizeMetricKit, type ReportInput } from './report.ts'
import { decryptReport, bytesToBase64, encryptReport } from '@resqdocs/protocol-core/bugReportCrypto'
import { DEFAULT_SETTINGS } from '../storage/types.ts'
import type { LogEntry } from './logCore.ts'

const FIXTURES = new URL('../../../../packages/shared/__fixtures__/case-drafts/', import.meta.url)

/** Alle Zeichenketten eines Einsatzentwurfs (Werte, Titel, Kennungen) ab 4 Zeichen. */
function stringsOf(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof v === 'string' && v.trim().length >= 4) out.add(v)
  else if (Array.isArray(v)) v.forEach((x) => stringsOf(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => stringsOf(x, out))
  return out
}

function input(over: Partial<ReportInput> = {}): ReportInput {
  return {
    app: { version: '3.0.0', build: '44', platform: 'ios' },
    native: { device: { model: 'iPhone15,2', manufacturer: 'Apple', os: 'ios', osVersion: '18.2.0' } },
    userAgent: 'Mozilla/5.0',
    settings: {
      ...DEFAULT_SETTINGS,
      headingPattern: '## {titel} GEHEIM-MUSTER',
      bleDeviceName: 'RTW-Wache-Nord',
      bleDeviceId: 'F1A2-UUID-GEHEIM',
      picoBaseUrl: 'http://10.0.0.5',
      lastSelectedProtocolId: 'vorlage-geheim-1',
      defaultProtocolId: 'vorlage-geheim-2',
      dismissedHints: ['tour'],
      diagLog: true,
    },
    kind: 'closed',
    description: 'Beim Scannen geschlossen',
    log: [{ t: 1, lvl: 'info', cat: 'app', msg: 'start' }],
    recording: 'normal',
    retentionDays: 7,
    now: Date.UTC(2026, 11, 11),
    ...over,
  }
}

test('Feldnamen wie vereinbart (Abholskript): app, device, kind, description, log, native, extended, createdAt', () => {
  const r = buildReport(input())
  for (const k of ['app', 'device', 'kind', 'description', 'log', 'native', 'extended', 'createdAt']) assert.ok(k in r, k)
  assert.deepEqual(Object.keys(r.app).sort(), ['build', 'platform', 'version'])
  for (const k of ['model', 'manufacturer', 'os', 'osVersion', 'webview']) assert.ok(k in r.device, k)
  assert.equal(r.kind, 'closed')
  assert.equal(r.createdAt, '2026-12-11T00:00:00.000Z')
})

test('nur technische Schalter aus den Einstellungen; keine Kennungen, Namen, Muster oder Adressen', () => {
  const r = buildReport(input())
  assert.deepEqual(Object.keys(r.settings).sort(), [...REPORT_SETTINGS_KEYS].sort())
  const json = JSON.stringify(r)
  for (const s of ['GEHEIM', 'RTW-Wache-Nord', 'F1A2', '10.0.0.5', 'vorlage-geheim', 'tour']) assert.ok(!json.includes(s), s)
})

test('kein Inhalt eines Einsatzentwurfs im Bericht (alle Fixtures)', () => {
  const r = buildReport(input())
  const json = JSON.stringify(r)
  const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.json'))
  assert.ok(files.length >= 3)
  for (const f of files) {
    for (const s of stringsOf(JSON.parse(readFileSync(new URL(f, FIXTURES), 'utf8')))) {
      // Allgemeine Wörter wie „true“ oder Versionsnummern kommen auch technisch vor; geprüft wird, was nach Inhalt aussieht.
      if (/^(true|false|null|3\.0\.0|ios|android|normal|start|info)$/.test(s)) continue
      assert.ok(!json.includes(s), `${f}: ${s}`)
    }
  }
})

test('ohne Aufzeichnung kein Protokoll, aber Gerät, Angaben und System-Angaben', () => {
  const r = buildReport(input({ recording: 'aus', native: { device: { model: 'Pixel 8' }, exitReasons: [{ reason: 'anr', time: 5, description: 'Input dispatching timed out', trace: 'main thread …' }] } }))
  assert.deepEqual(r.log, [])
  assert.equal(r.extended, false)
  assert.equal(r.device.model, 'Pixel 8')
  assert.equal(r.native.exitReasons?.[0].reason, 'anr')
  assert.equal(r.native.exitReasons?.[0].trace, undefined, 'Spur nur im erweiterten Fehlerprotokoll')
  assert.equal(r.description, 'Beim Scannen geschlossen')
})

test('alte eigene Absturz-Notizen (älter als die Aufbewahrung) gehen nicht mit', () => {
  const now = Date.UTC(2026, 11, 11)
  const r = buildReport(input({ now, native: { lastCrash: { time: now - 8 * 86_400_000, kind: 'java', text: 'x' }, renderGone: [{ time: now - 1000, didCrash: true }] } }))
  assert.equal(r.native.lastCrash, undefined)
  assert.equal(r.native.renderGone?.length, 1)
})

test('Kommentar höchstens 2000 Zeichen, Auswahl nur aus der Liste', () => {
  const r = buildReport(input({ description: 'x'.repeat(5000), kind: 'wunsch' as 'other' }))
  assert.equal(r.description.length, 2000)
  assert.equal(r.kind, null)
})

test('Größe: das Protokoll wird auf die neuesten Einträge gekürzt, der Bericht bleibt unter dem Ziel', () => {
  // Zeiten innerhalb der Aufbewahrung (der Bericht räumt vorher auf); 3000 bleiben nach der Obergrenze, mehr als passt.
  const now = Date.UTC(2026, 11, 11)
  const log: LogEntry[] = Array.from({ length: 6000 }, (_, i) => ({ t: now - 6000 + i, lvl: 'info', cat: 'bridge', msg: 'request', data: { method: 'POST', path: '/type', status: 200, ms: 120, bytes: 4000, count: i }, x: 1 }))
  const r = buildReport(input({ log, recording: 'erweitert', native: { logcat: 'L'.repeat(40000), metricKit: ['M'.repeat(20000)] } }))
  assert.ok(new TextEncoder().encode(JSON.stringify(r)).length < REPORT_MAX_BYTES)
  assert.ok(r.logOmitted > 0)
  assert.equal(r.log.at(-1)?.data?.count, 5999, 'die neuesten bleiben')
})

test('Senden: POST an /v1/report, nur der Umschlag, Auswahl und Kommentar nur im Chiffrat', async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const pub = bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const report = buildReport(input({ description: 'KOMMENTAR-XYZ', kind: 'broken' }))
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify({ id: 'R-4F7K' }), { status: 201 })
  }) as unknown as typeof fetch
  const id = await sendReport(report, { baseUrl: 'https://transfer.example/', fetchImpl, publicKey: pub })
  assert.equal(id, 'R-4F7K')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://transfer.example/v1/report')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(calls[0].init.headers, { 'Content-Type': 'application/json' })
  const body = String(calls[0].init.body)
  const env = JSON.parse(body)
  assert.deepEqual(Object.keys(env).sort(), ['alg', 'ct', 'epk', 'iv', 'salt', 'v'], 'Umschlag ohne weitere Felder')
  assert.doesNotMatch(body, /KOMMENTAR|broken|iPhone|3\.0\.0/)
  const back = (await decryptReport(env, priv)) as { description: string; kind: string }
  assert.equal(back.description, 'KOMMENTAR-XYZ')
  assert.equal(back.kind, 'broken')
})

test('Fehler beim Senden: klare Codes, Bericht bleibt beim Aufrufer', async () => {
  const report = buildReport(input())
  const answer = (status: number, body = '{}') => (async () => new Response(body, { status })) as unknown as typeof fetch
  const enc = async () => ({ v: 1 as const, alg: 'ECDH-P256/HKDF-SHA256/AES-256-GCM' as const, epk: '', salt: '', iv: '', ct: '' })
  const cases: [typeof fetch, string][] = [
    [answer(429), 'busy'],
    [answer(413), 'http413'],
    [answer(415), 'http415'],
    [answer(400), 'http400'],
    [answer(403), 'http403'],
    [answer(507), 'http507'],
    [answer(201, '{"id":"<script>"}'), 'answer'],
    [(async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch, 'offline'],
  ]
  for (const [fetchImpl, code] of cases) {
    await assert.rejects(sendReport(report, { fetchImpl, encrypt: enc }), (e: unknown) => e instanceof ReportSendError && e.message === code, code)
  }
})

test('der öffentliche Schlüssel der App ist ein gültiger P-256-Punkt', async () => {
  const env = await encryptReport({ a: 1 }, REPORT_PUBLIC_KEY)
  assert.equal(env.v, 1)
})

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 11)
const JAVA_CRASH = 'java.lang.IllegalStateException: Wert Herr Mueller\n\tat app.resqdocs.X.y(X.kt:12)\nthread=main'
const METRICKIT = JSON.stringify({
  timeStampBegin: '2026-12-10 08:00:00',
  timeStampEnd: '2026-12-11 08:00:00',
  crashDiagnostics: [{
    callStackTree: { callStacks: [{ threadAttributed: true, callStackRootFrames: [{ binaryName: 'App', address: 4300000000 }] }] },
    diagnosticMetaData: { appVersion: '3.0.0', appBuildVersion: '44', exceptionType: 1, exceptionCode: 0, signal: 11, terminationReason: 'Namespace SIGNAL, Code 0xb', regionFormat: 'DE', deviceType: 'iPhone15,2', objectiveCexceptionReason: { exceptionName: 'NSRangeException', composedMessage: 'Patient Herr Mueller' } },
  }],
  hangDiagnostics: [{ diagnosticMetaData: { hangDuration: '3 sec' } }],
})

test('Ausführlich nur bei Erweitert: normal nur Art, Grund, Zeit und Kurzbeschreibung, auf beiden Plattformen', () => {
  const native = {
    lastCrash: { time: NOW - 1000, kind: 'java', text: JAVA_CRASH },
    exitReasons: [{ reason: 'anr', time: NOW - 2000, description: 'Input dispatching timed out', trace: 'main tid=1 …' }],
    metricKit: [METRICKIT],
    logcat: 'E AndroidRuntime: FATAL EXCEPTION',
  }
  const normal = buildReport(input({ now: NOW, recording: 'normal', native }))
  assert.equal(normal.native.lastCrash?.text, 'java.lang.IllegalStateException: …', 'ohne Aufrufliste')
  assert.equal(normal.native.exitReasons?.[0].trace, undefined)
  assert.equal(normal.native.metricKit, undefined, 'keine vollständigen MetricKit-Berichte')
  assert.equal(normal.native.logcat, undefined)
  assert.deepEqual(normal.native.metricKitSummary?.[0], {
    type: 'crash', begin: '2026-12-10 08:00:00', end: '2026-12-11 08:00:00', appVersion: '3.0.0', appBuild: '44',
    exceptionType: 1, exceptionCode: 0, signal: 11, terminationReason: 'Namespace SIGNAL, Code 0xb', objcException: 'NSRangeException',
  })
  assert.equal(normal.native.metricKitSummary?.[1].type, 'hang')
  assert.doesNotMatch(JSON.stringify(normal), /Herr|Mueller|callStack|regionFormat|X\.kt/)

  const ext = buildReport(input({ now: NOW, recording: 'erweitert', native }))
  assert.match(ext.native.lastCrash?.text ?? '', /\tat app\.resqdocs\.X\.y\(X\.kt:12\)/)
  assert.doesNotMatch(ext.native.lastCrash?.text ?? '', /Herr|Mueller/)
  assert.equal(ext.native.exitReasons?.[0].trace, 'main tid=1 …')
  assert.equal(ext.native.metricKit?.length, 1)
  assert.ok(ext.native.metricKitSummary?.length)
  assert.equal(ext.native.logcat, 'E AndroidRuntime: FATAL EXCEPTION')
})

test('aus: eigene Notizen (Absturz, WebView-Ende) gehen nicht mit, Systemangaben als Kurzfassung schon', () => {
  const r = buildReport(input({ now: NOW, recording: 'aus', native: { lastCrash: { time: NOW - 1000, kind: 'java', text: JAVA_CRASH }, renderGone: [{ time: NOW - 1000, didCrash: true }], metricKit: [METRICKIT] } }))
  assert.equal(r.native.lastCrash, undefined)
  assert.equal(r.native.renderGone, undefined)
  assert.equal(r.native.metricKitSummary?.[0].signal, 11)
  assert.equal(r.native.metricKit, undefined)
})

test('MetricKit-Kurzfassung: unlesbares JSON fällt weg, keine Meldungstexte', () => {
  assert.deepEqual(summarizeMetricKit('kein json'), [])
  assert.deepEqual(summarizeMetricKit('null'), [])
  const s = summarizeMetricKit(JSON.stringify({ crashDiagnostics: [{ diagnosticMetaData: { signal: 6, objectiveCexceptionReason: { className: 'NSException', composedMessage: 'geheim' } } }] }))
  assert.deepEqual(s, [{ type: 'crash', signal: 6, objcException: 'NSException' }])
})

test('vor dem Bericht aufgeräumt: Abgelaufenes und bei normal die erweiterten Einträge gehen nicht mit', () => {
  const log: LogEntry[] = [
    { t: NOW - 8 * DAY, lvl: 'info', cat: 'app', msg: 'start' },
    { t: NOW - 1000, lvl: 'info', cat: 'bridge', msg: 'request', x: 1 },
    { t: NOW - 500, lvl: 'info', cat: 'app', msg: 'tab' },
  ]
  const normal = buildReport(input({ now: NOW, log, recording: 'normal', retentionDays: 7 }))
  assert.deepEqual(normal.log.map((e) => e.msg), ['tab'])
  const ext = buildReport(input({ now: NOW, log, recording: 'erweitert', retentionDays: 7 }))
  assert.deepEqual(ext.log.map((e) => e.msg), ['request', 'tab'])
})

test('Senden lässt sich abbrechen und gibt nach der Höchstdauer auf', async () => {
  const report = buildReport(input())
  const enc = async () => ({ v: 1 as const, alg: 'ECDH-P256/HKDF-SHA256/AES-256-GCM' as const, epk: '', salt: '', iv: '', ct: '' })
  assert.equal(SEND_TIMEOUT_MS, 20_000)
  // Hängt, bis das Signal abbricht (wie fetch).
  const hanging = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })) as unknown as typeof fetch
  const ctrl = new AbortController()
  const p = sendReport(report, { fetchImpl: hanging, encrypt: enc, signal: ctrl.signal })
  setTimeout(() => ctrl.abort(), 10)
  await assert.rejects(p, (e: unknown) => e instanceof ReportSendError && e.message === 'aborted')
  await assert.rejects(sendReport(report, { fetchImpl: hanging, encrypt: enc, timeoutMs: 20 }), (e: unknown) => e instanceof ReportSendError && e.message === 'timeout')
  // Schon abgebrochen: gar nicht erst senden.
  let called = 0
  const counting = (async () => {
    called++
    return new Response('{}')
  }) as unknown as typeof fetch
  const done = new AbortController()
  done.abort()
  await assert.rejects(sendReport(report, { fetchImpl: counting, encrypt: enc, signal: done.signal }), (e: unknown) => e instanceof ReportSendError && e.message === 'aborted')
  assert.equal(called, 0)
})

// Review 2026-12-12: Bei zu langem Systemprotokoll fielen die neuesten Zeilen weg; jetzt bleiben die letzten.
test('logcat im Bericht: zu lang -> die neuesten Zeilen bleiben, die ältesten fallen weg', () => {
  const lines = Array.from({ length: 2000 }, (_, i) => `12-11 10:00:00.${String(i).padStart(3, '0')}  1  1 I ResQ: Ereignis ${i} ${'x'.repeat(30)}`)
  const r = buildReport(input({ recording: 'erweitert', native: { logcat: lines.join('\n') } }))
  const l = r.native.logcat ?? ''
  assert.ok(l.length <= 40000)
  assert.ok(l.startsWith('…'), 'Kürzung am Anfang')
  assert.ok(l.endsWith(lines[lines.length - 1]), 'die letzte Zeile bleibt')
  assert.ok(!l.includes('Ereignis 0 '), 'die erste fällt weg')
})
