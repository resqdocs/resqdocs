// Läuft mit:  node --test --experimental-strip-types
//
// HttpAdapter über Bluetooth (bleHttp.ts) gegen eine nachgebaute Verbindung, die wie die Firmware Rahmen
// zusammensetzt (TunnelFrame.h) und in Rahmen antwortet. picoClient läuft darüber unverändert.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBleHttpAdapter, type BleLink } from './bleHttp.ts'
import { FrameAssembler, splitFrames } from './bridgeFrames.ts'
import { createPicoClient } from '../picoClient.ts'

function fakeLink(o: { maxFrame?: number; reply?: (req: string) => string | null; dropAfterWrite?: boolean } = {}) {
  const frames = new Set<(f: Uint8Array) => void>()
  const disc = new Set<() => void>()
  const asm = new FrameAssembler()
  const requests: string[] = []
  const link: BleLink = {
    async ensure() { return { maxFrame: o.maxFrame ?? 20 } },
    async write(f) {
      assert.ok(f.length <= (o.maxFrame ?? 20), 'Rahmen größer als die MTU erlaubt')
      const msg = asm.push(f)
      if (!msg) return
      const req = new TextDecoder().decode(msg)
      requests.push(req)
      if (o.dropAfterWrite) { setTimeout(() => disc.forEach((cb) => cb()), 0); return }
      const ans = o.reply?.(req)
      if (ans === null || ans === undefined) return
      setTimeout(() => { for (const fr of splitFrames(new TextEncoder().encode(ans), o.maxFrame ?? 20)) frames.forEach((cb) => cb(fr)) }, 0)
    },
    onFrame(cb) { frames.add(cb); return () => frames.delete(cb) },
    onDisconnect(cb) { disc.add(cb); return () => disc.delete(cb) },
  }
  return { link, requests }
}

test('picoClient über Bluetooth: Status und Tippen mit Umlauten, Anmeldung im Umschlag', async () => {
  const { link, requests } = fakeLink({
    reply: (req) => req.startsWith('RQ1 GET /status')
      ? 'RQ1 200\nType: application/json\n\n{"name":"ResQDocs-RTW1","fwVersion":"0.5.1","apiVersion":"0.4.0","ready":true,"defaultOs":"win_de"}'
      : 'RQ1 200\nType: application/json\n\n{"typed":12}',
  })
  const http = createBleHttpAdapter(link)
  const client = createPicoClient(http, 'ble://bridge')
  assert.equal((await client.status()).name, 'ResQDocs-RTW1')
  assert.deepEqual(await client.typeText({ text: 'Puls 80, äöü', os: 'win_de', delayMs: 30 }), { typed: 12 })
  assert.match(requests[0], /^RQ1 GET \/status\nId: \d+\n\n$/)
  assert.match(requests[1], /^RQ1 POST \/type\nId: \d+\n\n\{"text":"Puls 80, äöü","os":"win_de","delayMs":30\}$/)
  await http.post('ble://bridge/type', '{"text":"a"}', { headers: { 'X-RQ-Auth': 'v2 00000001 1 1796688000 AAAAAAAAAAAAAAAAAAAAAA' } })
  assert.match(requests[2], /^RQ1 POST \/type\nAuth: v2 00000001 1 1796688000 AAAAAAAAAAAAAAAAAAAAAA\nId: \d+\n\n\{"text":"a"\}$/)
  // Jeder Auftrag bekommt eine neue Id.
  const ids = requests.map((r) => Number(/\nId: (\d+)\n/.exec(r)![1]))
  assert.equal(new Set(ids).size, 3)
})

test('Aufträge laufen nacheinander, nie zwei gleichzeitig auf der Verbindung', async () => {
  let open = 0
  let maxOpen = 0
  const { link } = fakeLink({ reply: () => { open++; maxOpen = Math.max(maxOpen, open); setTimeout(() => open--, 0); return 'RQ1 200\nType: text/plain\n\nok' } })
  const http = createBleHttpAdapter(link)
  const res = await Promise.all([http.get('ble://bridge/health'), http.get('ble://bridge/health'), http.get('ble://bridge/health')])
  assert.deepEqual(res.map((r) => r.data), ['ok', 'ok', 'ok'])
  assert.equal(maxOpen, 1)
})

test('Text-Antwort bleibt Rohtext (responseType text), 401 kommt als Status durch', async () => {
  const { link } = fakeLink({ reply: (req) => req.includes('/stored/text') ? 'RQ1 200\nType: text/plain; charset=utf-8\n\n{"kein":"json"}' : 'RQ1 401\nType: application/json\n\n{"error":"auth_required","nonce":"x"}' })
  const http = createBleHttpAdapter(link)
  assert.equal((await http.get('ble://bridge/stored/text', { responseType: 'text' })).data, '{"kein":"json"}')
  const r = await http.post('ble://bridge/type', { text: 'x' })
  assert.equal(r.status, 401)
  assert.deepEqual(r.data, { error: 'auth_required', nonce: 'x' })
})

test('Verbindungsabbruch und ausbleibende Antwort nach vollständigem Schreiben: Nachfrage, dann „unklar“ (picoClient.health -> false)', async () => {
  const { BleUncertainError } = await import('./bleHttp.ts')
  const dropped = fakeLink({ dropAfterWrite: true })
  await assert.rejects(createBleHttpAdapter(dropped.link).get('ble://bridge/status'), (e: unknown) => e instanceof BleUncertainError)
  assert.equal(dropped.requests.length, 2, 'einmal nachgefragt')
  assert.equal(dropped.requests[0], dropped.requests[1], 'mit genau demselben Auftrag (gleiche Id, gleiche Bytes)')
  const silent = createBleHttpAdapter(fakeLink({ reply: () => null }).link)
  await assert.rejects(silent.get('ble://bridge/status', { readTimeout: 20 }), /Unklar, ob die Bridge/)
  assert.equal(await createPicoClient(silent, 'ble://bridge').health(), false)
})

// Maintainer 2026-12-08: verloren erst nach zwei ausbleibenden Antworten in Folge (linkCore.missed). Jede Antwort der
// Bridge, gleich auf welchen Auftrag, setzt die Zählung zurück; eine ausbleibende nicht.
test('Antwort der Bridge meldet answered (Zählung der Aussetzer von vorn), keine Antwort nicht', async () => {
  let answered = 0
  let reply = true
  const { link } = fakeLink({ reply: () => (reply ? 'RQ1 200\nType: text/plain\n\nok' : null) })
  link.answered = () => { answered++ }
  const http = createBleHttpAdapter(link)
  await http.get('ble://bridge/health', { passive: true })
  await http.get('ble://bridge/type/status')
  assert.equal(answered, 2)
  reply = false
  await assert.rejects(http.get('ble://bridge/health', { passive: true, readTimeout: 20 }))
  assert.equal(answered, 2)
})

test('Verspätete Antwort auf einen aufgegebenen Auftrag wird nicht dem nächsten zugeordnet', async () => {
  // Erster Auftrag: Bridge antwortet gar nicht (auch nicht auf die Nachfrage); beim zweiten schickt sie zuerst die
  // verspätete Antwort auf den ersten, dann die richtige.
  let first: string | null = null
  const { link } = fakeLink({
    reply: (req) => {
      const id = /\nId: (\d+)\n/.exec(req)![1]
      if (!first) first = id
      if (id === first) return null
      return `RQ1 200\nType: application/json\nId: ${first}\n\n{"typed":999}`
    },
  })
  const frames = new Set<(f: Uint8Array) => void>()
  const orig = link.onFrame
  link.onFrame = (cb) => { frames.add(cb); const off = orig(cb); return () => { frames.delete(cb); off() } }
  const http = createBleHttpAdapter(link)
  await assert.rejects(http.post('ble://bridge/type', { text: 'a' }, { readTimeout: 20 }), /Unklar/)
  const second = http.post('ble://bridge/type', { text: 'b' }, { readTimeout: 200 })
  await new Promise((r) => setTimeout(r, 30))
  // Die verspätete Antwort (Id des ersten) kam schon und wurde verworfen; jetzt die richtige hinterher.
  const secondId = Number(first) + 1
  for (const f of splitFrames(new TextEncoder().encode(`RQ1 200\nType: application/json\nId: ${secondId}\n\n{"typed":1}`), 20)) frames.forEach((cb) => cb(f))
  assert.deepEqual((await second).data, { typed: 1 })
})

test('Zeitüberschreitung beim Schreiben: kein weiterer Rahmen, keine Nachfrage, klarer Fehler', async () => {
  const written: Uint8Array[] = []
  const link: BleLink = {
    async ensure() { return { maxFrame: 20 } },
    async write(f) { written.push(f); await new Promise((r) => setTimeout(r, 15)) }, // langsames Funkstück
    onFrame() { return () => {} },
    onDisconnect() { return () => {} },
  }
  const http = createBleHttpAdapter(link)
  await assert.rejects(http.post('ble://bridge/type', { text: 'x'.repeat(200) }, { readTimeout: 40 }), (e: unknown) => !(e as { uncertain?: boolean }).uncertain)
  const total = splitFrames(new TextEncoder().encode('x'.repeat(260)), 20).length
  await new Promise((r) => setTimeout(r, 60))
  assert.ok(written.length < total, `nicht alle Rahmen geschrieben (${written.length})`)
  const count = written.length
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(written.length, count, 'nach dem Abbruch kommt nichts mehr')
})

test('Nachfrage nach Zeitüberschreitung bekommt die Antwort (Bridge hat den Auftrag nur einmal ausgeführt)', async () => {
  let calls = 0
  const { link, requests } = fakeLink({ reply: () => (++calls === 1 ? null : 'RQ1 200\nType: application/json\n\n{"typed":3}') })
  const http = createBleHttpAdapter(link)
  assert.deepEqual((await http.post('ble://bridge/type', { text: 'abc' }, { readTimeout: 30 })).data, { typed: 3 })
  assert.equal(requests.length, 2)
  assert.equal(requests[0], requests[1])
})

test('Hat die Bridge einmal mit Id geantwortet, zählen Antworten ohne Id nicht mehr', async () => {
  let n = 0
  const { link } = fakeLink({
    reply: (req) => {
      const id = /\nId: (\d+)\n/.exec(req)![1]
      n++
      if (n === 1) return `RQ1 200\nType: text/plain\nId: ${id}\n\nok`
      return 'RQ1 400\nType: application/json\n\n{"error":"bad_frame"}' // ohne Id: gehört nicht dazu
    },
  })
  const http = createBleHttpAdapter(link)
  assert.equal((await http.get('ble://bridge/health')).data, 'ok')
  await assert.rejects(http.get('ble://bridge/health', { readTimeout: 20 }), /Unklar/)
})

test('Hintergrundprüfung (passive): baut keine Verbindung auf und hält sie nicht offen', async () => {
  let idle = 0
  let ensured = 0
  let connected = false
  const base = fakeLink({ reply: () => 'RQ1 200\nType: text/plain\n\nok' })
  const link: BleLink = {
    ...base.link,
    async ensure(o) { ensured++; if (o?.passive && !connected) throw new Error('Bluetooth nicht verbunden'); connected = true; return { maxFrame: 20 } },
    idle() { idle++ },
    connected: () => connected,
  }
  const http = createBleHttpAdapter(link)
  await assert.rejects(http.get('ble://bridge/health', { passive: true }), /nicht verbunden/)
  assert.equal(connected, false)
  assert.equal(idle, 0, 'passive setzt die Ruhezeit nicht')
  await http.get('ble://bridge/health')
  assert.equal(idle, 1)
  await http.get('ble://bridge/health', { passive: true })
  assert.equal(idle, 1, 'auch verbunden: passive hält nicht offen')
  assert.equal(ensured, 3)
})

test('Zu große Nachricht wird nicht gesendet (wie HTTP 413)', async () => {
  const { link, requests } = fakeLink({ reply: () => 'RQ1 200\nType: text/plain\n\nok' })
  const http = createBleHttpAdapter(link)
  const r = await http.post('ble://bridge/type', { text: 'x'.repeat(60000) })
  assert.equal(r.status, 413)
  assert.equal(requests.length, 0)
})

test('Nach jedem Auftrag (auch bei Fehler) darf die Verbindung ruhen (idle), damit die Bridge frei wird', async () => {
  let idle = 0
  const ok = fakeLink({ reply: () => 'RQ1 200\nType: text/plain\n\nok' })
  ok.link.idle = () => { idle++ }
  const http = createBleHttpAdapter(ok.link)
  await http.get('ble://bridge/health')
  await http.get('ble://bridge/health')
  assert.equal(idle, 2)
  const silent = fakeLink({ reply: () => null })
  silent.link.idle = () => { idle++ }
  await assert.rejects(createBleHttpAdapter(silent.link).get('ble://bridge/status', { readTimeout: 20 }))
  assert.equal(idle, 3)
})

test('Letzter Rahmen bricht ab (Fehler beim Schreiben): gilt als vielleicht angekommen -> Nachfrage, dann „unklar“', async () => {
  const { BleUncertainError } = await import('./bleHttp.ts')
  const base = fakeLink({ reply: () => null })
  let writes = 0
  const total = splitFrames(new TextEncoder().encode(`RQ1 POST /type\nId: 1\n\n${JSON.stringify({ text: 'x'.repeat(60) })}`), 20).length
  const link: BleLink = {
    ...base.link,
    async write(f) {
      writes++
      await base.link.write(f)
      if (writes % total === 0) throw new Error('Verbindung weg') // letzter Rahmen: Bridge hat ihn vielleicht schon
    },
  }
  await assert.rejects(createBleHttpAdapter(link).post('ble://bridge/type', { text: 'x'.repeat(60) }, { readTimeout: 20 }), (e: unknown) => e instanceof BleUncertainError)
  assert.equal(base.requests.length, 2, 'beide Male vollständig: genau derselbe Auftrag nachgefragt')
  assert.equal(base.requests[0], base.requests[1])
})

test('Zeitlimit läuft ab, während der letzte Rahmen unterwegs ist: ebenfalls Nachfrage statt „erneut versuchen“', async () => {
  const { BleUncertainError } = await import('./bleHttp.ts')
  const base = fakeLink({ reply: () => null })
  const link: BleLink = {
    ...base.link,
    async write(f) {
      await base.link.write(f)
      if (f[0] & 0x02) await new Promise((r) => setTimeout(r, 40)) // letzter Rahmen hängt länger als das Budget
    },
  }
  await assert.rejects(createBleHttpAdapter(link).post('ble://bridge/type', { text: 'abc' }, { readTimeout: 20 }), (e: unknown) => e instanceof BleUncertainError)
  assert.equal(base.requests.length, 2)
})

test('„Ids bekannt“ gilt je Bridge: nach Wechsel auf eine Bridge ohne Ids zählen Antworten ohne Id wieder', async () => {
  let device = 'A'
  let n = 0
  const base = fakeLink({
    reply: (req) => {
      n++
      const id = /\nId: (\d+)\n/.exec(req)![1]
      return n === 1 ? `RQ1 200\nType: text/plain\nId: ${id}\n\nok` : 'RQ1 200\nType: text/plain\n\nalt'
    },
  })
  const link: BleLink = { ...base.link, device: () => device }
  const http = createBleHttpAdapter(link)
  assert.equal((await http.get('ble://bridge/health')).data, 'ok')
  device = 'B' // andere (ältere) Bridge gewählt
  assert.equal((await http.get('ble://bridge/health')).data, 'alt')
})

test('Ruhezeit 120 s: trennt nie mitten in einem Auftrag, Hintergrundprüfung verlängert sie nicht', async () => {
  const { IdleRelease, BLE_IDLE_RELEASE_MS } = await import('./idleRelease.ts')
  assert.equal(BLE_IDLE_RELEASE_MS, 120_000)
  let clock = 0
  let fire: (() => void) | null = null
  let released = 0
  const idle = new IdleRelease(() => { released++ }, { timers: { set: (fn) => { fire = fn; return 1 }, clear: () => { fire = null } }, now: () => clock })
  idle.connected() // Frist 120 s ab dem Verbinden
  const done = idle.begin() // Hintergrundprüfung läuft gerade
  clock = BLE_IDLE_RELEASE_MS
  fire?.()
  assert.equal(released, 0, 'nicht mitten in der Prüfung trennen')
  done()
  assert.equal(released, 1, 'direkt danach')
  // Echte Aktivität verschiebt die Frist, ohne Auftrag wird beim Ablauf getrennt.
  idle.connected()
  clock += 60_000
  idle.touch()
  clock += 61_000
  fire!() // alter Zeitpunkt: noch 59 s
  assert.equal(released, 1)
  clock += 59_000
  fire!()
  assert.equal(released, 2)
  // Über das Plugin: jeder Auftrag hält die Frist an (hold); passive Aufträge und Fortschrittsabfragen (keepAlive
  // false) verlängern sie nicht (idle).
  let held = 0
  let armed = 0
  const base = fakeLink({ reply: () => 'RQ1 200\nType: text/plain\n\nok' })
  const link: BleLink = { ...base.link, hold: () => { held++; return () => { held-- } }, idle: () => { armed++ }, connected: () => true }
  const http = createBleHttpAdapter(link)
  await http.get('ble://bridge/health', { passive: true })
  assert.deepEqual([held, armed], [0, 0])
  await http.get('ble://bridge/type/status', { keepAlive: false })
  assert.deepEqual([held, armed], [0, 0])
  await http.get('ble://bridge/health')
  assert.deepEqual([held, armed], [0, 1])
})

// Neue Regel (Maintainer 2026-12-08): Ohne Leitung entscheidet das Lauschen; eine eigene Trennung ergibt „bereit“ (nie
// „nicht verbunden“ mit Verbinden-Fenster), bis das Lauschen etwas anderes sagt.
test('Erreichbarkeit über Bluetooth: Hintergrundprüfung verbindet nie, eigene Trennung ergibt „bereit“ bis zum Lauschen', async () => {
  const { bleCheckStep, checkEvent, nextPresence } = await import('./bleReachability.ts')
  assert.equal(bleCheckStep({ ble: false, force: false, connected: false }), 'active', 'WLAN wie bisher')
  assert.equal(bleCheckStep({ ble: true, force: true, connected: false }), 'active', 'Verbinden/Tipp: verbindet')
  assert.equal(bleCheckStep({ ble: true, force: false, connected: true }), 'passive')
  assert.equal(bleCheckStep({ ble: true, force: false, connected: false }), 'presence', 'kein Verbindungsaufbau im Hintergrund')
  // Nach Ruhezeit getrennt (wir selbst): bereit, Senden verbindet neu.
  assert.equal(nextPresence('connected', { kind: 'released' }, false), 'ready')
  // Ruhezeit trennt genau zwischen Prüfung und Auftrag: passive scheitert, Leitung weg -> kein Urteil, das
  // Trennungsereignis sagt den Grund.
  assert.equal(checkEvent(false, { connectedBefore: true, connectedAfter: false, sameEpoch: false }), null)
  // Verbunden, aber die Bridge antwortet nicht: verloren.
  assert.deepEqual(checkEvent(false, { connectedBefore: true, connectedAfter: true, sameEpoch: true }), { kind: 'lost' })
  // Noch nie Kontakt seit dem Start: das Lauschen entscheidet, nicht ewig „unbekannt“.
  assert.equal(nextPresence('unknown', { kind: 'listened', result: { kind: 'none' } }, false), 'notFound')
  assert.equal(nextPresence('unknown', { kind: 'listened', result: { kind: 'noCandidates' } }, false), 'noBridge')
  assert.deepEqual(checkEvent(true, { connectedBefore: false, connectedAfter: true, sameEpoch: false }), { kind: 'connected' })
})
