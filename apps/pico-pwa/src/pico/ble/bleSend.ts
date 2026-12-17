// bleSend.ts — Senden über Bluetooth vorbereiten: erst sehen, ob die Bridge da ist, dann verbinden (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08 (Stick vom Strom, Senden zeigte erst nach 10 s einen allgemeinen Fehler):
//   - Leitung steht: kurz prüfen (Health, Antwortfrist 3 s). Antwortet die Bridge, gleich tippen. Sonst gilt die
//     Leitung als verloren und es geht weiter wie ohne Leitung.
//   - Keine Leitung: Stufe „Verbinde mit Bridge …“, bis zu 2 s auf das Werben der bekannten Bridges lauschen
//     (die zuletzt genutzte zuerst). Gesehen: verbinden, kurz prüfen, dann tippen. Nicht gesehen: „nicht gefunden“
//     (statt eines allgemeinen Fehlers nach 10 s); der Protokolltext bleibt, ein neuer Tipp versucht es wieder.
//   - Lauschen geht nicht (Browser ohne Suche, Fehler der Suche): direkt verbinden, mit kurzer Frist.
//     Bluetooth aus oder nicht erlaubt: sagen, was zu tun ist.
// Was nach dem Prüfen beim Tippen passiert (auch „unklar, ob angekommen“), bleibt wie bisher (bleHttp.ts).
// Derselbe Ablauf sucht im Verbinden-Fenster („Bridge suchen“, Maintainer 2026-12-08): dort länger lauschen
// (SEARCH_LISTEN_MS, endet früh, sobald die Bridge gesehen ist), Stufe „Verbinde mit Bridge …“ erst nach dem Sehen
// (found), und Schließen bricht ab (cancelled: kein Verbinden mehr, kein neuer Stand).
import { BLE_FIND_MS, type ListenResult } from './knownDevices.ts'

/** So lange beim Senden höchstens lauschen. */
export const SEND_LISTEN_MS = 2000
/** So lange sucht das Verbinden-Fenster höchstens (die Bridge wirbt wenige Sekunden nach dem Einstecken). */
export const SEARCH_LISTEN_MS = BLE_FIND_MS
/** Frist für den direkten Verbindungsversuch, wenn Lauschen nicht geht. */
export const SEND_DIRECT_CONNECT_MS = 3000

export type SendReady =
  | { ok: true }
  | { ok: false; reason: 'notFound' | 'noBridge' | 'off' | 'permission' | 'cancelled' }

export interface SendOptions {
  /** Höchstens so lange lauschen (Standard SEND_LISTEN_MS). */
  listenMs?: number
  /** Gesehen (bzw. direkter Versuch): gleich wird verbunden. */
  found?(): void
  /** Abgebrochen (Fenster geschlossen): nach dem Lauschen nicht mehr verbinden. */
  cancelled?(): boolean
}

export interface SendDeps {
  connected(): boolean
  epoch(): number
  /** Passive Health über die stehende Leitung (Antwortfrist 3 s); true = die Bridge hat geantwortet. */
  check(): Promise<boolean>
  lost(epoch: number): void
  listen(ms: number): Promise<ListenResult>
  /** Verbinden (id: gesehene Bridge, null: wie sonst gewählt); wirft, wenn es nicht klappt. */
  connect(id: string | null, o: { timeoutMs?: number }): Promise<void>
  /** Sichtbare Stufe „Verbinde mit Bridge …“ beginnt. */
  connecting(): void
}

/** Hintergrund (SuspendedError) geht unverändert weiter; alles andere beim Verbinden heißt „nicht gefunden“. */
function isSuspended(e: unknown): boolean {
  return (e as { suspended?: boolean } | null)?.suspended === true
}

async function checkOrLose(d: SendDeps): Promise<boolean> {
  const ep = d.epoch()
  if (await d.check().catch(() => false)) return true
  if (d.connected() && d.epoch() === ep) d.lost(ep)
  return false
}

export async function prepareBleSend(d: SendDeps, o: SendOptions = {}): Promise<SendReady> {
  if (d.connected() && (await checkOrLose(d))) return { ok: true }
  d.connecting()
  const r = await d.listen(o.listenMs ?? SEND_LISTEN_MS)
  if (o.cancelled?.()) return { ok: false, reason: 'cancelled' }
  if (r.kind === 'none') return { ok: false, reason: 'notFound' }
  if (r.kind === 'noCandidates') return { ok: false, reason: 'noBridge' }
  if (r.kind === 'failed' && (r.reason === 'off' || r.reason === 'permission')) return { ok: false, reason: r.reason }
  o.found?.()
  try {
    if (r.kind === 'seen') await d.connect(r.id, {})
    else await d.connect(null, { timeoutMs: SEND_DIRECT_CONNECT_MS })
  } catch (e) {
    if (isSuspended(e)) throw e
    return { ok: false, reason: 'notFound' }
  }
  if (!(await checkOrLose(d))) return { ok: false, reason: 'notFound' }
  return { ok: true }
}
