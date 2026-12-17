// Tests fuer die Fortschrittslogik des Tippens (typingProgress.ts): Live-Meldungen der Bridge,
// Schaetzung ohne Verbindung bzw. mit aelterer Firmware, Anhalten/Fortsetzen/Abbrechen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkBeforeSend, createTypingTracker, endedCleanly, estimateMsPerChar, countChars, formatRemaining, shouldKeepAwake, POLL_LIVE_MS, POLL_RECONNECT_MS } from './typingProgress.ts'
import type { TypingControl, TypingStatus } from './picoTypes.ts'
import { BRIDGE_SEND_TEXT } from '../../../../packages/protocol-core-ui/terms.ts'

const st = (over: Partial<TypingStatus> = {}): TypingStatus => ({ state: 'typing', done: 0, total: 100, delayMs: 10, jobId: 1, lastEnd: 'none', ...over })

/** Bridge-Attrappe mit steuerbarer Uhr. `next` = Antwort der naechsten Abfrage (Status, null oder Fehler). */
function rig(total = 100, delayMs = 10) {
  let now = 10_000
  let next: TypingStatus | null | Error = st({ total })
  const controls: TypingControl[] = []
  let controlAnswer: TypingStatus | null | Error = null
  const tracker = createTypingTracker(
    { total, delayMs },
    {
      now: () => now,
      fetchStatus: async () => {
        if (next instanceof Error) throw next
        return next
      },
      control: async (a) => {
        controls.push(a)
        if (controlAnswer instanceof Error) throw controlAnswer
        return controlAnswer
      },
    },
  )
  return {
    tracker,
    controls,
    advance: (ms: number) => { now += ms },
    answer: (v: TypingStatus | null | Error) => { next = v },
    controlAnswer: (v: TypingStatus | null | Error) => { controlAnswer = v },
  }
}

test('Schaetzung pro Zeichen: Untergrenze 2 USB-Abholungen, darueber Pause + 10 ms', () => {
  assert.equal(estimateMsPerChar(5), estimateMsPerChar(10), 'unter 10 ms wird es nicht schneller')
  assert.ok(estimateMsPerChar(10) >= 20)
  assert.ok(estimateMsPerChar(45) > estimateMsPerChar(10))
  assert.ok(Number.isFinite(estimateMsPerChar(Number.NaN)))
})

test('Zeichen zaehlen wie die Bridge: Umlaute und Emoji je ein Zeichen', () => {
  assert.equal(countChars('äöü€'), 4)
  assert.equal(countChars('a😀b'), 3)
  assert.equal(countChars(''), 0)
})

test('live: Balken folgt den Meldungen der Bridge, Steuerung ist moeglich', async () => {
  const r = rig()
  assert.equal(r.tracker.snapshot().pending, true, 'vor der ersten Antwort noch kein „geschaetzt"-Hinweis')
  r.answer(st({ done: 10 }))
  assert.equal(await r.tracker.poll(), true)
  let s = r.tracker.snapshot()
  assert.equal(s.source, 'live')
  assert.equal(s.pending, false)
  assert.equal(s.phase, 'typing')
  assert.equal(s.done, 10)
  assert.equal(s.canControl, true)
  assert.equal(r.tracker.nextPollInMs(), POLL_LIVE_MS)
  r.advance(500)
  r.answer(st({ done: 35 }))
  await r.tracker.poll()
  s = r.tracker.snapshot()
  assert.equal(s.done, 35)
  assert.ok(s.remainingMs !== null && s.remainingMs > 0)
})

test('live: Restzeit richtet sich nach dem gemessenen Tempo', async () => {
  const r = rig(1000, 10)
  r.answer(st({ total: 1000, done: 0 }))
  await r.tracker.poll()
  // 100 ms pro Zeichen gemessen (deutlich langsamer als die Schaetzung von ~23 ms)
  for (let i = 1; i <= 12; i++) {
    r.advance(500)
    r.answer(st({ total: 1000, done: i * 5 }))
    await r.tracker.poll()
  }
  const s = r.tracker.snapshot()
  const proZeichen = s.remainingMs! / (s.total - s.done)
  assert.ok(proZeichen > 80 && proZeichen < 110, `gemessenes Tempo uebernommen, ist ${proZeichen}`)
})

test('live: zwischen zwei Meldungen laeuft der Balken weiter, behauptet aber nie „fertig"', async () => {
  const r = rig(100, 10)
  r.answer(st({ done: 98 }))
  await r.tracker.poll()
  r.advance(5000)
  const s = r.tracker.snapshot()
  assert.equal(s.phase, 'typing')
  assert.ok(s.done <= 99 && s.fraction < 1)
})

test('fertig: Bridge meldet idle + done → 100 %, keine weitere Abfrage', async () => {
  const r = rig()
  r.answer(st({ done: 50 }))
  await r.tracker.poll()
  r.answer(st({ state: 'idle', done: 100, lastEnd: 'done' }))
  assert.equal(await r.tracker.poll(), false)
  const s = r.tracker.snapshot()
  assert.equal(s.phase, 'done')
  assert.equal(s.fraction, 1)
  assert.equal(s.done, 100)
  assert.equal(s.remainingMs, null)
  assert.equal(s.canControl, false)
})

test('kurzer Text: schon bei der ersten Abfrage fertig', async () => {
  const r = rig(5)
  r.answer(st({ state: 'idle', done: 5, total: 5, lastEnd: 'done' }))
  assert.equal(await r.tracker.poll(), false)
  assert.equal(r.tracker.snapshot().phase, 'done')
})

test('anhalten und weitertippen: Zustand kommt von der Bridge, Balken steht waehrend der Pause', async () => {
  const r = rig()
  r.answer(st({ done: 20 }))
  await r.tracker.poll()
  r.controlAnswer(st({ state: 'paused', done: 21 }))
  assert.equal(await r.tracker.control('pause'), true)
  let s = r.tracker.snapshot()
  assert.equal(s.phase, 'paused')
  assert.equal(s.remainingMs, null)
  r.advance(60_000)
  assert.equal(r.tracker.snapshot().done, 21, 'waehrend der Pause laeuft nichts weiter')
  r.controlAnswer(st({ state: 'typing', done: 21 }))
  assert.equal(await r.tracker.control('resume'), true)
  s = r.tracker.snapshot()
  assert.equal(s.phase, 'typing')
  assert.deepEqual(r.controls, ['pause', 'resume'])
})

test('abbrechen: Phase cancelled, Balken bleibt beim erreichten Stand', async () => {
  const r = rig()
  r.answer(st({ done: 40 }))
  await r.tracker.poll()
  r.controlAnswer(st({ state: 'idle', done: 41, lastEnd: 'cancelled' }))
  assert.equal(await r.tracker.control('cancel'), true)
  const s = r.tracker.snapshot()
  assert.equal(s.phase, 'cancelled')
  assert.equal(s.done, 41)
  assert.ok(s.fraction < 1)
  assert.equal(await r.tracker.poll(), false)
})

test('Steuerung, wenn die Bridge schon fertig ist (409): gilt als fertig', async () => {
  const r = rig()
  r.answer(st({ done: 99 }))
  await r.tracker.poll()
  r.controlAnswer(null)
  assert.equal(await r.tracker.control('pause'), false)
  assert.equal(r.tracker.snapshot().phase, 'done')
})

test('aeltere Firmware (404): Schaetzung aus Zeichenzahl und Tempo, keine Steuerung, endet von selbst', async () => {
  const r = rig(100, 10)
  r.answer(null)
  assert.equal(await r.tracker.poll(), true)
  let s = r.tracker.snapshot()
  assert.equal(s.source, 'estimated')
  assert.equal(s.legacyFirmware, true)
  assert.equal(s.canControl, false)
  assert.equal(await r.tracker.control('cancel'), false)
  assert.deepEqual(r.controls, [], 'aelterer Firmware wird keine Steuerung geschickt')
  r.advance(1000)
  s = r.tracker.snapshot()
  assert.ok(s.done > 20 && s.done < 100, `laeuft geschaetzt weiter, ist ${s.done}`)
  r.advance(60_000)
  assert.equal(await r.tracker.poll(), false)
  assert.equal(r.tracker.snapshot().phase, 'done')
})

test('WLAN verlassen: nach zwei Fehlern Schaetzung ab dem letzten Stand, ruhigeres Abfragen', async () => {
  const r = rig(1000, 10)
  r.answer(st({ total: 1000, done: 100 }))
  await r.tracker.poll()
  r.answer(new Error('offline'))
  await r.tracker.poll()
  assert.equal(r.tracker.snapshot().source, 'live', 'ein einzelner Aussetzer schaltet noch nicht um')
  await r.tracker.poll()
  let s = r.tracker.snapshot()
  assert.equal(s.source, 'estimated')
  assert.equal(s.canControl, false)
  assert.equal(r.tracker.nextPollInMs(), POLL_RECONNECT_MS)
  assert.ok(s.done >= 100)
  r.advance(2000)
  s = r.tracker.snapshot()
  assert.ok(s.done > 150, 'Schaetzung laeuft weiter')
  // Wieder im WLAN: die Bridge-Meldung gilt sofort wieder.
  r.answer(st({ total: 1000, done: 300 }))
  await r.tracker.poll()
  s = r.tracker.snapshot()
  assert.equal(s.source, 'live')
  assert.equal(s.done, 300)
  assert.equal(s.canControl, true)
})

test('angehalten und WLAN verlassen: bleibt angehalten, laeuft nicht geschaetzt weiter', async () => {
  const r = rig()
  r.answer(st({ state: 'paused', done: 30 }))
  await r.tracker.poll()
  r.answer(new Error('offline'))
  await r.tracker.poll()
  await r.tracker.poll()
  r.advance(120_000)
  const s = r.tracker.snapshot()
  assert.equal(s.phase, 'paused')
  assert.equal(s.done, 30)
  // Zurueck im WLAN: die Bridge hat den Auftrag nach ihrem Zeitlimit verworfen.
  r.answer(st({ state: 'idle', done: 30, lastEnd: 'cancelled' }))
  await r.tracker.poll()
  assert.equal(r.tracker.snapshot().phase, 'cancelled')
})

test('langer Text in Teilen: die Gesamtzahl der App gilt, auch wenn die Bridge erst einen Teil kennt', async () => {
  const r = rig(20_000, 10)
  r.answer(st({ total: 16_384, done: 100 }))
  await r.tracker.poll()
  assert.equal(r.tracker.snapshot().total, 20_000)
})

test('neuer Auftrag auf der Bridge (andere jobId): der verfolgte gilt als beendet', async () => {
  const r = rig()
  r.answer(st({ done: 10, jobId: 4 }))
  await r.tracker.poll()
  r.answer(st({ done: 2, jobId: 5 }))
  assert.equal(await r.tracker.poll(), false)
  assert.equal(r.tracker.snapshot().phase, 'done')
})

test('leerer Text: sofort fertig, keine Abfrage noetig', async () => {
  const r = rig(0)
  assert.equal(r.tracker.snapshot().phase, 'done')
  assert.equal(await r.tracker.poll(), false)
})

test('Restzeit lesbar', () => {
  assert.equal(formatRemaining(null), '')
  assert.equal(formatRemaining(400), 'gleich fertig')
  assert.equal(formatRemaining(24_300), 'noch etwa 25 s')
  assert.equal(formatRemaining(125_000), 'noch etwa 2 min')
})

test('Bildschirm bleibt nur an, solange die Bridge nachweislich tippt und die Anzeige offen ist', async () => {
  const r = rig()
  assert.equal(shouldKeepAwake(null, true), false)
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), false, 'vor der ersten Meldung noch nicht')
  r.answer(st({ done: 10 }))
  await r.tracker.poll()
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), true, 'tippt + Live-Meldung + Anzeige offen')
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), false), false, 'Anzeige weggeklickt')
  r.controlAnswer(st({ state: 'paused', done: 11 }))
  await r.tracker.control('pause')
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), false, 'angehalten')
  r.controlAnswer(st({ state: 'typing', done: 11 }))
  await r.tracker.control('resume')
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), true)
  r.answer(new Error('offline'))
  await r.tracker.poll()
  await r.tracker.poll()
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), false, 'keine Verbindung: nur noch geschaetzt')
  r.answer(st({ state: 'idle', done: 100, lastEnd: 'done' }))
  await r.tracker.poll()
  assert.equal(shouldKeepAwake(r.tracker.snapshot(), true), false, 'fertig')
})

test('Bluetooth-Frist beim Tippen: kalkulierte Tippzeit + 120 s ab Annahme, Pause verlängert um ihre Dauer, Ende gibt 120 s', async () => {
  const { createTypingKeepAlive, typingDurationMs, TYPE_PAUSE_TIMEOUT_MS } = await import('./typingKeepAlive.ts')
  const set: (number | null)[] = []
  const k = createTypingKeepAlive((t) => set.push(t))
  const dur = typingDurationMs(1000, 45)
  assert.equal(dur, 1000 * estimateMsPerChar(45))
  k.start(0, 1000, 45)
  assert.equal(set.at(-1), dur + 120_000)
  k.pause(10_000)
  assert.equal(set.at(-1), 10_000 + TYPE_PAUSE_TIMEOUT_MS + (dur - 10_000) + 120_000, 'angehalten: solange die Bridge ihn aufbewahrt')
  k.pause(20_000) // doppelt gemeldet: nichts ändert sich
  assert.equal(set.length, 2)
  k.resume(70_000) // 60 s Pause
  assert.equal(set.at(-1), dur + 60_000 + 120_000)
  k.end(30_000 + dur) // Bridge meldet fertig
  assert.equal(set.at(-1), 30_000 + dur + 120_000)
  k.end(99_999_999) // schon beendet: nichts mehr
  assert.equal(set.length, 4)
})

// Bluetooth-Leitung während des Tippens verloren (Maintainer 2026-12-08): stehen bleiben statt weiterlaufen.
test('Abbruch während des Tippens: Balken bleibt beim gemeldeten Stand stehen, späte Antworten zählen nicht', async () => {
  let now = 0
  let resolveStatus: (v: TypingStatus) => void = () => {}
  const t = createTypingTracker({ total: 100, delayMs: 60 }, {
    now: () => now,
    fetchStatus: () => new Promise<TypingStatus>((r) => (resolveStatus = r)),
    control: async () => null,
  })
  const first = t.poll()
  resolveStatus(st({ done: 40, delayMs: 60, jobId: 7 }))
  await first
  const late = t.poll()
  now += 3000
  assert.equal(t.markLost(), true)
  resolveStatus(st({ done: 90, delayMs: 60, jobId: 7 }))
  assert.equal(await late, false, 'keine weiteren Abfragen')
  const s = t.snapshot()
  assert.equal(s.phase, 'lost')
  assert.ok(s.done >= 40 && s.done < 90, `zuletzt gemeldeter Stand, nicht weitergelaufen: ${s.done}`)
  assert.equal(s.canControl, false)
  assert.equal(t.isFinished(), true)
  now += 60_000
  assert.equal(t.snapshot().done, s.done, 'läuft nicht weiter')
  assert.equal(t.markLost(), false, 'schon verloren')
})

test('Verloren gilt nur während des Tippens: fertig getippt bleibt fertig', async () => {
  const t = createTypingTracker({ total: 10, delayMs: 60 }, {
    now: () => 0,
    fetchStatus: async () => st({ state: 'idle', done: 10, total: 10, lastEnd: 'done' }),
    control: async () => null,
  })
  await t.poll()
  assert.equal(t.snapshot().phase, 'done')
  assert.equal(t.markLost(), false)
  assert.equal(t.snapshot().phase, 'done')
})

// Nach „Verbindung zur Bridge verloren“ (Maintainer 2026-12-08): erneutes Senden fragt erst, ob die Bridge noch tippt,
// sonst hängte die Firmware den neuen Auftrag an (Text doppelt im Zielsystem).
test('Sauber fertig nur, wenn die Bridge das Ende meldet; verloren oder nur geschätzt fertig zählt nicht', async () => {
  const lost = createTypingTracker({ total: 100, delayMs: 60 }, { now: () => 0, fetchStatus: async () => st({ done: 30 }), control: async () => null })
  await lost.poll()
  lost.markLost()
  assert.equal(endedCleanly(lost.snapshot()), false, 'verloren')
  const r = rig(10, 10)
  r.answer(new Error('weg'))
  await r.tracker.poll()
  await r.tracker.poll()
  r.advance(60_000)
  await r.tracker.poll()
  assert.equal(r.tracker.snapshot().phase, 'done')
  assert.equal(endedCleanly(r.tracker.snapshot()), false, 'nur geschätzt fertig')
  const live = rig(10, 10)
  live.answer(st({ state: 'idle', done: 10, total: 10, lastEnd: 'done' }))
  await live.tracker.poll()
  assert.equal(endedCleanly(live.tracker.snapshot()), true)
  const c = rig(10, 10)
  c.answer(st({ state: 'idle', done: 4, total: 10, lastEnd: 'cancelled' }))
  await c.tracker.poll()
  assert.equal(endedCleanly(c.tracker.snapshot()), true, 'abgebrochen gemeldet')
  assert.equal(endedCleanly(null), false)
})

test('Vor dem Senden nach nicht sauber gemeldetem Ende: tippt/pausiert die Bridge noch, nicht senden', async () => {
  let asked = 0
  const ask = (v: TypingStatus | null | Error) => async () => {
    asked++
    if (v instanceof Error) throw v
    return v
  }
  assert.deepEqual(await checkBeforeSend(false, ask(st())), { kind: 'send', settled: true }, 'sauber fertig: nicht fragen')
  assert.equal(asked, 0)
  assert.deepEqual(await checkBeforeSend(true, ask(st({ done: 40, jobId: 7 }))), { kind: 'stillTyping', status: st({ done: 40, jobId: 7 }) })
  assert.equal((await checkBeforeSend(true, ask(st({ state: 'paused' })))).kind, 'stillTyping', 'angehalten')
  assert.deepEqual(await checkBeforeSend(true, ask(st({ state: 'idle', done: 100, lastEnd: 'done' }))), { kind: 'send', settled: true })
  assert.deepEqual(await checkBeforeSend(true, ask(null)), { kind: 'send', settled: true }, 'Firmware ohne Fortschritt')
  assert.deepEqual(await checkBeforeSend(true, ask(new Error('keine Antwort'))), { kind: 'send', settled: false }, 'beim nächsten Mal wieder fragen')
  assert.equal(asked, 5)
})

test('Wieder angehängt: Balken beginnt beim Stand der Bridge, derselbe Auftrag läuft weiter, Steuerung geht', async () => {
  let now = 0
  let answer: TypingStatus = st({ done: 40, total: 100, jobId: 7 })
  const controls: TypingControl[] = []
  const t = createTypingTracker({ total: 100, delayMs: 10, done: 40, jobId: 7 }, {
    now: () => now,
    fetchStatus: async () => answer,
    control: async (a) => {
      controls.push(a)
      return st({ state: 'paused', done: 45, total: 100, jobId: 7 })
    },
  })
  assert.equal(t.snapshot().done, 40, 'nicht bei null')
  await t.poll()
  assert.equal(t.snapshot().phase, 'typing')
  assert.equal(t.snapshot().canControl, true)
  assert.equal(await t.control('pause'), true)
  assert.equal(t.snapshot().phase, 'paused')
  assert.deepEqual(controls, ['pause'])
  // Ein anderer Auftrag auf der Bridge: der angehängte gilt als beendet.
  answer = st({ done: 1, total: 5, jobId: 8 })
  now += 500
  await t.poll()
  assert.equal(t.snapshot().phase, 'done')
})

test('Einsatz, Verbinden-Fenster und Testtext fragen vor dem Senden nach (resumeIfStillTyping vor POST /type)', () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
  const einsatz = read('../components/rebuild/EinsatzView.vue')
  const senden = einsatz.slice(einsatz.indexOf('async function senden()'), einsatz.indexOf('const copied = ref(false)'))
  assert.ok(senden.indexOf('await typing.resumeIfStillTyping()') > senden.indexOf('await prepareSend('), 'erst verbinden')
  assert.ok(senden.indexOf('await typing.resumeIfStillTyping()') < senden.indexOf('await pico.typeText('), 'dann fragen, dann senden')
  assert.match(senden, /BRIDGE_SEND_TEXT\.stillTyping/)
  // Kein Fehler (Maintainer 2026-12-08): „Die Bridge tippt noch.“ steht als Hinweis im Stil der Zustandszeile
  // („Bridge bereit.“, text-base-content/75), nicht rot.
  assert.match(senden, /kind: 'info', text: BRIDGE_SEND_TEXT\.stillTyping/)
  assert.doesNotMatch(senden, /kind: 'err', text: BRIDGE_SEND_TEXT\.stillTyping/)
  assert.match(einsatz, /sendMsg\.kind === 'info' \? 'text-base-content\/75'/)
  assert.match(einsatz, /data-ble-state="ready"/)
  assert.match(einsatz.slice(einsatz.indexOf('data-ble-state="ready"') - 200, einsatz.indexOf('data-ble-state="ready"')), /text-base-content\/75/)
  // Verbinden-Fenster: „An Zielgerät senden“ dort ruft dasselbe senden des Einsatzes.
  assert.match(einsatz, /openBridgeConnect\(senden\)/)
  const dialog = read('../components/BridgeConnectDialog.vue')
  assert.match(dialog.slice(dialog.indexOf('async function sendNow()')), /send\?\.\(\)/)
  const device = read('./usePicoDevice.ts')
  const test = device.slice(device.indexOf('async function sendTest()'))
  assert.ok(test.indexOf('resumeIfStillTyping()') > 0 && test.indexOf('resumeIfStillTyping()') < test.indexOf('client.typeText('))
  assert.equal(BRIDGE_SEND_TEXT.stillTyping, 'Die Bridge tippt noch.')
})

test('Testtext: „Die Bridge tippt noch.“ als Hinweis im selben Stil wie beim Senden im Einsatz, nicht rot', () => {
  // Maintainer 2026-12-09: wie im Einsatz (vorige Prüfung), kein „Senden fehlgeschlagen: …“.
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
  const device = read('./usePicoDevice.ts')
  const test = device.slice(device.indexOf('async function sendTest()'))
  assert.match(test, /if \(await typingProgress\.resumeIfStillTyping\(\)\) return \{ ok: false, stillTyping: true \}/)
  const sheet = read('../components/settings/bridge/BridgeTestTextSheet.vue')
  assert.match(sheet, /r\.stillTyping\s*\?\s*\{ kind: 'info', text: BRIDGE_SEND_TEXT\.stillTyping \}/)
  assert.match(sheet, /msg\.kind === 'info' \? 'text-base-content\/75' : 'text-error'/)
  // dieselbe Klasse wie die Meldung beim Senden im Einsatz
  assert.match(read('../components/rebuild/EinsatzView.vue'), /sendMsg\.kind === 'info' \? 'text-base-content\/75'/)
})
