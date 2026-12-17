// Läuft mit:  node --test --experimental-strip-types
//
// Ablauf „Mit Bridge koppeln“ (pairingFlow.ts) gegen eine nachgebaute Bridge, die wie die Firmware rechnet
// (BridgeCrypto.h pairDeriveKey: ECDH P-256 + HKDF, Bestätigung erst nach dem langen Knopfdruck).
// Danach muss ein angemeldeter Auftrag mit dem abgeleiteten Schlüssel durchgehen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authCanonical, authMac, b64decode, b64encode, createPairingKeyPair, hkdf32, sha256Hex, utf8 } from './bridgeAuth.ts'
import { createStaleQuestion, pairingNeed, runPairing, type PairingPhase } from './pairingFlow.ts'
import { createPairingStore } from './bridgePairings.ts'
import { createAuthedAdapter, splitUrl } from './authedAdapter.ts'
import type { HttpAdapter } from './picoTypes'

function memoryKv() {
  const m = new Map<string, string>()
  return { async get(k: string) { return m.get(k) ?? null }, async set(k: string, v: string) { m.set(k, v) }, async remove(k: string) { m.delete(k) } }
}

/**
 * Bridge mit Kopplung. pressAfterPolls: nach so vielen Abfragen „drückt“ jemand lang; null = nie.
 * admin: Die Bridge hat schon einen Verwalter; dauerhaft koppeln darf dann nur er (Anfrage mit seinem Schlüssel).
 */
function pairingBridge(o: { pressAfterPolls: number | null; conflict?: boolean; supported?: boolean; admin?: { phoneId: string; key: Uint8Array }; failReason?: string; noFs?: boolean; list?: { status: number; data: unknown } }) {
  let pendingPub: string | null = null
  let confirmed: { phoneId: string; bridgePub: string } | null = null
  let key: Uint8Array | null = null
  let polls = 0
  let nonce = 'TjE=' // neu je Start der Bridge (replug)
  const seenPair: Record<string, unknown>[] = []
  const http: HttpAdapter = {
    async get(url) {
      const { path } = splitUrl(url)
      if (path === '/status') return { status: 200, data: { name: 'ResQDocs-RTW1', apiVersion: '0.4.0', bridgeId: 'E661', bssid: '28:cd:c1:00:00:01', pairing: { supported: o.supported !== false, paired: 0, required: false } } }
      if (path === '/auth/nonce') return { status: 200, data: { nonce } }
      if (path === '/pair/list') return o.list ?? { status: 404, data: {} }
      return { status: 404, data: {} }
    },
    async post(url, body, opts) {
      const { path } = splitUrl(url)
      const b = (typeof body === 'string' ? JSON.parse(body) : body) as Record<string, unknown>
      if (path === '/pair') {
        seenPair.push({ ...b, signed: !!opts?.headers?.['X-RQ-Auth'] })
        if (typeof b.ts !== 'number' || b.ts < 1_796_083_200) return { status: 400, data: { error: 'invalid_time' } }
        if (!b.temp && o.admin) {
          // Wie die Firmware (PairingStore.h adminPairDecision): ohne Anmeldung admin_exists; unbekannte Kennung
          // not_admin; bekannte Kennung mit falschem MAC (z. B. alte Nonce nach dem Einstecken) 401 mit neuer Nonce.
          const hdr = opts?.headers?.['X-RQ-Auth'] ?? ''
          const [v, id, ctr, ts, mac] = hdr.split(' ')
          if (!hdr) return { status: 409, data: { error: 'admin_exists' } }
          if (v !== 'v2' || id !== o.admin.phoneId) return { status: 409, data: { error: 'admin_exists', reason: 'not_admin' } }
          const expect = await authMac(o.admin.key, authCanonical(nonce, Number(ctr), Number(ts), 'POST', '/pair', await sha256Hex(utf8(String(body)))))
          if (b64encode(expect, true) !== mac) return { status: 401, data: { error: 'auth_failed', nonce } }
        }
        if (o.noFs) return { status: 503, data: { error: 'fs_error' } }
        if (o.conflict) return { status: 409, data: { error: 'pair_conflict' } }
        pendingPub = String(b.pub)
        return { status: 202, data: { state: 'pending', windowMs: 30000 } }
      }
      if (path === '/pair/poll') {
        if (b.pub !== pendingPub) return { status: 200, data: { state: 'none' } }
        polls++
        if (o.failReason && o.pressAfterPolls !== null && polls >= o.pressAfterPolls) return { status: 200, data: { state: 'failed', reason: o.failReason } }
        if (!confirmed && o.pressAfterPolls !== null && polls >= o.pressAfterPolls) {
          const bridge = await createPairingKeyPair()
          const subtle = globalThis.crypto.subtle
          const phonePub = b64decode(pendingPub)
          const peer = await subtle.importKey('raw', phonePub.slice().buffer as ArrayBuffer, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
          const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: peer }, bridge.privateKey, 256))
          const info = new Uint8Array(134)
          info.set(phonePub, 0)
          info.set(bridge.publicRaw, 65)
          new DataView(info.buffer).setUint32(130, Number(seenPair.at(-1)!.ts), false)
          key = await hkdf32(utf8('ResQDocs-Pair-v2'), shared, info)
          confirmed = { phoneId: '1234abcd', bridgePub: b64encode(bridge.publicRaw) }
        }
        const createdTs = seenPair.at(-1)?.ts
        return { status: 200, data: confirmed ? { state: 'confirmed', bridgeId: 'E661', temp: false, createdTs, ...confirmed } : { state: 'pending' } }
      }
      if (path === '/type') {
        const auth = opts?.headers?.['X-RQ-Auth'] ?? ''
        const [v, id, ctr, ts, mac] = auth.split(' ')
        if (!key || v !== 'v2' || id !== '1234abcd') return { status: 401, data: { error: 'auth_required', nonce } }
        const expect = await authMac(key, authCanonical(nonce, Number(ctr), Number(ts), 'POST', '/type', await sha256Hex(utf8(String(body)))))
        return b64encode(expect, true) === mac ? { status: 200, data: { typed: 5 } } : { status: 401, data: { error: 'auth_failed', nonce } }
      }
      return { status: 404, data: {} }
    },
  }
  return Object.assign(http, { seenPair, replug: () => { nonce = nonce === 'TjE=' ? 'TjI=' : 'TjE=' } })
}

const T0 = 1_796_688_000_000 // Handyzeit der Tests (ms)

/** Erste verwaltete Bridge (Test-Hilfe; ein Handy kann mehrere verwalten). */
const firstAdmin = async (store: ReturnType<typeof createPairingStore>) => (await store.admins())[0] ?? null

async function run(http: HttpAdapter, temp = false, store = createPairingStore(memoryKv()), start = T0, _unused?: undefined, dropStale?: (o: { bridgeId: string }) => Promise<boolean>) {
  const phases: PairingPhase[] = []
  let t = start
  const result = await runPairing({
    http, baseUrl: 'http://10.10.10.1', label: 'ResQDocs iOS', temp, save: store.save, onPhase: (p) => phases.push(p),
    sleep: async (ms) => { t += ms }, now: () => t,
    existing: async (id) => (await store.forBridge(id))?.pairing ?? null,
    ...(dropStale ? { dropStale } : {}),
  })
  return { result, phases, store }
}

test('Koppeln: Anfrage, langer Knopfdruck, gleicher Schlüssel auf beiden Seiten, angemeldeter Auftrag geht durch', async () => {
  const http = pairingBridge({ pressAfterPolls: 3 })
  const { result, phases, store } = await run(http)
  assert.equal(result, 'paired')
  assert.deepEqual(phases, ['starting', 'waiting', 'paired'])
  const own = await firstAdmin(store)
  assert.equal(own?.bridgeId, 'E661')
  assert.equal(own?.bssid, '28:cd:c1:00:00:01')
  assert.equal(own?.name, 'ResQDocs-RTW1')
  assert.equal(own?.pairedAt, T0) // gleiche Zeit wie createdTs der Bridge
  assert.equal(http.seenPair[0].ts, T0 / 1000)
  assert.equal('replaces' in http.seenPair[0], false)
  const a = createAuthedAdapter(http, store, () => T0 + 1000)
  assert.equal((await a.post('http://10.10.10.1/type', { text: 'Hallo' })).status, 200)
})

test('Koppeln: niemand drückt den Knopf -> abgelaufen, nichts gespeichert', async () => {
  const { result, store } = await run(pairingBridge({ pressAfterPolls: null }))
  assert.equal(result, 'expired')
  assert.equal(await firstAdmin(store), null)
})

test('Koppeln: zweite Anfrage im Fenster -> Konflikt, nichts gespeichert', async () => {
  const { result, store } = await run(pairingBridge({ pressAfterPolls: 1, conflict: true }))
  assert.equal(result, 'conflict')
  assert.equal(await firstAdmin(store), null)
})

test('Koppeln: Firmware ohne Kopplung -> „unsupported“, keine Anfrage', async () => {
  const { result } = await run(pairingBridge({ pressAfterPolls: 1, supported: false }))
  assert.equal(result, 'unsupported')
})

test('Ausnahmeweg: vorübergehende Kopplung bekommt ein Ablaufdatum und ersetzt die eigene nicht', async () => {
  const http = pairingBridge({ pressAfterPolls: 1 })
  const { result, store } = await run(http, true)
  assert.equal(result, 'paired')
  const p = (await store.all())[0]
  assert.equal(p.temp, true)
  assert.ok((p.expiresAt ?? 0) > 0)
  assert.equal(await firstAdmin(store), null)
})

test('Verwalter koppelt neu (z. B. vor Ablauf der 365 Tage): Anfrage mit altem Schlüssel angemeldet, neue gilt wieder 365 Tage', async () => {
  const oldKey = new Uint8Array(32).fill(5)
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(oldKey), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 - 340 * 86_400_000 })
  const bridge = pairingBridge({ pressAfterPolls: 1, admin: { phoneId: '0badf00d', key: oldKey } })
  const { result } = await run(createAuthedAdapter(bridge, store, () => T0), false, store)
  assert.equal(result, 'paired')
  assert.equal(bridge.seenPair[0].signed, true)
  const own = await firstAdmin(store)
  assert.equal(own?.phoneId, '1234abcd')
  assert.equal(own?.pairedAt, T0)
  assert.equal((await store.all()).length, 1)
})

test('Verwalter nach Ablauf der 365 Tage: Neukoppeln geht weiter (alter Schlüssel weist nur aus)', async () => {
  const oldKey = new Uint8Array(32).fill(6)
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(oldKey), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 - 400 * 86_400_000 })
  const bridge = pairingBridge({ pressAfterPolls: 1, admin: { phoneId: '0badf00d', key: oldKey } })
  assert.equal((await run(createAuthedAdapter(bridge, store, () => T0), false, store)).result, 'paired')
})

test('Zweites Handy will dauerhaft koppeln, Bridge hat schon einen Verwalter: abgelehnt, als Gast geht es', async () => {
  const bridge = pairingBridge({ pressAfterPolls: 1, admin: { phoneId: '0badf00d', key: new Uint8Array(32).fill(7) } })
  const store = createPairingStore(memoryKv())
  const first = await run(createAuthedAdapter(bridge, store, () => T0), false, store)
  assert.equal(first.result, 'adminExists')
  assert.equal(bridge.seenPair[0].signed, false)
  assert.equal(await firstAdmin(store), null)
  const guest = await run(createAuthedAdapter(bridge, store, () => T0), true, store)
  assert.equal(guest.result, 'paired')
  const p = (await store.all())[0]
  assert.equal(p.temp, true)
  assert.equal(p.expiresAt, T0 + 14 * 3600_000) // 14 h ab der Kopplung
})

test('Als Gast koppeln lässt „Meine Bridge“ (andere Bridge) stehen und schickt keine Anmeldung', async () => {
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'EIGENE', phoneId: '0badf00d', keyB64: b64encode(new Uint8Array(32)), name: 'ResQDocs-Eigene', temp: false, pairedAt: T0 })
  const http = pairingBridge({ pressAfterPolls: 1 })
  assert.equal((await run(http, true, store)).result, 'paired')
  assert.equal(http.seenPair[0].temp, 1)
  assert.equal(http.seenPair[0].signed, false)
  assert.equal((await firstAdmin(store))?.phoneId, '0badf00d')
  assert.equal((await store.all()).length, 2)
})

test('Handy-Uhr offensichtlich falsch: keine Kopplung, eigene Meldung', async () => {
  const http = pairingBridge({ pressAfterPolls: 1 })
  const { result } = await run(http, false, createPairingStore(memoryKv()), 0)
  assert.equal(result, 'badclock')
  assert.equal(http.seenPair.length, 0)
})

test('Verwalter dieser Bridge will als Gast koppeln: abgelehnt, „Meine Bridge“ bleibt (sonst ausgesperrt)', async () => {
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(new Uint8Array(32)), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 })
  const http = pairingBridge({ pressAfterPolls: 1 })
  assert.equal((await run(http, true, store)).result, 'alreadyAdmin')
  assert.equal(http.seenPair.length, 0)
  assert.equal((await firstAdmin(store))?.phoneId, '0badf00d')
})

test('„Als meine Bridge“ an einer zweiten Bridge: ohne Rückfrage, beide bleiben verwaltet', async () => {
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'ALT', phoneId: '0badf00d', keyB64: b64encode(new Uint8Array(32)), name: 'ResQDocs-Alt', temp: false, pairedAt: T0 })
  const http = pairingBridge({ pressAfterPolls: 1 })
  assert.equal((await run(http, false, store)).result, 'paired')
  assert.deepEqual((await store.admins()).map((p) => p.bridgeId).sort(), ['ALT', 'E661'])
  assert.equal(http.seenPair[0].signed, false, 'die andere Bridge weist sich nicht mit dem Schlüssel der alten aus')
})

test('Knopf gedrückt, Bridge kann nicht speichern: eigene Meldung statt „nicht rechtzeitig“', async () => {
  assert.equal((await run(pairingBridge({ pressAfterPolls: 1, failReason: 'storage' }))).result, 'storageFailed')
  assert.equal((await run(pairingBridge({ pressAfterPolls: 1, failReason: 'admin_exists' }))).result, 'adminExists')
  assert.equal((await run(pairingBridge({ pressAfterPolls: 1, noFs: true }))).result, 'storageFailed')
})

test('Koppeln über Bluetooth speichert die BSSID der Bridge (für den gezielten WLAN-Beitritt zur eigenen Bridge)', async () => {
  const http = pairingBridge({ pressAfterPolls: 1 })
  const store = createPairingStore(memoryKv())
  let t = T0
  const result = await runPairing({
    http, baseUrl: 'ble://bridge', label: 'ResQDocs iOS', temp: false, save: store.save, onPhase: () => {},
    sleep: async (ms) => { t += ms }, now: () => t, existing: async () => null,
  })
  assert.equal(result, 'paired')
  assert.equal((await firstAdmin(store))?.bssid, '28:cd:c1:00:00:01')
})

test('Veraltete Verwalter-Kopplung (Bridge zurückgesetzt, anderer Verwalter): nach Rückfrage entfernt, nicht ausgesperrt', async () => {
  const oldKey = new Uint8Array(32).fill(8)
  const store = createPairingStore(memoryKv())
  const saveOld = () => store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(oldKey), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 })
  await saveOld()
  // Bridge hat einen anderen Verwalter und kennt 0badf00d nicht mehr.
  const bridge = () => pairingBridge({ pressAfterPolls: 1, admin: { phoneId: 'aaaa0001', key: new Uint8Array(32).fill(1) } })
  // Als Verwalter: abgelehnt; Rückfrage abgelehnt -> Kopplung bleibt, Meldung wie bisher.
  const http1 = bridge()
  assert.equal((await run(createAuthedAdapter(http1, store, () => T0), false, store, T0, undefined, async () => false)).result, 'adminExists')
  assert.equal((await firstAdmin(store))?.phoneId, '0badf00d')
  // Rückfrage bestätigt -> entfernt.
  const http2 = bridge()
  const removed: string[] = []
  const res = await run(createAuthedAdapter(http2, store, () => T0), false, store, T0, undefined, async (o) => { removed.push(o.bridgeId); await store.remove(o.bridgeId); return true })
  assert.equal(res.result, 'staleDropped')
  assert.deepEqual(removed, ['E661'])
  assert.equal(await firstAdmin(store), null)
  // Als Gast mit veralteter Verwalter-Kopplung: Bridge sagt „unbekannt“ -> nach Rückfrage entfernt, Gast-Kopplung klappt.
  await saveOld()
  const http3 = pairingBridge({ pressAfterPolls: 1, list: { status: 401, data: { error: 'auth_failed', reason: 'unknown_phone', nonce: 'TjE=' } } })
  const g = await run(createAuthedAdapter(http3, store, () => T0), true, store, T0, undefined, async (o) => { await store.remove(o.bridgeId); return true })
  assert.equal(g.result, 'paired')
  assert.equal((await store.all())[0].temp, true)
  // Kennt die Bridge uns als Verwalter (Liste geht), bleibt es bei „schon Verwalter“.
  await store.remove('E661')
  await saveOld()
  const http4 = pairingBridge({ pressAfterPolls: 1, list: { status: 200, data: { admin: { phoneId: '0badf00d' }, guests: [] } } })
  assert.equal((await run(createAuthedAdapter(http4, store, () => T0), true, store, T0, undefined, async () => true)).result, 'alreadyAdmin')
})

test('Bridge zwischendurch nicht erreichbar (Hintergrund): länger nachfragen, Ergebnis nach dem Knopfdruck abholen', async () => {
  const inner = pairingBridge({ pressAfterPolls: 1 })
  let calls = 0
  const flaky: HttpAdapter = {
    get: inner.get,
    async post(url, body, o) {
      // /pair/poll scheitert 50 Mal (etwa 50 s), dann ist die App zurück
      if (url.endsWith('/pair/poll') && ++calls <= 50) throw new Error('Bluetooth ruht')
      return inner.post(url, body, o)
    },
  }
  const store = createPairingStore(memoryKv())
  assert.equal((await run(flaky, false, store)).result, 'paired')
  assert.equal((await firstAdmin(store))?.phoneId, '1234abcd')
})

test('Nach dem Einstecken (neue Nonce der Bridge): Verwalter koppelt neu ohne Rückfrage, die App holt die Nonce still', async () => {
  const oldKey = new Uint8Array(32).fill(9)
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(oldKey), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 - 10 * 86_400_000 })
  const bridge = pairingBridge({ pressAfterPolls: 1, admin: { phoneId: '0badf00d', key: oldKey }, list: { status: 200, data: { admin: null, guests: [] } } })
  const a = createAuthedAdapter(bridge, store, () => T0)
  await a.get('http://10.10.10.1/pair/list') // Sitzung steht, Nonce TjE= gemerkt
  bridge.replug() // Bridge ab- und wieder angesteckt: neue Nonce
  const asked: string[] = []
  const r = await run(a, false, store, T0, undefined, async (o) => { asked.push(o.bridgeId); return true })
  assert.equal(r.result, 'paired')
  assert.deepEqual(asked, [], 'keine Rückfrage „alte Kopplung entfernen?“')
  assert.equal(bridge.seenPair.length, 2, 'erste Anfrage mit alter Nonce abgelehnt, dann still wiederholt')
  assert.equal((await store.forBridge('E661'))?.pairing.phoneId, '1234abcd')
})

test('Entfernen der Verwalter-Kopplung wird nur angeboten, wenn die Bridge ausdrücklich „nicht Verwalter“ sagt', async () => {
  const store = createPairingStore(memoryKv())
  await store.save({ bridgeId: 'E661', phoneId: '0badf00d', keyB64: b64encode(new Uint8Array(32).fill(3)), name: 'ResQDocs-RTW1', temp: false, pairedAt: T0 })
  // Bridge antwortet auf die angemeldete Anfrage nur mit admin_exists (ohne reason): keine Rückfrage, nichts gelöscht.
  const inner = pairingBridge({ pressAfterPolls: 1 })
  const plain409: HttpAdapter = {
    get: inner.get,
    async post(url, body, o) {
      if (url.endsWith('/pair')) return { status: 409, data: { error: 'admin_exists' } }
      return inner.post(url, body, o)
    },
  }
  const asked: string[] = []
  const r = await run(createAuthedAdapter(plain409, store, () => T0), false, store, T0, undefined, async (o) => { asked.push(o.bridgeId); return true })
  assert.equal(r.result, 'adminExists')
  assert.deepEqual(asked, [])
  assert.equal((await store.forBridge('E661'))?.pairing.phoneId, '0badf00d')
})

test('Kurz nicht erreichbar, dann antwortet die Bridge wieder: nach 35 s Schluss, nicht erst nach 95 s', async () => {
  const inner = pairingBridge({ pressAfterPolls: null })
  let calls = 0
  const once: HttpAdapter = {
    get: inner.get,
    async post(url, body, o) {
      if (url.endsWith('/pair/poll') && ++calls === 2) throw new Error('kurz weg')
      return inner.post(url, body, o)
    },
  }
  let t = T0
  const result = await runPairing({
    http: once, baseUrl: 'http://10.10.10.1', label: 'x', temp: true, save: async () => {}, onPhase: () => {},
    sleep: async (ms) => { t += ms }, now: () => t, existing: async () => null,
  })
  assert.equal(result, 'expired')
  assert.ok(t - T0 <= 37_000, `nach ${t - T0} ms`)
})

test('Dauerhaft nicht erreichbar (Bridge abgezogen): höchstens 95 s ab der Anfrage', async () => {
  const inner = pairingBridge({ pressAfterPolls: null })
  const gone: HttpAdapter = {
    get: inner.get,
    async post(url, body, o) {
      if (url.endsWith('/pair/poll')) throw new Error('weg')
      return inner.post(url, body, o)
    },
  }
  let t = T0
  const result = await runPairing({
    http: gone, baseUrl: 'http://10.10.10.1', label: 'x', temp: true, save: async () => {}, onPhase: () => {},
    sleep: async (ms) => { t += ms }, now: () => t, existing: async () => null,
  })
  assert.equal(result, 'expired')
  assert.ok(t - T0 > 90_000 && t - T0 <= 97_000, `nach ${t - T0} ms`)
})

test('Muss gekoppelt werden? Unbekannt oder Gast abgelaufen: Gast; Verwalter nie als Gast; offene Bridge: nichts', async () => {
  const status = (pairing: Record<string, unknown>) => ({
    async get() { return { status: 200, data: { name: 'ResQDocs-RTW1', bridgeId: 'E661', pairing } } },
    async post() { return { status: 404, data: {} } },
  }) as HttpAdapter
  const required = status({ supported: true, required: true })
  const guest = { bridgeId: 'E661', phoneId: '0000beef', keyB64: b64encode(new Uint8Array(32)), name: 'ResQDocs-RTW1', temp: true, pairedAt: T0, expiresAt: T0 + 14 * 3600_000 }
  const admin = { ...guest, temp: false, expiresAt: undefined }
  const need = (http: HttpAdapter, entry: unknown, now = T0, failure?: 'required' | 'expired' | 'unknown') =>
    pairingNeed({ http, baseUrl: 'http://10.10.10.1', lookup: async () => entry as never, now, ...(failure ? { failure } : {}) })
  assert.deepEqual(await need(required, null), { need: 'guest', name: 'ResQDocs-RTW1' })
  assert.equal((await need(required, guest)).need, 'none')
  assert.equal((await need(required, guest, T0 + 15 * 3600_000)).need, 'guest', 'Gast-Schlüssel abgelaufen: nächste Schicht')
  assert.equal((await need(required, { ...guest, phoneId: undefined, keyB64: undefined })).need, 'guest', 'nur Kennung gemerkt')
  assert.equal((await need(required, guest, T0, 'unknown')).need, 'guest', 'Bridge kennt den Gast nicht mehr (zurückgesetzt)')
  assert.equal((await need(required, admin)).need, 'none')
  assert.equal((await need(required, admin, T0, 'unknown')).need, 'admin', 'Verwalter wird nie still zum Gast')
  assert.equal((await need(required, admin, T0 + 400 * 86_400_000)).need, 'admin')
  assert.equal((await need(status({ supported: true, required: false }), null)).need, 'none', 'ungekoppelte Bridge im WLAN')
  assert.equal((await need(status({ supported: false }), null)).need, 'none', 'Firmware ohne Kopplung')
})

test('Rückfrage „alte Kopplung entfernen?“ beim Schließen ohne Antwort: Kopplung endet, nächstes Koppeln läuft wieder', async () => {
  const phases: PairingPhase[] = []
  const http = {
    async get(url: string) {
      if (url.endsWith('/status')) return { status: 200, data: { name: 'ResQDocs-X', bridgeId: 'X', pairing: { supported: true, required: true } } }
      if (url.endsWith('/pair/list')) return { status: 403, data: { error: 'admin_only' } }
      return { status: 404, data: {} }
    },
    async post() { return { status: 500, data: {} } },
  } as HttpAdapter
  let shown: { name: string } | null = null
  const stale = createStaleQuestion((q) => { shown = q })
  const pair = () => runPairing({
    http, baseUrl: 'ble://bridge', label: 'x', temp: true,
    save: async () => {}, onPhase: (p) => phases.push(p), now: () => T0,
    existing: async () => ({ temp: false }),
    dropStale: (old) => stale.ask(old.name),
  })
  const first = pair()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(shown, { name: 'ResQDocs-X' })
  assert.equal(phases.at(-1), 'starting')
  stale.answer(false) // Fenster geschlossen (✕, Abbrechen, Zurück)
  assert.equal(await first, 'alreadyAdmin')
  assert.equal(shown, null)
  assert.notEqual(phases.at(-1), 'starting', 'Phase wieder in Ruhe: weiteres Koppeln ist möglich')
  // Nächster Versuch fragt wieder; Antwort „entfernen“ geht weiter zum Koppeln.
  const second = pair()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(stale.open(), true)
  stale.answer(true)
  assert.equal(await second, 'error') // die nachgebaute Bridge nimmt /pair nicht an; wichtig ist nur: es geht weiter
})
