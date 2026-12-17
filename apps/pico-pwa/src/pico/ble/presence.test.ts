// Läuft mit:  node --test --experimental-strip-types
//
// Ehrliche Anzeige über Bluetooth und Senden bei abgezogener Bridge (Maintainer 2026-12-08): Zustände (verbunden,
// bereit, nicht gefunden), Herzschlag, eigene gegen fremde Trennung, Lauschen nie neben Verbinden, Senden-Ablauf
// gefunden/nicht gefunden. Abbruch während des Tippens: typingProgress.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextPresence, presenceSendable, type BlePresence, type PresenceEvent } from './bleReachability.ts'
import { createLinkCore, MISSES_UNTIL_LOST, NotSentError, SuspendedError, type BleDriver } from './linkCore.ts'
import { createScanGate } from './scanGate.ts'
import { listenForKnown, type KnownFinder, type ListenResult } from './knownDevices.ts'
import { BleSearchError } from './bleSearchError.ts'
import { createPresenceMonitor, HEARTBEAT_EVERY_MS, HEARTBEAT_TIMEOUT_MS, LISTEN_EVERY_MS, type MonitorDeps } from './presenceMonitor.ts'
import { prepareBleSend, SEARCH_LISTEN_MS, SEND_DIRECT_CONNECT_MS, SEND_LISTEN_MS, type SendDeps } from './bleSend.ts'
import type { LinkState } from './linkCore.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const flush = () => new Promise<void>((r) => setImmediate(r))

test('Zustände (Tabelle): verbunden, bereit, nicht gefunden, keine Bridge', () => {
  const seen: ListenResult = { kind: 'seen', id: 'A' }
  const rows: [BlePresence, PresenceEvent, boolean, BlePresence, string][] = [
    ['unknown', { kind: 'connected' }, true, 'connected', 'verbunden'],
    ['unknown', { kind: 'listened', result: seen }, false, 'ready', 'gesehen: bereit'],
    ['ready', { kind: 'listened', result: { kind: 'none' } }, false, 'notFound', 'nicht gesehen: nicht gefunden'],
    ['notFound', { kind: 'listened', result: seen }, false, 'ready', 'frisch eingesteckt: bereit'],
    ['connected', { kind: 'released' }, false, 'ready', 'eigene Trennung: bereit bis zum Lauschen'],
    ['notFound', { kind: 'released' }, false, 'notFound', 'eigene Trennung ändert keinen anderen Stand'],
    ['connected', { kind: 'lost' }, false, 'notFound', 'Herzschlag ohne Antwort / Trennung durch die Bridge'],
    ['ready', { kind: 'listened', result: { kind: 'none' } }, true, 'connected', 'Lauschergebnis nach dem Verbinden ist überholt'],
    ['ready', { kind: 'listened', result: { kind: 'failed', reason: 'off' } }, false, 'notFound', 'Bluetooth aus'],
    ['ready', { kind: 'listened', result: { kind: 'failed', reason: 'permission' } }, false, 'notFound', 'nicht erlaubt'],
    ['notFound', { kind: 'listened', result: { kind: 'failed', reason: 'unsupported' } }, false, 'notFound', 'ohne Suche bleibt der Stand'],
    ['unknown', { kind: 'listened', result: { kind: 'failed', reason: 'unsupported' } }, false, 'ready', 'Browser: Senden versucht es direkt'],
    ['unknown', { kind: 'listened', result: { kind: 'noCandidates' } }, false, 'noBridge', 'keine bekannte Bridge'],
    ['ready', { kind: 'connectFailed' }, false, 'notFound', 'Senden fand sie nicht'],
    ['ready', { kind: 'connectFailed', noBridge: true }, false, 'noBridge', 'Senden ohne bekannte Bridge'],
    ['connected', { kind: 'reset' }, false, 'unknown', 'anderer Weg oder andere Bridge'],
  ]
  for (const [prev, ev, linked, out, why] of rows) assert.equal(nextPresence(prev, ev, linked), out, why)
  assert.deepEqual((['unknown', 'connected', 'ready', 'notFound', 'noBridge'] as const).map(presenceSendable), [false, true, true, false, false])
})

/** Funkschicht mit Rückruf je Verbindung (wie in linkCore.test.ts, knapp). */
function driver() {
  const log: string[] = []
  const cbs: (() => void)[] = []
  const d: BleDriver = {
    async connect(id, onDisc, timeoutMs) {
      log.push(`connect ${id}${timeoutMs ? ` ${timeoutMs}` : ''}`)
      cbs.push(onDisc)
    },
    async startNotifications() {},
    async mtu() { return 185 },
    async write() {},
    async disconnect(id) { log.push(`disconnect ${id}`) },
  }
  return { d, log, fire: (n: number) => cbs[n]() }
}

test('Leitung verloren (lost): wie Trennung durch die Bridge, nur für dieselbe Leitung, Neuverbinden wartet das Abbauen ab', async () => {
  const r = driver()
  const link = createLinkCore(r.d, () => 'A')
  const events: string[] = []
  link.onDisconnect(() => events.push(String(link.lastDisconnect())))
  await link.ensure()
  const ep = link.epoch()
  assert.equal(link.lost(ep - 1), false, 'ältere Leitung: keine Wirkung')
  assert.equal(link.state(), 'connected')
  assert.equal(link.lost(ep), true)
  assert.deepEqual([link.state(), link.lastDisconnect(), events], ['idle', 'remote', ['remote']])
  assert.equal(link.lost(), false, 'zweimal: nichts mehr da')
  await link.ensure()
  assert.deepEqual(r.log, ['connect A', 'disconnect A', 'connect A'])
  r.fire(0) // später Rückruf der verlorenen Leitung trennt die neue nicht
  assert.equal(link.connected(), true)
})

// Maintainer 2026-12-08: zwei ausbleibende Antworten in Folge, gleich ob Herzschlag, Prüfung oder Fortschritt beim
// Tippen (Abbruch-Balken folgt der Trennung 'remote'); eine Trennung durch das System wirkt weiter sofort.
test('Aussetzer (missed): erst der zweite in Folge baut ab, eine Antwort dazwischen setzt zurück, nur dieselbe Leitung', async () => {
  const r = driver()
  const link = createLinkCore(r.d, () => 'A')
  const events: string[] = []
  link.onDisconnect(() => events.push(String(link.lastDisconnect())))
  await link.ensure()
  const ep = link.epoch()
  assert.equal(link.missed(ep), false, 'erster Aussetzer: Leitung bleibt')
  assert.equal(link.state(), 'connected')
  link.answered() // die Bridge hat doch geantwortet (z. B. Fortschritt)
  assert.equal(link.missed(ep), false, 'nach einer Antwort zählt es wieder als erster')
  assert.equal(link.missed(ep - 1), false, 'ältere Leitung zählt nicht')
  assert.equal(link.state(), 'connected')
  assert.deepEqual(events, [])
  assert.equal(link.missed(ep), true, 'zweiter in Folge: verloren')
  assert.deepEqual([link.state(), link.lastDisconnect(), events], ['idle', 'remote', ['remote']])
  assert.equal(link.missed(ep), false, 'schon abgebaut')
  // Neue Leitung beginnt bei null, auch wenn vorher ein Aussetzer offen war.
  await link.ensure()
  const ep2 = link.epoch()
  assert.equal(link.missed(ep2), false)
  await link.release()
  await link.ensure()
  assert.equal(link.missed(link.epoch()), false, 'Aussetzer der vorigen Leitung zählt nicht mit')
  assert.equal(link.connected(), true)
})

test('Trennung durch das System wirkt sofort, ohne auf einen zweiten Aussetzer zu warten', async () => {
  const r = driver()
  const link = createLinkCore(r.d, () => 'A')
  const events: string[] = []
  link.onDisconnect(() => events.push(String(link.lastDisconnect())))
  await link.ensure()
  r.fire(0)
  assert.deepEqual([link.state(), events], ['idle', ['remote']])
})

test('Aussetzer statt sofort verloren: Herzschlag, Prüfung und Fortschritt zählen über linkCore.missed, nur Senden baut sofort ab', async () => {
  const { readFileSync } = await import('node:fs')
  const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const conn = src('../useBridgeConnection.ts')
  const typing = src('../useTypingProgress.ts')
  assert.match(conn, /missed: bleLinkMissed,/, 'Herzschlag (presenceMonitor)')
  assert.match(conn, /missPending = ev\?\.kind === 'lost' && !bleLinkMissed\(epoch\)\s+if \(missPending\) ev = null/, 'Prüfung über die stehende Leitung')
  assert.match(typing, /uncertain === true && bleLinkConnected\(\)\) bleLinkMissed\(epoch\)/, 'Fortschritt beim Tippen')
  assert.doesNotMatch(typing, /bleLinkLost/)
  // bleLinkLost (sofort) nur noch beim Senden, das danach selbst neu verbindet.
  assert.deepEqual([...conn.matchAll(/bleLinkLost\b/g)].length, 2, 'Import und prepareSend')
  assert.match(conn, /lost: bleLinkLost,\s+listen: \(ms\) =>/)
  assert.match(typing, /if \(ev === 'remote' && storage\.settings\.bridgeTransport === 'ble'\) onLinkLost\(\)/, 'Abbruch-Balken folgt der Trennung')
  assert.match(src('./bleHttp.ts'), /link\.answered\?\.\(\)\s+resolve\(res\)/, 'jede Antwort setzt die Zählung zurück')
})

test('Eigene gegen fremde Trennung: Ruhezeit ist own, Abziehen remote', async () => {
  const r = driver()
  const link = createLinkCore(r.d, () => 'A')
  await link.ensure()
  await link.release()
  assert.equal(link.lastDisconnect(), 'own')
  await link.ensure()
  r.fire(1)
  assert.equal(link.lastDisconnect(), 'remote')
})

test('Verbindungsaufbau stoppt zuerst ein Lauschen (beforeConnect) und nimmt die kurze Frist mit', async () => {
  const r = driver()
  const gate = createScanGate()
  let scanning = false
  const listening = gate.listen(async (stop) => {
    scanning = true
    await stop
    r.log.push('scan gestoppt')
    scanning = false
    return 'x'
  })
  const link = createLinkCore(r.d, () => 'A', { beforeConnect: () => gate.preempt() })
  await link.ensure({ connectTimeoutMs: SEND_DIRECT_CONNECT_MS })
  assert.equal(scanning, false)
  assert.deepEqual(r.log, ['scan gestoppt', `connect A ${SEND_DIRECT_CONNECT_MS}`])
  assert.equal(await listening, null, 'abgebrochenes Lauschen liefert kein Ergebnis')
})

test('Scan-Sperre: kein Lauschen neben Exklusivem, nie zwei zugleich; Exklusives wartet, bis die Suche steht', async () => {
  const gate = createScanGate()
  const order: string[] = []
  let endFirst: () => void = () => {}
  const first = gate.listen(async (stop) => {
    await Promise.race([stop, new Promise<void>((r) => (endFirst = r))])
    await flush()
    order.push('Suche gestoppt')
    return 'A'
  })
  assert.equal(await gate.listen(async () => 'B'), null, 'nicht zwei zugleich')
  const ex = gate.exclusive(async () => {
    order.push('exklusiv')
    assert.equal(await gate.listen(async () => 'C'), null, 'kein Lauschen während Exklusivem')
    return 1
  })
  assert.equal(gate.busy(), true)
  assert.equal(await ex, 1)
  assert.deepEqual(order, ['Suche gestoppt', 'exklusiv'])
  assert.equal(await first, null)
  endFirst()
  assert.equal(gate.busy(), false)
  assert.equal(await gate.listen(async () => 'D'), 'D')
})

test('Scan-Sperre: Suche beim Verbindungsaufbau und Lauschen beim Senden laufen nacheinander, nie zugleich', async () => {
  const gate = createScanGate()
  let active = 0
  let most = 0
  const log: string[] = []
  // Eine Suche des Funkteils (das Plugin kennt nur eine zur Zeit): zählt, wie viele gleichzeitig laufen.
  const radio = async (name: string, ms: number): Promise<string> => {
    active++
    most = Math.max(most, active)
    log.push(`${name} an`)
    await new Promise((r) => setTimeout(r, ms))
    log.push(`${name} aus`)
    active--
    return name
  }
  // Aufbau (z. B. Prüfung im Hintergrund) sucht mit 2+ bekannten Bridges, so wie bridgeTransport select.
  const r = driver()
  const link = createLinkCore(r.d, () => 'A', {
    beforeConnect: () => gate.preempt(),
    select: () => gate.exclusive(() => gate.scan(async () => { await radio('Aufbau-Suche', 20); return 'A' })),
  })
  const connecting = link.ensure()
  await flush()
  // Währenddessen Senden: exklusiv, Lauschen über dieselbe Sperre.
  const sending = gate.exclusive(() => gate.scan(() => radio('Senden-Lauschen', 5)))
  assert.equal(await gate.listen(async () => 'still'), null, 'kein stilles Lauschen während der Aufbau-Suche')
  await Promise.all([connecting, sending])
  assert.equal(most, 1, 'nie zwei Suchen zugleich')
  assert.deepEqual(log, ['Aufbau-Suche an', 'Aufbau-Suche aus', 'Senden-Lauschen an', 'Senden-Lauschen aus'])
  assert.equal(link.state(), 'connected')
  // Ein Fehler in einer Suche gibt die Sperre frei.
  await assert.rejects(gate.scan(async () => { throw new Error('aus') }))
  assert.equal(await gate.scan(async () => 'weiter'), 'weiter')
})

test('Suchen am Funkteil laufen alle über die Scan-Sperre (bridgeTransport, bleLink)', () => {
  const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')
  const transport = src('../bridgeTransport.ts')
  assert.match(transport, /scanGate\.exclusive\(\(\) => scanGate\.scan\(\(\) => selectKnownDevice\(/, 'Suche beim Verbindungsaufbau')
  assert.match(transport, /listen: \(ms\) => scanGate\.scan\(\(\) => s\.listen\(ms, stop\)\)/, 'Lauschen beim Senden')
  const link = src('./bleLink.ts')
  assert.match(link, /scanGate\.exclusive\(\(\) => scanGate\.scan\(chooseBleBridgeNow\)\)/)
  assert.match(link, /scanGate\.exclusive\(\(\) => scanGate\.scan\(\(\) => scanBridgesNow\(/)
})

function finder(script: { seen?: [string, number][]; error?: Error }): KnownFinder & { calls: number } {
  const f = {
    calls: 0,
    async find(_ids: string[], ms: number, onSeen: (id: string) => void, stop: Promise<void>) {
      f.calls++
      if (script.error) throw script.error
      const timers = (script.seen ?? []).map(([id, at]) => setTimeout(() => onSeen(id), at))
      await Promise.race([stop, new Promise((r) => setTimeout(r, ms))])
      for (const t of timers) clearTimeout(t)
    },
  }
  return f
}

test('Lauschen: die zuletzt genutzte gewinnt, nichts gesehen, keine bekannte Bridge, Grund bei Fehlern', async () => {
  assert.deepEqual(await listenForKnown(['A', 'B'], 200, finder({ seen: [['B', 5], ['A', 10]] })), { kind: 'seen', id: 'A' })
  assert.deepEqual(await listenForKnown(['A'], 200, finder({ seen: [['X', 5]] })), { kind: 'none' }, 'fremde Bridge zählt nicht')
  assert.deepEqual(await listenForKnown([], 200, finder({})), { kind: 'noCandidates' })
  assert.deepEqual(await listenForKnown(['A'], 200, finder({ error: new BleSearchError('off') })), { kind: 'failed', reason: 'off' })
  assert.deepEqual(await listenForKnown(['A'], 200, finder({ error: new Error('Web Bluetooth API not available in this browser.') })), { kind: 'failed', reason: 'error' })
  // Früh fertig, sobald die bevorzugte gesehen ist (nicht erst nach ms).
  const t0 = Date.now()
  await listenForKnown(['A'], 5000, finder({ seen: [['A', 5]] }))
  assert.ok(Date.now() - t0 < 1000)
})

/** Zeitgeber mit eigener Uhr, beliebig viele; advance führt fällige aus und lässt Versprechen dazwischen laufen. */
function clock() {
  let now = 0
  let id = 0
  const pending = new Map<number, { fn: () => void; at: number }>()
  return {
    now: () => now,
    timers: {
      set: (fn: () => void, ms: number) => { const h = ++id; pending.set(h, { fn, at: now + ms }); return h },
      clear: (h: unknown) => { pending.delete(h as number) },
    },
    async advance(ms: number) {
      const end = now + ms
      for (;;) {
        await flush()
        const next = [...pending.entries()].sort((a, b) => a[1].at - b[1].at)[0]
        if (!next || next[1].at > end) break
        now = Math.max(now, next[1].at)
        pending.delete(next[0])
        next[1].fn()
      }
      now = Math.max(now, end)
      await flush()
    },
    /** Zeit vergeht innerhalb eines laufenden Auftrags (Antwortfrist), ohne Zeitgeber auszulösen. */
    pass(ms: number) {
      now += ms
    },
  }
}

function monitorRig(o: { state?: LinkState; heartbeat?: () => Promise<boolean>; listen?: () => Promise<ListenResult | null>; busy?: boolean } = {}) {
  const c = clock()
  const log: string[] = []
  const reports: PresenceEvent[] = []
  const rig = { state: o.state ?? 'idle' as LinkState, epoch: 1, busy: o.busy ?? false, misses: 0 }
  const deps: MonitorDeps = {
    linkState: () => rig.state,
    epoch: () => rig.epoch,
    busy: () => rig.busy,
    // Wie linkCore: Eine Antwort setzt die Zählung zurück (bleHttp → answered), die zweite fehlende in Folge baut ab.
    heartbeat: async () => {
      log.push(`herzschlag ${c.now()}`)
      const ok = o.heartbeat ? await o.heartbeat() : true
      if (ok) rig.misses = 0
      else c.pass(HEARTBEAT_TIMEOUT_MS) // die Antwortfrist läuft ab
      return ok
    },
    missed: (ep) => {
      log.push(`aussetzer ${ep} ${c.now()}`)
      if (++rig.misses < MISSES_UNTIL_LOST) return false
      rig.misses = 0
      log.push(`lost ${ep}`)
      rig.state = 'idle'
      return true
    },
    listen: async () => { log.push(`lauschen ${c.now()}`); return o.listen ? o.listen() : { kind: 'seen', id: 'A' } },
    report: (ev) => reports.push(ev),
    timers: c.timers,
    now: c.now,
  }
  return { m: createPresenceMonitor(deps), c, log, reports, rig }
}

test('Herzschlag: alle 5 s über die stehende Leitung, nur solange aktiv', async () => {
  const { m, c, log, reports } = monitorRig({ state: 'connected' })
  await c.advance(20_000)
  assert.deepEqual(log, [], 'inaktiv (Hintergrund, anderer Tab): nichts')
  m.setActive(true)
  await c.advance(11_000)
  assert.deepEqual(log, ['herzschlag 20000', `herzschlag ${20000 + HEARTBEAT_EVERY_MS}`, `herzschlag ${20000 + 2 * HEARTBEAT_EVERY_MS}`])
  assert.ok(reports.every((r) => r.kind === 'connected'))
  m.setActive(false)
  await c.advance(20_000)
  assert.equal(log.length, 3)
})

// Maintainer 2026-12-08: Verbindung gilt erst nach ZWEI aufeinanderfolgenden ausbleibenden Antworten als weg
// (Intervall 5 s, Frist 3 s). Ersetzt „ein Aussetzer = verloren, Abziehen fällt nach ≤ 8 s auf“.
test('Herzschlag: verloren erst beim zweiten Aussetzer in Folge, Abziehen fällt nach ≤ 13 s auf, gleich danach lauschen', async () => {
  let answer = true
  const { m, c, log, reports, rig } = monitorRig({ state: 'connected', heartbeat: async () => answer, listen: async () => ({ kind: 'none' }) })
  m.setActive(true)
  await c.advance(1) // Herzschlag bei 0 beantwortet
  answer = false // gleich danach abgezogen
  await c.advance(9000)
  assert.deepEqual(log.filter((l) => l.startsWith('aussetzer')), ['aussetzer 1 8000'], 'Herzschlag bei 5 s, Frist bis 8 s')
  assert.equal(rig.state, 'connected', 'ein Aussetzer: noch nicht verloren')
  assert.deepEqual(reports.map((r) => r.kind), ['connected'], 'Anzeige bleibt „verbunden“')
  await c.advance(5000)
  // Nächster Herzschlag 5 s nach Beginn des vorigen (bei 10 s), Frist bis 13 s.
  assert.deepEqual(log.filter((l) => l.startsWith('herzschlag')), ['herzschlag 0', 'herzschlag 5000', 'herzschlag 10000'])
  assert.deepEqual(log.filter((l) => l.startsWith('aussetzer') || l.startsWith('lost')), ['aussetzer 1 8000', 'aussetzer 1 13000', 'lost 1'])
  assert.deepEqual(reports.map((r) => r.kind), ['connected', 'lost', 'listened'])
  assert.equal(rig.state, 'idle')
  assert.ok(log.some((l) => l.startsWith('lauschen')), 'gleich gelauscht')
  // Schlimmster Fall (Abziehen direkt nach einem beantworteten Herzschlag): 2 × 5 s + 3 s.
  assert.equal(2 * HEARTBEAT_EVERY_MS + HEARTBEAT_TIMEOUT_MS, 13_000)
  assert.equal(MISSES_UNTIL_LOST, 2)
})

test('Herzschlag: eine Antwort zwischen zwei Aussetzern setzt die Zählung zurück (nie verloren)', async () => {
  const answers = [true, false, true, false, true, false, true]
  const { m, c, log, reports, rig } = monitorRig({ state: 'connected', heartbeat: async () => answers.shift() ?? true })
  m.setActive(true)
  await c.advance(40_000)
  assert.equal(log.filter((l) => l.startsWith('aussetzer')).length, 3)
  assert.equal(log.filter((l) => l.startsWith('lost')).length, 0)
  assert.equal(rig.state, 'connected')
  assert.ok(reports.every((r) => r.kind === 'connected'))
})

test('Herzschlag ohne Antwort, aber die Leitung ist inzwischen eine andere (eigene Trennung, neu verbunden): kein „verloren“', async () => {
  const { m, c, log, reports, rig } = monitorRig({ state: 'connected', heartbeat: async () => { rig.epoch++; return false } })
  m.setActive(true)
  await c.advance(1)
  assert.equal(log.filter((l) => l.startsWith('lost')).length, 0)
  assert.equal(reports.length, 0)
})

test('Lauschen: alle 10 s ohne Leitung, nie während Verbinden, Senden oder Koppeln', async () => {
  const { m, c, log, reports, rig } = monitorRig()
  m.setActive(true)
  await c.advance(25_000)
  assert.deepEqual(log, ['lauschen 0', `lauschen ${LISTEN_EVERY_MS}`, `lauschen ${2 * LISTEN_EVERY_MS}`])
  assert.ok(reports.every((r) => r.kind === 'listened'))
  rig.state = 'connecting'
  await c.advance(15_000)
  assert.equal(log.length, 3, 'kein Lauschen während des Verbindungsaufbaus')
  rig.state = 'idle'
  rig.busy = true
  await c.advance(15_000)
  assert.equal(log.length, 3, 'kein Lauschen während Senden/Koppeln')
  rig.busy = false
  await c.advance(1500)
  assert.equal(log.length, 4)
})

test('Lauschergebnis zählt nicht, wenn inzwischen verbunden wurde; abgebrochenes Lauschen meldet nichts', async () => {
  let rigRef: { state: LinkState } | null = null
  const { m, c, reports, rig } = monitorRig({ listen: async () => { rigRef!.state = 'connected'; return { kind: 'none' } } })
  rigRef = rig
  m.setActive(true)
  await c.advance(1)
  assert.equal(reports.filter((r) => r.kind === 'listened').length, 0)
  const b = monitorRig({ listen: async () => null })
  b.m.setActive(true)
  await b.c.advance(1)
  assert.equal(b.reports.length, 0)
})

test('Nach einer Trennung gleich lauschen, aber nie zwei Suchen dichter als 6 s (Android-Drossel); fremde Suchen zählen mit', async () => {
  const { m, c, log } = monitorRig()
  m.setActive(true)
  await c.advance(1000) // Lauschen bei 0
  m.kick() // z. B. eigene Trennung
  await c.advance(10_000)
  assert.deepEqual(log, ['lauschen 0', 'lauschen 6000'])
  m.noteScan(c.now()) // Senden hat gerade 2 s gesucht
  await c.advance(9000)
  assert.equal(log.length, 2, 'erst 10 s nach der fremden Suche')
  await c.advance(2000)
  assert.equal(log.length, 3)
})

function sendRig(o: { connected?: boolean; check?: boolean[]; listen?: ListenResult; connectError?: Error }) {
  const log: string[] = []
  const checks = [...(o.check ?? [])]
  const s = { connected: o.connected ?? false, epoch: 1 }
  const deps: SendDeps = {
    connected: () => s.connected,
    epoch: () => s.epoch,
    check: async () => { log.push('prüfen'); return checks.shift() ?? true },
    lost: (ep) => { log.push(`lost ${ep}`); s.connected = false; s.epoch++ },
    listen: async (ms) => { log.push(`lauschen ${ms}`); return o.listen ?? { kind: 'seen', id: 'A' } },
    connect: async (id, c) => {
      log.push(`verbinden ${id}${c.timeoutMs ? ` ${c.timeoutMs}` : ''}`)
      if (o.connectError) throw o.connectError
      s.connected = true
    },
    connecting: () => log.push('Verbinde mit Bridge …'),
  }
  return { deps, log }
}

test('Senden, verbunden: kurz prüfen, dann tippen (kein Lauschen, keine Stufe „Verbinde“)', async () => {
  const { deps, log } = sendRig({ connected: true })
  assert.deepEqual(await prepareBleSend(deps), { ok: true })
  assert.deepEqual(log, ['prüfen'])
})

test('Senden, verbunden, aber keine Antwort: Leitung verloren, dann wie ohne Leitung', async () => {
  const { deps, log } = sendRig({ connected: true, check: [false, true] })
  assert.deepEqual(await prepareBleSend(deps), { ok: true })
  assert.deepEqual(log, ['prüfen', 'lost 1', 'Verbinde mit Bridge …', `lauschen ${SEND_LISTEN_MS}`, 'verbinden A', 'prüfen'])
})

test('Senden ohne Leitung, Bridge gefunden: Stufe „Verbinde“, bis 2 s lauschen, verbinden, prüfen', async () => {
  const { deps, log } = sendRig({ listen: { kind: 'seen', id: 'B' } })
  assert.deepEqual(await prepareBleSend(deps), { ok: true })
  assert.deepEqual(log, ['Verbinde mit Bridge …', 'lauschen 2000', 'verbinden B', 'prüfen'])
})

test('Senden ohne Leitung, Bridge nicht gefunden: nach dem Lauschen „nicht gefunden“, kein Verbindungsversuch', async () => {
  const { deps, log } = sendRig({ listen: { kind: 'none' } })
  assert.deepEqual(await prepareBleSend(deps), { ok: false, reason: 'notFound' })
  assert.deepEqual(log, ['Verbinde mit Bridge …', 'lauschen 2000'])
})

test('Senden: keine bekannte Bridge, Bluetooth aus, nicht erlaubt', async () => {
  assert.deepEqual(await prepareBleSend(sendRig({ listen: { kind: 'noCandidates' } }).deps), { ok: false, reason: 'noBridge' })
  assert.deepEqual(await prepareBleSend(sendRig({ listen: { kind: 'failed', reason: 'off' } }).deps), { ok: false, reason: 'off' })
  assert.deepEqual(await prepareBleSend(sendRig({ listen: { kind: 'failed', reason: 'permission' } }).deps), { ok: false, reason: 'permission' })
})

test('Senden: Lauschen geht nicht (Browser) -> direkter Versuch mit kurzer Frist; scheitert er, „nicht gefunden“ statt Absturz', async () => {
  const ok = sendRig({ listen: { kind: 'failed', reason: 'error' } })
  assert.deepEqual(await prepareBleSend(ok.deps), { ok: true })
  assert.ok(ok.log.includes(`verbinden null ${SEND_DIRECT_CONNECT_MS}`))
  const fail = sendRig({ listen: { kind: 'failed', reason: 'unsupported' }, connectError: new NotSentError('Device not found') })
  assert.deepEqual(await prepareBleSend(fail.deps), { ok: false, reason: 'notFound' })
})

test('Verbinden-Fenster („Bridge suchen“): länger lauschen, „Verbinde“ erst nach dem Sehen, Schließen bricht vor dem Verbinden ab', async () => {
  const found = sendRig({ listen: { kind: 'seen', id: 'C' } })
  const r = await prepareBleSend(found.deps, { listenMs: SEARCH_LISTEN_MS, found: () => found.log.push('gesehen') })
  assert.deepEqual(r, { ok: true })
  assert.deepEqual(found.log, ['Verbinde mit Bridge …', `lauschen ${SEARCH_LISTEN_MS}`, 'gesehen', 'verbinden C', 'prüfen'])
  const none = sendRig({ listen: { kind: 'none' } })
  assert.deepEqual(await prepareBleSend(none.deps, { listenMs: SEARCH_LISTEN_MS, found: () => none.log.push('gesehen') }), { ok: false, reason: 'notFound' })
  assert.ok(!none.log.includes('gesehen'), 'nicht gesehen: keine Stufe „Verbinde“')
  const closed = sendRig({ listen: { kind: 'seen', id: 'C' } })
  assert.deepEqual(await prepareBleSend(closed.deps, { cancelled: () => true }), { ok: false, reason: 'cancelled' })
  assert.ok(!closed.log.some((l) => l.startsWith('verbinden')), 'nach dem Schließen nie verbinden')
  // Ohne Angaben bleibt Senden wie bisher.
  assert.equal(SEND_LISTEN_MS, 2000)
})

test('Senden: gefunden, aber Verbinden oder Prüfen scheitert -> „nicht gefunden“; Hintergrund geht als Fehler weiter', async () => {
  assert.deepEqual(await prepareBleSend(sendRig({ connectError: new Error('Connection timeout') }).deps), { ok: false, reason: 'notFound' })
  const noAnswer = sendRig({ check: [false] })
  assert.deepEqual(await prepareBleSend(noAnswer.deps), { ok: false, reason: 'notFound' })
  assert.ok(noAnswer.log.includes('lost 1'))
  await assert.rejects(prepareBleSend(sendRig({ connectError: new SuspendedError() }).deps), SuspendedError)
})

