import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter } from '@/pico/bridgeTransport'
import { createPicoClient } from '@/pico/picoClient'
import type { OsMode } from '@/pico/picoTypes'
import { haptic } from '@/shell/haptics'
import { diagLog, errorCode } from '@/diagnostics/diag'

/**
 * Einsatz-Send an die Pico-Bridge. Dünner Wrapper um die gekapselte Pico-Schicht
 * (`@/pico/picoClient`) — eine HTTP-Implementierung, eine konfigurierbare
 * Base-URL (App-Einstellung `picoBaseUrl`, S2-Default 10.10.10.1). UI-Komponenten
 * greifen nur über dieses Composable zu; keine Patientendaten in URL/Logs.
 */
export type { OsMode }

export interface PicoApiOptions {
  /** Base-URL überschreiben; sonst die App-Einstellung `picoBaseUrl`. */
  host?: string
}

export function usePicoApi(options: PicoApiOptions = {}) {
  const storage = useStorage()
  const baseUrl = (): string => options.host ?? storage.settings.picoBaseUrl
  const client = createPicoClient(bridgeHttpAdapter(), baseUrl)

  /** Sendet den Text an die Bridge (USB-HID). Text nur transient im Body.
   * delayMs = Tippgeschwindigkeit (ms/Zeichen) aus den Einstellungen; fehlt → Firmware-Default. */
  async function typeText(text: string, os: OsMode = 'win_de', delayMs?: number): Promise<void> {
    // Rückmeldung für die Hand: gelungen bzw. fehlgeschlagen (Regler „Vibration“). Der Fehler geht unverändert
    // an die Aufrufstelle weiter.
    const send = async (): Promise<void> => {
      try {
        await client.typeText({ text, os, delayMs })
        haptic('sendOk')
      } catch (err) {
        haptic('sendFailed')
        throw err
      }
    }
    // Fehlerprotokoll (nur wenn eingeschaltet): Weg, Dauer, Ergebnis bzw. Fehlerkennung; nie der Text. Die Länge des
    // Texts nur im erweiterten Fehlerprotokoll.
    const started = Date.now()
    const transport = storage.settings.bridgeTransport
    try {
      await send()
      diagLog('bridge', 'send', { ok: true, transport, ms: Date.now() - started })
    } catch (err) {
      diagLog('bridge', 'send', { ok: false, transport, code: errorCode(err), ms: Date.now() - started }, { lvl: 'warn' })
      throw err
    } finally {
      diagLog('bridge', 'sendSize', { chars: text.length, level: delayMs ?? 0 }, { extended: true })
    }
  }

  /** Prüft die Erreichbarkeit der Bridge (für die Verbindungsanzeige). */
  async function isReachable(): Promise<boolean> {
    return client.health()
  }

  return { typeText, isReachable }
}
