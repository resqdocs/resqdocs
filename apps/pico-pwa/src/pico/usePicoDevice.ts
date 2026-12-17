import { ref, computed } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter } from './bridgeTransport'
import { BridgePairingError, createPicoClient } from './picoClient'
import { useFirmwareNotice } from './useFirmwareNotice'
import { useBridgeConnection } from './useBridgeConnection'
import { useTypingProgress } from './useTypingProgress'
import { countChars } from './typingProgress'
import type { OsMode, PicoStatus } from './picoTypes'
import { bridgeOs } from './targetDevice'
import { normalizeForTyping } from '@resqdocs/protocol-core/typeable'

/**
 * Composable für den Gerät/Pico-Bereich. Kapselt die Pico-Kommunikation
 * über picoClient — KEINE HTTP-Logik in Komponenten. Kein Auto-Connect, kein
 * Auto-Send. Der Testtext lebt NUR im RAM (wird nicht persistiert).
 */
export function usePicoDevice() {
  const storage = useStorage()
  // Base-URL live aus den App-Einstellungen (über die gekapselte Storage-Schicht).
  // WLAN oder Bluetooth je nach Einstellung, mit Anmeldung, sobald gekoppelt (bridgeTransport.ts).
  const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
  const typingProgress = useTypingProgress()

  const reachable = ref<boolean | null>(null)
  const status = ref<PicoStatus | null>(null)
  const testText = ref('') // flüchtig, niemals persistiert
  const os = ref<OsMode>(bridgeOs(storage.settings.defaultOs))
  const busy = ref(false)
  const error = ref<string | null>(null)

  const baseUrl = computed(() => storage.settings.picoBaseUrl)

  function setBaseUrl(url: string): void {
    storage.saveSettings({ picoBaseUrl: url })
  }

  const firmwareNotice = useFirmwareNotice()
  // Geteilter Verbindungszustand: Einstellungen-Prüfungen halten auch den
  // Header-Indikator aktuell, damit beide nicht auseinanderlaufen.
  const bridge = useBridgeConnection()

  async function checkHealth(): Promise<void> {
    busy.value = true
    error.value = null
    try {
      reachable.value = await client.health()
      bridge.markReachable(reachable.value)
      // Firmware-Check huckepack auf den erfolgreichen Kontakt (gedrosselt).
      if (reachable.value) void firmwareNotice.checkAfterContact()
    } finally {
      busy.value = false
    }
  }

  async function fetchStatus(): Promise<void> {
    busy.value = true
    error.value = null
    try {
      status.value = await client.status()
      reachable.value = true
      bridge.markReachable(true)
      firmwareNotice.reportStatus(status.value) // bereits geladen - kein Extra-Request
    } catch (e) {
      status.value = null
      reachable.value = false
      bridge.markReachable(false)
      error.value = e instanceof BridgePairingError ? e.rich : (e as Error).message // rich: mit Tab-Verweis (TermText)
    } finally {
      busy.value = false
    }
  }

  /** `stillTyping`: nichts gesendet, weil die Bridge den vorigen Auftrag noch tippt; ein Hinweis, kein Fehler. */
  async function sendTest(): Promise<{ ok: boolean; typed?: number; error?: string; stillTyping?: boolean }> {
    busy.value = true
    error.value = null
    try {
      // Mit der EINGESTELLTEN Tippgeschwindigkeit senden, nicht mit dem Firmware-Default.
      // Ohne delayMs tippte der Testtext immer mit 60 ms (picoClient.ts haengt den Wert nur an, wenn
      // er gesetzt ist; bridge_s2.ino faellt sonst auf 60 zurueck) - der Test lief also unabhaengig
      // vom Regler und an beiden Reglerenden gleich schnell. Genau der Knopf, mit dem man die
      // Einstellung ausprobiert, zeigte ihre Wirkung nicht.
      // In der getippten Form (wie der Protokolltext), damit der Fortschritt dieselben Zeichen zählt.
      const sent = normalizeForTyping(testText.value)
      // Voriger Auftrag nicht fertig gemeldet und die Bridge tippt ihn noch: nicht anhängen, Fortschritt zeigen.
      // Kein Fehler (Maintainer 2026-12-09): das Fenster zeigt es als Hinweis wie das Senden im Einsatz.
      if (await typingProgress.resumeIfStillTyping()) return { ok: false, stillTyping: true }
      const r = await client.typeText({
        text: sent,
        os: os.value,
        delayMs: storage.settings.typingDelayMs,
      })
      // Auch der Testtext zeigt den Fortschritt - damit laesst sich die Tippgeschwindigkeit ausprobieren.
      typingProgress.start({ total: countChars(sent), delayMs: storage.settings.typingDelayMs })
      return { ok: true, typed: r.typed }
    } catch (e) {
      error.value = e instanceof BridgePairingError ? e.rich : (e as Error).message // rich: mit Tab-Verweis (TermText)
      return { ok: false, error: error.value }
    } finally {
      busy.value = false
    }
  }

  /** POST /config: setzt die SSID-ID. Bei Erfolg startet der AP neu. */
  async function setSsidId(ssidId: string): Promise<{ ok: boolean; restartRequired?: boolean; error?: string }> {
    busy.value = true
    error.value = null
    try {
      const r = await client.setConfig({ ssidId: ssidId.trim() })
      // Nach dem AP-Neustart ist der alte Status nicht mehr aussagekräftig.
      if (r.restartRequired) {
        status.value = null
        reachable.value = null
      }
      return { ok: r.ok, restartRequired: r.restartRequired }
    } catch (e) {
      error.value = e instanceof BridgePairingError ? e.rich : (e as Error).message // rich: mit Tab-Verweis (TermText)
      return { ok: false, error: error.value }
    } finally {
      busy.value = false
    }
  }

  return { reachable, status, testText, os, busy, error, baseUrl, setBaseUrl, checkHealth, fetchStatus, sendTest, setSsidId }
}
