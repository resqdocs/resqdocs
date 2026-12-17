import { computed, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter } from './bridgeTransport'
import { createPicoClient } from './picoClient'
import { compareVersions, FirmwareRebootTimeout, runFirmwareUpdate, type UpdatePhase } from './firmwareUpdate'
import { bundledManifest, loadBundledFirmware } from './firmwareAsset'
import { useBridgeWifi } from './bridgeWifi'
import { useBridgeConnection } from './useBridgeConnection'
import { useFirmwareNotice } from './useFirmwareNotice'
import type { PicoStatus } from './picoTypes'

/**
 * Composable fuer das OTA-Firmware-Update. Duenne Vue-Anbindung:
 * die Logik lebt in firmwareUpdate.ts (pur, getestet), die Artefakte in
 * firmwareAsset.ts. KEINE HTTP-Logik in Komponenten.
 *
 * Zustand als Singleton (Build 43): Fenster „Firmware“, Ablauf „Bridge einrichten“ und der Hinweis oben zeigen
 * dasselbe Update; ein zweites kann nicht parallel starten. Ansichten leiten ihr Ergebnis aus phase/error/lost ab, auch
 * wenn sie erst während des Updates geöffnet wurden.
 * Wiederverbinden nach dem Neustart (Build 43): Beim Neustart verschwindet das WLAN der Bridge. Android gibt dabei die
 * Bindung der App frei, iOS wechselt evtl. in ein anderes Netz. Hat die App das Bridge-WLAN selbst verbunden:
 *   iOS:     tritt dem gemerkten Netz von selbst wieder bei (ohne Auswahl).
 *   Android: ohne Auswahlfenster nur, wenn die App Name UND Adresse (BSSID) der Bridge kennt; die meldet die Bridge erst
 *            ab Firmware 0.6.0. Beim Wechsel von 0.5.x fragt Android deshalb einmal nach: needsTap zeigt den Knopf
 *            „Mit Bridge-WLAN verbinden“ gleich zu Beginn des Neustarts (Auswahl des Systems, Bridge wählen).
 * Sonst erscheint der Knopf nach WAITING_HINT_MS ohne Antwort.
 */
const phase = ref<UpdatePhase | 'idle' | 'error'>('idle')
const progress = ref(0) // 0..1 (Upload-Anteil)
const error = ref<string | null>(null)
/** Nach dem Neustart wartet die App schon länger auf die Bridge (Hinweis und Knopf zum Wiederverbinden). */
const waiting = ref(false)
/** Android ohne bekannte BSSID: Nach dem Neustart braucht es einen Tipp (Auswahl des Systems). */
const needsTap = ref(false)
/** Letzter Lauf endete, weil sich die Bridge nach dem Neustart nicht meldete (Update evtl. trotzdem angekommen). */
const lost = ref(false)
const running = computed(() => phase.value !== 'idle' && phase.value !== 'done' && phase.value !== 'error')
/** Laufendes automatisches Wiederverbinden: ein Tipp wartet darauf, statt sofort „abgebrochen“ zu bekommen. */
let autoJoin: Promise<unknown> | null = null

/** Ab so langer Wartezeit nach dem Neustart den Knopf „Mit Bridge-WLAN verbinden“ zeigen. */
export const WAITING_HINT_MS = 14000

export function useFirmwareUpdate() {
  const storage = useStorage()
  const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
  const wifi = useBridgeWifi()
  const connection = useBridgeConnection()
  const notice = useFirmwareNotice()
  const platform = Capacitor.getPlatform()

  /** Manifest der mitgelieferten Firmware (null: keine gebuendelt). */
  const manifest = bundledManifest()

  /** Einordnung fuer die UI, abhaengig vom zuletzt abgerufenen /status. */
  function updateFor(status: PicoStatus | null): 'no-bundle' | 'no-status' | 'unsupported' | 'available' | 'up-to-date' {
    if (!manifest) return 'no-bundle'
    if (!status) return 'no-status'
    // Aeltere Firmware (0.2.0) kennt das Feld nicht; false = LittleFS fehlt.
    if (status.otaSupported !== true) return 'unsupported'
    return compareVersions(manifest.version, status.fwVersion) > 0 ? 'available' : 'up-to-date'
  }

  /** Kompletter Update-Lauf; bei Erfolg ist die Bridge mit neuer Version zurueck. Laeuft schon einer: kein zweiter. */
  async function start(): Promise<{ ok: boolean; error?: string; lost?: boolean }> {
    if (!manifest) return { ok: false, error: 'Diese App-Version enthält keine Bridge-Firmware.' }
    if (running.value) return { ok: false, error: 'Das Update läuft schon.' }
    error.value = null
    progress.value = 0
    waiting.value = false
    needsTap.value = false
    lost.value = false
    phase.value = 'uploading'
    // Nur über WLAN und nur, wenn die App das Bridge-WLAN selbst verbunden hat (von Hand verbunden: das System).
    const viaApp = storage.settings.bridgeTransport === 'wlan' && wifi.held.value && (platform === 'ios' || platform === 'android')
    // Android tritt ohne Auswahlfenster nur einer Bridge mit bekannter BSSID bei (ab Firmware 0.6.0 gemeldet).
    const quiet = viaApp && (platform === 'ios' || (await wifi.knownWithoutChooser().catch(() => false)))
    try {
      const firmware = await loadBundledFirmware()
      await runFirmwareUpdate(client, manifest, firmware, {
        onProgress: (sent, total) => { progress.value = total > 0 ? sent / total : 0 },
        onPhase: (p) => {
          phase.value = p
          if (p === 'rebooting' && viaApp && !quiet) needsTap.value = true
        },
        onWaiting: (ms) => { waiting.value = ms >= WAITING_HINT_MS },
        ...(quiet ? {
          reconnect: async () => {
            const run = wifi.joinBridgeWifi(platform === 'android' ? { onlyKnown: true } : {})
            autoJoin = run
            try {
              await run
            } finally {
              if (autoJoin === run) autoJoin = null
            }
          },
        } : {}),
      })
      // Die Bridge meldet jetzt die mitgebrachte Version: Hinweis oben weg, Kopplung möglich.
      notice.reportStatus({ name: '', apiVersion: '', ready: true, defaultOs: '', fwVersion: manifest.version, otaSupported: true })
      return { ok: true }
    } catch (e) {
      phase.value = 'error'
      lost.value = e instanceof FirmwareRebootTimeout
      error.value = (e as Error).message
      return { ok: false, error: error.value, lost: lost.value }
    } finally {
      waiting.value = false
      needsTap.value = false
    }
  }

  /** „Mit Bridge-WLAN verbinden“ während des Neustarts: ein laufendes automatisches Wiederverbinden erst abwarten; steht
   *  die Verbindung dann noch nicht, dem Bridge-WLAN beitreten (Android: Auswahl des Systems). Das Update fragt weiter. */
  async function rejoin(): Promise<void> {
    if (autoJoin) await autoJoin.catch(() => {})
    if (await connection.check(true)) return
    await wifi.joinBridgeWifi()
  }

  /** Nach „nicht wieder erreichbar“: verbinden und die Version lesen. ok = die Bridge läuft mit der neuen Firmware. */
  async function verify(): Promise<{ ok: boolean; version?: string; error?: string }> {
    if (!(await connection.check(true))) {
      const r = await wifi.joinBridgeWifi()
      if (r.status !== 'connected') return { ok: false, error: r.status === 'error' ? r.message : 'Bridge noch nicht erreichbar.' }
    }
    let st: PicoStatus
    try {
      st = await client.status()
    } catch {
      return { ok: false, error: 'Bridge noch nicht erreichbar.' }
    }
    notice.reportStatus(st)
    reset()
    if (manifest && compareVersions(manifest.version, st.fwVersion) > 0) {
      return { ok: false, version: st.fwVersion, error: `Die Bridge meldet nach dem Neustart ${st.fwVersion} statt ${manifest.version}.` }
    }
    return { ok: true, version: st.fwVersion }
  }

  function reset(): void {
    if (running.value) return
    phase.value = 'idle'
    progress.value = 0
    error.value = null
    waiting.value = false
    needsTap.value = false
    lost.value = false
  }

  return { manifest, phase, progress, error, running, waiting, needsTap, lost, updateFor, start, rejoin, verify, reset }
}
