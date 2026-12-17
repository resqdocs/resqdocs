// Läuft mit:  node --test --experimental-strip-types
//
// Zustandsautomat der Bluetooth-Verbindung (linkCore.ts) gegen eine nachgebaute Funkschicht, als Tabelle von
// Abläufen. Dazu die Zuordnung „erreichbar“ (bleReachability.ts) und die Fehler von „Bridge suchen“.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLinkCore, NotSentError, SuspendedError, type BleDriver } from './linkCore.ts'
import { bleCheckStep, nextPresence, presenceReachable, type BlePresence, type PresenceEvent } from './bleReachability.ts'
import { classifyBleSearchError, bleSearchMessage } from './bleSearchError.ts'
import { createBleHttpAdapter, BleUncertainError } from './bleHttp.ts'

/**
 * Nachgebaute Funkschicht wie das System: merkt sich Trennungs-Rückrufe je Verbindung (Tests lösen sie „spät“ aus).
 * disconnect trennt wirklich: Die bestehende Verbindung zum Gerät ist weg und meldet sich ab (wie das Plugin), auch
 * wenn sie zu einem neueren Versuch gehört. Ein aufgegebener Aufbau, der noch fertig wird, steht danach.
 */
function fakeDriver() {
  const log: string[] = []
  const disconnectCbs: (() => void)[] = []
  const live = new Map<string, number>() // Gerät -> Nummer der bestehenden Verbindung
  let frameCb: ((f: Uint8Array) => void) | null = null
  let gate: Promise<void> | null = null
  let releaseGate: (() => void) | null = null
  const driver: BleDriver = {
    async connect(id, onDisc) {
      const n = disconnectCbs.length
      log.push(`connect ${id}`)
      disconnectCbs.push(onDisc)
      if (gate) await gate
      live.set(id, n)
    },
    async startNotifications(_id, cb) { frameCb = cb },
    async mtu() { return 185 },
    async write(id, f) {
      if (!live.has(id)) throw new Error('nicht verbunden')
      log.push(`write ${id} ${f.length}`)
    },
    async disconnect(id) {
      log.push(`disconnect ${id}`)
      const n = live.get(id)
      if (n === undefined) return
      live.delete(id)
      disconnectCbs[n]()
    },
  }
  return {
    driver,
    log,
    /** Trennungs-Rückruf der n-ten Verbindung (0 = erste) auslösen, wie es das System später tut. */
    fireDisconnect: (n: number) => {
      for (const [id, k] of live) if (k === n) live.delete(id)
      disconnectCbs[n]()
    },
    isLive: (id: string) => live.has(id),
    frame: (f: Uint8Array) => frameCb?.(f),
    holdConnect: () => { gate = new Promise((r) => { releaseGate = r }) },
    openConnect: () => { releaseGate?.(); gate = null },
  }
}

/** Zeitgeber mit eigener Uhr (IdleRelease hält höchstens einen). */
const manualTimers = () => {
  let clock = 0
  let pending: { fn: () => void; at: number } | null = null
  const run = (): void => {
    const p = pending
    pending = null
    p?.fn()
  }
  return {
    now: () => clock,
    timers: {
      set: (fn: () => void, ms: number) => (pending = { fn, at: clock + ms }),
      clear: (h: unknown) => { if (pending === h) pending = null },
    },
    /** Bis zum nächsten Zeitgeber vorspulen und ihn auslösen. */
    fire: () => {
      if (!pending) return
      clock = Math.max(clock, pending.at)
      run()
    },
    advance: (ms: number) => {
      clock += ms
      while (pending && pending.at <= clock) run()
    },
    pendingAt: () => pending?.at ?? null,
  }
}

type Step = (ctx: { link: ReturnType<typeof createLinkCore>; d: ReturnType<typeof fakeDriver>; t: ReturnType<typeof manualTimers>; dev: { id: string | null } }) => Promise<void> | void

const cases: { name: string; steps: Step[]; expect: { state: string; lastDisconnect: string | null; connected: boolean } }[] = [
  {
    name: 'verbinden',
    steps: [async ({ link }) => { await link.ensure() }],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Bridge trennt (abgezogen): remote',
    steps: [async ({ link }) => { await link.ensure() }, ({ d }) => d.fireDisconnect(0)],
    expect: { state: 'idle', lastDisconnect: 'remote', connected: false },
  },
  {
    name: 'Ruhezeit trennt: own',
    steps: [async ({ link }) => { await link.ensure(); link.idle() }, async ({ t, link }) => { t.fire(); await link.release() }],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'später Rückruf der vorigen Verbindung zum SELBEN Gerät trennt die neue nicht',
    steps: [
      async ({ link }) => { await link.ensure(); await link.release() },
      async ({ link }) => { await link.ensure() },
      ({ d }) => d.fireDisconnect(0), // Rückruf der ersten Verbindung kommt erst jetzt
    ],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Hintergrund: trennt (own), kein Neuverbinden',
    steps: [async ({ link }) => { await link.ensure(); await link.suspend() }, async ({ link }) => { await assert.rejects(link.ensure(), SuspendedError) }],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'zurück im Vordergrund: Auftrag verbindet wieder',
    steps: [async ({ link }) => { await link.ensure(); await link.suspend(); link.resume(); await link.ensure() }],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Hintergrundprüfung (passive) ohne Verbindung baut keine auf',
    steps: [async ({ link }) => { await assert.rejects(link.ensure({ passive: true }), NotSentError) }],
    expect: { state: 'idle', lastDisconnect: null, connected: false },
  },
  {
    name: 'Freigeben während des Verbindens: überholte Verbindung wird abgebaut, kein Rest',
    steps: [
      async ({ link, d }) => {
        d.holdConnect()
        const p = link.ensure()
        await new Promise((r) => setTimeout(r, 0))
        const rel = link.release()
        d.openConnect()
        await assert.rejects(p)
        await rel
      },
    ],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'Wechsel auf WLAN: Verbindung freigegeben (own), nicht neu verbunden',
    steps: [async ({ link }) => { await link.ensure(); await link.release() }],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'andere Bridge gewählt: alte freigegeben, neue verbunden, späte Rückrufe der alten ohne Wirkung',
    steps: [
      async ({ link }) => { await link.ensure() },
      async ({ link, dev }) => { dev.id = 'B'; assert.equal(link.connected(), false, 'alte Bridge zählt nicht'); await link.ensure() },
      ({ d }) => d.fireDisconnect(0), // Rückruf der Verbindung zu A
    ],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Bridge trennt, dann neuer Auftrag: verbindet wieder (remote wird gelöscht)',
    steps: [async ({ link }) => { await link.ensure() }, ({ d }) => d.fireDisconnect(0), async ({ link }) => { await link.ensure() }],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Hintergrund während des Verbindens: kein Rest, kein Neuverbinden',
    steps: [
      async ({ link, d }) => {
        d.holdConnect()
        const p = link.ensure()
        await new Promise((r) => setTimeout(r, 0))
        const s = link.suspend()
        d.openConnect()
        await assert.rejects(p)
        await s
        await assert.rejects(link.ensure(), SuspendedError)
      },
    ],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'Bridge trennt noch während des Verbindens: nie „verbunden“ auf toter Leitung',
    steps: [
      async ({ link, d }) => {
        d.holdConnect()
        const p = link.ensure()
        await new Promise((r) => setTimeout(r, 0))
        d.fireDisconnect(0) // Gerät meldet Trennung, bevor der Aufbau fertig ist
        d.openConnect()
        await assert.rejects(p)
      },
    ],
    expect: { state: 'idle', lastDisconnect: 'remote', connected: false },
  },
  {
    name: 'Hintergrund, während ein Auftrag auf das Freigeben wartet: kein Verbindungsaufbau danach',
    steps: [
      async ({ link, d }) => {
        await link.ensure()
        const rel = link.release()
        const p = link.ensure() // wartet das Freigeben ab
        void link.suspend()
        await rel
        await assert.rejects(p, SuspendedError)
        assert.equal(d.log.filter((l) => l.startsWith('connect')).length, 1, 'nicht neu verbunden')
      },
    ],
    expect: { state: 'idle', lastDisconnect: 'own', connected: false },
  },
  {
    name: 'überholter Verbindungsaufbau wird nicht weiterbenutzt: nächster Auftrag verbindet frisch',
    steps: [
      async ({ link, d }) => {
        d.holdConnect()
        const first = link.ensure()
        await new Promise((r) => setTimeout(r, 0))
        await link.release() // z. B. Wechsel des Wegs und zurück
        const second = link.ensure()
        await new Promise((r) => setTimeout(r, 0))
        d.openConnect()
        await assert.rejects(first)
        await second
        assert.equal(d.log.filter((l) => l.startsWith('connect')).length, 2, 'zweiter, frischer Aufbau')
      },
    ],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
  {
    name: 'Hintergrund mitten im Auftrag: erst danach getrennt; zurück vorher: bleibt verbunden',
    steps: [
      async ({ link }) => {
        await link.ensure()
        const done = link.hold()
        void link.suspend()
        assert.equal(link.state(), 'connected', 'laufender Auftrag wird nicht abgeschnitten')
        done()
        assert.equal(link.state(), 'releasing')
        link.resume()
        await link.ensure()
        const done2 = link.hold()
        void link.suspend()
        link.resume() // Kontrollzentrum o. Ä. war nur kurz: kein Trennen
        done2()
      },
    ],
    expect: { state: 'connected', lastDisconnect: null, connected: true },
  },
]

for (const c of cases) {
  test(`Verbindung: ${c.name}`, async () => {
    const d = fakeDriver()
    const t = manualTimers()
    const dev = { id: 'A' as string | null }
    const link = createLinkCore(d.driver, () => dev.id, { timers: t.timers, now: t.now })
    for (const s of c.steps) await s({ link, d, t, dev })
    assert.deepEqual({ state: link.state(), lastDisconnect: link.lastDisconnect(), connected: link.connected() }, c.expect)
  })
}

test('Verbindung: Ruhezeit trennt nie mitten in einem Auftrag; Neuverbinden wartet ein laufendes Freigeben ab', async () => {
  const d = fakeDriver()
  const t = manualTimers()
  const link = createLinkCore(d.driver, () => 'A', { timers: t.timers, now: t.now })
  await link.ensure()
  link.idle()
  const done = link.hold() // Hintergrundprüfung läuft
  t.advance(120_000)
  assert.equal(link.state(), 'connected')
  done()
  assert.equal(link.state(), 'releasing')
  await link.ensure() // wartet das Freigeben ab, verbindet dann neu
  assert.equal(link.state(), 'connected')
  assert.deepEqual(d.log.filter((l) => !l.startsWith('write')), ['connect A', 'disconnect A', 'connect A'])
})

/** Verbindung mit Uhr und nachgebauter Funkschicht. */
function rig(o: { select?: () => Promise<string | null> } = {}) {
  const d = fakeDriver()
  const t = manualTimers()
  const dev = { id: 'A' as string | null }
  const link = createLinkCore(d.driver, () => dev.id, { timers: t.timers, now: t.now, ...(o.select ? { select: o.select } : {}) })
  return { d, t, dev, link }
}

test('Hintergrund, während ein Auftrag endet (erst idle(), dann Ende, wie bleHttp): trotzdem sofort getrennt', async () => {
  const { link, d } = rig()
  await link.ensure()
  const done = link.hold()
  const suspended = link.suspend() // „pause“: App wirklich im Hintergrund
  link.idle() // Auftrag fertig: echte Aktivität
  done()
  await suspended
  assert.equal(link.state(), 'idle')
  assert.equal(link.lastDisconnect(), 'own')
  assert.equal(d.isLive('A'), false, 'Bridge ist für andere Handys frei')
})

test('Zurück aus dem App-Umschalter, bevor die Hintergrundprüfung fertig war: Frist läuft wieder (Randfall 4)', async () => {
  const { link, t } = rig()
  await link.ensure()
  const done = link.hold() // Hintergrundprüfung (passive) läuft, setzt die Frist nicht
  void link.suspend()
  link.resume()
  done()
  assert.equal(link.state(), 'connected')
  assert.notEqual(t.pendingAt(), null, 'Zeitgeber läuft wieder')
  t.advance(120_000)
  assert.equal(link.lastDisconnect(), 'own')
  assert.notEqual(link.state(), 'connected')
})

test('Zurück nach langer Zeit im Hintergrund mit laufendem Auftrag: Frist schon um, direkt nach dem Auftrag getrennt', async () => {
  const { link, t } = rig()
  await link.ensure()
  link.idle()
  const done = link.hold()
  void link.suspend()
  t.advance(200_000)
  link.resume()
  assert.equal(link.state(), 'connected', 'nicht mitten im Auftrag')
  done()
  assert.notEqual(link.state(), 'connected')
})

test('Tippen: getrennt erst kalkulierte Tippzeit + 120 s nach der Annahme; Fortschrittsabfragen verlängern nicht', async () => {
  const { link, t } = rig()
  await link.ensure()
  link.idle() // POST /type angenommen (t = 0)
  link.keepUntil(60_000 + 120_000) // 60 s Tippen + 120 s
  for (let s = 0; s < 179; s++) {
    t.advance(1000)
    const done = link.hold() // Fortschrittsabfrage: hält nur, solange sie läuft
    done()
  }
  assert.equal(link.state(), 'connected', 'nach 179 s noch verbunden')
  const poll = link.hold() // Abfrage läuft genau beim Ablauf
  t.advance(2000)
  assert.equal(link.state(), 'connected', 'nie mitten in einer Abfrage')
  poll()
  assert.notEqual(link.state(), 'connected')
  assert.equal(link.lastDisconnect(), 'own')
})

test('Tippen läuft weiter, App war im Hintergrund: Neuverbinden für den Fortschritt, die Tippfrist gilt weiter', async () => {
  const { link, t } = rig()
  await link.ensure()
  link.idle()
  link.keepUntil(300_000)
  await link.suspend()
  assert.equal(link.state(), 'idle', 'im Hintergrund freigegeben')
  t.advance(10_000)
  link.resume()
  const done = link.hold()
  await link.ensure() // Fortschrittsabfrage verbindet aktiv neu
  done()
  assert.equal(link.deadline(), 300_000)
  t.advance(289_000)
  assert.equal(link.state(), 'connected')
  t.advance(1000)
  assert.notEqual(link.state(), 'connected')
})

test('Neuer Verbindungsaufbau zum selben Gerät, während ein aufgegebener noch läuft: das Aufräumen des alten trennt den neuen nicht (Randfall 3)', async () => {
  const { link, d } = rig()
  d.holdConnect()
  const first = link.ensure() // Aufbau 1 hängt (z. B. Bridge bootet)
  await new Promise((r) => setTimeout(r, 0))
  await link.release() // z. B. Wechsel auf WLAN und zurück
  d.openConnect() // ... Aufbau 1 wird doch noch fertig, kurz nachdem ein neuer begonnen hat
  const second = link.ensure()
  await assert.rejects(first)
  await second
  assert.equal(link.state(), 'connected')
  assert.equal(link.lastDisconnect(), null)
  assert.equal(d.isLive('A'), true, 'die neue Verbindung steht wirklich')
  const http = createBleHttpAdapter(link)
  void http // Schreiben über die neue Verbindung geht:
  await link.write(new Uint8Array([1]))
})

test('Neuer Aufbau beginnt, bevor der aufgegebene fertig ist: wartet ihn ab, dann eine saubere Verbindung', async () => {
  const { link, d } = rig()
  d.holdConnect()
  const first = link.ensure()
  await new Promise((r) => setTimeout(r, 0))
  await link.release()
  const second = link.ensure() // beginnt, während Aufbau 1 noch hängt
  await new Promise((r) => setTimeout(r, 0))
  d.openConnect()
  await assert.rejects(first)
  await second
  assert.equal(link.state(), 'connected')
  assert.equal(d.isLive('A'), true)
  assert.deepEqual(d.log.filter((l) => !l.startsWith('write')), ['connect A', 'disconnect A', 'disconnect A', 'connect A'])
})

test('Freigeben, während der Aufbau noch das Gerät sucht (select offen): der nächste Auftrag verbindet wieder', async () => {
  let finishSelect: (v: string | null) => void = () => {}
  let calls = 0
  const { link, d } = rig({ select: () => (++calls === 1 ? new Promise((r) => (finishSelect = r)) : Promise.resolve('A')) })
  const first = link.ensure().catch((e) => e)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(link.state(), 'connecting')
  await link.release() // z. B. „Bridge koppeln“ während einer Suche, Bridge wechseln
  finishSelect('A')
  assert.ok((await first) instanceof NotSentError)
  assert.equal(link.state(), 'idle')
  await link.ensure() // neuer Auftrag
  assert.equal(link.state(), 'connected')
  assert.equal(d.isLive('A'), true)
  await link.release() // Freigeben wirkt wieder (kein altes, erfülltes Freigeben bleibt stehen)
  assert.equal(link.state(), 'idle')
  assert.equal(d.isLive('A'), false)
})

test('Hintergrund während des Aufbaus ohne Auftrag (select offen): nach der Rückkehr verbindet jeder Auftrag wieder', async () => {
  let finish: (v: string | null) => void = () => {}
  let n = 0
  const { link } = rig({ select: () => (++n === 1 ? new Promise((r) => (finish = r)) : Promise.resolve('A')) })
  const p = link.ensure().catch(() => null) // Verbinden ohne hold (connectTo)
  await new Promise((r) => setTimeout(r, 0))
  void link.suspend() // App geht in den Hintergrund
  finish('A')
  await p
  link.resume()
  const results: string[] = []
  for (let i = 0; i < 3; i++) results.push(await link.ensure().then(() => 'ok', (e) => (e as Error).message))
  assert.deepEqual(results, ['ok', 'ok', 'ok'])
  assert.equal(link.state(), 'connected')
})

test('Bekannte Bridges: select wählt das Gerät; findet es keins, kein Verbindungsversuch und „nichts gesendet“', async () => {
  let pick: string | null = 'B'
  const r = rig({ select: async () => pick })
  r.dev.id = 'B' // bridgeTransport merkt sich das gewählte Gerät
  await r.link.ensure()
  assert.deepEqual(r.d.log, ['connect B'])
  await r.link.release()
  pick = null
  await assert.rejects(r.link.ensure(), NotSentError)
  assert.deepEqual(r.d.log, ['connect B', 'disconnect B'])
  assert.equal(r.link.state(), 'idle')
})

test('Verbindung: Schreiben ohne Verbindung meldet „nichts gesendet“', async () => {
  const d = fakeDriver()
  const link = createLinkCore(d.driver, () => 'A')
  await assert.rejects(link.write(new Uint8Array([1])), (e: unknown) => (e as { notSent?: boolean }).notSent === true)
})

test('Verbindung: Rahmen einer älteren Verbindung gehen nicht an laufende Aufträge', async () => {
  const d = fakeDriver()
  const link = createLinkCore(d.driver, () => 'A')
  const got: number[] = []
  link.onFrame((f) => got.push(f[0]))
  await link.ensure()
  d.frame(new Uint8Array([1]))
  await link.release()
  d.frame(new Uint8Array([2])) // spät eintreffender Rahmen der getrennten Verbindung
  assert.deepEqual(got, [1])
})

// Neue Regel (Maintainer 2026-12-08): Ohne Leitung kommt der Stand aus dem Lauschen, nicht mehr aus „eigene Trennung
// behält erreichbar“. Eigene Trennung heißt bis zum Lauschen „bereit“ (die Bridge wirbt gleich wieder), Trennung durch
// die Bridge bzw. ein ausbleibender Herzschlag „nicht gefunden“. „erreichbar“ ist nur die stehende Leitung.
test('Erreichbar (Tabelle): eigene Trennung heißt bereit bis zum Lauschen, Trennung durch die Bridge nicht gefunden', () => {
  const rows: [Parameters<typeof bleCheckStep>[0], string][] = [
    [{ ble: false, force: false, connected: false }, 'active'],
    [{ ble: true, force: true, connected: false }, 'active'],
    [{ ble: true, force: false, connected: true }, 'passive'],
    [{ ble: true, force: false, connected: false }, 'presence'],
  ]
  for (const [inp, out] of rows) assert.equal(bleCheckStep(inp), out, JSON.stringify(inp))
  const next: [BlePresence, PresenceEvent, boolean, BlePresence][] = [
    ['connected', { kind: 'released' }, false, 'ready'],
    ['connected', { kind: 'lost' }, false, 'notFound'],
    ['ready', { kind: 'listened', result: { kind: 'none' } }, false, 'notFound'],
    ['notFound', { kind: 'listened', result: { kind: 'seen', id: 'A' } }, false, 'ready'],
    ['unknown', { kind: 'listened', result: { kind: 'noCandidates' } }, false, 'noBridge'],
  ]
  for (const [prev, ev, linked, out] of next) assert.equal(nextPresence(prev, ev, linked), out, JSON.stringify([prev, ev]))
  assert.deepEqual((['unknown', 'connected', 'ready', 'notFound', 'noBridge'] as const).map(presenceReachable), [null, true, false, false, false])
})

test('Bridge suchen: Fehler je Grund, „anderes Handy verbunden?“ nur wenn nichts gefunden', () => {
  const rows: [string, string][] = [
    ['requestDevice cancelled.', 'cancelled'],
    ['No device found.', 'notFound'],
    ['BLE permission denied', 'permission'],
    ['Permission denied.', 'permission'],
    ['Bluetooth LE not enabled.', 'off'],
    ['BLE unsupported', 'unsupported'],
    ['Bluetooth is not supported on this device', 'unsupported'],
    ['irgendwas', 'error'],
  ]
  for (const [msg, reason] of rows) assert.equal(classifyBleSearchError(msg), reason, msg)
  const t = { bleNotFound: 'NF', bleSearchCancelled: 'C', bleSearchOff: 'O', bleSearchPermission: 'P', bleSearchUnsupported: 'U', bleSearchError: 'E' }
  assert.equal(bleSearchMessage('notFound', t), 'NF')
  for (const r of ['cancelled', 'off', 'permission', 'unsupported', 'error'] as const) assert.notEqual(bleSearchMessage(r, t), 'NF', r)
})

test('Senden über den Zustandsautomaten: im Hintergrund keine Nachfrage, sondern „unklar“; nichts gesendet heißt nicht „unklar“', async () => {
  const d = fakeDriver()
  const link = createLinkCore(d.driver, () => 'A')
  // Antwort nie; nach dem letzten Rahmen geht die App in den Hintergrund.
  const origWrite = d.driver.write
  d.driver.write = async (id, f) => {
    await origWrite(id, f)
    if (f[0] & 0x02) void link.suspend()
  }
  const http = createBleHttpAdapter(link)
  await assert.rejects(http.post('ble://bridge/type', { text: 'abc' }, { readTimeout: 30 }), (e: unknown) => e instanceof BleUncertainError)
  assert.equal(d.log.filter((l) => l.startsWith('connect')).length, 1, 'kein Neuverbinden im Hintergrund')
  // Vordergrund, aber die Verbindung ist schon weg, bevor der (einzige) Rahmen gesendet wird: sicher nichts angekommen.
  link.resume()
  const d2 = fakeDriver()
  const link2 = createLinkCore(d2.driver, () => 'A')
  const http2 = createBleHttpAdapter({ ...link2, ensure: async () => ({ maxFrame: 512 }) })
  await assert.rejects(http2.get('ble://bridge/health', { readTimeout: 30 }), (e: unknown) => !(e instanceof BleUncertainError))
})

test('Bekannte Bluetooth-Bridges: eine direkt, mehrere kurz suchen; zuletzt genutzte zuerst; keine sichtbar: Auswahl', async () => {
  const { bleCandidates, selectKnownDevice } = await import('./knownDevices.ts')
  assert.deepEqual(bleCandidates('B', [{ bleDeviceId: 'A' }, {}, { bleDeviceId: 'B' }, { bleDeviceId: 'C' }]), ['B', 'A', 'C'])
  assert.deepEqual(bleCandidates(null, []), [])
  const finder = (appear: [string, number][], fail = false) => ({
    calls: 0,
    async find(ids: string[], ms: number, onSeen: (id: string) => void, stop: Promise<void>) {
      this.calls++
      if (fail) throw new Error('Suche geht nicht')
      const timers = appear.map(([id, at]) => setTimeout(() => onSeen(id), at))
      await Promise.race([stop, new Promise((r) => setTimeout(r, Math.min(ms, 60)))])
      timers.forEach(clearTimeout)
    },
  })
  const none = finder([])
  assert.equal(await selectKnownDevice([], none), null)
  assert.equal(await selectKnownDevice(['A'], none), 'A', 'eine bekannte: direkt verbinden, ohne Suche')
  assert.equal(none.calls, 0)
  assert.equal(await selectKnownDevice(['A', 'B'], finder([['B', 1]])), 'B', 'die sichtbare, auch wenn nicht zuletzt genutzt')
  assert.equal(await selectKnownDevice(['A', 'B'], finder([['B', 1], ['A', 5]])), 'A', 'beide fast gleichzeitig: zuletzt genutzte')
  assert.equal(await selectKnownDevice(['A', 'B'], finder([['X', 1]])), null, 'fremde Bridge wird nie ohne Auswahl verbunden')
  assert.equal(await selectKnownDevice(['A', 'B'], finder([], true)), 'A', 'Suche geht nicht: zuletzt genutzte direkt')
})
