import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter } from './bridgeTransport'
import { createPicoClient } from './picoClient'
import { createFirmwareNotice, type FirmwareNotice } from './firmwareNotice'
import { bundledManifest } from './firmwareAsset'

/**
 * Singleton-Anbindung des Firmware-Aktualitaets-Checks (Muster
 * useDisclaimer): Einsatz, Header und Einstellungen teilen denselben
 * Hinweis-Zustand. Logik (testbar): firmwareNotice.ts.
 */
let shared: FirmwareNotice | null = null

export function useFirmwareNotice(): FirmwareNotice {
  if (!shared) {
    const storage = useStorage()
    const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
    // Läuft nie auf Nutzeraktion (huckepack nach einer Erreichbarkeitsprüfung): passiv, damit es über Bluetooth weder
    // verbindet noch die Ruhezeit verlängert.
    shared = createFirmwareNotice({ manifest: bundledManifest(), fetchStatus: () => client.status({ passive: true }) })
  }
  return shared
}
