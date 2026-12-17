// pairingFlow.ts — Ablauf „Mit Bridge koppeln“ (rein, testbar; Oberfläche in settings/bridge/BridgePairDialog.vue).
//
//   1. GET /status: Kennt die Bridge die Kopplung? Wer ist sie (bridgeId, Name, BSSID)?
//   2. POST /pair { pub, ts, label, temp }: Anfrage ankündigen. Die LED der Bridge blinkt.
//      ts = Uhrzeit des Handys (Beginn der 365 Tage bzw. 14 h, geht in den Schlüssel ein), temp = 1: als Gast.
//      Ohne temp: als Verwalter („Meine Bridge“). Hat die Bridge schon einen Verwalter, geht das nur für ihn selbst
//      (Anfrage mit seinem bisherigen Schlüssel angemeldet); alle anderen bekommen 409 admin_exists und koppeln
//      als Gast.
//   3. Nutzer hält den Knopf an der Bridge, bis die LED dauerhaft leuchtet (3 s), und lässt los.
//   4. POST /pair/poll { pub } bis "confirmed": Schlüssel ableiten (bridgeAuth.ts), Kopplung speichern.
// Ein kurzer Druck tippt weiter den abgelegten Text und koppelt nie (Firmware: Pairing.h decideButton).
import type { HttpAdapter } from './picoTypes'
import { b64decode, b64encode, createPairingKeyPair, derivePairingKey } from './bridgeAuth.ts'
import { hasUsableKey, type BridgePairing } from './bridgePairings.ts'

/**
 * Muss dieses Handy mit der gerade verbundenen Bridge erst koppeln, bevor sie Aufträge annimmt? (Verbinden aus dem
 * Einsatz und „An Zielgerät senden“, Maintainer 2026-12-08: Gast-Koppeln startet aus dem normalen Ablauf.)
 *   - 'none':  Die Bridge nimmt Aufträge an (gültige Kopplung, oder sie verlangt keine; Firmware ohne Kopplung).
 *   - 'guest': Die Bridge kennt dieses Handy nicht oder der Gast-Schlüssel ist abgelaufen: Für diese Schicht als Gast
 *              koppeln. Aus diesem Ablauf immer Gast; Verwalter nur bewusst über Einstellungen > Bridge.
 *   - 'admin': Dieses Handy ist Verwalter dieser Bridge, aber die Kopplung trägt nicht (abgelaufen, oder die Bridge
 *              kennt es nicht mehr): kein Gast-Koppeln (der Verwalter-Schlüssel ginge verloren), Hinweis auf Einstellungen.
 * failure: Art des Fehlers beim Senden (BridgePairingError.kind), falls es einen gab; dann zählt eine Kopplung, die
 * im Handy gültig aussieht, nicht.
 */
export type PairingNeed = 'none' | 'guest' | 'admin'

export async function pairingNeed(d: {
  http: HttpAdapter
  baseUrl: string
  lookup: (bridgeId: string) => Promise<BridgePairing | null>
  now: number
  failure?: 'required' | 'expired' | 'unknown'
}): Promise<{ need: PairingNeed; name: string }> {
  const base = d.baseUrl.replace(/\/+$/, '')
  const st = await d.http.get(`${base}/status`, { connectTimeout: 5000, readTimeout: 5000 })
  const status = obj(st.data)
  const info = obj(status.pairing)
  const name = typeof status.name === 'string' ? status.name : ''
  if (st.status !== 200 || info.supported !== true || typeof status.bridgeId !== 'string') return { need: 'none', name }
  const entry = await d.lookup(status.bridgeId).catch(() => null)
  if (entry && !entry.temp) return { need: d.failure || !hasUsableKey(entry, d.now) ? 'admin' : 'none', name }
  if (d.failure) return { need: 'guest', name }
  if (info.required === false) return { need: 'none', name }
  return { need: entry && hasUsableKey(entry, d.now) ? 'none' : 'guest', name }
}

export type PairingPhase =
  | 'idle' | 'starting' | 'waiting' | 'paired' | 'conflict' | 'expired' | 'busy' | 'unsupported' | 'badclock' | 'adminExists'
  | 'alreadyAdmin' | 'storageFailed' | 'staleDropped' | 'error'

export const PAIR_POLL_MS = 1000
const BSSID_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/
export const PAIR_WAIT_MS = 35000
/** Ist die Bridge bei der letzten Nachfrage nicht erreichbar (App im Hintergrund, Funk weg), länger nachfragen: Sie hält das
 *  Ergebnis nach dem Knopfdruck 60 s für diesen Schlüssel bereit. Sonst bliebe eine Kopplung auf der Bridge ohne
 *  Schlüssel im Handy zurück (als Verwalter: niemand anders könnte Verwalter werden). */
export const PAIR_RESULT_WAIT_MS = 95000
/** Kleinere Handyzeit (vor 2026-12-01) = Uhr offensichtlich falsch; die Bridge lehnt sie ab (Pairing.h PAIR_MIN_TS). */
export const PAIR_MIN_TS = 1_796_083_200

function obj(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
}

export interface PairingDeps {
  http: HttpAdapter
  baseUrl: string
  label: string
  temp: boolean
  save(p: BridgePairing): Promise<void>
  onPhase(p: PairingPhase): void
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  bleDeviceId?: string
  /** Bisherige Kopplung dieses Handys mit der Bridge: Ist es deren Verwalter, meldet es die Anfrage damit an.
   *  Ein Handy kann mehrere Bridges verwalten; eine Kopplung mit einer anderen Bridge berührt keine (bridgePairings.ts). */
  existing?: (bridgeId: string) => Promise<{ temp: boolean } | null>
  /**
   * Die Bridge kennt dieses Handy nicht (mehr) als Verwalter (zurückgesetzt, anderer Verwalter): Nach Rückfrage die
   * veraltete Kopplung im Handy entfernen (true = entfernt). Sonst wäre das Handy ausgesperrt: als Verwalter
   * abgelehnt, als Gast „schon Verwalter“.
   */
  dropStale?: (old: { bridgeId: string; name: string }) => Promise<boolean>
}

/**
 * Offene Rückfrage „alte Kopplung entfernen?“ (dropStale), eine zur Zeit. answer(false) beantwortet sie auch, wenn
 * das Fenster ohne Antwort geschlossen wird: Sonst bliebe die Kopplung in „starting“ stehen und jedes weitere
 * Koppeln (auch als Gast aus dem Senden) täte nichts bis zum Neustart. show: Frage anzeigen (null = keine).
 */
export function createStaleQuestion(show: (q: { name: string } | null) => void) {
  let pending: ((yes: boolean) => void) | null = null
  const answer = (yes: boolean): void => {
    show(null)
    const p = pending
    pending = null
    p?.(yes)
  }
  return {
    ask(name: string): Promise<boolean> {
      if (pending) answer(false) // eine ältere, noch offene Frage gilt als „behalten“
      return new Promise<boolean>((resolve) => {
        pending = resolve
        show({ name })
      })
    },
    answer,
    open: (): boolean => pending !== null,
  }
}

export async function runPairing(d: PairingDeps): Promise<PairingPhase> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const now = d.now ?? Date.now
  const base = d.baseUrl.replace(/\/+$/, '')
  const opts = { connectTimeout: 5000, readTimeout: 5000 }
  const done = (p: PairingPhase): PairingPhase => {
    d.onPhase(p)
    return p
  }
  try {
    d.onPhase('starting')
    const st = await d.http.get(`${base}/status`, opts)
    const status = obj(st.data)
    const pairingInfo = obj(status.pairing)
    if (st.status !== 200 || pairingInfo.supported !== true || typeof status.bridgeId !== 'string') return done('unsupported')

    const ts = Math.floor(now() / 1000)
    if (ts < PAIR_MIN_TS) return done('badclock')
    const old = (await d.existing?.(status.bridgeId).catch(() => null)) ?? null
    // Verwalter dieser Bridge koppelt nicht als Gast: Sein Verwalter-Schlüssel ginge im Handy verloren, die Bridge
    // führte ihn aber weiter als Verwalter (ausgesperrt bis zum Reset). Erst die Bridge fragen, ob sie das Handy noch
    // als Verwalter kennt; ist die Kopplung veraltet, nach Rückfrage entfernen und als Gast weitermachen.
    if (d.temp && old && !old.temp) {
      const probe = await d.http.get(`${base}/pair/list`, opts).catch(() => null)
      const err = probe ? obj(probe.data) : {}
      const stale = !!probe && ((probe.status === 401 && err.reason === 'unknown_phone') || probe.status === 403)
      if (!stale) return done('alreadyAdmin')
      if (!d.dropStale || !(await d.dropStale({ bridgeId: status.bridgeId, name: typeof status.name === 'string' ? status.name : '' }))) {
        return done('alreadyAdmin')
      }
    }
    const asAdmin = !d.temp && !!old && !old.temp
    const kp = await createPairingKeyPair()
    const pub = b64encode(kp.publicRaw)
    const req = await d.http.post(`${base}/pair`, { pub, ts, label: d.label.slice(0, 24), temp: d.temp ? 1 : 0 }, { ...opts, sign: asAdmin })
    if (req.status === 409) {
      const body = obj(req.data)
      if (body.error === 'admin_exists' && asAdmin && body.reason === 'not_admin') {
        // Mit unserem Verwalter-Schlüssel angemeldet und ausdrücklich „nicht Verwalter“: Die Bridge kennt uns nicht
        // (mehr) als Verwalter. Veraltete Kopplung nach Rückfrage entfernen, dann kann das Handy neu koppeln.
        // Nur bei diesem ausdrücklichen Grund: Eine alte Nonce nach dem Einstecken kommt als 401 mit neuer Nonce,
        // das wiederholt authedAdapter still (Use Case: Bridge wird mehrmals am Tag ein- und ausgesteckt).
        const name = typeof status.name === 'string' ? status.name : ''
        if (d.dropStale && (await d.dropStale({ bridgeId: status.bridgeId, name }))) return done('staleDropped')
        return done('adminExists')
      }
      return done(body.error === 'pair_conflict' ? 'conflict' : body.error === 'admin_exists' ? 'adminExists' : 'busy')
    }
    if (req.status === 400 && obj(req.data).error === 'invalid_time') return done('badclock')
    if (req.status === 503 && obj(req.data).error === 'fs_error') return done('storageFailed')
    if (req.status !== 202 && req.status !== 200) return done('error')
    d.onPhase('waiting')

    const started = now()
    // Die längere Wartezeit gilt nur, solange die LETZTE Nachfrage die Bridge nicht erreicht hat (Hintergrund,
    // Bluetooth verbindet neu): Dann liegt das Ergebnis vielleicht schon bereit. Antwortet die Bridge wieder, gilt
    // ihre Antwort und es bleibt bei 35 s.
    let lastUnreachable = false
    let answer = req.status === 200 ? obj(req.data) : {}
    while (answer.state !== 'confirmed') {
      if (now() - started > (lastUnreachable ? PAIR_RESULT_WAIT_MS : PAIR_WAIT_MS)) return done('expired')
      await sleep(PAIR_POLL_MS)
      const poll = await d.http.post(`${base}/pair/poll`, { pub }, opts).catch(() => null)
      lastUnreachable = !poll
      if (!poll) continue
      answer = obj(poll.data)
      if (answer.state === 'conflict') return done('conflict')
      if (answer.state === 'none') return done('expired')
      if (answer.state === 'failed') {
        // Knopf wurde gedrückt, aber die Bridge konnte nicht koppeln: Grund nennen, nicht „nicht rechtzeitig“.
        return done(answer.reason === 'storage' ? 'storageFailed' : answer.reason === 'admin_exists' ? 'adminExists' : 'error')
      }
    }
    const bridgePub = b64decode(String(answer.bridgePub ?? ''))
    const phoneId = String(answer.phoneId ?? '')
    if (!/^[0-9a-f]{8}$/.test(phoneId) || answer.bridgeId !== status.bridgeId) return done('error')
    // Die Bridge muss genau unsere Zeit gespeichert haben (sie steckt im Schlüssel; sonst passt er nicht).
    if (answer.createdTs !== undefined && answer.createdTs !== ts) return done('error')
    const key = await derivePairingKey(kp.privateKey, kp.publicRaw, bridgePub, ts)
    await d.save({
      bridgeId: status.bridgeId,
      phoneId,
      keyB64: b64encode(key),
      name: typeof status.name === 'string' ? status.name : '',
      // BSSID immer übernehmen, auch beim Koppeln über Bluetooth: Die Bridge meldet in /status die Adresse IHRES
      // WLANs, unabhängig vom Weg. So verbindet die App diese Bridge später gezielt (meine Bridges, bridgeWifiJoin.ts wifiCandidates).
      ...(typeof status.bssid === 'string' && BSSID_RE.test(status.bssid.toLowerCase()) ? { bssid: status.bssid.toLowerCase() } : {}),
      ...(d.bleDeviceId ? { bleDeviceId: d.bleDeviceId } : {}),
      temp: d.temp,
      // Gleiche Zeit wie auf der Bridge (createdTs), damit beide Seiten dieselben 365 Tage bzw. 14 h zählen.
      pairedAt: ts * 1000,
    })
    return done('paired')
  } catch {
    return done('error')
  }
}
