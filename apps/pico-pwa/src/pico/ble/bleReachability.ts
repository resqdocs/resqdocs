// bleReachability.ts — was die App über Bluetooth zur Bridge anzeigt (rein, testbar).
//
// Ehrliche Anzeige (Maintainer 2026-12-08, ersetzt „eigene Trennung behält erreichbar“). Vier Zustände:
//   connected  Leitung steht und die Bridge antwortet (Herzschlag alle 5 s, Antwortfrist 3 s).
//   ready      Leitung getrennt, aber die Bridge wirbt (beim Lauschen gesehen): Senden verbindet kurz.
//   notFound   Beim Lauschen nicht gesehen, Herzschlag ohne Antwort oder Trennung durch die Bridge.
//   noBridge   Keine bekannte Bridge (noch nie gekoppelt bzw. gewählt): Verbinden-Fenster wie bisher.
//   unknown    Noch nichts bekannt (Start, Wechsel des Wegs oder der Bridge).
// Getrennt wird der Stand aus dem Lauschen (alle 10 s für 2 s, ohne Verbinden). Trennt die App selbst (Ruhezeit 120 s,
// Hintergrund), wirbt die Bridge gleich danach wieder: bis zum nächsten Lauschen gilt „bereit“, das Lauschen beginnt
// dann sofort. Geht Lauschen gar nicht (Browser ohne Suche), bleibt der Stand; Senden versucht dann direkt zu verbinden.
import type { BleSearchFailure } from './bleSearchError.ts'
import type { ListenResult } from './knownDevices.ts'

export type BlePresence = 'unknown' | 'connected' | 'ready' | 'notFound' | 'noBridge'

export type PresenceEvent =
  | { kind: 'connected' } // Verbunden bzw. die Bridge hat geantwortet
  | { kind: 'lost' } // Herzschlag ohne Antwort oder Trennung durch die Bridge (abgezogen, außer Reichweite)
  | { kind: 'released' } // die App hat selbst getrennt (Ruhezeit, Hintergrund, Wechsel)
  | { kind: 'listened'; result: ListenResult }
  | { kind: 'connectFailed'; noBridge?: boolean } // Verbinden bzw. Senden hat die Bridge nicht erreicht
  | { kind: 'reset' } // anderer Weg oder andere Bridge: unbekannt

/** Lauschen ging nicht, weil Bluetooth aus ist oder nicht erlaubt: dann ist die Bridge auch nicht zu finden. */
function failureMeansNotFound(reason: BleSearchFailure): boolean {
  return reason === 'off' || reason === 'permission'
}

/** Nächster Stand. linkConnected: Steht die Leitung gerade (dann gilt „verbunden“ vor jedem Lauschergebnis)? */
export function nextPresence(prev: BlePresence, ev: PresenceEvent, linkConnected: boolean): BlePresence {
  switch (ev.kind) {
    case 'connected':
      return 'connected'
    case 'lost':
      return 'notFound'
    case 'released':
      return prev === 'connected' ? 'ready' : prev
    case 'reset':
      return 'unknown'
    case 'connectFailed':
      return linkConnected ? 'connected' : ev.noBridge ? 'noBridge' : 'notFound'
    case 'listened': {
      if (linkConnected) return 'connected' // Lauschergebnis von vor dem Verbinden: überholt
      const r = ev.result
      if (r.kind === 'seen') return 'ready'
      if (r.kind === 'none') return 'notFound'
      if (r.kind === 'noCandidates') return 'noBridge'
      if (failureMeansNotFound(r.reason)) return 'notFound'
      // Suche geht hier nicht (Browser) oder hakte: Stand bleibt; ohne jeden Stand verhält es sich wie bisher
      // (Senden verbindet selbst, mit kurzer Frist).
      return prev === 'unknown' ? 'ready' : prev
    }
  }
}

/** „erreichbar“ für die übrige App (Einstellungen, Verbinden-Fenster): nur eine stehende Leitung ist verbunden. */
export function presenceReachable(p: BlePresence): boolean | null {
  if (p === 'unknown') return null
  return p === 'connected'
}

/** Was die Kachel Bridge in der Übersicht und die Seite Einstellungen > Bridge zeigen (beide gleich). */
export type BridgeShown = 'connected' | 'ready' | 'notFound' | 'notConnected'

/** Stand für Kachel und Seite Bridge (Maintainer 2026-12-08): „verbunden“ bei stehender Leitung bzw. im WLAN erreichbar,
 *  über Bluetooth „bereit“ (beim Lauschen gesehen) und „nicht gefunden“ nur, wenn wirklich gesucht und nichts
 *  gefunden wurde bzw. die Bridge getrennt hat oder der Herzschlag ausblieb. Ohne bekannte Bridge (noBridge) und bei
 *  unbekanntem Stand (frisch gestartet, noch nicht gesucht) „nicht verbunden“, wie im WLAN. */
export function bridgeShown(o: { reachable: boolean | null; ble: boolean; presence: BlePresence }): BridgeShown {
  if (o.reachable === true) return 'connected'
  if (!o.ble) return 'notConnected'
  if (o.presence === 'ready') return 'ready'
  if (o.presence === 'notFound') return 'notFound'
  return 'notConnected'
}

/** Darf im Einsatz gesendet werden (ohne erst das Verbinden-Fenster)? „bereit“ und „verbunden“; sonst „Mit
 *  ResQDocs-Bridge verbinden“ wie im WLAN, das Fenster sucht dort gleich (Maintainer 2026-12-08). */
export function presenceSendable(p: BlePresence): boolean {
  return p === 'connected' || p === 'ready'
}

export type CheckStep = 'presence' | 'passive' | 'active'

/** Was eine Prüfung (useBridgeConnection.check) tun soll. force = ausdrücklich angefordert (Verbinden, Tipp):
 *  verbindet. Sonst nur über eine stehende Leitung (passiv); ohne Leitung gilt der Stand aus dem Lauschen. */
export function bleCheckStep(o: { ble: boolean; force: boolean; connected: boolean }): CheckStep {
  if (!o.ble || o.force) return 'active'
  return o.connected ? 'passive' : 'presence'
}

/** Ergebnis einer Prüfung über Bluetooth als Ereignis. Eine Antwort, die auf der stehenden Leitung ausbleibt, heißt
 *  „verloren“; ist die Leitung inzwischen weg, sagt das Trennungsereignis den Grund (kein Ereignis hier). */
export function checkEvent(ok: boolean, o: { connectedBefore: boolean; connectedAfter: boolean; sameEpoch: boolean; noBridge?: boolean }): PresenceEvent | null {
  if (ok) return { kind: 'connected' }
  if (o.connectedBefore && o.connectedAfter && o.sameEpoch) return { kind: 'lost' }
  if (!o.connectedBefore && !o.connectedAfter) return { kind: 'connectFailed', noBridge: o.noBridge }
  return null
}
