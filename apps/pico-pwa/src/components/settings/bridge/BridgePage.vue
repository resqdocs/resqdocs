<script setup lang="ts">
/**
 * Einstellungen > Bridge (Prototyp Maintainer 2026-12-08, ersetzt DeviceSection und BridgeButtonTextSection):
 *   Deine Bridge (Zeichnung, Name, Zustand, Rolle) und, solange nicht verbunden, EIN Hauptknopf
 *   · Verbindungsweg (WLAN/Bluetooth, Anleitung nur zum gewählten Weg) · Meine Bridges (Eigene/Gast, aufklappbar)
 *   · Diese Bridge (Name, Text auf dem Knopf, Firmware, Testtext: je ein Fenster) · Tippen auf dem Zielgerät
 *   · Für Fortgeschrittene (eingeklappt).
 * Nur Umbau der Oberfläche: Koppeln, Weg, Anmeldung, Update, Knopf-Text und Umbenennen laufen über dieselben
 * Composables wie bisher. Kein Verbinden ohne Nutzeraktion: Beim Öffnen wird nur passiv nachgefragt (über Bluetooth
 * nur bei bestehender Verbindung).
 * Einrichtung nach dem Update auf 3.0 (Build 43, Prototyp „Bridge-Einrichtung 3.0“, pico/bridgeSetup.ts): Karte
 * „Neu in 3.0“ beim ersten Öffnen, Ablauf „Bridge einrichten“ (BridgePairDialog im Modus setup) über Hauptknopf, Karte,
 * Firmware-Zeile (alte Firmware), „Bridge koppeln“, Starthinweis und Erinnerung (openBridgeSetup). Die Bluetooth-Kachel
 * stellt bei alter oder unbekannter Firmware ohne Kopplung nicht mehr still um (Fenster „Bluetooth einrichten“).
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import { NativeSettings, AndroidSettings, IOSSettings } from 'capacitor-native-settings'
import { useStorage } from '@/storage/useStorage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { bridgeShown } from '@/pico/ble/bleReachability'
import { adoptBridgeRename, forgetLastWifiBridge, lastWifiBridgeName, rememberWifiBridgeName, useBridgeWifi } from '@/pico/bridgeWifi'
import { BRIDGE_WIFI_PREFIX } from '@/pico/bridgeWifiJoin'
import { useFirmwareNotice } from '@/pico/useFirmwareNotice'
import { useButtonTextStatus } from '@/pico/useButtonTextStatus'
import { requestButtonText } from '@/pico/buttonTextEntry'
import { bridgeHttpAdapter } from '@/pico/bridgeTransport'
import { createPicoClient } from '@/pico/picoClient'
import { hasUsableKey, pairingExpiresAt, pairingHealth, type BridgePairing } from '@/pico/bridgePairings'
import { bridgePageShown, openBridgeConnect } from '@/composables/useBridgePage'
import { pendingSetup, useBridgeSetup, type SetupRequest } from '@/composables/useBridgeSetup'
import { bleTileAction, type SetupStep } from '@/pico/bridgeSetup'
import BridgePasswordCopy from '@/components/BridgePasswordCopy.vue'
import TermText from '@/components/TermText.vue'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { BRIDGE_GIVEAWAY_TEXT as G, BRIDGE_PAGE_TEXT as T, BRIDGE_PAIRING_TEXT, BRIDGE_SEND_TEXT as S, INFO } from '@resqdocs/protocol-core-ui/terms'
import BridgeStick from './BridgeStick.vue'
import BridgePairDialog from './BridgePairDialog.vue'
import BridgeGuestsSheet from './BridgeGuestsSheet.vue'
import BridgeNameSheet from './BridgeNameSheet.vue'
import BridgeFirmwareSheet from './BridgeFirmwareSheet.vue'
import BridgeTestTextSheet from './BridgeTestTextSheet.vue'
import BridgeLeaveSheet from './BridgeLeaveSheet.vue'
import BridgeTypingSection from './BridgeTypingSection.vue'
import BridgeAdvanced from './BridgeAdvanced.vue'
import BridgeSetupCard from './BridgeSetupCard.vue'
import BridgeBleSheet from './BridgeBleSheet.vue'
import { shortName, untilDate, untilTime } from './bridgeTime'

const storage = useStorage()
const pairing = useBridgePairing()
const { reachable, requested, presence } = useBridgeConnection()
const { supported: wifiSupported, held: wifiHeld, leaveBridgeWifi, canSave: wifiCanSave, savedInSystem, saveBridgeWifi, joinBridgeWifi } = useBridgeWifi()
const notice = useFirmwareNotice()
const buttonText = useButtonTextStatus()
const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
const platform = Capacitor.getPlatform()

const pairDialog = ref<InstanceType<typeof BridgePairDialog> | null>(null)
const guestsSheet = ref<InstanceType<typeof BridgeGuestsSheet> | null>(null)
const nameSheet = ref<InstanceType<typeof BridgeNameSheet> | null>(null)
const firmwareSheet = ref<InstanceType<typeof BridgeFirmwareSheet> | null>(null)
const testSheet = ref<InstanceType<typeof BridgeTestTextSheet> | null>(null)
const leaveSheet = ref<InstanceType<typeof BridgeLeaveSheet> | null>(null)
const bleSheet = ref<InstanceType<typeof BridgeBleSheet> | null>(null)
const setup = useBridgeSetup()

const isBle = computed(() => storage.settings.bridgeTransport === 'ble')
const connected = computed(() => reachable.value === true)
/** Name der Bridge, die gerade antwortet (passiv nachgefragt), sonst leer. */
const liveName = ref('')

/** Die Bridge der Karte: die gerade verbundene, sonst die zuletzt genutzte aus Meine Bridges. */
const current = computed<BridgePairing | null>(() => {
  const list = pairing.known.value
  const byBle = isBle.value && storage.settings.bleDeviceId ? list.find((p) => p.bleDeviceId === storage.settings.bleDeviceId) : undefined
  const byName = liveName.value ? list.find((p) => p.name === liveName.value) : undefined
  return byBle ?? byName ?? list[0] ?? null
})
/** Zuletzt per WLAN verbundene Bridge (auch ungekoppelt, Firmware vor 0.6.0): statt „Noch keine Bridge“. */
const lastWifiName = ref(lastWifiBridgeName())
const cardName = computed(() => liveName.value || current.value?.name || (isBle.value ? storage.settings.bleDeviceName : lastWifiName.value) || '')
/** Eine Bridge mit Namen ist bekannt (Hauptknopf wie bisher: ohne sie „Bridge koppeln“). */
const namedBridge = computed(() => !!cardName.value)
// Anzeige nur mit einer wirklich bekannten Bridge (Kopplung, zuletzt verbundene oder gerade antwortende), sonst
// „Noch keine Bridge“ (Review Build 43).
const hasBridge = computed(() => namedBridge.value)
/** Die Karte nennt nur eine gemerkte Bridge: nicht gekoppelt, nicht verbunden, per WLAN zuletzt gesehen. Dann gibt es
 *  „Nicht mehr anzeigen“, und „Diese Bridge“ fällt weg (ihre Zeilen brauchen eine Verbindung). Maintainer 2026-12-16:
 *  eine abgegebene Bridge stand weiter da und ließ sich nicht löschen. */
const onlyRemembered = computed(() => !isBle.value && !liveName.value && !current.value && !!lastWifiName.value)
function forgetRemembered(): void {
  forgetLastWifiBridge()
  lastWifiName.value = lastWifiBridgeName()
}
const now = ref(Date.now())
const cardRole = computed(() => {
  const p = current.value
  if (!p || (liveName.value && p.name !== liveName.value)) return T.roleUnpaired
  if (!p.temp) return T.roleOwn
  return hasUsableKey(p, now.value) ? T.roleGuest(untilTime(pairingExpiresAt(p), now.value)) : T.roleGuestExpired
})
// Bluetooth ohne Leitung: Stand aus dem Lauschen (Maintainer 2026-12-08, pico/ble/bleReachability.ts). Dieselbe Regel
// wie die Kachel in der Übersicht (bridgeShown): „nicht gefunden“ nur nach echter Suche, sonst „Nicht verbunden“.
const statusText = computed(() => {
  const shown = bridgeShown({ reachable: reachable.value, ble: isBle.value, presence: presence.value })
  if (shown === 'connected') return T.connectedVia(isBle.value ? 'ble' : 'wlan')
  if (requested.value) return T.checking
  if (shown === 'ready') return S.ready
  if (shown === 'notFound') return S.notFound
  return T.notConnected
})
/** Über WLAN ohne Kopplung: Hauptknopf „Bridge koppeln“ führt in den Ablauf (Verbinden, Firmware vor Koppeln), auch
 *  wenn die Bridge schon antwortet. */
const setupMain = computed(() => !isBle.value && !setup.paired.value)
const showMain = computed(() => !connected.value || setupMain.value)
/** Auch über Bluetooth ohne Kopplung und ohne bekannte Firmware 0.6.0 (dort fände die Suche die Bridge nie): Ablauf. */
const viaSetup = computed(() => setupMain.value || (isBle.value && !setup.paired.value && setup.firmware.value !== 'ok'))
const connectLabel = computed(() => (viaSetup.value || !namedBridge.value ? T.pair : isBle.value ? T.connectBle : T.connectWlan))
function onConnect(): void {
  if (viaSetup.value) void runSetup()
  else if (!namedBridge.value) pairDialog.value?.start()
  else openBridgeConnect()
}

// Ablauf „Bridge einrichten“. Er läuft über WLAN (Firmware-Update und Erkennen der Firmware gehen nur darüber).
// Steht der Weg auf Bluetooth: gekoppelt bzw. 0.6.0 wie bisher (Koppeln mit Suche, Fenster „Firmware“); alte oder
// unbekannte Firmware ohne Kopplung (Bluetooth geht dort nicht): zurück auf WLAN, am Ende Bluetooth vorgewählt.
async function runSetup(o: SetupRequest = {}): Promise<void> {
  // Künftige Firmware-Updates (eingerichtet, ab 0.6.0): nur das Fenster „Firmware“, auf WLAN und Bluetooth gleich.
  if (o.firmwareOnly) {
    await firmwareSheet.value?.open({ autoStart: o.autoStart === true })
    return
  }
  let req = o
  if (isBle.value) {
    const stuck = setup.firmware.value === 'old' || (!setup.paired.value && setup.firmware.value !== 'ok')
    if (!stuck) {
      if (o.at === 'firmware') void firmwareSheet.value?.open({ autoStart: o.autoStart === true })
      else if (!setup.paired.value) pairDialog.value?.start()
      return
    }
    // Bluetooth geht dort nicht: der Ablauf läuft über WLAN; abgebrochen, stellt er den vorigen Weg wieder her.
    await pairing.setTransport('wlan')
    req = { ...o, wantBle: true, restoreBle: true }
  }
  await pairDialog.value?.start({ setup: req })
}
function onCardStep(at: SetupStep): void {
  void runSetup({ at, kind: 'own' })
}
/** Firmware-Zeile: alte Firmware (vor 0.6.0, ohne Kopplung) in den Ablauf, sonst das Fenster „Firmware“. */
function onFirmwareRow(): void {
  if (!isBle.value && notice.updateAvailable.value && setup.firmware.value === 'old') void runSetup({ at: 'firmware' })
  else firmwareSheet.value?.open()
}
/** „Bridge koppeln“ in Meine Bridges: ohne Kopplung über WLAN in den Ablauf (Firmware vor Koppeln), sonst wie bisher. */
function onPairNew(): void {
  if (viaSetup.value) void runSetup({ at: 'pair' })
  else pairDialog.value?.start()
}
/** Vom Starthinweis, vom Hinweis oben oder aus dem Verbinden-Fenster angefordert (openBridgeSetup). */
let mounted = false
function takePending(): void {
  const o = pendingSetup.value
  if (!o || !mounted) return
  pendingSetup.value = null
  void runSetup(o)
}
watch(pendingSetup, takePending)

// Bridge-WLAN trennen: Auf Android läuft der ganze Netzverkehr der App über das Bridge-WLAN, solange sie es hält.
const showLeave = computed(() => !isBle.value && wifiHeld.value && (platform === 'android' || connected.value))
// Hinweis auf beiden Plattformen, sobald die Verbindung über WLAN steht: Das Bridge-WLAN hat kein Internet.
const showNoInternet = computed(() => showLeave.value || (!isBle.value && connected.value))
async function onLeaveWifi(): Promise<void> {
  await leaveBridgeWifi()
}

// Verbindungsweg
function pickTransport(t: 'wlan' | 'ble'): void {
  if (t === 'ble' && !pairing.bleOk.value) return
  // Alte oder unbekannte Firmware ohne Kopplung: nicht still umstellen, sondern erklären (Fenster „Bluetooth einrichten“).
  if (t === 'ble' && storage.settings.bridgeTransport !== 'ble' && bleTileAction({ bleOk: true, paired: setup.paired.value, firmware: setup.firmware.value }) === 'explain') {
    bleSheet.value?.open()
    return
  }
  if (storage.settings.bridgeTransport !== t) void pairing.setTransport(t)
}
const manualOpen = ref(false)
// Im Handy speichern (Android ab 11): Die Verbindung aus der App gehört nur ResQDocs; gespeichert verbindet Android von
// selbst und zeigt das WLAN-Zeichen. Nach dem Umbenennen passt ein früher gespeichertes WLAN nicht mehr.
const wifiSsid = computed(() => (!cardName.value ? '' : cardName.value.startsWith(BRIDGE_WIFI_PREFIX) ? cardName.value : BRIDGE_WIFI_PREFIX + cardName.value))
const wifiSaving = ref(false)
const wifiSaveMsg = ref('')
async function onSaveWifi(): Promise<void> {
  if (wifiSaving.value || !wifiSsid.value) return
  wifiSaving.value = true
  wifiSaveMsg.value = ''
  try {
    wifiSaveMsg.value = T.wifiSaveResult[await saveBridgeWifi(wifiSsid.value)]
  } finally {
    wifiSaving.value = false
  }
}
watch(wifiSsid, () => (wifiSaveMsg.value = ''))

async function openWifiSettings(): Promise<void> {
  try {
    await NativeSettings.open({ optionAndroid: AndroidSettings.Wifi, optionIOS: IOSSettings.App })
  } catch {
    /* nur nativ verfügbar */
  }
}

// Meine Bridges
const openRow = ref<string | null>(null)
const guestCount = ref<Record<string, number>>({})
type RowKind = 'own' | 'guest' | 'old'
function rowKind(p: BridgePairing): RowKind {
  if (!p.temp) return 'own'
  return hasUsableKey(p, now.value) ? 'guest' : 'old'
}
function rowSub(p: BridgePairing): string {
  const k = rowKind(p)
  if (k === 'own') return T.roleOwn
  return k === 'guest' ? T.roleGuest(untilTime(pairingExpiresAt(p), now.value)) : T.roleGuestExpired
}
function rowInfo(p: BridgePairing): string {
  const k = rowKind(p)
  if (k === 'own') return T.rowOwnInfo(untilDate(pairingExpiresAt(p)))
  return k === 'guest' ? T.rowGuestInfo : T.rowGuestExpiredInfo
}
function ownNeedsRenewal(p: BridgePairing): boolean {
  return !p.temp && pairingHealth(p, now.value).state !== 'ok'
}
function toggleRow(id: string): void {
  openRow.value = openRow.value === id ? null : id
}
const ownNotice = computed(() => {
  const h = pairing.adminHealth.value
  if (h?.state === 'soon') return BRIDGE_PAIRING_TEXT.expiresSoon(h.daysLeft)
  if (h?.state === 'expired') return BRIDGE_PAIRING_TEXT.expired
  return null
})

// Nicht mehr verwalten (eigene Bridge): Fenster mit zwei Wegen, „Bridge abgeben“ und „Nur von diesem Handy
// entfernen“ (BridgeLeaveSheet). Danach ist die Bridge aus Liste, Karte und Auswahl weg (useBridgePairing.removeLocal).
function onLeft(): void {
  openRow.value = null
  void refreshAll()
}
// Gast-Bridge: „Als Gast abmelden“ als geführter Ablauf (BridgeLeaveSheet.openGuest, Maintainer 2026-12-15).
function onGuestCount(bridgeId: string, n: number): void {
  guestCount.value = { ...guestCount.value, [bridgeId]: n }
}

// Diese Bridge
const buttonTextValue = computed(() => {
  if (buttonText.support.value !== 'ok') return ''
  return buttonText.info.value?.present ? T.buttonTextSaved : T.buttonTextEmpty
})
const fwValue = computed(() => {
  if (notice.updateAvailable.value && notice.manifest) return T.fwUpdate(notice.manifest.version)
  return notice.bridgeVersion.value ? T.fwCurrent(notice.bridgeVersion.value) : ''
})

/** Passiv nachfragen, welche Bridge antwortet (Name, Firmware); baut über Bluetooth keine Verbindung auf. */
async function passiveStatus(): Promise<void> {
  if (reachable.value !== true) return
  try {
    const st = await client.status({ passive: true })
    liveName.value = st.name
    notice.reportStatus(st)
    if (!isBle.value) {
      rememberWifiBridgeName(st.name)
      lastWifiName.value = lastWifiBridgeName()
    }
  } catch {
    /* nicht verbunden: die Karte zeigt die zuletzt genutzte Bridge */
  }
}
watch(reachable, (r) => {
  if (r === true) void passiveStatus()
  else liveName.value = ''
})
// Umbenannt (BridgeNameSheet ist schon zu): bestätigen, neuen Namen übernehmen und über WLAN selbst neu verbinden.
// Die Bridge startet ihr WLAN neu; nach kurzer Pause gezielt mit dem neuen Namen (iOS und Android fragen ggf. einmal).
const renameState = ref<{ name: string; phase: 'saved' | 'connecting' | 'connected' | 'later' } | null>(null)
const renameWifiMsg = ref('')
let renameSeq = 0
const RENAME_RESTART_WAIT_MS = 4000
async function onRenamed(v: { oldName: string; newName: string }): Promise<void> {
  const seq = ++renameSeq
  renameWifiMsg.value = ''
  const target = await adoptBridgeRename(v.oldName, v.newName)
  liveName.value = v.newName
  lastWifiName.value = lastWifiBridgeName()
  await refreshAll()
  if (!target || isBle.value || !wifiSupported.value) {
    renameState.value = { name: v.newName, phase: 'saved' }
    return
  }
  renameState.value = { name: v.newName, phase: 'connecting' }
  await new Promise((resolve) => setTimeout(resolve, RENAME_RESTART_WAIT_MS))
  if (seq !== renameSeq) return
  const r = await joinBridgeWifi({ target })
  if (seq !== renameSeq) return
  renameState.value = { name: v.newName, phase: r.status === 'connected' ? 'connected' : 'later' }
  await refreshAll()
}
async function saveRenamedWifi(): Promise<void> {
  if (!renameState.value) return
  renameWifiMsg.value = T.wifiSaveResult[await saveBridgeWifi(renameState.value.name)]
}

async function refreshAll(): Promise<void> {
  now.value = Date.now()
  await pairing.refresh()
  void passiveStatus()
}
onMounted(() => {
  bridgePageShown.value = true // Herzschlag bzw. Lauschen auch hier (pico/useBridgeConnection.ts)
  mounted = true
  void refreshAll()
  void buttonText.refresh({ passive: true })
  takePending()
})
onUnmounted(() => {
  bridgePageShown.value = false
  mounted = false
})
</script>

<template>
  <div class="space-y-[22px]" data-bridge-page>
    <h2 class="text-[22px] font-bold leading-tight">{{ T.title }}</h2>

    <!-- Einmal nach dem Update auf 3.0: So nutzt du Bluetooth (bis „Verstanden“ oder der Ablauf fertig ist). -->
    <BridgeSetupCard
      v-if="setup.cardShown.value"
      :connected="connected && !isBle"
      :firmware="setup.firmware.value"
      :version="notice.bridgeVersion.value"
      :paired="setup.paired.value"
      :ble-ok="pairing.bleOk.value"
      @step="onCardStep"
      @ok="setup.confirmCard()"
    />

    <!-- Deine Bridge: grünes Licht nur, wenn verbunden. -->
    <div class="space-y-3.5">
      <section class="flex items-center gap-3.5 rounded-box bg-base-100 p-4 shadow" :aria-label="T.yourBridge" data-bridge-card>
        <BridgeStick size="small" :lit="connected" />
        <div v-if="hasBridge" class="min-w-0 space-y-1">
          <p class="truncate text-lg font-bold leading-tight" data-bridge-card-name>{{ cardName || T.yourBridge }}</p>
          <p class="flex items-center gap-1.5 text-[15px]" :class="connected ? 'text-success' : 'text-base-content/75'" role="status" aria-live="polite" data-bridge-card-status>
            <span class="inline-block size-[9px] shrink-0 rounded-full" :class="connected ? 'bg-success' : 'bg-base-300'" aria-hidden="true"></span>{{ statusText }}
          </p>
          <p class="text-sm text-base-content/75" data-bridge-card-role>{{ cardRole }}</p>
          <button v-if="onlyRemembered" type="button" class="-ml-1 flex min-h-11 items-center px-1 text-[15px] font-semibold text-primary" data-bridge-forget-remembered @click="forgetRemembered">{{ T.forgetShown }}</button>
        </div>
        <div v-else class="min-w-0 space-y-1">
          <p class="text-lg font-bold leading-tight">{{ T.noBridge }}</p>
          <p class="text-sm leading-snug text-base-content/75">{{ T.noBridgeHint }}</p>
        </div>
      </section>
      <!-- Nach dem Umbenennen: Bestätigung und Stand des Neuverbindens auf der Seite (das Fenster ist schon zu). -->
      <div v-if="renameState" class="flex items-start gap-2.5 rounded-2xl bg-base-100 p-3 text-[15px] leading-snug shadow" role="status" aria-live="polite" data-bridge-rename-status>
        <span v-if="renameState.phase === 'connecting'" class="loading loading-spinner loading-sm mt-0.5 shrink-0"></span>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 size-5 shrink-0" :class="renameState.phase === 'later' ? 'text-base-content/75' : 'text-success'" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <div class="min-w-0 flex-1 space-y-2">
          <p>{{ renameState.phase === 'connecting' ? T.renameReconnecting(renameState.name) : renameState.phase === 'connected' ? T.renameReconnected(renameState.name) : renameState.phase === 'later' ? T.renameReconnectLater(renameState.name) : T.renameSaved(renameState.name) }}</p>
          <button v-if="wifiCanSave && renameState.phase !== 'connecting' && !isBle && !savedInSystem(renameState.name)" type="button" class="btn btn-outline btn-sm min-h-11 rounded-xl bg-base-100" data-bridge-rename-wifi-save @click="saveRenamedWifi">{{ T.wifiSaveTitle }}</button>
          <p v-if="renameWifiMsg" class="text-sm">{{ renameWifiMsg }}</p>
        </div>
        <button v-if="renameState.phase !== 'connecting'" type="button" class="-m-2 grid size-11 shrink-0 place-items-center text-base-content/75" :aria-label="T.close" data-bridge-rename-close @click="renameState = null"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      </div>
      <button v-if="showMain" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-bridge-connect-main @click="onConnect">{{ connectLabel }}</button>
      <template v-if="showLeave || showNoInternet">
        <button v-if="wifiSupported === true && showLeave" type="button" class="btn btn-outline min-h-11 w-full rounded-xl" data-bridge-leave @click="onLeaveWifi">{{ T.leaveWifi }}</button>
        <p v-if="showNoInternet" class="text-[13px] text-base-content/75" data-bridge-held-note>{{ T.noInternet }}</p>
      </template>
      <p v-if="pairing.transportNotice.value" class="text-sm" role="status" aria-live="polite" data-ble-fallback>{{ pairing.transportNotice.value }}</p>
    </div>

    <!-- Verbindungsweg: zwei Kacheln; darunter nur die Anleitung zum gewählten Weg. -->
    <section class="space-y-2.5" :aria-label="T.transport" data-bridge-transport>
      <div class="flex items-center justify-between">
        <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75">{{ T.transport }}</h3>
        <InfoTip :info="INFO.bridgeTransport" />
      </div>
      <div class="grid grid-cols-2 gap-2.5" role="group" :aria-label="T.transport">
        <button
          v-for="t in (['wlan', 'ble'] as const)"
          :key="t"
          type="button"
          class="flex min-h-[124px] flex-col items-start space-y-1.5 rounded-2xl p-3.5 text-left"
          :class="[storage.settings.bridgeTransport === t ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100', t === 'ble' && !pairing.bleOk.value ? 'opacity-60' : '']"
          :aria-pressed="storage.settings.bridgeTransport === t"
          :aria-disabled="t === 'ble' && !pairing.bleOk.value ? 'true' : undefined"
          :data-transport="t"
          @click="pickTransport(t)"
        >
          <svg v-if="t === 'wlan'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class="size-[30px]" aria-hidden="true"><path d="M8.3 15a5.2 5.2 0 0 1 7.4 0M5.1 11.9a9.7 9.7 0 0 1 13.8 0M1.9 8.7a14.2 14.2 0 0 1 20.2 0" /><circle cx="12" cy="18.6" r="1" fill="currentColor" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-[30px]" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg>
          <span class="text-base font-bold">{{ t === 'wlan' ? 'WLAN' : 'Bluetooth' }}</span>
          <span class="text-[13px] leading-snug text-base-content/75">{{ t === 'wlan' ? T.wlanTileHint : pairing.bleOk.value ? T.bleTileHint : T.bleTileUnavailable }}</span>
        </button>
      </div>
      <div v-if="!pairing.bleOk.value" class="flex items-center gap-1 text-[13px] text-base-content/75">
        {{ INFO.bridgeBluetoothAndroid.title }}<InfoTip :info="INFO.bridgeBluetoothAndroid" />
      </div>

      <section v-if="!isBle && wifiCanSave && wifiSsid" class="space-y-2.5 rounded-box bg-base-100 p-4 shadow" :aria-label="T.wifiSaveTitle" data-bridge-wifi-save>
        <div class="flex items-center gap-1 text-base font-semibold">{{ T.wifiSaveTitle }}<InfoTip :info="INFO.bridgeWifiSave" /></div>
        <p class="text-[15px] leading-snug text-base-content/75">{{ savedInSystem(wifiSsid) ? T.wifiSavedState(wifiSsid) : T.wifiSaveIntro(wifiSsid) }}</p>
        <button type="button" class="btn btn-outline min-h-11 w-full rounded-xl bg-base-100" :disabled="wifiSaving" data-bridge-wifi-save-button @click="onSaveWifi">
          <span v-if="wifiSaving" class="loading loading-spinner loading-sm"></span>{{ T.wifiSaveTitle }}
        </button>
        <p v-if="wifiSaveMsg" class="text-sm leading-snug" role="status" data-bridge-wifi-save-msg>{{ wifiSaveMsg }}</p>
      </section>

      <section v-if="!isBle" class="rounded-[18px] border-[1.5px] border-dashed border-base-content/30 bg-base-200/60 p-1" :aria-label="T.manualTitle" data-bridge-manual>
        <button type="button" class="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left" :aria-expanded="manualOpen" @click="manualOpen = !manualOpen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" class="size-6 shrink-0 text-base-content/75" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M4 21.5V5.5" /></svg>
          <span class="min-w-0 flex-1">
            <span class="block text-xs font-bold uppercase tracking-wider text-base-content/75">{{ T.guide }}</span>
            <span class="block text-base font-semibold">{{ T.manualTitle }}</span>
          </span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5 text-base-content/75 transition-transform" :class="{ 'rotate-180': manualOpen }" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <div v-if="manualOpen" class="space-y-3 px-3 pb-3.5 pt-1">
          <ol class="list-decimal space-y-0.5 pl-5 text-[15px] leading-normal">
            <li v-for="s in T.manualSteps" :key="s">{{ s }}</li>
          </ol>
          <dl class="grid grid-cols-[90px_minmax(0,1fr)] items-baseline gap-y-1.5 text-[15px]">
            <dt class="text-base-content/75">WLAN</dt>
            <dd><code class="select-text font-mono">ResQDocs-…</code></dd>
            <dt class="text-base-content/75">Passwort</dt>
            <dd><BridgePasswordCopy /></dd>
          </dl>
          <p class="text-[13px] leading-snug text-base-content/75">{{ T.manualNote }}</p>
          <button v-if="platform === 'android'" type="button" class="btn btn-outline min-h-11 w-full rounded-xl bg-base-100" data-open-wifi @click="openWifiSettings">{{ T.openWifiSettings }}</button>
        </div>
      </section>
      <section v-else class="flex items-start gap-3 rounded-[18px] border-[1.5px] border-dashed border-base-content/30 bg-base-200/60 px-4 py-3.5" :aria-label="T.bleHowTitle" data-bridge-ble-how>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" class="mt-0.5 size-6 shrink-0 text-base-content/75" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z" /><path d="M4 21.5V5.5" /></svg>
        <span class="min-w-0 space-y-1">
          <span class="block text-xs font-bold uppercase tracking-wider text-base-content/75">{{ T.bleHowTitle }}</span>
          <span class="block text-[15px] leading-snug">{{ T.bleHow }}</span>
        </span>
      </section>
    </section>

    <!-- Meine Bridges: Legende, Liste (aufklappbar), Bridge koppeln. -->
    <section class="space-y-2.5" :aria-label="BRIDGE_PAIRING_TEXT.myBridges" data-my-bridges>
      <div class="flex items-center justify-between">
        <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75">{{ BRIDGE_PAIRING_TEXT.myBridges }}</h3>
        <InfoTip :info="INFO.bridgePairing" />
      </div>
      <div class="space-y-2 text-sm leading-snug text-base-content/75">
        <p class="flex items-start gap-2">
          <span class="grid size-[22px] shrink-0 place-items-center rounded-full bg-secondary text-secondary-content" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="size-[13px]"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg></span>
          <span><b class="text-base-content">{{ T.legendOwnTerm }}</b>: {{ T.legendOwn }}</span>
        </p>
        <p class="flex items-start gap-2">
          <span class="grid size-[22px] shrink-0 place-items-center rounded-full bg-primary/15 text-primary" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="size-[13px]"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></span>
          <span><b class="text-base-content">{{ T.legendGuestTerm }}</b>: {{ T.legendGuest }}</span>
        </p>
      </div>
      <div class="overflow-hidden rounded-box bg-base-100 shadow">
        <div v-for="b in pairing.known.value" :key="b.bridgeId" class="border-b border-base-300" data-my-bridge>
          <button type="button" class="flex min-h-[68px] w-full items-center gap-3.5 px-4 py-2.5 text-left" :aria-expanded="openRow === b.bridgeId" @click="toggleRow(b.bridgeId)">
            <span
              class="grid size-[38px] shrink-0 place-items-center rounded-full"
              :class="rowKind(b) === 'own' ? 'bg-secondary text-secondary-content' : rowKind(b) === 'guest' ? 'bg-primary/15 text-primary' : 'bg-base-200 text-base-content/75'"
              aria-hidden="true"
            >
              <svg v-if="rowKind(b) === 'own'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base font-semibold">{{ b.name || 'Bridge' }}</span>
              <span class="block text-sm text-base-content/75">{{ rowSub(b) }}</span>
            </span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5 shrink-0 text-base-content/75 transition-transform" :class="{ 'rotate-180': openRow === b.bridgeId }" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <div v-if="openRow === b.bridgeId" class="mb-3.5 ml-[66px] mr-4 overflow-hidden rounded-2xl bg-base-200" data-my-bridge-actions>
            <p class="px-3.5 pb-1 pt-3 text-[13px] leading-snug text-base-content/75">{{ rowInfo(b) }}</p>
            <template v-if="rowKind(b) === 'own'">
              <button v-if="ownNeedsRenewal(b)" type="button" class="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left text-[15px] font-semibold" data-bridge-repair @click="pairDialog?.start({ target: b })">
                <span class="flex-1">{{ T.repair }}</span><span class="text-lg text-base-content/75" aria-hidden="true">›</span>
              </button>
              <button type="button" class="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left text-[15px] font-semibold" data-bridge-guests @click="guestsSheet?.open(b)">
                <span class="flex-1">{{ T.guests }}</span>
                <span v-if="guestCount[b.bridgeId] !== undefined" class="text-sm font-normal text-base-content/75">{{ guestCount[b.bridgeId] }}</span>
                <span class="text-lg text-base-content/75" aria-hidden="true">›</span>
              </button>
              <button type="button" class="flex min-h-12 w-full items-center gap-2.5 border-t border-base-300 px-3.5 text-left text-[15px] font-semibold text-error" data-bridge-leave-admin @click="leaveSheet?.open(b)">
                <span class="flex-1">{{ T.leaveOwn }}</span><span class="text-lg" aria-hidden="true">›</span>
              </button>
            </template>
            <template v-else>
              <button type="button" class="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left text-[15px] font-semibold" data-bridge-repair @click="pairDialog?.start({ target: b })">
                <span class="flex-1">{{ T.repair }}</span><span class="text-lg text-base-content/75" aria-hidden="true">›</span>
              </button>
              <button type="button" class="flex min-h-12 w-full items-center border-t border-base-300 px-3.5 text-left text-[15px] font-semibold text-error" data-bridge-forget @click="leaveSheet?.openGuest(b)">{{ G.guestTitle }}</button>
            </template>
          </div>
        </div>
        <button type="button" class="flex min-h-14 w-full items-center justify-center gap-2 text-base font-bold" data-bridge-pair @click="onPairNew">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-[22px]" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          {{ T.pair }}
        </button>
      </div>
      <p v-if="ownNotice" class="text-sm font-medium" role="status" aria-live="polite" data-bridge-pair-notice><TermText :text="ownNotice" /></p>
    </section>

    <!-- Diese Bridge: je Zeile ein Fenster. -->
    <section v-if="!onlyRemembered" class="space-y-2.5" :aria-label="T.thisBridge" data-this-bridge>
      <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75">{{ T.thisBridge }}</h3>
      <div class="overflow-hidden rounded-box bg-base-100 shadow">
        <button type="button" class="flex min-h-14 w-full items-center gap-3 border-b border-base-300 px-4 py-2 text-left" data-row-name @click="nameSheet?.open(cardName)">
          <span class="flex-1 text-base">{{ T.rowName }}</span><span class="truncate text-[15px] text-base-content/75">{{ shortName(cardName) }}</span><span class="text-xl text-base-content/75" aria-hidden="true">›</span>
        </button>
        <button type="button" class="flex min-h-14 w-full items-center gap-3 border-b border-base-300 px-4 py-2 text-left" data-row-button-text @click="requestButtonText()">
          <span class="flex-1 text-base">{{ T.rowButtonText }}</span><span class="text-[15px] text-base-content/75">{{ buttonTextValue }}</span><span class="text-xl text-base-content/75" aria-hidden="true">›</span>
        </button>
        <button type="button" class="flex min-h-14 w-full items-center gap-3 border-b border-base-300 px-4 py-2 text-left" data-row-firmware @click="onFirmwareRow">
          <span class="flex-1 text-base">{{ T.rowFirmware }}</span>
          <span class="text-[15px]" :class="notice.updateAvailable.value ? 'font-semibold text-primary' : 'text-success'">{{ fwValue }}</span><span class="text-xl text-base-content/75" aria-hidden="true">›</span>
        </button>
        <button type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" data-row-test @click="testSheet?.open()">
          <span class="flex-1 text-base">{{ T.rowTestText }}</span><span class="text-xl text-base-content/75" aria-hidden="true">›</span>
        </button>
      </div>
    </section>

    <section class="space-y-2.5" :aria-label="T.typing">
      <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75">{{ T.typing }}</h3>
      <BridgeTypingSection />
    </section>

    <BridgeAdvanced />

    <BridgePairDialog ref="pairDialog" @closed="refreshAll" @older-bridge="runSetup({ wantBle: true })" />
    <BridgeGuestsSheet ref="guestsSheet" @count="onGuestCount" />
    <BridgeNameSheet ref="nameSheet" @renamed="onRenamed" />
    <BridgeFirmwareSheet ref="firmwareSheet" @updated="refreshAll" />
    <BridgeTestTextSheet ref="testSheet" />
    <BridgeLeaveSheet ref="leaveSheet" @removed="onLeft" />
    <BridgeBleSheet ref="bleSheet" :firmware="setup.firmware.value" :version="notice.bridgeVersion.value" :paired="setup.paired.value" @setup="runSetup({ wantBle: true })" @ble-first="pairDialog?.start({ viaBle: true })" />
    
  </div>
</template>
