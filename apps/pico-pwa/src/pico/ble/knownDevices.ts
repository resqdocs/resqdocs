// knownDevices.ts — mit welcher Bluetooth-Bridge verbinden, ohne zu fragen (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08 („meine Bridges“): Verbinden zieht die bekannten Bridges vor (alle verwalteten plus
// die zwei zuletzt als Gast genutzten, bridgePairings.ts), zuletzt genutzte zuerst; die Systemauswahl („Bridge
// suchen“) kommt nur, wenn keine davon erreichbar ist. Use Case: Bridge einstecken, tippen, abziehen, mehrmals am Tag.
//   - Eine bekannte Bridge: direkt verbinden (wartet, bis sie nach dem Einstecken wirbt; Zeitlimit im Plugin).
//   - Mehrere: kurz suchen (nur nach bekannten Kennungen, kein Fenster) und die erste sichtbare nehmen; die zuletzt
//     genutzte gewinnt, wenn mehrere fast gleichzeitig auftauchen. Keine sichtbar: null (Oberfläche bietet die Auswahl).
//     Geht die Suche selbst nicht (Plugin-Fehler), direkt die zuletzt genutzte versuchen.

import { BleSearchError, classifyBleSearchError, type BleSearchFailure } from './bleSearchError.ts'

/** So lange höchstens nach bekannten Bridges suchen (die Bridge wirbt wenige Sekunden nach dem Einstecken). */
export const BLE_FIND_MS = 8000
/** Nach dem ersten Treffer noch so lange warten, ob die bevorzugte auch auftaucht. */
export const BLE_FIND_SETTLE_MS = 400

/** Kandidaten: zuerst die zuletzt verbundene (Einstellungen), dann die bekannten in ihrer Reihenfolge, ohne doppelte. */
export function bleCandidates(current: string | null, known: { bleDeviceId?: string }[]): string[] {
  const out: string[] = []
  for (const id of [current, ...known.map((k) => k.bleDeviceId)]) if (id && !out.includes(id)) out.push(id)
  return out
}

export interface KnownFinder {
  /** Sucht ohne Fenster; ruft onSeen für jede sichtbare Kennung aus ids; endet nach ms oder wenn stop() kommt. */
  find(ids: string[], ms: number, onSeen: (id: string) => void, stop: Promise<void>): Promise<void>
}

/** Ergebnis des Lauschens: gesehen (welche), nicht gesehen, keine bekannte Bridge, Suche ging nicht (Grund). */
export type ListenResult =
  | { kind: 'seen'; id: string }
  | { kind: 'none' }
  | { kind: 'noCandidates' }
  | { kind: 'failed'; reason: BleSearchFailure }

/**
 * Lauschen ohne Verbinden (Maintainer 2026-12-08): Wirbt eine der bekannten Bridges? Auch bei nur einer Kandidatin
 * wird gesucht (anders als selectKnownDevice). Die zuletzt genutzte gewinnt; taucht zuerst eine andere auf, wartet es
 * noch BLE_FIND_SETTLE_MS. Endet früh, sobald entschieden ist, sonst nach ms oder wenn stop kommt.
 */
export async function listenForKnown(candidates: string[], ms: number, finder: KnownFinder, stop?: Promise<void>): Promise<ListenResult> {
  if (candidates.length === 0) return { kind: 'noCandidates' }
  const seen = new Set<string>()
  let done: () => void = () => {}
  const decided = new Promise<void>((r) => (done = r))
  void stop?.then(() => done())
  let settle: ReturnType<typeof setTimeout> | null = null
  try {
    await finder.find(candidates, ms, (id) => {
      if (!candidates.includes(id) || seen.has(id)) return
      seen.add(id)
      if (id === candidates[0]) done()
      else if (!settle) settle = setTimeout(done, BLE_FIND_SETTLE_MS)
    }, decided)
  } catch (e) {
    return { kind: 'failed', reason: e instanceof BleSearchError ? e.reason : classifyBleSearchError((e as Error)?.message ?? '') }
  } finally {
    if (settle) clearTimeout(settle)
    done()
  }
  const id = candidates.find((c) => seen.has(c))
  return id ? { kind: 'seen', id } : { kind: 'none' }
}

/** Gerät für den nächsten Verbindungsaufbau; null = keine bekannte Bridge erreichbar. */
export async function selectKnownDevice(candidates: string[], finder: KnownFinder): Promise<string | null> {
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]
  const seen = new Set<string>()
  let done: () => void = () => {}
  const stop = new Promise<void>((r) => (done = r))
  let settle: ReturnType<typeof setTimeout> | null = null
  try {
    await finder.find(candidates, BLE_FIND_MS, (id) => {
      if (!candidates.includes(id) || seen.has(id)) return
      seen.add(id)
      if (id === candidates[0]) done()
      else if (!settle) settle = setTimeout(done, BLE_FIND_SETTLE_MS)
    }, stop)
  } catch {
    return candidates[0]
  } finally {
    if (settle) clearTimeout(settle)
    done()
  }
  return candidates.find((id) => seen.has(id)) ?? null
}
