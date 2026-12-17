// pairingAdmin.ts — Kopplungen einer Bridge verwalten (rein, testbar): Gäste, eigene Bridge abgeben oder nur im
// Handy entfernen (Oberfläche: components/settings/bridge/BridgeLeaveSheet.vue).
//
// Nur der Verwalter („Meine Bridge“) sieht alle Kopplungen (GET /pair/list) und kann Gäste entfernen
// (POST /pair/remove). Jeder kann seine eigene Kopplung entfernen; der Verwalter gibt damit die Verwaltung ab,
// danach kann ein anderes Handy Verwalter werden. Beide Aufträge sind angemeldet (authedAdapter.ts).
// Antworten enthalten nur Kennung, Name des Handys und Zeit der Kopplung, nie Schlüssel.
import type { HttpAdapter } from './picoTypes'
import { BridgePairingError, pairingErrorOf } from './picoClient.ts'
import { BRIDGE_PAGE_TEXT } from '@resqdocs/protocol-core-ui/terms.ts'

export interface BridgePairingEntry {
  phoneId: string
  label: string
  /** Handy-Zeit beim Koppeln (Unix-Sekunden) */
  createdTs: number
}

export interface BridgePairingList {
  admin: BridgePairingEntry | null
  guests: BridgePairingEntry[]
}

function obj(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as Record<string, unknown>
    } catch {
      return null
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
}

function entry(v: unknown): BridgePairingEntry | null {
  const o = obj(v)
  if (!o || typeof o.phoneId !== 'string' || !/^[0-9a-f]{8}$/.test(o.phoneId)) return null
  return { phoneId: o.phoneId, label: typeof o.label === 'string' ? o.label : '', createdTs: Number(o.createdTs) || 0 }
}

function authFail(status: number, data: unknown): Error | null {
  if (status === 401) return pairingErrorOf(data)
  if (status === 403) return new Error('Das geht nur an deiner eigenen Bridge.')
  return null
}

/** Kopplungen der Bridge (nur für den Verwalter). */
export async function listBridgePairings(http: HttpAdapter, baseUrl: string): Promise<BridgePairingList> {
  const res = await http.get(`${baseUrl.replace(/\/+$/, '')}/pair/list`, { connectTimeout: 5000, readTimeout: 5000 })
  const fail = authFail(res.status, res.data)
  if (fail) throw fail
  if (res.status < 200 || res.status >= 300) throw new Error(`Kopplungen nicht abrufbar (HTTP ${res.status})`)
  const o = obj(res.data)
  const guests = Array.isArray(o?.guests) ? (o!.guests as unknown[]).map(entry).filter((e): e is BridgePairingEntry => !!e) : []
  return { admin: entry(o?.admin), guests }
}

/** Eine Kopplung entfernen: Verwalter jede, sonst nur die eigene. */
export async function removeBridgePairing(http: HttpAdapter, baseUrl: string, phoneId: string): Promise<void> {
  if (!/^[0-9a-f]{8}$/.test(phoneId)) throw new Error('Ungültige Kennung')
  const res = await http.post(`${baseUrl.replace(/\/+$/, '')}/pair/remove`, { phoneId }, { connectTimeout: 5000, readTimeout: 5000 })
  const fail = authFail(res.status, res.data)
  if (fail) throw fail
  if (res.status === 404) return // schon weg
  if (res.status < 200 || res.status >= 300) throw new Error(`Entfernen fehlgeschlagen (HTTP ${res.status})`)
}

/**
 * Ergebnis von „Bridge abgeben“:
 *   done        auf der Bridge und im Handy entfernt, die Bridge ist frei
 *   stale       die Bridge kannte dieses Handy nicht (mehr), z. B. zurückgesetzt: nur im Handy entfernt
 *   none        keine eigene Bridge dieses Handys (nichts abzugeben)
 *   unreachable genau diese Bridge antwortet nicht (Netzfehler, keine oder eine andere Bridge): nichts entfernt
 *   noPairing   die Bridge antwortet, kennt aber gar keine Kopplung (Firmware ohne Kopplung): nichts entfernt,
 *               auf ihr ist dieses Handy auch nicht eingetragen
 * Netzfehler werden nie als Text des Betriebssystems weitergegeben (Maintainer 2026-12-08), sondern zu unreachable.
 */
export type LeaveResult = 'done' | 'none' | 'stale' | 'unreachable' | 'noPairing'

/** Der Auftrag kam gar nicht an (Netzfehler des Adapters), im Unterschied zu einer Antwort der Bridge. */
class NotReached extends Error {}

/** Die Bridge hat geantwortet und das Entfernen abgelehnt; message ist ein Text der App, nie des Betriebssystems. */
export class LeaveRefused extends Error {}

/**
 * Meldung, wenn „Bridge abgeben“ nicht geklappt hat. Nur Texte der App: Kopplungs-Fehler (mit Tab-Platzhalter für
 * TermText) und Ablehnungen der Bridge; alles andere (Netz, Bluetooth, Hintergrund) heißt „Bridge nicht erreichbar.“
 */
export function leaveFailureText(r: unknown): string {
  if (r === 'noPairing') return BRIDGE_PAGE_TEXT.leaveNoPairing
  if (r instanceof BridgePairingError) return BRIDGE_PAGE_TEXT.leaveFailed(r.rich)
  if (r instanceof LeaveRefused) return BRIDGE_PAGE_TEXT.leaveFailed(r.message)
  return BRIDGE_PAGE_TEXT.leaveUnreachable
}

/** Adapter, dessen Netzfehler als NotReached ankommen; Kopplungs-Fehler der Anmeldung bleiben, wie sie sind. */
function tagged(http: HttpAdapter): HttpAdapter {
  const tag = (e: unknown): never => {
    throw e instanceof BridgePairingError ? e : new NotReached()
  }
  return {
    get: (url, opts) => http.get(url, opts).catch(tag),
    post: (url, body, opts) => http.post(url, body, opts).catch(tag),
  }
}

/**
 * „Bridge abgeben“ für eine der eigenen Bridges (ein Handy kann mehrere haben): Kopplung dieses Handys auf der Bridge
 * entfernen und erst danach im Handy löschen. Nur, wenn gerade genau diese Bridge antwortet (alle Bridges haben
 * dieselbe WLAN-Adresse). So bleibt keine Bridge zurück, die dieses Handy führt, ohne dass das Handy es weiß.
 * Geht das nicht (unreachable, noPairing), entscheidet die Oberfläche: „Nur von diesem Handy entfernen“
 * (removeBridgeLocally).
 */
export async function leaveAdminBridge(
  http: HttpAdapter,
  baseUrl: string,
  store: { forBridge(bridgeId: string): Promise<{ pairing: { bridgeId: string; phoneId?: string; temp: boolean; name?: string } } | null>; remove(bridgeId: string): Promise<void> },
  bridgeId: string,
): Promise<LeaveResult> {
  const entry = (await store.forBridge(bridgeId))?.pairing
  if (!entry || entry.temp || !entry.phoneId) return 'none'
  const own = { bridgeId: entry.bridgeId, phoneId: entry.phoneId }
  const base = baseUrl.replace(/\/+$/, '')
  const net = tagged(http)
  try {
    const st = await net.get(`${base}/status`, { connectTimeout: 5000, readTimeout: 5000 })
    const o = obj(st.data)
    if (st.status !== 200 || !o) return 'unreachable'
    if (typeof o.bridgeId !== 'string') {
      // Firmware ohne Kopplung (kennt keine bridgeId): Ist es dem Namen nach diese Bridge, ist auf ihr nichts
      // eingetragen. Sonst antwortet eine andere Bridge.
      return typeof o.name === 'string' && !!entry.name && o.name === entry.name ? 'noPairing' : 'unreachable'
    }
    if (o.bridgeId !== own.bridgeId) return 'unreachable'
    await removeBridgePairing(net, base, own.phoneId)
  } catch (e) {
    if (e instanceof NotReached) return 'unreachable'
    // Die Bridge kennt dieses Handy gar nicht (mehr): Es gibt dort nichts abzugeben, die Kopplung im Handy ist veraltet.
    if (e instanceof BridgePairingError && e.kind === 'unknown') {
      await store.remove(own.bridgeId)
      return 'stale'
    }
    if (e instanceof BridgePairingError) throw e
    // Antwort der Bridge mit eigenem Text (403, HTTP-Status): als LeaveRefused, damit nur dieser Text angezeigt wird.
    throw new LeaveRefused((e as Error)?.message || BRIDGE_PAGE_TEXT.leaveUnreachable)
  }
  await store.remove(own.bridgeId)
  return 'done'
}

/** Was „Meine Bridges“ und die Auswahl über eine Bridge wissen (Ausschnitt aus bridgePairings.ts und den Einstellungen). */
export interface LocalBridgeState {
  forBridge(bridgeId: string): Promise<{ pairing: { bridgeId: string; name: string; bleDeviceId?: string; bssid?: string } } | null>
  remove(bridgeId: string): Promise<void>
  settings: { bleDeviceId: string | null; bleDeviceName: string }
  saveSettings(patch: { bleDeviceId: null; bleDeviceName: string }): Promise<void>
}

/**
 * Bridge nur in diesem Handy vergessen (eigene ohne Bridge, Gast aus der Liste): Kopplung bzw. gemerkte Kennung aus
 * „Meine Bridges“ entfernen und, war sie die gewählte Bluetooth-Bridge, die Auswahl zurücksetzen. Dann zieht die App
 * sie beim Verbinden nicht mehr vor und die Karte „Deine Bridge“ zeigt sie nicht mehr. Die WLAN-Adresse bleibt (sie
 * ist für alle Bridges gleich). Rückgabe: die vergessene Bridge (für weitere Aufräumarbeiten) oder null.
 */
export async function removeBridgeLocally(s: LocalBridgeState, bridgeId: string): Promise<{ name: string; bssid?: string; wasSelected: boolean } | null> {
  const p = (await s.forBridge(bridgeId))?.pairing
  if (!p) return null
  await s.remove(bridgeId)
  // Gewählt: über die Bluetooth-Kennung, ohne gemerkte Kennung über den Namen (Auswahl des Systems).
  const selected = !!s.settings.bleDeviceId && (p.bleDeviceId ? s.settings.bleDeviceId === p.bleDeviceId : !!p.name && s.settings.bleDeviceName === p.name)
  if (selected) await s.saveSettings({ bleDeviceId: null, bleDeviceName: '' })
  return { name: p.name, ...(p.bssid ? { bssid: p.bssid } : {}), wasSelected: selected }
}
