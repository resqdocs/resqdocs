// pairSearch.ts — „Suche Bridge in der Nähe“ beim Koppeln über Bluetooth (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08 (Prototyp Einstellungen > Bridge > Bridge koppeln): Die App sucht selbst, ohne
// Auswahlfenster des Systems. Bridges, mit denen das Handy schon gekoppelt ist, stehen nicht in der Liste.
//   - Genau eine neue Bridge in der Nähe: ohne Auswahl weiter.
//   - Mehrere: Liste, die nächste (stärkstes Signal) oben, ein Tipp.
//   - Keine bis zum Ende der Suche: „Keine neue Bridge gefunden“ mit „Nochmal suchen“.
// Nach dem ersten Treffer wartet die Suche noch PAIR_SEARCH_SETTLE_MS, ob eine zweite auftaucht (eine Bridge wirbt
// etwa alle 100 ms; zwei eingesteckte sind in dieser Zeit beide zu sehen).
import type { SeenBridge } from './bleLink.ts'

/** So lange höchstens suchen. */
export const PAIR_SEARCH_MS = 15000
/** Nach dem ersten Treffer noch so lange auf weitere warten. */
export const PAIR_SEARCH_SETTLE_MS = 2500
/** Ab dieser Signalstärke (dBm) gilt die nächste Bridge als „sehr nah“ (Handy liegt daneben). */
export const NEAR_RSSI = -70

/** Neue Bridges (nicht in knownIds), je Gerät das stärkste Signal, die nächste zuerst. */
export function newBridges(seen: Iterable<SeenBridge>, knownIds: Iterable<string | undefined>): SeenBridge[] {
  const known = new Set([...knownIds].filter((id): id is string => !!id))
  const best = new Map<string, SeenBridge>()
  for (const b of seen) {
    if (known.has(b.deviceId)) continue
    const old = best.get(b.deviceId)
    if (!old || b.rssi > old.rssi) best.set(b.deviceId, { ...b, name: b.name || old?.name || '' })
  }
  return [...best.values()].sort((a, b) => b.rssi - a.rssi || a.name.localeCompare(b.name))
}

export type SearchOutcome = { kind: 'one'; bridge: SeenBridge } | { kind: 'many'; list: SeenBridge[] } | { kind: 'none' }

/** Ergebnis der Suche, wenn sie entscheidet (nach dem Warten auf weitere oder am Ende): eine, mehrere, keine. */
export function searchOutcome(list: SeenBridge[]): SearchOutcome {
  if (list.length === 0) return { kind: 'none' }
  if (list.length === 1) return { kind: 'one', bridge: list[0] }
  return { kind: 'many', list }
}

/** „sehr nah“ nur für die erste der Liste und nur mit starkem Signal; alle anderen „weiter weg“. */
export function isNear(list: SeenBridge[], i: number): boolean {
  return i === 0 && list[0].rssi >= NEAR_RSSI
}
