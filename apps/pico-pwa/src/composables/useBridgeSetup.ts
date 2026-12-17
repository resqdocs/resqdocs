// useBridgeSetup.ts — Einrichtung der Bridge nach dem Update auf 3.0 (Logik: pico/bridgeSetup.ts).
//
// Geteilter Stand für Starthinweis (BridgeSetupHint), Karte und Ablauf auf der Seite Bridge (BridgePage,
// BridgePairDialog im Modus „Bridge einrichten“), Erinnerung (Punkt am Tab Einstellungen, Abzeichen an der Zeile Bridge,
// Kasten im Verbinden-Fenster). Gemerkt wird nur in settings.dismissedHints; keine neuen Einstellungen, ein laufender
// Einsatz ist davon nicht berührt.
import { computed, ref, shallowRef } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { useFirmwareNotice } from '@/pico/useFirmwareNotice'
import { isThisDevice } from '@/pico/targetDevice'
import { cardDue, firmwareState, hintDue, reminderActive, setupPaired, SETUP_CARD_ID, SETUP_HINT_ID, type SetupStep } from '@/pico/bridgeSetup'
import { hasUsableKey } from '@/pico/bridgePairings'
import { openBridgePage } from './useBridgePage'

export interface SetupRequest {
  /** Gewünschter Schritt (Firmware-Zeile, Koppeln); ohne: der erste offene. */
  at?: SetupStep
  /** Über die Bluetooth-Kachel begonnen: am Ende Bluetooth vorgewählt. */
  wantBle?: boolean
  /** Vorauswahl beim Koppeln: „Eigene Bridge“ aus Starthinweis, Karte und Erinnerung, sonst „Für diese Schicht“. */
  kind?: 'own' | 'guest'
  /** Vom Hinweis oben („Jetzt aktualisieren“): das Update gleich starten. */
  autoStart?: boolean
  /** Nur das Firmware-Update (Fenster „Firmware“), nicht der ganze Ablauf: künftige Updates bei eingerichteter Bridge. */
  firmwareOnly?: boolean
  /** Der Ablauf hat für sich von Bluetooth auf WLAN gestellt: beim Abbrechen den vorigen Weg wiederherstellen. */
  restoreBle?: boolean
}

/** Angeforderter Ablauf, bis die Seite Bridge ihn übernimmt (sie öffnet sich dafür, falls nötig). */
export const pendingSetup = shallowRef<SetupRequest | null>(null)
/** Starthinweis gerade zu sehen (Import-Nachfrage wartet so lange, App.vue). */
export const setupHintShown = ref(false)

/** Ablauf „Bridge einrichten“ öffnen: auf die Seite Einstellungen > Bridge, dort startet er. */
export function openBridgeSetup(o: SetupRequest = {}): void {
  pendingSetup.value = { ...o }
  openBridgePage()
}

const pairingsLoaded = ref(false)
let loading = false

export function useBridgeSetup() {
  const storage = useStorage()
  const pairing = useBridgePairing()
  const notice = useFirmwareNotice()
  if (!loading) {
    loading = true
    void pairing.refresh().catch(() => {}).finally(() => { pairingsLoaded.value = true })
  }
  const hints = computed(() => storage.settings.dismissedHints)
  const thisDevice = computed(() => isThisDevice(storage.settings.defaultOs))
  // Eingerichtet: gültige eigene Kopplung oder gültige Kopplung der zuletzt genutzten Bridge (known nach letzter Nutzung).
  const paired = computed(() => setupPaired(pairing.known.value.map((p) => ({ temp: p.temp, usable: hasUsableKey(p, Date.now()) }))))
  const firmware = computed(() => firmwareState(notice.bridgeVersion.value))
  const ready = computed(() => storage.settingsLoaded.value && pairingsLoaded.value)

  /** Starthinweis fällig (Anzeige wartet zusätzlich auf Haftungshinweis und Tour, BridgeSetupHint). */
  const hintPending = computed(() => ready.value && hintDue({ hints: hints.value, thisDevice: thisDevice.value }))
  /** Erinnerung nach „Später“: Punkt, Abzeichen, Kasten im Verbinden-Fenster. */
  const reminder = computed(() => ready.value && reminderActive({ hints: hints.value, paired: paired.value, thisDevice: thisDevice.value }))
  /** Karte „Neu in 3.0“ auf der Seite Bridge. */
  const cardShown = computed(() => ready.value && cardDue({ hints: hints.value, thisDevice: thisDevice.value }))

  function remember(id: string): void {
    if (storage.settings.dismissedHints.includes(id)) return
    storage.settings.dismissedHints = [...storage.settings.dismissedHints, id]
    void storage.saveSettings()
  }

  return {
    ready,
    paired,
    firmware,
    hintPending,
    reminder,
    cardShown,
    dismissHint: () => remember(SETUP_HINT_ID),
    confirmCard: () => remember(SETUP_CARD_ID),
  }
}
