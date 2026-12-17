// Fehlerberichte: Form-Prüfung des Umschlags, Ablage als Datei, Grenzen, Aufbewahrung und der Endpunkt
// POST /v1/report Ende zu Ende (mit der echten Verschlüsselung der App).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from './store.ts'
import { createTransferServer } from './server.ts'
import { createRateLimiter, type RateLimiter } from './rateLimiter.ts'
import {
  createReportStore,
  parseEnvelope,
  base64Length,
  ReportQuotaError,
  ReportStoreFullError,
  MAX_REPORT_CT_BYTES,
  DEFAULT_MAX_REPORT_BYTES,
  DEFAULT_REPORTS_MIN_FREE_BYTES,
  statfsFreeBytes,
  type ReportEnvelope,
  type ReportStore,
} from './reports.ts'
import { encryptReport, decryptReport, bytesToBase64 } from '../../../packages/shared/bugReportCrypto.ts'

const b64 = (n: number, fill = 7): string => Buffer.alloc(n, fill).toString('base64')
const epk = (): string => Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 9)]).toString('base64')
const ENV: ReportEnvelope = { v: 1, alg: 'ECDH-P256/HKDF-SHA256/AES-256-GCM', epk: epk(), salt: b64(16), iv: b64(12), ct: b64(100) }

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'rqd-reports-'))
}

async function keys() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  return {
    publicB64: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }
}

test('base64Length: nur striktes base64 mit Auffüllung', () => {
  assert.equal(base64Length(b64(16)), 16)
  assert.equal(base64Length(b64(65)), 65)
  assert.equal(base64Length(b64(12)), 12)
  assert.equal(base64Length('abc'), -1)
  assert.equal(base64Length('ab-_'), -1)
  assert.equal(base64Length(''), -1)
  assert.equal(base64Length(42), -1)
})

test('parseEnvelope: gültiger Umschlag, fremde Felder fallen weg', () => {
  const parsed = parseEnvelope({ ...ENV, extra: 'x', ip: '1.2.3.4' })
  assert.deepEqual(parsed, ENV)
})

test('parseEnvelope: falsche Version, Verfahren und Längen werden abgelehnt', () => {
  assert.equal(parseEnvelope(null), null)
  assert.equal(parseEnvelope([]), null)
  assert.equal(parseEnvelope({ ...ENV, v: 2 }), null)
  assert.equal(parseEnvelope({ ...ENV, alg: 'AES' }), null)
  assert.equal(parseEnvelope({ ...ENV, epk: b64(64) }), null)
  assert.equal(parseEnvelope({ ...ENV, epk: b64(65, 3) }), null) // kein unkomprimierter Punkt (0x04)
  assert.equal(parseEnvelope({ ...ENV, salt: b64(15) }), null)
  assert.equal(parseEnvelope({ ...ENV, iv: b64(16) }), null)
  assert.equal(parseEnvelope({ ...ENV, ct: b64(16) }), null)
  assert.equal(parseEnvelope({ ...ENV, ct: b64(MAX_REPORT_CT_BYTES + 1) }), null)
  assert.ok(parseEnvelope({ ...ENV, ct: b64(MAX_REPORT_CT_BYTES) }))
  const { ct: _ct, ...noCt } = ENV
  assert.equal(parseEnvelope(noCt), null)
})

test('Store: legt {received, envelope} als <id>.json ab, nichts sonst', () => {
  const dir = tempDir()
  try {
    const t = Date.UTC(2026, 11, 11, 10, 0, 0)
    const reports = createReportStore(dir, { now: () => t })
    const id = reports.put(ENV)
    assert.match(id, /^[A-Za-z0-9]{12}$/)
    assert.deepEqual(readdirSync(dir), [`${id}.json`])
    const saved = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
    assert.deepEqual(saved, { received: '2026-12-11T10:00:00.000Z', envelope: ENV })
    assert.equal(statSync(join(dir, `${id}.json`)).mode & 0o777, 0o600)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: Tageslimit rollierend über 24 h', () => {
  const dir = tempDir()
  try {
    let t = Date.now()
    const reports = createReportStore(dir, { now: () => t, perDay: 3 })
    reports.put(ENV)
    reports.put(ENV)
    reports.put(ENV)
    assert.throws(() => reports.put(ENV), ReportQuotaError)
    t += 86_400_001
    assert.ok(reports.put(ENV))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: Datei- und Speichergrenze', () => {
  const dir = tempDir()
  try {
    const few = createReportStore(dir, { maxFiles: 2 })
    few.put(ENV)
    few.put(ENV)
    assert.throws(() => few.put(ENV), ReportStoreFullError)
    const dir2 = tempDir()
    try {
      const small = createReportStore(dir2, { maxTotalBytes: 600 })
      small.put(ENV)
      assert.throws(() => small.put(ENV), ReportStoreFullError)
    } finally {
      rmSync(dir2, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: Standardgrenzen 100 MB gesamt und 1 GB frei auf dem Datenträger', () => {
  assert.equal(DEFAULT_MAX_REPORT_BYTES, 100 * 1024 * 1024)
  assert.equal(DEFAULT_REPORTS_MIN_FREE_BYTES, 1024 * 1024 * 1024)
  const dir = tempDir()
  try {
    const free = statfsFreeBytes(dir)
    assert.ok(free === null || (Number.isFinite(free) && free >= 0), 'statfs liefert eine Zahl')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: unter 1 GB freiem Platz wird nichts geschrieben (507), unbekannt blockiert nicht', () => {
  const dir = tempDir()
  try {
    let free: number | null = 1024 * 1024 * 1024 + 10_000
    const reports = createReportStore(dir, { freeBytes: () => free })
    assert.ok(reports.put(ENV))
    free = 1024 * 1024 * 1024 - 1
    assert.throws(() => reports.put(ENV), ReportStoreFullError)
    assert.equal(readdirSync(dir).length, 1, 'nichts geschrieben, auch keine Hilfsdatei')
    free = null
    assert.ok(reports.put(ENV))
    const strict = createReportStore(dir, { minFreeBytes: 5_000, freeBytes: () => 4_000 })
    assert.throws(() => strict.put(ENV), ReportStoreFullError)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('POST /v1/report: zu wenig Platz auf dem Datenträger -> 507', async () => {
  const dir = tempDir()
  const reports = createReportStore(dir, { freeBytes: () => 100 * 1024 * 1024 })
  const server = createTransferServer({ store: createStore(new DatabaseSync(':memory:')), reports })
  await new Promise<void>((r) => server.listen(0, r))
  const { port } = server.address() as AddressInfo
  try {
    assert.equal((await post(`http://127.0.0.1:${port}`, JSON.stringify(ENV))).status, 507)
    assert.equal(readdirSync(dir).length, 0)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: zählt beim Start vorhandene Berichte, sweep sieht von außen gelöschte', () => {
  const dir = tempDir()
  try {
    const a = createReportStore(dir, { maxFiles: 2 })
    const id = a.put(ENV)
    a.put(ENV)
    const b = createReportStore(dir, { maxFiles: 2 })
    assert.equal(b.count(), 2)
    assert.throws(() => b.put(ENV), ReportStoreFullError)
    rmSync(join(dir, `${id}.json`)) // abgeholt und gelöscht
    b.sweep()
    assert.ok(b.put(ENV))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Store: sweep löscht Berichte nach der Aufbewahrungsfrist und Hilfsdateien', () => {
  const dir = tempDir()
  try {
    const reports = createReportStore(dir, { retentionDays: 90 })
    const old = reports.put(ENV)
    const fresh = reports.put(ENV)
    const past = (Date.now() - 91 * 86_400_000) / 1000
    utimesSync(join(dir, `${old}.json`), past, past)
    writeFileSync(join(dir, '.abcdefghijkm.tmp'), 'halb')
    writeFileSync(join(dir, 'fremd.txt'), 'bleibt')
    assert.equal(reports.sweep(), 1)
    assert.deepEqual(readdirSync(dir).sort(), [`${fresh}.json`, 'fremd.txt'].sort())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

async function withReportServer(fn: (base: string, dir: string, reports: ReportStore) => Promise<void>, reportLimiter: RateLimiter | null = null) {
  const dir = tempDir()
  const reports = createReportStore(dir)
  const server = createTransferServer({ store: createStore(new DatabaseSync(':memory:')), reports, reportLimiter })
  await new Promise<void>((r) => server.listen(0, r))
  const { port } = server.address() as AddressInfo
  try {
    await fn(`http://127.0.0.1:${port}`, dir, reports)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(dir, { recursive: true, force: true })
  }
}

const post = (base: string, body: string, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  fetch(`${base}/v1/report`, { method: 'POST', headers, body })

test('E2E: App verschlüsselt -> POST /v1/report -> Datei -> mit privatem Schlüssel lesbar', async () => {
  const { publicB64, privateJwk } = await keys()
  const report = { description: 'Absturz beim Öffnen', app: { version: '3.0.0' }, platform: 'android' }
  await withReportServer(async (base, dir) => {
    const env = await encryptReport(report, publicB64)
    const res = await post(base, JSON.stringify(env), { 'Content-Type': 'application/json', Origin: 'capacitor://localhost' })
    assert.equal(res.status, 201)
    assert.equal(res.headers.get('access-control-allow-origin'), 'capacitor://localhost')
    const { id } = (await res.json()) as { id: string }
    const saved = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
    assert.deepEqual(Object.keys(saved).sort(), ['envelope', 'received'])
    assert.deepEqual(await decryptReport(saved.envelope, privateJwk), report)
  })
})

test('POST /v1/report: Content-Type, JSON, Umschlag, Größe', async () => {
  await withReportServer(async (base, dir) => {
    assert.equal((await post(base, JSON.stringify(ENV), { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await post(base, JSON.stringify(ENV), { 'Content-Type': 'application/json; charset=utf-8' })).status, 201)
    assert.equal((await post(base, '{kaputt')).status, 400)
    assert.equal((await post(base, JSON.stringify({ ...ENV, iv: b64(16) }))).status, 400)
    const huge = await post(base, JSON.stringify({ ...ENV, ct: b64(600 * 1024) }), { 'Content-Type': 'application/json', Origin: 'capacitor://localhost' })
    assert.equal(huge.status, 413)
    assert.equal(huge.headers.get('access-control-allow-origin'), 'capacitor://localhost', 'auch 413 mit CORS, sonst sieht die App nur „offline“')
    assert.equal(readdirSync(dir).length, 1)
  })
})

test('POST /v1/report: zu großer Body bekommt sicher 413 (kein Verbindungsabbruch vor der Antwort)', async () => {
  await withReportServer(async (base, dir) => {
    // Mehrere MB, damit der Body noch fließt, wenn die Grenze erreicht ist; mehrfach, weil ein Abbruch vom Zeitpunkt abhängt.
    const body = JSON.stringify({ ...ENV, ct: b64(4 * 1024 * 1024) })
    for (let i = 0; i < 5; i++) {
      const res = await post(base, body).catch((e: unknown) => e as Error)
      assert.ok(!(res instanceof Error), `Durchlauf ${i}: ${res instanceof Error ? String(res.cause ?? res) : ''}`)
      assert.equal((res as Response).status, 413)
      await (res as Response).text()
    }
    assert.equal(readdirSync(dir).length, 0)
    // Der Dienst bleibt danach normal erreichbar.
    assert.equal((await post(base, JSON.stringify(ENV))).status, 201)
  })
})

test('POST /v1/report: fremde Herkunft 403, App-Herkünfte und ohne Origin erlaubt, Preflight', async () => {
  await withReportServer(async (base) => {
    const evil = await post(base, JSON.stringify(ENV), { 'Content-Type': 'application/json', Origin: 'https://example.com' })
    assert.equal(evil.status, 403)
    assert.notEqual(evil.headers.get('access-control-allow-origin'), 'https://example.com')
    for (const origin of ['capacitor://localhost', 'https://localhost', 'http://localhost']) {
      const r = await post(base, JSON.stringify(ENV), { 'Content-Type': 'application/json', Origin: origin })
      assert.equal(r.status, 201, origin)
      assert.equal(r.headers.get('access-control-allow-origin'), origin)
    }
    const pre = await fetch(`${base}/v1/report`, { method: 'OPTIONS', headers: { Origin: 'https://localhost' } })
    assert.equal(pre.status, 204)
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://localhost')
    assert.ok(pre.headers.get('access-control-allow-headers')?.includes('Content-Type'))
    const preEvil = await fetch(`${base}/v1/report`, { method: 'OPTIONS', headers: { Origin: 'https://example.com' } })
    assert.notEqual(preEvil.headers.get('access-control-allow-origin'), 'https://example.com')
    assert.notEqual(preEvil.headers.get('access-control-allow-origin'), '*')
  })
})

test('POST /v1/report: Grenze je Anschluss und Tageslimit', async () => {
  await withReportServer(async (base) => {
    assert.equal((await post(base, JSON.stringify(ENV))).status, 201)
    assert.equal((await post(base, JSON.stringify(ENV))).status, 201)
    assert.equal((await post(base, JSON.stringify(ENV))).status, 429)
  }, createRateLimiter(2, 60_000))
  const dir = tempDir()
  const server = createTransferServer({ store: createStore(new DatabaseSync(':memory:')), reports: createReportStore(dir, { perDay: 1 }) })
  await new Promise<void>((r) => server.listen(0, r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    assert.equal((await post(base, JSON.stringify(ENV))).status, 201)
    const r = await post(base, JSON.stringify(ENV))
    assert.equal(r.status, 429)
    assert.equal(r.headers.get('retry-after'), '3600')
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Kein Lese-Endpunkt: GET /v1/report und /v1/report/<id> sind unbekannt', async () => {
  await withReportServer(async (base) => {
    const { id } = (await (await post(base, JSON.stringify(ENV))).json()) as { id: string }
    assert.equal((await fetch(`${base}/v1/report`)).status, 404)
    assert.equal((await fetch(`${base}/v1/report/${id}`)).status, 404)
  })
})

test('Ohne Berichtsablage antwortet POST /v1/report mit 404', async () => {
  const server = createTransferServer({ store: createStore(new DatabaseSync(':memory:')) })
  await new Promise<void>((r) => server.listen(0, r))
  try {
    const res = await post(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, JSON.stringify(ENV))
    assert.equal(res.status, 404)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
  }
})
