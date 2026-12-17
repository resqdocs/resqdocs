// linkCore.ts — die Bluetooth-Verbindung zur Bridge als kleiner, ausdrücklicher Zustandsautomat (rein, testbar).
//
// Frühere Runden fanden immer neue Wettläufe zwischen Freigeben, Neuverbinden und „erreichbar“. Darum hier ein
// einziges Modell statt Sonderfällen:
//
//   Zustand    idle ──ensure──▶ connecting ──ok──▶ connected ──release──▶ releasing ──▶ idle
//                                    │ Fehler            │ Gerät trennt (remote)
//                                    ▼                   ▼
//                                   idle                idle
//
// - Generation: Jeder Verbindungsversuch bekommt eine neue Nummer, release() erhöht sie ebenfalls. Rückrufe
//   (Trennung, Rahmen) einer älteren Generation werden verworfen; ein später Trennungs-Rückruf der vorigen
//   Verbindung zum SELBEN Gerät kann eine neue Verbindung nie mehr abmelden.
// - Versuche laufen nacheinander (Randfall 3): Ein neuer Versuch wartet, bis ein aufgegebener Versuch samt Aufräumen
//   (disconnect) fertig ist. Sonst könnte das Aufräumen des alten Versuchs die neue Verbindung zum selben Gerät trennen.
// - Neuverbinden wartet ein laufendes release() ab.
// - Ziel: select() wählt das Gerät (bekannte Bridges, zuletzt genutzte zuerst; bridgeTransport.ts). Ohne select das
//   gewählte Gerät aus den Einstellungen.
// - Grund der letzten Trennung: 'own' (Ruhezeit, Hintergrund, Wechsel; die App hat getrennt) oder 'remote'
//   (Bridge abgezogen, außer Reichweite). Den Stand danach liefert das Lauschen (bleReachability.ts).
// - lost(): Die Bridge antwortet auf der stehenden Leitung nicht mehr (Herzschlag, Fortschritt). Gilt wie eine
//   Trennung durch die Bridge ('remote'); die Leitung wird abgebaut, ein neuer Versuch wartet das Abbauen ab.
// - missed() (Maintainer 2026-12-08): Eine Antwort blieb aus (Herzschlag, Prüfung, Fortschritt). Erst die zweite
//   ausbleibende Antwort in Folge auf derselben Leitung baut sie als verloren ab (lost); jede Antwort dazwischen
//   (answered, bleHttp.ts) setzt die Zählung zurück. Ein Trennungsereignis des Systems wirkt weiter sofort.
// - suspended: App im Hintergrund. Dann wird getrennt, sobald kein Auftrag läuft, und nicht neu verbunden (iOS hält
//   Zeitgeber an, eine Verbindung aus dem Hintergrund bliebe hängen und blockierte die Bridge für andere Handys).
// - Frist (IdleRelease): kalkulierte Tippzeit + 120 s bzw. 120 s nach dem letzten echten Auftrag, nie mitten in einem.
// - write() wirft NotSentError, wenn gar nichts gesendet werden konnte (keine Verbindung): dann ist sicher nichts
//   bei der Bridge angekommen.
import { IdleRelease, type IdleTimers } from './idleRelease.ts'

export type LinkState = 'idle' | 'connecting' | 'connected' | 'releasing'
export type DisconnectReason = 'own' | 'remote' | null

/** So viele ausbleibende Antworten in Folge, bis die Leitung als verloren gilt (Maintainer 2026-12-08: zwei). */
export const MISSES_UNTIL_LOST = 2

/** Die Funkschicht (Plugin oder Testattrappe). */
export interface BleDriver {
  /** timeoutMs: kürzere Frist für den Aufbau (ohne Angabe die des Plugins). */
  connect(deviceId: string, onDisconnect: () => void, timeoutMs?: number): Promise<void>
  startNotifications(deviceId: string, onFrame: (f: Uint8Array) => void): Promise<void>
  mtu(deviceId: string): Promise<number>
  write(deviceId: string, frame: Uint8Array): Promise<void>
  disconnect(deviceId: string): Promise<void>
}

/** Nichts gesendet (keine Verbindung): Der Auftrag kann die Bridge nicht erreicht haben. */
export class NotSentError extends Error {
  readonly notSent = true
  constructor(message = 'Bluetooth-Verbindung getrennt') {
    super(message)
    this.name = 'NotSentError'
  }
}

/** App im Hintergrund: kein Verbindungsaufbau. */
export class SuspendedError extends Error {
  readonly suspended = true
  constructor() {
    super('Bluetooth ruht, solange die App im Hintergrund ist')
    this.name = 'SuspendedError'
  }
}

export interface LinkOptions {
  idleMs?: number
  timers?: IdleTimers
  now?: () => number
  /** Gerät für einen neuen Verbindungsaufbau wählen (bekannte Bridges); null = keine gefunden. */
  select?: () => Promise<string | null>
  /** Verbunden mit diesem Gerät (z. B. Sitzung der Anmeldung neu aufbauen, wenn es ein anderes ist). */
  onConnected?: (deviceId: string) => void
  /** Vor jedem Verbindungsaufbau: ein laufendes Lauschen stoppen und abwarten (scanGate.ts). */
  beforeConnect?: () => Promise<void>
}

export function createLinkCore(driver: BleDriver, getDeviceId: () => string | null, opts: LinkOptions = {}) {
  let state: LinkState = 'idle'
  let dev: string | null = null
  let gen = 0
  let suspended = false
  let lastDisconnect: DisconnectReason = null
  let maxFrame = 20
  let connecting: Promise<void> | null = null
  let connectingGen = -1 // Generation, zu der `connecting` gehört; ältere Versuche werden nie weiterbenutzt
  let releasing: Promise<void> | null = null
  let attempts: Promise<void> = Promise.resolve() // letzter Versuch samt Aufräumen (Versuche nacheinander)
  const frameListeners = new Set<(f: Uint8Array) => void>()
  const discListeners = new Set<() => void>()
  const idle = new IdleRelease(() => release(), { idleMs: opts.idleMs, timers: opts.timers, now: opts.now })
  const select = opts.select ?? (async () => getDeviceId())

  const notifyDisconnect = (): void => {
    for (const cb of [...discListeners]) cb()
  }

  // Als Funktion, damit TypeScript den Zustand nach einem await nicht als unveränderlich ansieht.
  const isConnected = (): boolean => state === 'connected'

  /** Trennung durch das Gerät (oder den Funk). Nur für die aktuelle Generation. */
  function onRemoteDisconnect(g: number): void {
    if (g !== gen || (state !== 'connected' && state !== 'connecting')) return
    gen++ // ein noch laufender Verbindungsaufbau dieser Verbindung gilt als überholt (nie „verbunden“ auf toter Leitung)
    state = 'idle'
    dev = null
    lastDisconnect = 'remote'
    idle.reset()
    notifyDisconnect()
  }

  /** Ein Verbindungsversuch der Generation g: wartet den vorigen Versuch ab, wählt das Gerät, verbindet. */
  async function attempt(g: number, prev: Promise<void>, timeoutMs?: number): Promise<void> {
    await prev
    if (g !== gen) throw new NotSentError('Verbindung überholt')
    // Nie parallel zu einem Lauschen (Suche ohne Verbinden): erst stoppen und warten, bis es wirklich aufhört.
    await opts.beforeConnect?.()
    if (g !== gen) throw new NotSentError('Verbindung überholt')
    const deviceId = await select()
    if (g !== gen) throw new NotSentError('Verbindung überholt')
    if (!deviceId) {
      if (g === gen) state = 'idle'
      throw new NotSentError(getDeviceId() ? 'Bridge nicht gefunden' : 'Keine Bluetooth-Bridge gewählt')
    }
    dev = deviceId
    let called = false
    try {
      called = true
      await driver.connect(deviceId, () => onRemoteDisconnect(g), timeoutMs)
      if (g !== gen) throw new NotSentError('Verbindung überholt')
      await driver.startNotifications(deviceId, (f) => {
        if (g !== gen) return // Rahmen einer älteren Verbindung
        for (const cb of [...frameListeners]) cb(f)
      })
      let mtu = 23
      try {
        mtu = await driver.mtu(deviceId)
      } catch {
        /* ältere Systeme: Mindest-MTU */
      }
      if (g !== gen) throw new NotSentError('Verbindung überholt')
      // ATT-Kopf 3 Byte; die Bridge nimmt höchstens 512 Byte je Rahmen an.
      maxFrame = Math.max(20, Math.min(512, mtu - 3))
      state = 'connected'
      lastDisconnect = null
      idle.connected()
      opts.onConnected?.(deviceId)
    } catch (e) {
      if (g === gen) {
        state = 'idle'
        dev = null
      }
      // Auch eine überholte (durch release abgebrochene) Verbindung abbauen, sonst bliebe sie verwaist bestehen.
      // Ein neuer Versuch zum selben Gerät wartet dieses Aufräumen ab (attempts).
      if (called) await driver.disconnect(deviceId).catch(() => {})
      throw e
    }
  }

  function startAttempt(timeoutMs?: number): Promise<void> {
    const g = ++gen
    state = 'connecting'
    dev = null
    const p = attempt(g, attempts, timeoutMs)
    attempts = p.then(() => {}, () => {})
    connecting = p
    connectingGen = g
    p.then(
      () => { if (connecting === p) connecting = null },
      () => { if (connecting === p) connecting = null },
    )
    return p
  }

  /** Verbindung durch die App trennen (Ruhezeit, Hintergrund, Wechsel). Mehrfach aufrufbar. */
  function release(): Promise<void> {
    idle.reset()
    if (releasing) return releasing
    if (state === 'idle') return Promise.resolve()
    const d = dev
    state = 'releasing'
    gen++ // Rückrufe der bisherigen Verbindung gelten ab jetzt nicht mehr
    connecting = null // ein laufender Aufbau ist überholt; der nächste Auftrag beginnt neu
    lastDisconnect = 'own'
    notifyDisconnect() // laufende Aufträge (nur beim Wechsel in den Hintergrund möglich) scheitern sofort
    // Erst `releasing` setzen, dann den Rumpf laufen lassen (nächster Mikrotask): Ohne gewähltes Gerät (Aufbau steckt
    // noch in select) wäre der Rumpf sonst sofort fertig, bevor `releasing` gesetzt ist, und das erfüllte Promise
    // bliebe für immer stehen (jedes ensure() schiene dann zu warten und scheiterte bis zum Neustart).
    const p: Promise<void> = Promise.resolve().then(async () => {
      if (d) await driver.disconnect(d).catch(() => {})
      if (releasing !== p) return
      state = 'idle'
      dev = null
      releasing = null
    })
    releasing = p
    return p
  }

  /**
   * Die Bridge antwortet auf der stehenden Leitung nicht mehr (abgezogen; Android meldet die Trennung je nach Gerät
   * erst nach bis zu 20 s). epoch: Generation, zu der die ausgebliebene Antwort gehörte; eine neuere Verbindung bleibt
   * unberührt. Wirkt wie eine Trennung durch die Bridge (remote). Rückgabe: ob abgebaut wurde.
   */
  function lost(epoch: number = gen): boolean {
    if (epoch !== gen || state !== 'connected') return false
    const d = dev
    onRemoteDisconnect(gen)
    // Abbauen; ein neuer Versuch zum selben Gerät wartet das ab (wie beim Aufräumen eines Versuchs).
    if (d) attempts = attempts.then(() => driver.disconnect(d).catch(() => {}))
    return true
  }

  // Ausbleibende Antworten in Folge, je Leitung (missGen): eine neue Verbindung beginnt bei null.
  let misses = 0
  let missGen = -1
  /**
   * Eine Antwort auf der stehenden Leitung blieb aus (epoch: ihre Generation). Erst die MISSES_UNTIL_LOST-te in Folge
   * baut die Leitung ab (lost). Rückgabe: ob sie jetzt als verloren gilt.
   */
  function missed(epoch: number = gen): boolean {
    if (epoch !== gen || state !== 'connected') return false
    if (missGen !== gen) {
      missGen = gen
      misses = 0
    }
    misses++
    if (misses < MISSES_UNTIL_LOST) return false
    misses = 0
    return lost(epoch)
  }
  /** Die Bridge hat auf der stehenden Leitung geantwortet: die Zählung beginnt neu. */
  function answered(): void {
    misses = 0
  }

  return {
    /** Verbinden, falls nötig. passive: nur eine bestehende Verbindung nutzen, Frist nicht berühren.
     *  connectTimeoutMs: kürzere Frist für einen neuen Aufbau (Rückfall ohne Lauschen, z. B. im Browser). */
    async ensure(o?: { passive?: boolean; connectTimeoutMs?: number }): Promise<{ maxFrame: number }> {
      if (o?.passive) {
        if (state === 'connected' && dev === getDeviceId()) return { maxFrame }
        throw new NotSentError('Bluetooth nicht verbunden')
      }
      // Nach JEDEM await neu prüfen (Schleife): In der Zwischenzeit kann die App in den Hintergrund gegangen sein
      // (suspended), freigegeben oder die Bridge gewechselt haben. Ein überholter Aufbau (ältere Generation) wird nie
      // weiterbenutzt, dann beginnt ein frischer. Höchstens wenige Runden, sonst „nicht verbunden“.
      for (let round = 0; round < 4; round++) {
        if (suspended) throw new SuspendedError()
        if (releasing) {
          await releasing
          continue
        }
        if (state === 'connected') {
          if (dev === getDeviceId()) return { maxFrame }
          await release() // andere Bridge gewählt
          continue
        }
        if (!connecting || connectingGen !== gen) startAttempt(o?.connectTimeoutMs)
        const myGen = connectingGen
        try {
          await connecting
        } catch (e) {
          // Überholt (Freigeben, Wechsel, Hintergrund, Trennung durch die Bridge): Dieser Auftrag endet, ohne etwas
          // gesendet zu haben; der nächste Auftrag beginnt frisch. Nie stillschweigend woandershin verbinden.
          if (suspended) throw new SuspendedError()
          if (myGen !== gen) throw new NotSentError('Verbindung überholt')
          throw e
        }
        if (suspended) throw new SuspendedError()
        if (isConnected()) return { maxFrame }
      }
      throw new NotSentError()
    },
    async write(frame: Uint8Array): Promise<void> {
      if (state !== 'connected' || !dev) throw new NotSentError()
      await driver.write(dev, frame)
    },
    onFrame(cb: (f: Uint8Array) => void): () => void {
      frameListeners.add(cb)
      return () => frameListeners.delete(cb)
    },
    onDisconnect(cb: () => void): () => void {
      discListeners.add(cb)
      return () => discListeners.delete(cb)
    },
    connected(): boolean {
      return state === 'connected' && dev !== null && dev === getDeviceId()
    },
    device(): string | null {
      return getDeviceId()
    },
    /** Ein Auftrag läuft (auch eine Hintergrundprüfung): nicht mittendrin trennen. Rückgabe: am Ende aufrufen. */
    hold(): () => void {
      return idle.begin()
    },
    /** Ein echter Auftrag ist fertig: Frist mindestens 120 s ab jetzt. */
    idle(): void {
      if (state === 'connected') idle.touch()
    },
    /** Frist fürs Tippen (kalkulierte Tippzeit + 120 s ab Annahme, Pause verlängert; typingKeepAlive.ts). */
    keepUntil(t: number | null): void {
      idle.keepUntil(t)
    },
    /** Bis wann die Verbindung gehalten wird (ms), null = keine. */
    deadline(): number | null {
      return state === 'connected' ? idle.deadline() : null
    },
    release,
    lost,
    missed,
    answered,
    /** Generation der Leitung: Eine Antwort, die ausbleibt, gehört zu dieser Nummer (lost). */
    epoch(): number {
      return gen
    },
    /** App geht in den Hintergrund: ab sofort nicht neu verbinden; trennen, sobald kein Auftrag mehr läuft (ein
     *  laufender Auftrag wird nicht abgeschnitten, iOS lässt ihm dafür noch Zeit). */
    suspend(): Promise<void> {
      suspended = true
      return idle.suspend()
    },
    /** Zurück im Vordergrund: Neuverbinden wieder erlaubt; besteht die Verbindung noch, läuft die Frist weiter. */
    resume(): void {
      suspended = false
      idle.resume(state === 'connected')
    },
    isSuspended(): boolean {
      return suspended
    },
    lastDisconnect(): DisconnectReason {
      return lastDisconnect
    },
    state(): LinkState {
      return state
    },
  }
}

export type LinkCore = ReturnType<typeof createLinkCore>
