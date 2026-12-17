// bridgeGiveAway.ts — „Bridge abgeben“ als geführter Ablauf (rein, testbar; Maintainer 2026-12-15, Entwurf „Bridge
// abgeben 3.0“): Die Bridge wird ganz frei. Alle Gäste weg, der Text auf dem Knopf gelöscht (dafür hält man den Knopf),
// ein neuer zufälliger Name (Maintainer: die Bridge hängt nicht an ihrem Namen, er unterscheidet nur Bridges) und
// zuletzt dieses Handy entfernt. Alles über Aufträge, die Firmware 0.6.0 schon
// kennt (/pair/remove, /stored/clear, /config).
//
// Reihenfolge hängt am Verbindungsweg (bridge_s2.ino, route): Über Bluetooth verlangt die Bridge immer eine Anmeldung,
// also muss der Name VOR dem Entfernen dieses Handys geändert werden. Über WLAN startet ein neuer Name das WLAN der Bridge
// neu (das Handy verliert die Verbindung), also kommt er ZULETZT; ohne Kopplung nimmt die Bridge ihn im WLAN ohne Anmeldung.

/** Neuer zufälliger Name (eigener Teil, 6 Zeichen aus Großbuchstaben und Ziffern, gültig nach ConfigStore.h ssidIdValid).
 *  Ohne leicht verwechselbare Zeichen (0/O, 1/I), weil man ihn ggf. von Hand im WLAN wählt. */
const NAME_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function randomSsidId(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(6)].map((b) => NAME_CHARS[b % NAME_CHARS.length]).join('')
}

export type GiveAwayItem = 'guests' | 'text' | 'name' | 'self'

export interface GiveAwayState {
  /** Kennungen der gekoppelten Gäste (Handys) */
  guests: string[]
  /** Liegt ein Text auf dem Knopf? */
  hasText: boolean
  /** Neuer eigener Teil des Namens (randomSsidId) */
  newSsidId: string
  ble: boolean
}

/** Was beim Abgeben passiert, in der Reihenfolge des Ablaufs. Dieses Handy kommt immer vor bzw. nach dem Namen, siehe oben. */
export function giveAwayItems(s: GiveAwayState): GiveAwayItem[] {
  const items: GiveAwayItem[] = []
  if (s.guests.length) items.push('guests')
  if (s.ble) items.push('name')
  if (s.hasText) items.push('text')
  items.push('self')
  if (!s.ble) items.push('name')
  return items
}

export interface GiveAwayDeps {
  removePairing(phoneId: string): Promise<void>
  /** Neuer eigener Teil des Namens (ohne „ResQDocs-“) */
  setSsidId(id: string): Promise<void>
  clearStored(): Promise<void>
  /** Der Auftrag braucht den gedrückten Knopf (ButtonRequiredError) */
  isButtonRequired(e: unknown): boolean
  wait(ms: number): Promise<void>
  /** Kennung dieses Handys auf der Bridge */
  selfPhoneId: string
}

export type ItemPhase = 'busy' | 'hold' | 'done'
export type GiveAwayResult = 'done' | 'stopped' | 'holdTimeout'

/** So oft fragt die App, ob der Knopf gedrückt ist, und so lange wartet sie höchstens. */
export const HOLD_POLL_MS = 700
export const HOLD_TIMEOUT_MS = 120_000

/**
 * Führt die Schritte aus. Abbrechen geht bis vor dem Entfernen dieses Handys (danach nicht mehr ehrlich möglich: ohne
 * Kopplung ist die Verwaltung weg). Wirft bei einer Antwort der Bridge, die nichts mit dem Knopf zu tun hat; die
 * Oberfläche führt dann in den Weg „Ohne Verbindung freigeben“.
 */
export async function runGiveAway(
  items: GiveAwayItem[],
  s: GiveAwayState,
  deps: GiveAwayDeps,
  hooks: { onItem(item: GiveAwayItem, phase: ItemPhase): void; stopped(): boolean },
): Promise<GiveAwayResult> {
  let selfDone = false
  for (const item of items) {
    // Nach dem Entfernen dieses Handys läuft der Rest (Name im WLAN) immer durch: Abbrechen hieße dann halb frei.
    if (!selfDone && hooks.stopped()) return 'stopped'
    hooks.onItem(item, 'busy')
    if (item === 'guests') {
      for (const g of s.guests) await deps.removePairing(g)
    } else if (item === 'name') {
      await deps.setSsidId(s.newSsidId)
    } else if (item === 'self') {
      await deps.removePairing(deps.selfPhoneId)
      selfDone = true
    } else {
      let waited = 0
      let asked = false
      for (;;) {
        try {
          await deps.clearStored()
          break
        } catch (e) {
          if (!deps.isButtonRequired(e)) throw e
          if (!asked) {
            hooks.onItem('text', 'hold')
            asked = true
          }
          if (hooks.stopped()) return 'stopped'
          if (waited >= HOLD_TIMEOUT_MS) return 'holdTimeout'
          await deps.wait(HOLD_POLL_MS)
          waited += HOLD_POLL_MS
        }
      }
    }
    hooks.onItem(item, 'done')
  }
  return 'done'
}
