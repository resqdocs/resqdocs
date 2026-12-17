// Läuft mit:  node --test --experimental-strip-types
//
// Anmeldung der Aufträge (authedAdapter.ts) gegen eine nachgebaute Bridge, die wie die Firmware prüft
// (PairingStore.h check(): Nonce, Zähler mit Fenster, MAC über Methode, Pfad und Body).
// Außerdem die Kopplungsliste des Handys (bridgePairings.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authCanonical, authMac, b64decode, b64encode, sha256Hex, utf8 } from './bridgeAuth.ts'
import { createAuthedAdapter, splitUrl } from './authedAdapter.ts'
import { createPairingStore, pairingHealth, PAIRINGS_KEY, GUEST_PAIRING_MS } from './bridgePairings.ts'
import type { HttpAdapter, HttpRequestOptions } from './picoTypes'

const KEY = new Uint8Array(32).fill(3)

function memoryKv(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return {
    async get(k: string) { return m.get(k) ?? null },
    async set(k: string, v: string) { m.set(k, v) },
    async remove(k: string) { m.delete(k) },
    raw: m,
  }
}

/** Nachgebaute Bridge: offen bis zur ersten Kopplung (WLAN) bzw. immer angemeldet (ble). */
function fakeBridge(opts: { bridgeId?: string | null; required: boolean; phoneId?: string; key?: Uint8Array }) {
  let nonce = 'Tm9uY2UtMQ=='
  const seen = new Set<number>()
  let top = 0 // wie ReplayWindow (Pairing.h): Fenster 32, hoechster angenommener Zaehler
  const log: { method: string; path: string; auth?: string; body?: unknown; contentType?: string }[] = []
  const adapter: HttpAdapter = {
    async get(url, o?: HttpRequestOptions) { return handle('GET', url, undefined, o) },
    async post(url, body, o?: HttpRequestOptions) { return handle('POST', url, body, o) },
  }
  async function handle(method: string, url: string, body: unknown, o?: HttpRequestOptions) {
    const { path } = splitUrl(url)
    const auth = o?.headers?.['X-RQ-Auth']
    log.push({ method, path, auth, body, contentType: o?.headers?.['Content-Type'] })
    if (method === 'GET' && path === '/status') {
      return { status: 200, data: { name: 'ResQDocs-RTW1', apiVersion: '0.4.0', ...(opts.bridgeId === null ? {} : { bridgeId: opts.bridgeId ?? 'E6614103E7', bssid: '28:cd:c1:0a:0b:0c' }) } }
    }
    if (method === 'GET' && path === '/auth/nonce') return { status: 200, data: { nonce } }
    if (method === 'GET' && path === '/health') return { status: 200, data: 'ok' }
    if (!opts.required) return { status: 200, data: { ok: true } }
    if (!auth) return { status: 401, data: { error: 'auth_required', nonce } }
    const [v, id, ctrS, tsS, macB64] = auth.split(' ')
    const text = typeof body === 'string' ? body : ''
    const expect = await authMac(opts.key ?? KEY, authCanonical(nonce, Number(ctrS), Number(tsS), method, path, await sha256Hex(utf8(text))))
    const ctr = Number(ctrS)
    const macOk = v === 'v2' && id === (opts.phoneId ?? '0000beef') && b64encode(expect, true) === macB64
    if (!macOk) return { status: 401, data: { error: 'auth_failed', nonce } }
    if (ctr === 0 || seen.has(ctr) || ctr + 32 <= top) return { status: 401, data: { error: 'auth_failed', nonce, reason: 'replay', ctr: top } }
    seen.add(ctr)
    top = Math.max(top, ctr)
    return { status: 200, data: { typed: JSON.parse(text || '{}').text?.length ?? 0 } }
  }
  return { adapter, log, reboot: () => { nonce = 'Tm9uY2UtMg=='; seen.clear(); top = 0 } }
}

async function pairedStore(bridgeId = 'E6614103E7') {
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId, phoneId: '0000beef', keyB64: b64encode(KEY), name: 'ResQDocs-RTW1', temp: false, pairedAt: Date.now() })
  return store
}

test('Adresse zerlegen: WLAN und Bluetooth', () => {
  assert.deepEqual(splitUrl('http://10.10.10.1/type/status'), { base: 'http://10.10.10.1', path: '/type/status' })
  assert.deepEqual(splitUrl('ble://AA-BB/stored'), { base: 'ble://AA-BB', path: '/stored' })
})

test('Gekoppelt: Auftrag wird signiert, Body geht als genau der signierte Text', async () => {
  const b = fakeBridge({ required: true })
  const a = createAuthedAdapter(b.adapter, await pairedStore())
  const res = await a.post('http://10.10.10.1/type', { text: 'Hallo', os: 'win_de' })
  assert.equal(res.status, 200)
  const sent = b.log.find((l) => l.path === '/type')!
  assert.equal(sent.body, '{"text":"Hallo","os":"win_de"}')
  assert.equal(sent.contentType, 'text/plain; charset=utf-8')
  assert.match(sent.auth!, /^v2 0000beef 1 \d{10} [A-Za-z0-9_-]{22}$/)
  // Zweiter Auftrag: Zähler steigt, Status und Nonce werden nicht erneut geholt.
  await a.get('http://10.10.10.1/type/status')
  assert.equal(b.log.filter((l) => l.path === '/status').length, 1)
  assert.equal(b.log.filter((l) => l.path === '/auth/nonce').length, 1)
  assert.match(b.log.at(-1)!.auth!, /^v2 0000beef 2 /)
})

test('Bridge neu gestartet (neue Nonce): einmal neu aufbauen und wiederholen', async () => {
  const b = fakeBridge({ required: true })
  const a = createAuthedAdapter(b.adapter, await pairedStore())
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'a' })).status, 200)
  b.reboot()
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'b' })).status, 200)
  assert.match(b.log.at(-1)!.auth!, / 1 /) // Zähler beginnt mit der neuen Nonce bei 1
})

test('Falscher Schlüssel (gleiche Nonce, kein Replay): 401 geht ohne Wiederholung durch', async () => {
  const b = fakeBridge({ required: true, key: new Uint8Array(32).fill(9) })
  const a = createAuthedAdapter(b.adapter, await pairedStore())
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'a' })).status, 401)
  assert.equal(b.log.filter((l) => l.path === '/type').length, 1)
})

test('Abgelaufener Gast: Meldung „abgelaufen“, kein Funkkontakt (statt „noch nicht gekoppelt“)', async () => {
  const b = fakeBridge({ required: true })
  let t = 1_796_688_000_000
  const store = createPairingStore(memoryKv(), () => t)
  await store.save({ bridgeId: 'E6614103E7', phoneId: '0000beef', keyB64: b64encode(KEY), name: 'ResQDocs-RTW1', temp: true, pairedAt: t })
  const a = createAuthedAdapter(b.adapter, store, () => t)
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'a' })).status, 200)
  t += GUEST_PAIRING_MS + 1
  const r = await a.post('http://10.10.10.1/type', { text: 'b' })
  assert.deepEqual([r.status, r.data], [401, { error: 'pairing_expired' }])
  assert.equal(b.log.filter((l) => l.path === '/type').length, 1, 'kein Funkkontakt mit dem Protokolltext')
  // Gemerkt bleibt nur die Kennung (für das Vorziehen beim Verbinden und das Gast-Koppeln der nächsten Schicht).
  const kept = await store.all()
  assert.equal(kept.length, 1)
  assert.equal(kept[0].keyB64, undefined)
  assert.equal(kept[0].phoneId, undefined)
  assert.equal(kept[0].name, 'ResQDocs-RTW1')
})

test('Gemerkte Gast-Bridge ohne Schlüssel, Bridge verlangt keine Anmeldung (ungekoppelt): Auftrag geht unverändert durch', async () => {
  const b = fakeBridge({ required: false })
  let t = 1_796_688_000_000
  const store = createPairingStore(memoryKv(), () => t)
  await store.save({ bridgeId: 'E6614103E7', phoneId: '0000beef', keyB64: b64encode(KEY), name: 'ResQDocs-RTW1', temp: true, pairedAt: t })
  t += GUEST_PAIRING_MS + 1
  const open: HttpAdapter = {
    async get(url, o) {
      const r = await b.adapter.get(url, o)
      return splitUrl(url).path === '/status' ? { ...r, data: { ...(r.data as object), pairing: { supported: true, required: false } } } : r
    },
    post: b.adapter.post,
  }
  const a = createAuthedAdapter(open, store, () => t)
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'a' })).status, 200)
  assert.equal(b.log.find((l) => l.path === '/type')!.auth, undefined)
})

test('Meine Bridges: mehrere verwaltete bleiben, neue eigene ersetzt keine; Reihenfolge zuletzt genutzt zuerst', async () => {
  let t = 1_796_688_000_000
  const store = createPairingStore(memoryKv(), () => t)
  const base = { phoneId: '00000001', keyB64: b64encode(KEY), temp: false }
  await store.save({ ...base, bridgeId: 'A', name: 'ResQDocs-A', pairedAt: t })
  t += 60_000
  await store.save({ ...base, bridgeId: 'B', name: 'ResQDocs-B', pairedAt: t })
  assert.deepEqual((await store.admins()).map((p) => p.bridgeId), ['B', 'A'])
  t += 120_000
  await store.touch('A') // A wieder benutzt
  assert.deepEqual((await store.all()).map((p) => p.bridgeId), ['A', 'B'])
  const before = (await store.all())[0].lastUsedAt
  t += 1000
  await store.touch('A') // gleich danach: nicht schon wieder speichern
  assert.equal((await store.all())[0].lastUsedAt, before)
})

test('Meine Bridges: Gäste behalten nach 14 h nur ihre Kennung, und nur die zwei zuletzt genutzten Gast-Bridges', async () => {
  let t = 1_796_688_000_000
  const store = createPairingStore(memoryKv(), () => t)
  await store.save({ bridgeId: 'EIGEN', phoneId: '00000001', keyB64: b64encode(KEY), name: 'ResQDocs-eigen', temp: false, pairedAt: t })
  for (const [i, id] of ['RTW1', 'RTW2', 'RTW3'].entries()) {
    t += 3600_000
    await store.save({ bridgeId: id, phoneId: `0000000${i + 2}`, keyB64: b64encode(KEY), name: `ResQDocs-${id}`, bssid: `28:cd:c1:00:00:0${i}`, temp: true, pairedAt: t })
  }
  // Innerhalb der 14 h: alle drei Gäste mit Schlüssel (mehrere Fahrzeuge in einer Schicht).
  assert.deepEqual((await store.all()).filter((p) => p.temp && p.keyB64).map((p) => p.bridgeId), ['RTW3', 'RTW2', 'RTW1'])
  t += GUEST_PAIRING_MS + 1
  const all = await store.all()
  assert.deepEqual(all.map((p) => p.bridgeId), ['RTW3', 'RTW2', 'EIGEN'], 'eigene bleibt, älteste Gast-Bridge vergessen')
  assert.equal(all.filter((p) => p.temp).every((p) => !p.keyB64 && !p.phoneId && p.bssid), true, 'nur die Kennung bleibt')
  assert.equal((await store.forBridge('RTW3'))?.key, null)
  // Neu als Gast gekoppelt: wieder mit Schlüssel, BSSID bleibt.
  await store.save({ bridgeId: 'RTW2', phoneId: '0000000a', keyB64: b64encode(KEY), name: 'ResQDocs-RTW2', temp: true, pairedAt: t })
  const again = await store.forBridge('RTW2')
  assert.deepEqual(again?.key, KEY)
  assert.equal(again?.pairing.bssid, '28:cd:c1:00:00:01')
  assert.equal((await store.all())[0].bridgeId, 'RTW2')
})

test('Kopplungsliste: Status schreibt nur bei Änderung, gleichzeitige Schreibvorgänge verlieren nichts', async () => {
  const kv = memoryKv()
  let writes = 0
  const counting = { ...kv, async set(k: string, v: string) { writes++; await kv.set(k, v) } }
  const store = createPairingStore(counting)
  await store.save({ bridgeId: 'A', phoneId: '0000beef', keyB64: b64encode(KEY), name: 'ResQDocs-A', temp: false, pairedAt: Date.now() })
  writes = 0
  await store.update('A', { bssid: '28:cd:c1:0a:0b:0c', name: 'ResQDocs-A' })
  await store.update('A', { bssid: '28:cd:c1:0a:0b:0c', name: 'ResQDocs-A' })
  assert.equal(writes, 1)
  // update (vom /status) und save (neue Gast-Kopplung) gleichzeitig: beide Ergebnisse bleiben.
  await Promise.all([
    store.update('A', { bssid: '28:cd:c1:0a:0b:0d' }),
    store.save({ bridgeId: 'B', phoneId: '0000cafe', keyB64: b64encode(KEY), name: 'ResQDocs-B', temp: true, pairedAt: Date.now() }),
  ])
  const all = await store.all()
  assert.equal(all.length, 2)
  assert.equal(all.find((p) => p.bridgeId === 'A')?.bssid, '28:cd:c1:0a:0b:0d')
  const fresh = createPairingStore(kv)
  assert.equal((await fresh.all()).length, 2)
})

test('Gast-Kopplung überschreibt nie „Meine Bridge“ derselben Bridge', async () => {
  const store = await pairedStore('A')
  await assert.rejects(store.save({ bridgeId: 'A', phoneId: '0000cafe', keyB64: b64encode(KEY), name: 'ResQDocs-A', temp: true, pairedAt: Date.now() }), /^Error: Das ist die eigene Bridge dieses Handys$/)
  assert.equal((await store.admins())[0]?.phoneId, '0000beef')
})

test('Nicht gekoppelt: Bestandsbridge im WLAN arbeitet wie bisher (ohne Anmeldung, Body unverändert)', async () => {
  const b = fakeBridge({ required: false })
  const a = createAuthedAdapter(b.adapter, createPairingStore(memoryKv()))
  const body = { text: 'x' }
  assert.equal((await a.post('http://10.10.10.1/type', body)).status, 200)
  const sent = b.log.find((l) => l.path === '/type')!
  assert.equal(sent.auth, undefined)
  assert.equal(sent.body, body)
})

test('Firmware ohne Kopplung (kein bridgeId im Status): unverändert durchreichen', async () => {
  const b = fakeBridge({ bridgeId: null, required: false })
  const a = createAuthedAdapter(b.adapter, await pairedStore())
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'x' })).status, 200)
  assert.equal(b.log.find((l) => l.path === '/type')!.auth, undefined)
})

test('Offene Pfade gehen ohne Anmeldung durch; Status hält die BSSID der eigenen Bridge aktuell', async () => {
  const b = fakeBridge({ required: true })
  const store = await pairedStore()
  const a = createAuthedAdapter(b.adapter, store)
  assert.equal((await a.get('http://10.10.10.1/health')).status, 200)
  assert.equal((await a.get('http://10.10.10.1/status')).status, 200)
  assert.equal(b.log.every((l) => l.auth === undefined), true)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal((await store.admins())[0]?.bssid, '28:cd:c1:0a:0b:0c')
})

test('Kopplungsliste: Schlüssel unter eigenem Speicherschlüssel; abgelaufener Gast meldet „abgelaufen“', async () => {
  let t = 1000
  const kv = memoryKv()
  const s = createPairingStore(kv, () => t)
  const base = { phoneId: '00000001', keyB64: b64encode(KEY), name: 'A', pairedAt: 1 }
  await s.save({ ...base, bridgeId: 'A', temp: false })
  await s.save({ ...base, bridgeId: 'B', name: 'B', temp: true })
  await s.save({ ...base, bridgeId: 'C', name: 'C', temp: false })
  assert.deepEqual((await s.all()).map((p) => p.bridgeId).sort(), ['A', 'B', 'C'])
  assert.deepEqual((await s.forBridge('C'))?.key, KEY)
  t += GUEST_PAIRING_MS + 1
  // forBridge liefert den abgelaufenen Gast noch (für die Meldung „abgelaufen“), ohne Schlüssel.
  const b = await s.forBridge('B')
  assert.equal(b && pairingHealth(b.pairing, t).state, 'expired')
  assert.equal(b?.key, null)
  // Gespeichert unter eigenem Schlüssel, nicht in den App-Einstellungen.
  assert.ok(kv.raw.has(PAIRINGS_KEY) && !kv.raw.has('app.settings'))
  assert.deepEqual(b64decode(JSON.parse(kv.raw.get(PAIRINGS_KEY)!).find((p: { bridgeId: string }) => p.bridgeId === 'A').keyB64), KEY)
})

test('Status: Name nach Umbenennen und Bluetooth-Kennung des verbundenen Geräts werden nachgetragen', async () => {
  const b = fakeBridge({ required: true })
  const store = await pairedStore()
  const renamed: HttpAdapter = {
    async get(url, o) {
      const r = await b.adapter.get(url, o)
      return splitUrl(url).path === '/status' ? { ...r, data: { ...(r.data as object), name: 'ResQDocs-NEU', bssid: undefined } } : r
    },
    post: b.adapter.post,
  }
  const a = createAuthedAdapter(renamed, store, Date.now, { identity: () => ({ bleDeviceId: 'AA:BB:CC:DD:EE:FF' }) })
  await a.get('ble://bridge/status')
  await new Promise((r) => setTimeout(r, 10))
  const p = (await store.admins())[0]
  assert.equal(p.name, 'ResQDocs-NEU')
  assert.equal(p.bleDeviceId, 'AA:BB:CC:DD:EE:FF')
})

test('Kopplungsliste: kaputter Speicher ergibt leere Liste statt Absturz', async () => {
  const s = createPairingStore(memoryKv({ [PAIRINGS_KEY]: '{kaputt' }))
  assert.deepEqual(await s.all(), [])
  const t = createPairingStore(memoryKv({ [PAIRINGS_KEY]: JSON.stringify([{ bridgeId: 'x' }, 5]) }))
  assert.deepEqual(await t.all(), [])
})

test('App neu gestartet, Bridge lief weiter: Zähler-Hinweis der Bridge, danach geht es weiter', async () => {
  const b = fakeBridge({ required: true })
  const store = await pairedStore()
  const first = createAuthedAdapter(b.adapter, store)
  for (let i = 0; i < 40; i++) assert.equal((await first.post('http://10.10.10.1/type', { text: 'a' })).status, 200)
  // Neue App-Sitzung (oder Wechsel WLAN/Bluetooth): eigener Zähler beginnt wieder bei 1.
  const second = createAuthedAdapter(b.adapter, store)
  assert.equal((await second.post('http://10.10.10.1/type', { text: 'b' })).status, 200)
  assert.match(b.log.at(-1)!.auth!, / 41 /)
  assert.equal((await second.post('http://10.10.10.1/type', { text: 'c' })).status, 200)
})

test('Gleichzeitige Aufträge holen die Nonce gemeinsam und bekommen verschiedene Zähler', async () => {
  const b = fakeBridge({ required: true })
  const a = createAuthedAdapter(b.adapter, await pairedStore())
  const res = await Promise.all([a.post('http://10.10.10.1/type', { text: 'a' }), a.get('http://10.10.10.1/type/status'), a.post('http://10.10.10.1/type', { text: 'b' })])
  assert.deepEqual(res.map((r) => r.status), [200, 200, 200])
  const ctrs = b.log.filter((l) => l.auth).map((l) => l.auth!.split(' ')[2])
  assert.equal(new Set(ctrs).size, ctrs.length)
})

test('Meine Bridge nach 365 Tagen: Schlüssel wird nicht mehr benutzt, kein Funkkontakt, Hinweis 30 Tage vorher', async () => {
  const { pairingHealth, PAIRING_MAX_AGE_MS } = await import('./bridgePairings.ts')
  const day = 86_400_000
  const p = { temp: false, pairedAt: 1_796_688_000_000 }
  assert.deepEqual(pairingHealth(p, p.pairedAt + 10 * day), { state: 'ok' })
  assert.deepEqual(pairingHealth(p, p.pairedAt + 335 * day), { state: 'soon', daysLeft: 30 })
  assert.deepEqual(pairingHealth(p, p.pairedAt + 364.5 * day), { state: 'soon', daysLeft: 1 })
  assert.deepEqual(pairingHealth(p, p.pairedAt + PAIRING_MAX_AGE_MS), { state: 'expired' })
  // Vorübergehend: 14 h, kein 30-Tage-Hinweis.
  assert.deepEqual(pairingHealth({ temp: true, pairedAt: 0, expiresAt: 14 * 3600_000 }, 13 * 3600_000), { state: 'ok' })
  assert.deepEqual(pairingHealth({ temp: true, pairedAt: 0, expiresAt: 14 * 3600_000 }, 14 * 3600_000), { state: 'expired' })

  const b = fakeBridge({ required: true })
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E6614103E7', phoneId: '0000beef', keyB64: b64encode(KEY), name: 'ResQDocs-RTW1', temp: false, pairedAt: 1_796_688_000_000 })
  const late = createAuthedAdapter(b.adapter, store, () => 1_796_688_000_000 + PAIRING_MAX_AGE_MS + 1)
  const r = await late.post('http://10.10.10.1/type', { text: 'a' })
  assert.deepEqual([r.status, r.data], [401, { error: 'pairing_expired' }])
  assert.equal(b.log.filter((l) => l.path === '/type').length, 0)
  // Handyzeit steht in der Anmeldung (Sekunden), vor dem Ablauf geht es normal.
  const ok = createAuthedAdapter(b.adapter, store, () => 1_796_688_000_000 + 5 * day)
  assert.equal((await ok.post('http://10.10.10.1/type', { text: 'a' })).status, 200)
  assert.equal(b.log.at(-1)!.auth!.split(' ')[3], String(1_796_688_000 + 5 * 86_400))
})

test('Andere Bridge unter derselben Adresse: 401 ohne Anmeldung -> Kennung neu erfragen, dann angemeldet', async () => {
  // Erst antwortet eine ungekoppelte Bridge (andere Kennung), dann steckt die eigene (gekoppelte) im Ziel.
  const own = fakeBridge({ required: true })
  let swapped = false
  const other: HttpAdapter = {
    async get(url, o) {
      if (swapped) return own.adapter.get(url, o)
      return splitUrl(url).path === '/status' ? { status: 200, data: { name: 'ResQDocs-X', bridgeId: 'ANDERE' } } : { status: 200, data: {} }
    },
    async post(url, body, o) { return swapped ? own.adapter.post(url, body, o) : { status: 200, data: { typed: 1 } } },
  }
  const a = createAuthedAdapter(other, await pairedStore())
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'a' })).status, 200) // ungekoppelt: ohne Anmeldung
  swapped = true
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'b' })).status, 200) // 401, neu erfragt, angemeldet
  assert.match(own.log.at(-1)!.auth ?? '', /^v2 0000beef /)
})

test('Status über Bluetooth hält die BSSID der eigenen Bridge ebenfalls aktuell', async () => {
  const b = fakeBridge({ required: true })
  const store = await pairedStore()
  const a = createAuthedAdapter(b.adapter, store)
  await a.get('ble://bridge/status')
  await new Promise((r) => setTimeout(r, 10))
  assert.equal((await store.admins())[0]?.bssid, '28:cd:c1:0a:0b:0c')
})

test('Ohne Nutzeraktion (passive): auch die Hilfsanfragen (/status, /auth/nonce) sind passiv', async () => {
  const b = fakeBridge({ required: true })
  const seen: { path: string; passive?: boolean }[] = []
  const spy: HttpAdapter = {
    async get(url, o) { seen.push({ path: splitUrl(url).path, passive: o?.passive }); return b.adapter.get(url, o) },
    async post(url, body, o) { seen.push({ path: splitUrl(url).path, passive: o?.passive }); return b.adapter.post(url, body, o) },
  }
  const a = createAuthedAdapter(spy, await pairedStore())
  await a.get('ble://bridge/stored', { passive: true })
  assert.deepEqual(seen.map((s) => [s.path, s.passive]), [['/status', true], ['/auth/nonce', true], ['/stored', true]])
})
