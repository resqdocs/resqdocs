// idleRelease.ts — wann die App die Bluetooth-Verbindung zur Bridge freigibt (rein, testbar).
//
// Die Bridge hält nur eine Bluetooth-Verbindung und wirbt währenddessen nicht (BleLink.h). Darum gibt die App sie
// frei, sobald sie nicht mehr gebraucht wird, aber nie mitten in einem Auftrag. Eine Frist (deadline) aus zwei Teilen
// (Maintainer 2026-12-08):
//   - Tippen: kalkulierte Tippzeit + 120 s ab dem Moment, in dem die Bridge den Auftrag angenommen hat; eine Pause
//     verlängert um ihre Dauer (typingKeepAlive.ts setzt das über keepUntil). So bleibt die Verbindung für
//     Fortschritt, Pause und Abbrechen und wird 120 s nach dem Ende des Tippens frei.
//   - Sonst 120 s nach dem letzten echten Auftrag (Status, Koppeln, Einstellungen) bzw. nach dem Verbinden.
// Hintergrund- und Fortschrittsabfragen verlängern die Frist nie (kein touch), werden aber auch nicht abgeschnitten:
// Läuft beim Ablauf ein Auftrag, wird direkt danach getrennt.
//
// Invariante „im Hintergrund“ (suspended): Ist die App im Hintergrund, wird getrennt, sobald kein Auftrag mehr läuft,
// egal in welcher Reihenfolge ein endender Auftrag touch() und das Ende meldet. Zurück im Vordergrund entfällt ein
// noch aufgeschobenes Trennen; besteht die Verbindung, läuft die Frist weiter (bzw. neu, falls keine lief).

export const BLE_IDLE_RELEASE_MS = 120_000

export interface IdleTimers {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

// unref: Ein laufender Zeitgeber hält Node (Tests) nicht am Leben; im WebView ohne Wirkung.
const defaultTimers: IdleTimers = {
  set: (fn, ms) => {
    const h = setTimeout(fn, ms) as unknown as { unref?: () => void }
    h.unref?.()
    return h
  },
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
}

export class IdleRelease {
  private readonly idleMs: number
  private readonly release: () => void | Promise<void>
  private readonly timers: IdleTimers
  private readonly now: () => number
  private inFlight = 0
  private timer: unknown = null
  private suspended = false
  /** 120 s nach dem letzten echten Auftrag bzw. dem Verbinden; null = keine Verbindung. */
  private activityUntil: number | null = null
  /** Tippen: kalkulierte Tippzeit + 120 s (übersteht ein Neuverbinden, z. B. nach dem Hintergrund). */
  private typingUntil: number | null = null
  private waiters: (() => void)[] = []

  constructor(release: () => void | Promise<void>, opts: { idleMs?: number; timers?: IdleTimers; now?: () => number } = {}) {
    this.release = release
    this.idleMs = opts.idleMs ?? BLE_IDLE_RELEASE_MS
    this.timers = opts.timers ?? defaultTimers
    this.now = opts.now ?? Date.now
  }

  /** Ein Auftrag beginnt (auch eine Hintergrundprüfung). Rückgabe: aufrufen, wenn er fertig ist. */
  begin(): () => void {
    this.inFlight++
    let ended = false
    return () => {
      if (ended) return
      ended = true
      this.inFlight--
      if (this.inFlight === 0) this.evaluate()
    }
  }

  /** Echter Auftrag (Senden, Status, Koppeln): Frist mindestens 120 s ab jetzt. */
  touch(): void {
    this.activityUntil = Math.max(this.activityUntil ?? 0, this.now() + this.idleMs)
    this.evaluate()
  }

  /** Neue Verbindung steht: Grundfrist 120 s. */
  connected(): void {
    this.touch()
  }

  /** Frist fürs Tippen setzen (ersetzt die bisherige); null = kein Tippen. */
  keepUntil(t: number | null): void {
    this.typingUntil = t
    this.evaluate()
  }

  /** Gilt bis (ms), null = keine Verbindung und kein Tippen. */
  deadline(): number | null {
    const a = this.activityUntil
    const t = this.typingUntil
    if (a === null) return t
    return t === null ? a : Math.max(a, t)
  }

  /** App im Hintergrund: trennen, sobald kein Auftrag mehr läuft. Rückgabe erfüllt sich beim Trennen (oder resume). */
  suspend(): Promise<void> {
    this.suspended = true
    this.clearTimer()
    const p = new Promise<void>((resolve) => this.waiters.push(resolve))
    this.evaluate()
    return p
  }

  /** Zurück im Vordergrund. connected: Besteht die Verbindung, läuft die Frist weiter bzw. neu (Randfall 4). */
  resume(connected: boolean): void {
    this.suspended = false
    this.wake()
    if (connected && this.activityUntil === null) this.activityUntil = this.now() + this.idleMs
    this.evaluate()
  }

  /** Verbindung ist weg (freigegeben oder von der Bridge getrennt): Aktivitätsfrist und Zeitgeber entfallen. */
  reset(): void {
    this.activityUntil = null
    this.clearTimer()
  }

  private evaluate(): void {
    this.clearTimer()
    if (this.inFlight > 0) return // nie mitten in einem Auftrag; dessen Ende prüft erneut
    if (this.suspended) {
      this.fire()
      return
    }
    const dl = this.deadline()
    if (dl === null || this.activityUntil === null) return // keine Verbindung: nichts freizugeben
    const left = dl - this.now()
    if (left <= 0) this.fire()
    else this.timer = this.timers.set(() => { this.timer = null; this.evaluate() }, left)
  }

  private fire(): void {
    this.clearTimer()
    // Wartende (suspend) erst nach dem Trennen wecken; die Wartenden dieses Moments, nicht spätere.
    const waiting = this.waiters.splice(0)
    void Promise.resolve(this.release()).catch(() => {}).then(() => { for (const w of waiting) w() })
  }

  private wake(): void {
    for (const w of this.waiters.splice(0)) w()
  }

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = null
  }
}
