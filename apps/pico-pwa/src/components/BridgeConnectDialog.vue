<script setup lang="ts">
// „Mit ResQDocs-Bridge verbinden“: geöffnet aus dem Einsatz, wenn keine Bridge verbunden ist.
// Drei Schritte als Symbole (einstecken, WLAN, fertig) und EIN Hauptknopf: „Mit Bridge-WLAN verbinden“ lässt
// das Handy dem WLAN der Bridge direkt beitreten (bridgeWifi.ts). WLAN-Name und Passwort stehen unter
// „Von Hand verbinden“ zum Abschreiben (das Passwort ist für alle Bridges gleich und bewusst öffentlich).
// „WLAN-Einstellungen öffnen“ gibt es nur auf Android: iOS lässt den Sprung auf die WLAN-Seite offiziell
// nicht zu (siehe settings/bridge/BridgePage.vue). Kann das Gerät nicht direkt beitreten (Browser, ältere Geräte), bleibt nur
// der Weg von Hand, dann gleich aufgeklappt. Sobald die Bridge erreichbar ist, zeigt das Fenster „Verbunden“ und
// bietet gleich „An Zielgerät senden“ an (Maintainer 2026-12-07), statt zu schließen und unten im Einsatz einen
// zweiten Knopf zu verlangen. Ohne Senden-Auftrag (kein Aufruf aus dem Einsatz) schließt es wie bisher von selbst.
// Kein ⓘ (InfoTip) hier: Seine Erklärung hängt am body und läge unter diesem modalen Fenster.
// Weg Bluetooth (Einstellungen → Bridge; Maintainer 2026-12-08: „Mit ResQDocs-Bridge verbinden soll grundsätzlich
// gleich sein“): dasselbe Fenster, statt des WLAN-Beitritts der Schritt „Bridge suchen“. Die Suche beginnt beim
// Öffnen von selbst, mit derselben Such-Animation wie beim Koppeln (BridgeSearching), und läuft wie beim Senden
// (pico/ble/bleSend.ts): bekannte Bridges, zuletzt genutzte zuerst, gesehen = „Verbinde mit Bridge …“, dann
// „Verbunden“ mit „An Zielgerät senden“. Nicht gefunden: Das Fenster bleibt offen, sagt es ruhig und bietet
// „Nochmal suchen“ und Schließen. Ohne bekannte Bridge öffnet erst ein Tipp die Auswahl des Systems.
// WLAN-Name/Passwort entfallen. Senden bleibt wie im WLAN.
// „An Zielgerät senden“ steht nur, solange die Bridge erreichbar ist und nicht noch tippt; vor dem Senden wird
// noch einmal geprüft (die Bridge kann inzwischen weg sein).
// „Meine Bridges“ (Maintainer 2026-12-08): Gibt es eine bekannte Bridge, die ohne Auswahl des Systems verbunden werden
// kann, verbindet das Fenster beim Öffnen gleich (Use Case: einstecken, tippen, abziehen, mehrmals am Tag). Die
// Auswahl des Systems kommt nur als Rückfall oder über „Andere Bridge wählen“.
// Gast für diese Schicht: Kennt die verbundene Bridge dieses Handy nicht (oder ist der Gast-Schlüssel abgelaufen),
// wechselt das Fenster zu „Für diese Schicht koppeln“, fragt die Kopplung selbst an (immer als Gast; Verwalter nur
// bewusst über Einstellungen > Bridge) und zeigt danach „Verbunden“ mit „An Zielgerät senden“; kam das Fenster vom
// Senden, sendet es danach selbst.
// Erinnerung nach „Später“ (Build 43, Starthinweis „Neu in 3.0: Bridge koppeln“): Nach „Verbunden“ beim Senden steht
// unter „An Zielgerät senden“ ein kleiner Kasten „Neu in 3.0“ mit „Einrichten“; Senden geht vor.
import { computed, nextTick, ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import { NativeSettings, AndroidSettings, IOSSettings } from 'capacitor-native-settings'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { useBridgeWifi } from '@/pico/bridgeWifi'
import BridgePasswordCopy from '@/components/BridgePasswordCopy.vue'
import { bridgeConnectPairing, bridgeConnectRequest, bridgeConnectSend, bridgeGuestPaired, openBridgePage } from '@/composables/useBridgePage'
import { haptic } from '@/shell/haptics'
import { useStorage } from '@/storage/useStorage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { useTypingProgress } from '@/pico/useTypingProgress'
import TermText from '@/components/TermText.vue'
import BridgeSteps from '@/components/settings/bridge/BridgeSteps.vue'
import BridgeSearching from '@/components/settings/bridge/BridgeSearching.vue'
import type { Step } from '@/components/settings/bridge/steps'
import { SEARCH_LISTEN_MS, type SendReady } from '@/pico/ble/bleSend'
import { BRIDGE_PAGE_TEXT, BRIDGE_PAIRING_TEXT, BRIDGE_SEND_TEXT, BRIDGE_SETUP_TEXT, pairPhaseMessage } from '@resqdocs/protocol-core-ui/terms'
import { knownMissedMessage } from '@/pico/bridgeWifiJoin'
import { openBridgeSetup, useBridgeSetup } from '@/composables/useBridgeSetup'

/** searching und notFound nur über Bluetooth (Bridge suchen). */
type Phase = 'idle' | 'searching' | 'joining' | 'connected' | 'notFound' | 'failed' | 'pairing'

const dialog = ref<HTMLDialogElement | null>(null)
const joinButton = ref<HTMLButtonElement | null>(null)
const sendButton = ref<HTMLButtonElement | null>(null)
const recheckButton = ref<HTMLButtonElement | null>(null)
const bleButton = ref<HTMLButtonElement | null>(null)
const retryButton = ref<HTMLButtonElement | null>(null)
const { reachable, checking, check, prepareSend } = useBridgeConnection()
const { supported, joining, joinBridgeWifi, knownWithoutChooser, preferredBridgeName } = useBridgeWifi()
const storage = useStorage()
const pairing = useBridgePairing()
const typing = useTypingProgress()
const bridgeSetup = useBridgeSetup()
/** Kasten „Neu in 3.0“: nach „Verbunden“ beim Senden, solange die Einrichtung offen ist. */
const showSetupBox = computed(() => phase.value === 'connected' && !!bridgeConnectSend.value && bridgeSetup.reminder.value)
function setupFromBox(): void {
  dialog.value?.close()
  openBridgeSetup({ kind: 'own' })
}
/** Weg zur Bridge: Bluetooth statt WLAN (Einstellungen → Bridge). */
const isBle = computed(() => storage.settings.bridgeTransport === 'ble')
const BLE_HINT = 'Weg Bluetooth: Bridge einstecken, dann verbinden. Umstellen: {einstellungen} > Bridge.'
/** „An Zielgerät senden“ nur, solange die Bridge sicher erreichbar ist und nicht noch tippt. */
/** Senden läuft (vom Tippen bis die Prüfung durch ist): kein zweites Senden durch einen Doppeltipp. */
const sendingNow = ref(false)
const canSend = computed(() => phase.value === 'connected' && !!bridgeConnectSend.value && reachable.value === true && !typing.busy.value && !sendingNow.value)
const platform = Capacitor.getPlatform()
const phase = ref<Phase>('idle')
const message = ref('')
/** Abbrechen ist kein Fehler: neutrale Farbe. */
const messageIsError = ref(false)
const manualOpen = ref(false)
const rechecking = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | null = null

/** Direkt beitreten geht nur in der App und dort erst ab Android 10; sonst bleibt der Weg von Hand. */
const canJoin = computed(() => supported.value !== false)
const busy = computed(() => phase.value === 'joining' || phase.value === 'searching' || joining.value)
/** Der mittlere Schritt läuft gerade (Akzent). */
const stepActive = computed(() => phase.value === 'joining' || phase.value === 'searching')
/** Mittlerer Schritt über Bluetooth: Bridge suchen, Suche Bridge …, Verbinde … (kurz, eine Zeile; der ganze Satz
 *  „Verbinde mit Bridge …“ steht darunter unter dem Ring). */
const bleStep = computed(() => (phase.value === 'joining' ? 'Verbinde …' : phase.value === 'searching' ? 'Suche Bridge …' : BRIDGE_SEND_TEXT.search))
/** Für Vorleser: derselbe Zustand, den die Symbole zeigen. */
const stateText = computed(() =>
  phase.value === 'searching' ? BRIDGE_PAGE_TEXT.searching
  : phase.value === 'notFound' ? BRIDGE_SEND_TEXT.notFoundAsk
  : phase.value === 'joining' ? (isBle.value ? BRIDGE_SEND_TEXT.connecting : 'Suche Bridge …')
  : phase.value === 'connected' ? 'Verbunden' : phase.value === 'pairing' ? guestText.value : message.value,
)

// --- Gast für diese Schicht (pairingFlow.pairingNeed, useBridgePairing.pair) ---
/** Nach dem Koppeln selbst senden: Das Fenster kam vom Senden (die Bridge kannte das Handy nicht). */
const sendAfterPairing = ref(false)
/** Kopplung läuft gerade (Anfrage, Warten auf den Knopf). */
const guestRunning = computed(() => pairing.phase.value === 'starting' || pairing.phase.value === 'waiting')
/** Ergebnis der letzten Gast-Kopplung im Fenster (Fehler mit „Nochmal koppeln“); leer, solange sie läuft. */
const guestResult = ref('')
const guestText = computed(() => (guestRunning.value ? (pairing.phase.value === 'waiting' ? BRIDGE_PAIRING_TEXT.guestStepWaiting : pairPhaseMessage('starting') ?? '') : guestResult.value))
/** Je Öffnen höchstens einmal nachsehen, ob die Bridge dieses Handy kennt (ein Auftrag mehr als nötig sonst). */
let needChecked = false
/** Name der Bridge, die dieses Handy nicht kennt („Neue Bridge: …“ im Schritt Koppeln). */
const guestName = ref('')
/** „Andere Bridge wählen“ während des Koppelns: Das Ergebnis der verlassenen Kopplung zählt dann nicht mehr. */
let guestGen = 0
/** Schritte im Koppeln (Prototyp „Einsatz: fremde Bridge“): eingesteckt und verbunden sind erledigt. */
const guestSteps = computed<Step[]>(() => [
  { label: BRIDGE_PAGE_TEXT.stepPlugged, icon: 'stick', state: 'done' },
  { label: BRIDGE_PAGE_TEXT.stepConnected, icon: 'link', state: 'done' },
  { label: BRIDGE_PAGE_TEXT.stepPair, icon: 'hold', state: 'active' },
  { label: BRIDGE_PAGE_TEXT.stepSend, icon: 'send', state: 'todo' },
])

/** Kennt die verbundene Bridge dieses Handy? Sonst zum Schritt „Für diese Schicht koppeln“. true = Schritt begonnen. */
async function checkNeed(): Promise<boolean> {
  if (needChecked || !dialog.value?.open) return false
  needChecked = true
  const r = await pairing.guestNeed().catch(() => null)
  guestName.value = r?.name ?? ''
  if (r?.need !== 'guest' || !dialog.value?.open) return false
  void startGuest()
  return true
}

/** „Für diese Schicht koppeln“: Kopplung als Gast selbst anfragen; Knopf an der Bridge bestätigt. */
async function startGuest(failure?: 'required' | 'expired' | 'unknown'): Promise<void> {
  if (guestRunning.value) return
  const gen = ++guestGen
  stopCloseTimer()
  phase.value = 'pairing'
  guestResult.value = ''
  message.value = ''
  if (failure) {
    // Vom Senden: Erst fragen, was fehlt. Eine eigene Bridge wird hier nie still zum Gast (Einstellungen > Bridge).
    const r = await pairing.guestNeed(failure).catch(() => null)
    if (gen !== guestGen) return
    if (r) guestName.value = r.name
    if (!r || r.need !== 'guest') {
      phase.value = 'failed'
      messageIsError.value = true
      message.value = !r ? 'Bridge noch nicht erreichbar.' : r.need === 'admin' ? (failure === 'unknown' ? BRIDGE_PAIRING_TEXT.unknownPhone : BRIDGE_PAIRING_TEXT.expired) : ''
      if (r?.need === 'none') closeSoon()
      return
    }
  }
  const result = await pairing.pair(true)
  if (!dialog.value?.open || gen !== guestGen) return
  if (result !== 'paired') {
    guestResult.value = pairPhaseMessage(result) ?? ''
    return
  }
  bridgeGuestPaired.at = Date.now()
  needChecked = true
  phase.value = 'idle'
  if (sendAfterPairing.value && bridgeConnectSend.value) {
    // Der Nutzer hatte schon „An Zielgerät senden“ getippt: jetzt selbst senden.
    sendAfterPairing.value = false
    void sendNow()
    return
  }
  closeSoon()
}

function stopCloseTimer(): void {
  if (closeTimer) clearTimeout(closeTimer)
  closeTimer = null
}
/** „Verbunden“ zeigen. Mit Senden-Auftrag aus dem Einsatz bleibt das Fenster offen und „An Zielgerät senden“
 *  bekommt den Fokus; sonst schließt es nach kurzer Zeit. Im Einsatz wird dabei einmal nachgesehen, ob die Bridge
 *  dieses Handy kennt (sonst „Für diese Schicht koppeln“). */
function closeSoon(): void {
  if (phase.value === 'connected' || phase.value === 'pairing') return
  phase.value = 'connected'
  haptic('bridgeConnected')
  message.value = ''
  stopCloseTimer()
  if (bridgeConnectSend.value) {
    void nextTick(() => sendButton.value?.focus({ preventScroll: true }))
    void checkNeed()
    return
  }
  closeTimer = setTimeout(() => dialog.value?.close(), 900)
}

/** WLAN: bekannte Bridge, die ohne Auswahl des Systems verbunden werden kann? Dann verbindet das Fenster beim Öffnen.
 *  (Bluetooth sucht beim Öffnen immer selbst, searchBle.) */
async function knownQuietly(): Promise<boolean> {
  return canJoin.value && (await knownWithoutChooser().catch(() => false))
}
/** Fenster schließen und im Einsatz senden (gleicher Ablauf wie „An Zielgerät senden“ dort). Vorher noch einmal
 *  prüfen: Ist die Bridge inzwischen weg, bleibt das Fenster offen und sagt es. */
async function sendNow(): Promise<void> {
  if (sendingNow.value) return
  sendingNow.value = true
  try {
    const send = bridgeConnectSend.value
    if (!(await check(true))) {
      phase.value = 'failed'
      messageIsError.value = true
      message.value = 'Bridge noch nicht erreichbar.'
      return
    }
    dialog.value?.close()
    send?.()
  } finally {
    sendingNow.value = false
  }
}

// WLAN: Die bekannte Bridge wurde in diesem Fenster schon versucht und nicht verbunden. Der Hauptknopf sucht dann
// jede Bridge in der Nähe (Auswahl des Systems bzw. Namensanfang), statt wieder nur nach dieser zu fragen.
const knownTried = ref(false)
/** Bekannte Bridge nicht verbunden: merken und sagen, wie es weitergeht. */
async function knownMissed(): Promise<void> {
  knownTried.value = true
  messageIsError.value = false
  message.value = knownMissedMessage(await preferredBridgeName().catch(() => ''))
}

watch(bridgeConnectRequest, () => {
  stopCloseTimer()
  knownTried.value = false
  phase.value = 'idle'
  message.value = ''
  messageIsError.value = false
  guestResult.value = ''
  guestName.value = ''
  needChecked = false
  manualOpen.value = !canJoin.value
  const failure = bridgeConnectPairing.value
  sendAfterPairing.value = !!failure && !!bridgeConnectSend.value
  dialog.value?.showModal()
  // Fokus auf die Hauptaktion (WebKit setzt ihn bei Knöpfen nicht von selbst); ohne Ring nach einem Tipp.
  // Im Bluetooth-Weg der Bluetooth-Knopf (WLAN-Knopf und „Von Hand verbinden“ gibt es dort nicht).
  void nextTick(() => (isBle.value ? bleButton.value : canJoin.value ? joinButton.value : recheckButton.value)?.focus({ preventScroll: true }))
  if (failure) {
    void startGuest(failure) // vom Senden: die Bridge kennt dieses Handy nicht
    return
  }
  // Bluetooth: Die Suche beginnt sofort (Maintainer 2026-12-08), ohne bekannte Bridge wartet das Fenster auf den Tipp.
  if (isBle.value) {
    void searchBle()
    return
  }
  // WLAN: Bekannte Bridge ohne Auswahl erreichbar: gleich verbinden (kein zusätzlicher Tipp).
  void knownQuietly().then((yes) => {
    if (yes && dialog.value?.open && phase.value === 'idle' && reachable.value !== true) void autoConnect()
  })
})

/** Beim Öffnen: bekannte Bridge ohne Auswahl des Systems verbinden. Klappt es nicht, wartet das Fenster auf den
 *  Knopf (dort dann mit Auswahl als Rückfall); kein Auswahlfenster ohne Tipp. */
async function autoConnect(): Promise<void> {
  if (busy.value) return
  phase.value = 'joining'
  message.value = ''
  const ok = (await joinBridgeWifi({ onlyKnown: true })).status === 'connected'
  if (ok) {
    await connectedNow()
    return
  }
  if (phase.value === 'joining') phase.value = 'idle'
  if (phase.value === 'idle' && dialog.value?.open) await knownMissed()
}
watch(reachable, (ok) => {
  if (ok === true && dialog.value?.open) closeSoon()
  // Bridge weg: kein stehengebliebenes „Verbunden“ mit Senden-Knopf.
  if (ok === false && phase.value === 'connected') phase.value = 'idle'
})

/** Verbunden: erst nachsehen, ob die Bridge dieses Handy kennt (sonst Gast für diese Schicht), dann „Verbunden“. */
async function connectedNow(): Promise<void> {
  if (!dialog.value?.open) return
  if (bridgeConnectSend.value && (await checkNeed())) return
  closeSoon()
}

// --- Weg Bluetooth: Bridge suchen (Maintainer 2026-12-08) ---
/** Laufende Suche beenden (Fenster geschlossen). */
let stopSearch: (() => void) | null = null
/** Je Suche neu: Ergebnisse einer abgebrochenen oder überholten Suche zählen nicht mehr. */
let searchGen = 0
/** Die letzte Suche ist erst vorbei, wenn auch ihr Verbinden durch ist: nie zwei Suchen oder Verbindungen zugleich
 *  (scanGate.ts), auch nicht nach Schließen und sofortigem Wiederöffnen. */
let searchRunning: Promise<unknown> | null = null

/** Bridge suchen wie beim Senden (pico/ble/bleSend.ts): Leitung prüfen bzw. bis SEARCH_LISTEN_MS auf die bekannten
 *  Bridges lauschen (zuletzt genutzte zuerst), gesehen: verbinden („Verbinde mit Bridge …“) und prüfen.
 *  Nicht gefunden: Zustand im Fenster mit „Nochmal suchen“. Keine bekannte Bridge: warten auf den Tipp, nach einem
 *  Tipp (tapped) gleich die Auswahl des Systems. */
async function searchBle(o: { tapped?: boolean } = {}): Promise<void> {
  if (busy.value) return
  const gen = ++searchGen
  stopCloseTimer()
  phase.value = 'searching'
  message.value = ''
  if (searchRunning) await searchRunning.catch(() => {})
  if (gen !== searchGen || !dialog.value?.open) return
  let stop: () => void = () => {}
  const stopped = new Promise<void>((resolve) => (stop = resolve))
  stopSearch = stop
  const run = prepareSend(() => {}, {
    listenMs: SEARCH_LISTEN_MS,
    stop: stopped,
    onFound: () => {
      if (gen === searchGen) phase.value = 'joining'
    },
  })
  searchRunning = run
  let r: SendReady | null = null
  try {
    r = await run
  } catch {
    r = null // App ging in den Hintergrund: ohne Meldung zurück auf den Knopf
  } finally {
    if (searchRunning === run) searchRunning = null
    if (stopSearch === stop) stopSearch = null
  }
  if (gen !== searchGen || !dialog.value?.open) return
  if (r?.ok) {
    await connectedNow()
    return
  }
  if (!r || r.reason === 'cancelled') {
    phase.value = 'idle'
    return
  }
  if (r.reason === 'noBridge') {
    phase.value = 'idle'
    if (o.tapped) await connectBleWith({ choose: true })
    return
  }
  if (r.reason === 'notFound') {
    phase.value = 'notFound'
    void nextTick(() => retryButton.value?.focus({ preventScroll: true }))
    return
  }
  phase.value = 'failed'
  messageIsError.value = false
  message.value = r.reason === 'off' ? BRIDGE_PAIRING_TEXT.bleSearchOff : BRIDGE_PAIRING_TEXT.bleSearchPermission
}
function stopBleSearch(): void {
  searchGen++
  stopSearch?.()
  stopSearch = null
}
function onClose(): void {
  stopCloseTimer()
  stopBleSearch()
}

/** Bluetooth-Knopf („Bridge suchen“, „Nochmal suchen“): wieder suchen; ohne bekannte Bridge die Auswahl des Systems. */
async function connectBle(): Promise<void> {
  await searchBle({ tapped: true })
}
/** choose: Auswahl des Systems („Andere Bridge wählen“, noch keine Bridge bekannt), dann verbinden und prüfen. */
async function connectBleWith(o: { choose?: boolean }): Promise<void> {
  if (!o.choose) return connectBle()
  if (busy.value) return
  phase.value = 'joining'
  message.value = ''
  const r = await pairing.chooseBle()
  if (!r.ok) {
    phase.value = 'failed'
    messageIsError.value = false
    message.value = r.error ?? '' // je Grund (nicht gefunden, abgebrochen, aus, Erlaubnis); leer bei Doppeltipp
    return
  }
  if (await check(true)) {
    await connectedNow()
    return
  }
  phase.value = 'failed'
  messageIsError.value = true
  message.value = 'Bridge noch nicht erreichbar.'
}

/** „Andere Bridge wählen“: Auswahl des Systems statt der bevorzugten bekannten Bridge. */
async function chooseOther(): Promise<void> {
  if (busy.value || guestRunning.value) return
  if (phase.value === 'pairing') {
    // Koppeln mit dieser Bridge ist vorbei (abgelaufen oder gescheitert): eine andere wählen und dort neu nachsehen.
    guestGen++
    needChecked = false
    guestResult.value = ''
  }
  if (isBle.value) {
    await connectBleWith({ choose: true })
    return
  }
  phase.value = 'joining'
  message.value = ''
  finishJoin(await joinBridgeWifi({ choose: true }))
}

async function join(): Promise<void> {
  if (busy.value) return
  phase.value = 'joining'
  message.value = ''
  // Erst die bekannte Bridge; wurde sie in diesem Fenster schon versucht, gleich jede Bridge in der Nähe.
  const known = !knownTried.value && (await knownQuietly())
  const result = await joinBridgeWifi({ choose: knownTried.value })
  finishJoin(result)
  if (known && result.status === 'cancelled') await knownMissed()
  else if (known && result.status !== 'connected') knownTried.value = true
}

function finishJoin(result: Awaited<ReturnType<typeof joinBridgeWifi>>): void {
  if (result.status === 'connected') {
    void connectedNow()
    return
  }
  phase.value = 'failed'
  messageIsError.value = result.status === 'error'
  if (result.status === 'unsupported') {
    manualOpen.value = true
    message.value = 'Hier bitte von Hand verbinden.'
  } else {
    message.value = result.status === 'cancelled' ? 'Nicht verbunden.' : result.message
  }
}
async function openWifiSettings(): Promise<void> {
  try {
    await NativeSettings.open({ optionAndroid: AndroidSettings.Wifi, optionIOS: IOSSettings.App })
  } catch {
    /* nur nativ verfügbar */
  }
}
async function recheck(): Promise<void> {
  if (rechecking.value || busy.value) return
  rechecking.value = true
  message.value = ''
  try {
    // Läuft gerade die Prüfung im Hintergrund, gilt ihr Ergebnis (sie ist höchstens wenige Sekunden alt).
    // So bleibt der Knopf immer bedienbar, statt während jeder Hintergrund-Prüfung gesperrt zu sein.
    const running = checking.value
    while (checking.value) await new Promise((resolve) => setTimeout(resolve, 150))
    if (running ? reachable.value === true : await check(true)) return
    phase.value = 'failed'
    messageIsError.value = true
    message.value = 'Bridge noch nicht erreichbar.'
  } finally {
    rechecking.value = false
  }
}
function moreSettings(): void {
  dialog.value?.close()
  openBridgePage()
}
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" aria-label="Mit ResQDocs-Bridge verbinden" data-bridge-connect @close="onClose">
    <!-- Höchstens so hoch wie der Bildschirm (unter der Statusleiste): Kopf mit Titel und Schließen steht fest, nur der
         Inhalt darunter scrollt. Sonst lag der Kopf auf kleinen Handys (568 px) beim Koppeln oberhalb des Bildes. -->
    <div class="modal-box relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] flex-col overflow-hidden p-0" data-bridge-connect-box>
      <div class="relative shrink-0 px-6 pb-5 pt-6" data-bridge-connect-head>
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-circle absolute right-2 top-2 min-h-11 min-w-11 p-0"
          aria-label="Schließen"
          @click="dialog?.close()"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6 shrink-0" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
        <h3 class="pr-10 text-base font-semibold">Mit ResQDocs-Bridge verbinden</h3>
      </div>
      <div class="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]" data-bridge-connect-body>

      <!-- Drei Schritte als Symbole; die Linie dazwischen zeigt die Reihenfolge. Der Zustand steht an den
           Symbolen selbst: Während des Beitritts trägt das WLAN den Akzent, am Ende wird der Haken grün. -->
      <ol v-if="phase !== 'pairing'" class="flex items-start" data-bridge-steps>
        <li class="relative flex-1 space-y-2 text-center after:absolute after:left-[calc(50%+2.25rem)] after:right-[calc(-50%+2.25rem)] after:top-7 after:h-0.5 after:rounded-full after:bg-base-300 after:content-['']">
          <span class="inline-grid size-14 place-items-center rounded-full transition-colors bg-base-200 text-base-content" aria-hidden="true">
            <!-- Dasselbe Stick-Icon wie in der Kopfleiste und bei „Auf Knopf speichern“. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" class="size-7">
              <path d="M8.75 16.75h6.5v5.5h-6.5z" />
              <path d="M10.6 18.7h1.1V20h-1.1zM12.3 18.7h1.1V20h-1.1z" fill="currentColor" stroke="none" />
              <rect x="6.25" y="1.75" width="11.5" height="15" rx="3" />
              <circle cx="12" cy="8.5" r="2.6" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <p class="text-[13px] leading-tight [overflow-wrap:anywhere]">Bridge einstecken</p>
        </li>
        <li class="relative flex-1 space-y-2 text-center after:absolute after:left-[calc(50%+2.25rem)] after:right-[calc(-50%+2.25rem)] after:top-7 after:h-0.5 after:rounded-full after:bg-base-300 after:content-['']">
          <!-- Bluetooth: Symbol Bluetooth; die Bewegung zeigt dort der Such-Ring darunter (kein zweites Pulsieren). -->
          <span class="inline-grid size-14 place-items-center rounded-full transition-colors" :class="stepActive ? 'bg-primary/15 text-primary' : 'bg-base-200 text-base-content'" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-7" :class="{ 'animate-pulse motion-reduce:animate-none': phase === 'joining' && !isBle }">
              <path v-if="isBle" stroke-linecap="round" stroke-linejoin="round" d="M7 7l10 10-5 5V2l5 5L7 17" />
              <path v-else stroke-linecap="round" stroke-linejoin="round" d="M8.288 15.038a5.25 5.25 0 0 1 7.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 0 1 1.06 0Z" />
            </svg>
          </span>
          <p class="text-[13px] leading-tight [overflow-wrap:anywhere]" :class="{ 'text-primary': stepActive }">{{ isBle ? bleStep : phase === 'joining' ? 'Suche Bridge …' : 'WLAN verbinden' }}</p>
        </li>
        <li class="relative flex-1 space-y-2 text-center">
          <span class="inline-grid size-14 place-items-center rounded-full transition-colors" :class="phase === 'connected' ? 'bg-success text-success-content' : 'bg-base-200 text-base-content'" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-7">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <p class="text-[13px] leading-tight [overflow-wrap:anywhere]" :class="{ 'text-success': phase === 'connected' }">{{ phase === 'connected' ? 'Verbunden' : 'Fertig' }}</p>
        </li>
      </ol>
      <!-- Koppeln (Prototyp „Einsatz: fremde Bridge“): eingesteckt und verbunden sind erledigt, jetzt der Knopf. -->
      <BridgeSteps v-else :steps="guestSteps" />

      <!-- Gast für diese Schicht: Die Bridge kennt dieses Handy nicht (oder der Gast-Schlüssel ist abgelaufen). Die
           Kopplung ist schon angefragt; der Knopf an der Bridge bestätigt (immer Gast, 14 h). Senden wartet darauf. -->
      <div v-if="phase === 'pairing'" class="space-y-4" data-bridge-guest>
        <section class="space-y-1.5 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" :aria-label="BRIDGE_PAIRING_TEXT.guestStepTitle">
          <p v-if="guestName" class="text-[13px] font-bold uppercase tracking-wider text-primary">{{ BRIDGE_PAGE_TEXT.newBridge(guestName) }}</p>
          <h4 class="text-lg font-bold">{{ BRIDGE_PAIRING_TEXT.guestStepTitle }}</h4>
          <p class="text-base leading-snug">{{ BRIDGE_PAIRING_TEXT.guestStepHold }}</p>
          <p class="flex min-h-11 items-center gap-2 text-[15px]" :class="guestRunning ? 'text-base-content/75' : 'text-error'" data-bridge-guest-state>
            <span v-if="guestRunning" class="loading loading-spinner loading-sm"></span>{{ guestText }}
          </p>
        </section>
        <p class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ BRIDGE_PAIRING_TEXT.guestStepWhy }}</span>
        </p>
        <button v-if="!guestRunning" type="button" class="btn btn-primary min-h-12 w-full" data-bridge-guest-retry @click="startGuest()">{{ BRIDGE_PAIRING_TEXT.guestStepRetry }}</button>
        <!-- Kam das Fenster vom Senden: der Knopf steht schon da und wird nach dem Koppeln von selbst ausgelöst. -->
        <button v-else-if="bridgeConnectSend" type="button" class="btn btn-primary min-h-12 w-full" disabled data-bridge-wait-send>{{ BRIDGE_PAGE_TEXT.testSend }}</button>
      </div>
      <!-- Bluetooth: Suche läuft bzw. verbindet (dieselbe Such-Animation wie beim Koppeln). -->
      <BridgeSearching
        v-else-if="isBle && (phase === 'searching' || phase === 'joining')"
        :title="phase === 'searching' ? BRIDGE_PAGE_TEXT.searching : BRIDGE_SEND_TEXT.connecting"
        :hint="phase === 'searching' ? BRIDGE_PAGE_TEXT.searchingHint : ''"
        data-ble-searching
      />
      <!-- Bluetooth, nicht gefunden: ruhig sagen, was zu prüfen ist; das Fenster bleibt offen. -->
      <div v-else-if="isBle && phase === 'notFound'" class="space-y-4" data-bridge-not-found>
        <div class="space-y-3 py-2 text-center">
          <span class="mx-auto grid size-16 place-items-center rounded-full bg-base-200 text-base-content/75" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class="size-8"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></svg>
          </span>
          <p class="text-lg font-bold">{{ BRIDGE_SEND_TEXT.notFoundAsk }}</p>
          <p class="mx-auto max-w-[300px] text-[15px] leading-snug text-base-content/75">{{ BRIDGE_SEND_TEXT.notFoundHint }}</p>
        </div>
        <div class="space-y-2">
          <button type="button" class="btn btn-primary min-h-12 w-full" ref="retryButton" data-bridge-search-again @click="connectBle">{{ BRIDGE_PAGE_TEXT.searchAgain }}</button>
          <button type="button" class="btn btn-outline min-h-12 w-full" data-bridge-close @click="dialog?.close()">Schließen</button>
        </div>
      </div>
      <div v-else-if="canJoin || isBle || message || canSend" class="space-y-2">
        <!-- Verbunden und aus dem Einsatz geöffnet: gleich hier senden, statt das Fenster zu schließen. -->
        <button
          v-if="canSend"
          type="button"
          class="btn btn-primary min-h-12 w-full"
          ref="sendButton"
          data-bridge-send
          @click="sendNow"
        >An Zielgerät senden</button>
        <!-- Weg Bluetooth: Bridge suchen (ohne bekannte Bridge mit der Auswahl des Systems), kein WLAN-Beitritt. -->
        <button
          v-else-if="isBle"
          type="button"
          class="btn btn-primary min-h-12 w-full gap-2"
          :disabled="busy || phase === 'connected'"
          ref="bleButton"
          data-bridge-ble
          @click="connectBle"
        >{{ phase === 'failed' ? BRIDGE_PAGE_TEXT.searchAgain : BRIDGE_SEND_TEXT.search }}</button>
        <button
          v-else-if="canJoin"
          type="button"
          class="btn btn-primary min-h-12 w-full gap-2"
          ref="joinButton"
          :disabled="busy || phase === 'connected'"
          data-bridge-join
          @click="join"
        >
          <span v-if="busy" class="loading loading-spinner loading-sm"></span>
          {{ knownTried ? BRIDGE_PAGE_TEXT.searchAny : BRIDGE_PAGE_TEXT.connectWlan }}
        </button>
        <p v-if="message" class="text-center text-sm" :class="messageIsError ? 'text-error' : 'text-base-content/75'" data-bridge-message><TermText :text="message" /></p>
      </div>
      <section v-if="showSetupBox" class="space-y-2 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" :aria-label="BRIDGE_SETUP_TEXT.newIn" data-bridge-setup-box>
        <p class="text-[13px] font-bold uppercase tracking-wider text-primary">{{ BRIDGE_SETUP_TEXT.newIn }}</p>
        <p class="text-[15px] leading-snug">{{ BRIDGE_SETUP_TEXT.connectBox }}</p>
        <button type="button" class="btn btn-outline min-h-11 w-full" data-bridge-setup-box-open @click="setupFromBox">{{ BRIDGE_SETUP_TEXT.connectBoxButton }}</button>
      </section>
      <!-- Auf beiden Plattformen: Das Bridge-WLAN hat kein Internet (über Bluetooth bleibt es). Beim Koppeln steht die
           Verbindung schon, dann nur der Schritt selbst. -->
      <p class="sr-only" role="status" aria-live="polite" data-bridge-state>{{ stateText }}</p>
      <template v-if="phase !== 'pairing'">
      <p v-if="!isBle" class="text-center text-xs text-base-content/75" data-bridge-no-internet>Solange verbunden, hat die App kein Internet.</p>
      <p v-else class="text-center text-xs text-base-content/75" data-bridge-ble-hint><TermText :text="BLE_HINT" /></p>

      <details v-if="!isBle" class="rounded-lg bg-base-200" :open="manualOpen" data-bridge-manual @toggle="manualOpen = ($event.target as HTMLDetailsElement).open">
        <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          Von Hand verbinden
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-4 transition-transform" :class="{ 'rotate-180': manualOpen }" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <div class="space-y-3 px-3 pb-3 text-sm">
          <dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-0.5">
            <dt class="text-base-content/75">WLAN</dt>
            <dd><code class="select-text font-mono">ResQDocs-…</code></dd>
            <dt class="text-base-content/75">Passwort</dt>
            <dd><BridgePasswordCopy /></dd>
          </dl>
          <p v-if="platform !== 'android'" class="text-xs text-base-content/75">In den Einstellungen des Handys unter WLAN wählen.</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="platform === 'android'"
              type="button"
              class="btn btn-outline btn-sm min-h-11"
              data-open-wifi
              @click="openWifiSettings"
            >WLAN-Einstellungen öffnen</button>
            <button type="button" class="btn btn-sm min-h-11" :class="canJoin ? 'btn-outline' : 'btn-primary'" :disabled="rechecking" ref="recheckButton" data-bridge-recheck @click="recheck">
              <span v-if="rechecking" class="loading loading-spinner loading-sm"></span>
              Verbindung prüfen
            </button>
          </div>
        </div>
      </details>
      </template>

      <div class="flex flex-wrap justify-center gap-x-2">
        <!-- Nicht die bevorzugte bekannte Bridge, sondern eine andere: Auswahl des Systems. -->
        <button
          v-if="(isBle || canJoin) && phase !== 'connected' && !(phase === 'pairing' && guestRunning)"
          type="button"
          class="link link-hover min-h-11 px-3 text-sm text-base-content/75"
          :disabled="busy"
          data-bridge-choose-other
          @click="chooseOther"
        >{{ BRIDGE_PAIRING_TEXT.chooseOther }}</button>
        <button type="button" class="link link-hover min-h-11 px-3 text-sm text-base-content/75" @click="moreSettings">Weitere Einstellungen</button>
      </div>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button aria-label="Schließen">Schließen</button></form>
  </dialog>
</template>
