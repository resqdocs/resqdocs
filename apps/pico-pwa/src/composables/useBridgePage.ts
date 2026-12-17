// useBridgePage.ts — von anderen Stellen aus die Seite Einstellungen → Bridge öffnen (Muster useActiveTab).
//
// Der Einsatz zeigt ohne verbundene Bridge statt eines gesperrten „An Zielgerät senden“ den Knopf
// „Mit ResQDocs-Bridge verbinden“. Er öffnet die kurze Anleitung (BridgeConnectDialog, openBridgeConnect).
// Von dort führt „Weitere Einstellungen“ auf die Seite Bridge (openBridgePage): App.vue wechselt in den Tab
// Einstellungen, SettingsTab öffnet dort die Unterseite Bridge.
import { ref, shallowRef } from 'vue'

export const bridgePageRequest = ref(0)

/** Die Seite Einstellungen > Bridge ist aufgeschlagen (BridgePage). Über Bluetooth prüft die App dort, wie im
 *  Einsatz, die Leitung bzw. lauscht auf die Bridge (pico/useBridgeConnection.ts). */
export const bridgePageShown = ref(false)

export function openBridgePage(): void {
  bridgePageRequest.value++
}

export const bridgeConnectRequest = ref(0)
/** Senden aus dem Einsatz: Ist es gesetzt, bleibt das Fenster nach „Verbunden“ offen und bietet
 *  „An Zielgerät senden“ an (Maintainer 2026-12-07: kein Zuklappen und erneutes Tippen unten im Einsatz). */
export const bridgeConnectSend = shallowRef<(() => void) | null>(null)

/** Senden scheiterte an der Kopplung (BridgePairingError.kind): Das Fenster beginnt mit „Für diese Schicht koppeln“
 *  und sendet danach selbst (Maintainer 2026-12-08). null = normales Verbinden. */
export const bridgeConnectPairing = ref<'required' | 'expired' | 'unknown' | null>(null)
/** Zeitpunkt der letzten Gast-Kopplung aus dem Fenster: Scheitert das Senden direkt danach erneut an der Kopplung,
 *  zeigt der Einsatz die Meldung, statt das Fenster gleich wieder zu öffnen. */
export const bridgeGuestPaired = { at: 0 }

export function openBridgeConnect(send?: () => void, o: { pairing?: 'required' | 'expired' | 'unknown' } = {}): void {
  bridgeConnectSend.value = typeof send === 'function' ? send : null
  bridgeConnectPairing.value = o.pairing ?? null
  bridgeConnectRequest.value++
}
