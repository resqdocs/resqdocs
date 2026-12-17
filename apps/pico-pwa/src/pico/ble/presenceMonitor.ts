// presenceMonitor.ts — Herzschlag und Lauschen über Bluetooth, nur solange es jemand sieht (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08. Aktiv nur bei sichtbarer App im Einsatz-Tab und auf der Seite Einstellungen > Bridge
// (setActive aus useBridgeConnection.ts); im Hintergrund nie eine Suche.
//   - Leitung steht: Herzschlag alle 5 s ab Beginn des vorigen (passive Health, Antwortfrist 3 s). Bleibt die Antwort
//     aus und steht dieselbe Leitung noch, zählt das als Aussetzer (missed, linkCore.ts); verloren ist sie erst beim
//     zweiten Aussetzer in Folge (Maintainer 2026-12-08). Ein Abziehen fällt so nach höchstens etwa 13 s auf
//     (5 s bis zum Herzschlag, 3 s Frist, 5 s ab dessen Beginn bis zum nächsten mit wieder 3 s Frist; vorher 8 s mit
//     einem Aussetzer, überholt). Eine Trennung durch das System wirkt weiter sofort (onBleLinkEvent). Der Herzschlag
//     ist passiv: Er verlängert die 120-s-Ruhefrist nicht. Die Firmware bedient Bluetooth auch während des Tippens
//     (loop: serveBle, dann höchstens ein Zeichen), darum gilt ein ausbleibender Herzschlag auch dann.
//   - Leitung getrennt: alle 10 s für 2 s lauschen, ohne zu verbinden. Nie während eines Verbindungsaufbaus, Sendens
//     oder Koppelns (busy, scanGate.ts). Nach einer Trennung (kick) sofort, damit der Stand gleich stimmt.
//   - Fremde Suchen (Senden, Koppeln) zählen mit (noteScan): Android drosselt Apps, die öfter als 5-mal in 30 s eine
//     Suche starten (dann liefert die Suche still nichts). So bleibt es bei etwa einer Suche je 10 s.
import type { IdleTimers } from './idleRelease.ts'
import type { LinkState } from './linkCore.ts'
import type { ListenResult } from './knownDevices.ts'
import type { PresenceEvent } from './bleReachability.ts'

export const HEARTBEAT_EVERY_MS = 5000
export const HEARTBEAT_TIMEOUT_MS = 3000
export const LISTEN_EVERY_MS = 10000
export const LISTEN_MS = 2000
/** Mindestabstand zwischen zwei Suchen, auch nach Tabwechsel oder Trennung (höchstens 5 in 30 s). */
export const MIN_LISTEN_GAP_MS = 6000
/** Solange etwas anderes das Funkteil braucht (Verbinden, Senden, Koppeln): so oft nachsehen, ob es fertig ist. */
const BUSY_RETRY_MS = 1000

export interface MonitorDeps {
  linkState(): LinkState
  /** Epoche der Leitung (linkCore.epoch): Gehört ein ausbleibender Herzschlag noch zur selben Leitung? */
  epoch(): number
  /** Senden, Koppeln oder „Bridge suchen“ läuft (scanGate.busy). */
  busy(): boolean
  /** Passive Health über die stehende Leitung; true = die Bridge hat geantwortet. */
  heartbeat(): Promise<boolean>
  /** Aussetzer melden (linkCore.missed); nur für diese Epoche. true = die Leitung gilt jetzt als verloren (zweiter in
   *  Folge) und ist abgebaut. */
  missed(epoch: number): boolean
  /** Lauschen (scanGate.listen); null = nicht gelauscht oder abgebrochen. */
  listen(ms: number): Promise<ListenResult | null>
  report(ev: PresenceEvent): void
  timers: IdleTimers
  now(): number
}

export function createPresenceMonitor(d: MonitorDeps) {
  let active = false
  let gen = 0
  let timer: unknown = null
  let running = false
  let nextHeartbeat = 0
  let nextListen = 0
  let lastScanAt = -Infinity

  /** Frühestens jetzt, aber nie näher als MIN_LISTEN_GAP_MS an der letzten Suche (Android-Drossel). */
  function earliestListen(): number {
    return Math.max(d.now(), lastScanAt + MIN_LISTEN_GAP_MS)
  }

  function clear(): void {
    if (timer !== null) d.timers.clear(timer)
    timer = null
  }

  function schedule(g: number, ms: number): void {
    if (!active || g !== gen) return
    clear()
    timer = d.timers.set(() => {
      timer = null
      void tick(g)
    }, Math.max(0, ms))
  }

  async function heartbeat(): Promise<void> {
    const ep = d.epoch()
    const started = d.now()
    let ok = false
    running = true
    try {
      ok = await d.heartbeat()
    } catch {
      ok = false
    } finally {
      running = false
    }
    // Takt ab Beginn: Nach einem Aussetzer (3 s Frist) folgt der nächste Herzschlag 2 s später, nicht erst nach 5 s.
    nextHeartbeat = started + HEARTBEAT_EVERY_MS
    if (ok) d.report({ kind: 'connected' })
    else if (d.linkState() === 'connected' && d.epoch() === ep && d.missed(ep)) {
      // Gleiche Leitung, zweimal in Folge keine Antwort: abgezogen oder außer Reichweite. Gleich danach lauschen.
      d.report({ kind: 'lost' })
      nextListen = earliestListen()
    }
  }

  async function listen(): Promise<void> {
    const started = d.now()
    lastScanAt = started
    nextListen = started + LISTEN_EVERY_MS
    let r: ListenResult | null = null
    running = true
    try {
      r = await d.listen(LISTEN_MS)
    } catch {
      r = null
    } finally {
      running = false
    }
    // Inzwischen verbunden (Senden) oder abgebrochen: das Ergebnis ist überholt.
    if (r && d.linkState() === 'idle') d.report({ kind: 'listened', result: r })
  }

  async function tick(g: number): Promise<void> {
    if (!active || g !== gen) return
    if (running) {
      schedule(g, 250) // ein Herzschlag oder Lauschen läuft noch (auch aus einer früheren Runde)
      return
    }
    const st = d.linkState()
    if (st === 'connected') {
      if (d.now() >= nextHeartbeat) await heartbeat()
      // Leitung inzwischen weg (verloren, getrennt): gleich weiter mit Lauschen.
      schedule(g, d.linkState() === 'connected' ? nextHeartbeat - d.now() : 0)
      return
    }
    if (st === 'idle' && !d.busy()) {
      if (d.now() >= nextListen) await listen()
      if (d.linkState() === 'connected') schedule(g, 0)
      else schedule(g, nextListen - d.now())
      return
    }
    schedule(g, BUSY_RETRY_MS)
  }

  return {
    /** Sichtbar im Einsatz oder auf der Seite Bridge (true) bzw. nicht mehr (false). */
    setActive(on: boolean): void {
      if (on === active) return
      active = on
      gen++
      clear()
      if (on) {
        // Beim Hinsehen gleich prüfen bzw. lauschen.
        nextHeartbeat = 0
        nextListen = earliestListen()
        schedule(gen, 0)
      }
    },
    /** Nach einer Trennung oder einem Wechsel: gleich lauschen bzw. den Herzschlag prüfen. */
    kick(): void {
      nextListen = earliestListen()
      nextHeartbeat = 0
      if (active) schedule(gen, 0)
    },
    /** Eine andere Suche lief gerade (Senden, Koppeln): nächstes Lauschen frühestens 10 s danach. */
    noteScan(at: number = d.now()): void {
      lastScanAt = Math.max(lastScanAt, at)
      nextListen = Math.max(nextListen, at + LISTEN_EVERY_MS)
    },
    isActive(): boolean {
      return active
    },
  }
}

export type PresenceMonitor = ReturnType<typeof createPresenceMonitor>
