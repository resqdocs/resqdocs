// bleHttp.ts — HttpAdapter über eine Bluetooth-Verbindung zur Bridge (reiner Kern, testbar).
//
// Die App spricht mit der Bridge über Bluetooth dieselben Aufträge wie über WLAN (picoClient bleibt gleich).
// Dieser Kern zerlegt einen Auftrag in Rahmen (bridgeFrames.ts), schreibt sie nacheinander und wartet auf die
// Antwort-Rahmen. Immer nur ein Auftrag zur Zeit (Warteschlange), wie die Firmware es erwartet.
// Jeder Auftrag trägt eine laufende Id; eine Antwort mit anderer Id (verspätet, nach einer Zeitüberschreitung)
// wird verworfen statt dem aktuellen Auftrag zugeordnet. Hat die Bridge einmal mit Id geantwortet, gelten Antworten
// ohne Id nur noch für Bridges ohne Id-Unterstützung (ältere Testbauten), also gar nicht mehr.
// Zeit: Das Schreiben der Rahmen hat ein eigenes Zeitbudget; scheitert es, wird nicht weitergeschrieben (die Bridge
// bekommt dann keinen vollständigen Auftrag und führt nichts aus). Die Wartezeit auf die Antwort beginnt erst nach
// dem letzten Rahmen. Bleibt die Antwort aus, obwohl alles geschrieben war, fragt die App einmal mit DEMSELBEN
// Auftrag nach: Die Bridge erkennt ihn (gleiche Id, gleiche Bytes) und antwortet wie beim ersten Mal, ohne ihn noch
// einmal auszuführen (bridge_s2.ino serveBle). Bleibt es unklar: BleUncertainError (am Zielgerät nachsehen, nicht
// blind erneut senden).
// passive (Hintergrundprüfung): baut keine Verbindung auf und hält sie nicht offen (bleLink.ts, Ruhezeit).
// Adresse: "ble://<geraet>/<pfad>"; der Gerätteil wird ignoriert (die Verbindung kennt ihr Gerät).
// Kein Logging von Body oder Antwort.
import type { HttpAdapter, HttpRequestOptions, HttpResponse } from '../picoTypes'
import { FrameAssembler, TUNNEL_MAX_MSG, decodeResponse, encodeRequest, splitFrames, type TunnelResponse } from './bridgeFrames.ts'

export const BLE_DEFAULT_TIMEOUT = 20000

/** Die eigentliche Funkverbindung (Plugin oder Testattrappe). */
export interface BleLink {
  /** Verbinden, falls nötig. Liefert die nutzbare Rahmengröße (ATT-MTU - 3). passive: nur eine bestehende
   *  Verbindung nutzen (sonst Fehler) und die Ruhezeit nicht zurücksetzen. */
  ensure(opts?: { passive?: boolean }): Promise<{ maxFrame: number }>
  write(frame: Uint8Array): Promise<void>
  /** Eingehende Rahmen; Rückgabe meldet ab. */
  onFrame(cb: (frame: Uint8Array) => void): () => void
  /** Verbindung abgebrochen. */
  onDisconnect(cb: () => void): () => void
  /** Auftrag fertig (auch mit Fehler): Die Verbindung darf nach einer Ruhezeit getrennt werden (bleLink.ts). */
  idle?(): void
  /** Besteht gerade eine Verbindung? */
  connected?(): boolean
  /** Gewähltes Gerät (für Angaben, die je Bridge gelten, z. B. ob sie Ids kennt). */
  device?(): string | null
  /** Ein Auftrag beginnt; die Ruhezeit trennt nicht, solange er läuft. Rückgabe: am Ende aufrufen. */
  hold?(): () => void
  /** App im Hintergrund: kein Neuverbinden (linkCore.ts). */
  isSuspended?(): boolean
  /** Die Bridge hat geantwortet: ausbleibende Antworten zählen von vorn (linkCore.missed). */
  answered?(): void
}

/** Unklar, ob die Bridge den Auftrag ausgeführt hat (alles geschrieben, keine Antwort, auch nicht auf Nachfrage). */
export class BleUncertainError extends Error {
  readonly uncertain = true
  constructor() {
    super('Unklar, ob die Bridge den Auftrag ausgeführt hat. Bitte erst am Zielgerät nachsehen, dann bei Bedarf erneut senden.')
    this.name = 'BleUncertainError'
  }
}

/** Fehler eines Versuchs; written = alle Rahmen waren geschrieben (Ausgang offen). */
class AttemptError extends Error {
  readonly written: boolean
  constructor(message: string, written: boolean) {
    super(message)
    this.written = written
  }
}

function pathOf(url: string): string {
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/]*(\/[^?#]*)?/i.exec(url)
  return m?.[1] || '/'
}

export function createBleHttpAdapter(link: BleLink): HttpAdapter {
  let queue: Promise<unknown> = Promise.resolve()
  // Startwert zufällig: Nach einem Neustart der App passt eine noch ausstehende Antwort sicher nicht.
  let lastId = Math.floor(Math.random() * 1_000_000)
  const nextId = (): number => (lastId = lastId >= 0x7fffffff ? 1 : lastId + 1)
  /** Die gewählte Bridge hat schon einmal mit Id geantwortet: Antworten ohne Id gehören dann nie zum laufenden
   *  Auftrag. Gilt je Bridge (beim Wechsel auf ein anderes Gerät wieder offen). */
  let idsSeen = false
  let idsDevice: string | null | undefined
  const noteDevice = (): void => {
    const d = link.device?.() ?? null
    if (d !== idsDevice) {
      idsDevice = d
      idsSeen = false
    }
  }

  async function attempt(msg: Uint8Array, id: number, timeout: number, passive: boolean): Promise<TunnelResponse> {
    const { maxFrame } = await link.ensure(passive ? { passive: true } : undefined)
    const assembler = new FrameAssembler()
    let offFrame = () => {}
    let offDisc = () => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    // „Vielleicht angekommen“ ab dem Moment, in dem der LETZTE Rahmen geschrieben wird: Bricht danach etwas ab
    // (Zeitlimit, Trennung, Fehler des Schreibens), kann die Bridge den ganzen Auftrag schon haben.
    let written = false
    let failed: AttemptError | null = null
    let fail: (e: AttemptError) => void = () => {}
    try {
      const answer = new Promise<TunnelResponse>((resolve, reject) => {
        fail = (e) => {
          if (!failed) failed = e
          reject(e)
        }
        offFrame = link.onFrame((f) => {
          let done: Uint8Array | null
          try {
            done = assembler.push(f)
          } catch {
            return // Rest einer abgebrochenen Antwort: verwerfen, der nächste erste Rahmen beginnt neu
          }
          if (!done) return
          try {
            const res = decodeResponse(done)
            if (res.id === undefined ? idsSeen : res.id !== id) return // verspätet oder ohne Id von einer Id-Bridge
            if (res.id !== undefined) idsSeen = true
            link.answered?.()
            resolve(res)
          } catch (e) {
            fail(new AttemptError((e as Error).message, written))
          }
        })
        offDisc = link.onDisconnect(() => fail(new AttemptError('Bluetooth-Verbindung getrennt', written)))
        // Zeitbudget fürs Schreiben; scheitert es, wird nicht weitergeschrieben.
        timer = setTimeout(() => fail(new AttemptError('Bridge antwortet nicht (Bluetooth)', written)), timeout)
      })
      answer.catch(() => {}) // Ablehnung wird unten abgeholt; vermeidet „unhandled“ während des Schreibens
      const frames = splitFrames(msg, maxFrame)
      for (let i = 0; i < frames.length; i++) {
        if (failed) throw failed // nicht weiterschreiben: die Bridge bekommt keinen vollständigen Auftrag
        if (i === frames.length - 1) written = true // der letzte Rahmen geht jetzt los: Auftrag kann vollständig ankommen
        try {
          await link.write(frames[i])
        } catch (e) {
          // Wurde gar nichts gesendet (Verbindung schon weg, NotSentError), ist sicher nichts angekommen.
          if ((e as { notSent?: boolean } | null)?.notSent === true) written = false
          throw new AttemptError((e as Error).message, written)
        }
      }
      if (failed) throw failed
      // Wartezeit auf die Antwort beginnt erst jetzt.
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => fail(new AttemptError('Bridge antwortet nicht (Bluetooth)', true)), timeout)
      return await answer
    } finally {
      offFrame()
      offDisc()
      if (timer) clearTimeout(timer)
    }
  }

  async function exchange(method: 'GET' | 'POST', url: string, body: unknown, opts: HttpRequestOptions = {}): Promise<HttpResponse> {
    const timeout = opts.readTimeout ?? opts.connectTimeout ?? BLE_DEFAULT_TIMEOUT
    const passive = opts.passive === true
    const text = method === 'GET' ? '' : typeof body === 'string' ? body : JSON.stringify(body ?? {})
    const id = nextId()
    const msg = encodeRequest(method, pathOf(url), text, opts.headers?.['X-RQ-Auth'], id)
    // Größer nimmt die Bridge nicht an (TUNNEL_MAX_MSG); wie HTTP 413 melden, statt Rahmen ins Leere zu schicken.
    if (msg.length > TUNNEL_MAX_MSG) return { status: 413, data: { error: 'too_large' } }
    noteDevice()
    const done = link.hold?.() // Ruhezeit trennt nicht mitten in diesem Auftrag (auch nicht in einer Hintergrundprüfung)
    let res: TunnelResponse
    try {
      try {
        res = await attempt(msg, id, timeout, passive)
      } catch (e) {
        // Vollständig geschrieben, Antwort fehlt: einmal mit demselben Auftrag nachfragen (wird nicht doppelt ausgeführt).
        if (!(e instanceof AttemptError) || !e.written || passive) throw e
        // Im Hintergrund nicht neu verbinden (die Bridge bliebe belegt, Zeitgeber ruhen): offen lassen.
        if (link.isSuspended?.()) throw new BleUncertainError()
        try {
          res = await attempt(msg, id, timeout, false)
        } catch {
          throw new BleUncertainError()
        }
      }
    } finally {
      // Echte Aufträge setzen die Frist (120 s ab jetzt); Hintergrund- und Fortschrittsabfragen nicht. Reihenfolge egal:
      // Ist die App im Hintergrund, trennt done() trotzdem (linkCore/idleRelease: suspended).
      if (!passive && opts.keepAlive !== false) link.idle?.()
      done?.()
    }
    let data: unknown = res.body
    if (opts.responseType !== 'text' && res.type.includes('json')) {
      try {
        data = JSON.parse(res.body)
      } catch {
        data = res.body
      }
    }
    return { status: res.status, data }
  }

  function enqueue(method: 'GET' | 'POST', url: string, body: unknown, opts?: HttpRequestOptions): Promise<HttpResponse> {
    const run = queue.then(() => exchange(method, url, body, opts))
    queue = run.catch(() => {})
    return run
  }

  return {
    get: (url, opts) => enqueue('GET', url, undefined, opts),
    post: (url, body, opts) => enqueue('POST', url, body, opts),
  }
}
