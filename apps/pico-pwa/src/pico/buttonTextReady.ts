// buttonTextReady.ts — Text für den Knopf: Verbindung und Anmeldung schon beim Öffnen des Fensters (rein, testbar).
//
// Laden, Speichern und Entfernen gehen nur, während der Knopf an der Bridge gedrückt ist; die Bridge wertet das Halten
// aus (sehr langes Halten ist dort „alle Kopplungen löschen“). Darum baut das Fenster beim Öffnen Verbindung und
// Sitzung (Kennung der Bridge, Nonce) schon auf: Ein Tipp mit gedrücktem Knopf braucht dann nur noch den Auftrag
// selbst, und ein Fehler (Bridge nicht gefunden, Bluetooth aus) steht da, bevor jemand den Knopf hält. Solange das
// Fenster offen ist, hält ein Auftrag alle BUTTON_TEXT_WARM_MS die Verbindung (sonst gäbe die App sie nach 120 s Ruhe
// frei und der nächste Tipp müsste erst wieder verbinden).
import type { SendReady } from './ble/bleSend.ts'

/** Abstand, in dem das offene Fenster die Verbindung hält; kürzer als die Ruhezeit (idleRelease BLE_IDLE_RELEASE_MS). */
export const BUTTON_TEXT_WARM_MS = 60_000

export type ButtonTextReady =
  | { kind: 'ready' }
  /** Fenster inzwischen zu: nichts melden. */
  | { kind: 'cancelled' }
  | { kind: 'notReachable'; reason: 'notFound' | 'noBridge' | 'off' | 'permission' }

/**
 * Erst verbinden (Bluetooth: bekannte Bridge suchen wie beim Senden; WLAN: sofort ok), dann die Sitzung aufbauen
 * (angemeldete Abfrage GET /stored holt Kennung und Nonce). Ohne Verbindung keine Abfrage: der Grund steht sofort da.
 */
export async function prepareButtonText(d: { connect: () => Promise<SendReady>; session: () => Promise<void> }): Promise<ButtonTextReady> {
  const r = await d.connect()
  if (!r.ok) return r.reason === 'cancelled' ? { kind: 'cancelled' } : { kind: 'notReachable', reason: r.reason }
  await d.session()
  return { kind: 'ready' }
}
