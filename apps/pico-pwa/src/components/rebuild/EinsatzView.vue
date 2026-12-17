<script setup lang="ts">
/**
 * Einsatz - Neuaufbau, Slice 1: Anzeige des Container-Baums beim Ausfuellen + Text-Vorschau.
 * Liest den GETEILTEN Protokoll-Baum (useProtocolTree) - dieselbe Definition, die der Editor
 * schreibt. Modell: ein langer, einspaltiger Scroll mit Sektionen (docs/rework/einsatz-display.md).
 * Umschalter (small-screen-first): Ausfuellen <-> Vorschau (Protokolltext); ab lg beides
 * nebeneinander, Vorschau klebt. Die Vorschau nutzt denselben reinen Renderer wie die Ausgabe.
 */
import { ref, computed, onMounted, onBeforeUnmount, onUnmounted, nextTick, provide, watch } from 'vue'
import TabRef from '@resqdocs/protocol-core-ui/components/TabRef.vue'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { INFO } from '@resqdocs/protocol-core-ui/terms'
import { useProtocolTree } from '@resqdocs/protocol-core-ui/useProtocolTree'
import { templateLabel } from '@resqdocs/protocol-core-ui/nodeLabel'
import { useProtocolPersistence } from '@resqdocs/protocol-core-ui/protocolPersistence'
import { resolveInitialProtocolId } from '@resqdocs/protocol-core/library'
import { App } from '@capacitor/app'
import type { PluginListenerHandle } from '@capacitor/core'
import { useReworkCaseDraft } from '@/rebuild/useReworkCaseDraft'
import { CASE_DRAFT_DELETED_NOTICE, nextDraftDebounceWait, type ReworkCaseDraft } from '@resqdocs/protocol-core/caseDraft'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'
import { useDependencySync, useDependencyHidden } from '@resqdocs/protocol-core-ui/useDependencies'
import { hasManualInput, manualValues } from '@resqdocs/protocol-core/dependencies'
import { usePicoApi } from '@/composables/usePicoApi'
import { BridgePairingError } from '@/pico/picoClient'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { BRIDGE_PAIRING_TEXT, BRIDGE_SEND_TEXT } from '@resqdocs/protocol-core-ui/terms'
import { presenceSendable } from '@/pico/ble/bleReachability'
import TermText from '@/components/TermText.vue'
import { useTypingProgress } from '@/pico/useTypingProgress'
import { countChars } from '@/pico/typingProgress'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { bridgeGuestPaired, openBridgeConnect } from '@/composables/useBridgePage'
import { requestButtonText } from '@/pico/buttonTextEntry'
import { bridgeOs, isThisDevice } from '@/pico/targetDevice'
import { copyToClipboard } from '@/utils/fileTransfer'
import { haptic } from '@/shell/haptics'
import { useStorage } from '@/storage/useStorage'
import { render } from '@resqdocs/protocol-core/render'
import { countOpenRequired } from '@resqdocs/protocol-core/required'
import EinsatzSection from './EinsatzSection.vue'
import EinsatzField from './EinsatzField.vue'
import MedplanFunction from '@resqdocs/protocol-core-ui/components/functions/MedplanFunction.vue'
import AerzteFunction from '@resqdocs/protocol-core-ui/components/functions/AerzteFunction.vue'
import ScoreFunction from '@resqdocs/protocol-core-ui/components/functions/ScoreFunction.vue'
import OutputText from '@resqdocs/protocol-core-ui/components/OutputText.vue'
import UntypeableHint from '@resqdocs/protocol-core-ui/components/UntypeableHint.vue'
import { typingMarker } from '@resqdocs/protocol-core-ui/untypeableNotice'
import { installEmojiFreeInput } from '@resqdocs/protocol-core-ui/emojiFreeInput'
import { activeTab } from '@/composables/useActiveTab'
import { scrollTabToTop, tabScrollerOf } from '@/shell/tabScroll'
import { templateRootKey } from '@resqdocs/protocol-core-ui/injection'
import { entscheideUeberEntwurf } from '@/composables/caseDraftGuard'

const { einsatzRoot: definitionRoot, protocols, einsatzActiveId, selectEinsatz } = useProtocolTree()
// Abhaengigkeiten der Vorlage: Werte laufend abgleichen (ein Element erscheint erst, wenn in einem
// Auswahlfeld eine bestimmte Option gewaehlt ist) und die Vorlage mit den gerade geltenden Standardwerten
// verwenden. `root` ist ab hier diese wirksame Vorlage; die gespeicherte bleibt unberuehrt.
const root = useDependencySync(definitionRoot)
// Lückentexte finden darüber Felder an anderer Stelle der Vorlage.
provide(templateRootKey, root)
const { libraryLoaded, libraryError } = useProtocolPersistence()
const caseValues = useCaseValues()
const view = ref<'ausfuellen' | 'vorschau'>('ausfuellen')

// Temporaerer Einsatzentwurf: ueberlebt App-Schliessen/Crash/Akku-Tod (Preferences), TTL-Sliding-Idle.
const caseDraft = useReworkCaseDraft()
const draftResult = ref<{ draft: ReworkCaseDraft | null; expired: boolean } | null>(null)
const draftNotice = ref<string | null>(null)
/**
 * Das Schreiben des Entwurfs ist fehlgeschlagen. Bis hierher wurde jeder Fehlschlag verschluckt
 * (`void caseDraft.save(...)` ohne .catch): der Nutzer dokumentierte weiter, ohne dass irgendetwas
 * gespeichert wurde und ohne dass es auf dem Bildschirm zu sehen war. Bei einer Dokumentations-App
 * ist genau das der teuerste denkbare stille Fehler.
 */
const draftSaveError = ref(false)

/** Entwurf schreiben und einen Fehlschlag SICHTBAR machen statt ihn zu schlucken. */
function saveDraftGuarded(): void {
  void caseDraft
    // Nur was der Anwender selbst erfasst hat: von einer Abhaengigkeit geschaltete Zustaende ergeben sich
    // beim Fortsetzen neu aus der Vorlage und gehoeren nicht in den Entwurf.
    .save(einsatzActiveId.value, manualValues(caseValues.values.value))
    .then(() => {
      draftSaveError.value = false
    })
    .catch((err: unknown) => {
      draftSaveError.value = true
      console.error('Einsatzentwurf konnte nicht gespeichert werden:', err)
    })
}
let restoring = false // Resume (setAll) soll keinen Auto-Save ausloesen (TTL nicht verlaengern)
function showDraftNotice(text: string): void {
  draftNotice.value = text
  window.setTimeout(() => {
    if (draftNotice.value === text) draftNotice.value = null
  }, 6000)
}
// Auto-Save-Timing (600 ms Debounce + ~2 s-Deckel) liegt in caseDraft.ts (nextDraftDebounceWait). Der
// Deckel sorgt dafuer, dass bei durchgehender Eingabe spaetestens nach ~2 s einmal geschrieben wird —
// sonst bliebe waehrend eines langen Bursts nichts persistiert (der Timer startet bei jeder Aenderung
// neu). So schrumpft das Verlustfenster bei hartem Absturz vom ganzen Burst auf hoechstens ~2 s; der
// allerletzte in-flight-Stand vor sofortigem Akku-Tod ist prinzipbedingt nicht garantiert rettbar.
//
// Zentral, damit confirmReset/applySwitch den Trailing-Save VOR dem Loeschen abbrechen koennen (sonst
// schriebe er den gerade geloeschten Entwurf neu). draftPendingSince = Beginn des aktuellen Bursts (0 = nichts offen).
let draftTimer: ReturnType<typeof setTimeout> | null = null
let draftPendingSince = 0
function clearDraftTimer(): void {
  if (draftTimer) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  draftPendingSince = 0
}
function commitDraftNow(): void {
  draftTimer = null
  draftPendingSince = 0
  saveDraftGuarded()
}
function scheduleDraftSave(): void {
  const now = Date.now()
  if (!draftPendingSince) draftPendingSince = now
  if (draftTimer) clearTimeout(draftTimer)
  draftTimer = setTimeout(commitDraftNow, nextDraftDebounceWait(draftPendingSince, now))
}
/** Ausstehenden Entwurf SOFORT wegschreiben statt auf den Debounce zu warten (App-Hintergrund/Unmount) —
 *  der einzige verlaessliche Pre-Kill-Moment auf iOS-WebKit. Nur wenn wirklich etwas offen ist. */
function flushDraft(): void {
  if (!draftTimer || restoring) return
  clearDraftTimer()
  saveDraftGuarded()
}
function onAppHidden(): void {
  if (document.visibilityState === 'hidden') flushDraft()
}
let appStateListener: PluginListenerHandle | null = null
// Vorschau = reiner Renderer ueber Definition + Einsatz-Werte (Tri-State je Feld).
// Elemente, die eine Abhaengigkeit gerade ausblendet, erscheinen nicht im Formular.
const dependencyHidden = useDependencyHidden()
const visibleChildren = computed(() => root.value.children.filter((child) => !dependencyHidden.value.has(child.id)))
const text = computed(() => render(root.value, caseValues.values.value))

// Pflichtfeld-Vollstaendigkeit: informativ, NIE blockierend (Senden bleibt immer moeglich).
// Antippen springt zum ersten noch offenen Pflichtfeld (data-required-open, per resetKey re-evaluiert).
const openRequired = computed(() => countOpenRequired(root.value, caseValues.values.value))
function scrollToFirstOpen(): void {
  const el = document.querySelector('[data-required-open]')
  if (!el) return
  // Ziel kann in zugeklappten <details>-Sektionen liegen (0 Hoehe -> scrollIntoView liefe ins Leere).
  // Alle zugeklappten Eltern-Sektionen aufklappen (das @toggle synchronisiert den open-State der Sektion),
  // dann nach dem Layout-Tick scrollen.
  let d = el.closest('details:not([open])') as HTMLDetailsElement | null
  while (d) {
    d.open = true
    d = (d.parentElement?.closest('details:not([open])') as HTMLDetailsElement | null) ?? null
  }
  void nextTick(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }))
}

// „Einsatz löschen“ = bewusstes, bestaetigtes Loeschen der erfassten Werte (DSGVO, Art.-9-Gesundheitsdaten).
// Loescht NUR die Werte (useCaseValues), nicht die Vorlage. resetKey erzwingt Re-Mount der Sektionen
// -> Falt-/Open-Zustand startet frisch (alles wieder auf Standard, eingeklappt).
const showConfirm = ref(false)
const resetKey = ref(0)
// Die Rückfrage nennt die Folge, die man sonst nicht erwartet: Danach ist wieder die Standard-Vorlage gewählt.
const resetsToDefault = computed(() => {
  const id = storage.settings.defaultProtocolId
  return !!id && id !== einsatzActiveId.value && protocols.value.some((p) => p.id === id)
})
function confirmReset(): void {
  clearDraftTimer() // laufenden Trailing-Save abbrechen (sonst schriebe er den geloeschten Entwurf neu)
  caseValues.reset()
  void caseDraft.remove() // Abschluss = bewusstes Loeschen, auch des temporaeren Entwurfs
  // Abschluss startet den naechsten Einsatz -> zurueck auf die Standard-Vorlage (persoenlicher Standard,
  // sonst aktuelle Vorlage behalten). selectEinsatz direkt (kein applySwitch) -> lastSelectedProtocolId
  // bleibt unberuehrt und es wird kein Aufloese-Guard neu bewaffnet. „Ein Protokoll pro Einsatz" bleibt.
  const id = resolveInitialProtocolId(
    protocols.value.map((p) => p.id),
    storage.settings.defaultProtocolId,
    einsatzActiveId.value,
  )
  if (id && id !== einsatzActiveId.value) selectEinsatz(id)
  collapsed.value = true // Vorlagen-Auswahl wieder einklappen (wie beim manuellen Wechsel)
  resetKey.value += 1
  showConfirm.value = false
  // Der neue Einsatz beginnt oben, egal ob oben oder unten gelöscht wurde (UX-Review 2026-11-18: sonst blieb die
  // Ansicht nach dem Löschen unten stehen). Ohne Gleiten: der Inhalt darüber ist gerade neu aufgebaut.
  scrollTabToTop('einsatz', false)
}

// „Einsatz löschen“ steht zusätzlich oben in der klebenden Leiste (Maintainer 2026-12-11, Variante B). Sobald der
// untere Knopf ganz im Bild ist, tritt der obere zurück: unsichtbar, aber mit seinem Platz (invisible =
// visibility: hidden, nicht antippbar, nicht fokussierbar, für Screenreader weg), damit der Umschalter nicht
// springt. Gemessen im Scrollbereich des Tabs (Tab-Leiste und Tastatur liegen außerhalb; die App verkleinert das
// Layout mit der Tastatur), abzüglich der klebenden Leiste oben, die den unteren Knopf sonst verdecken könnte.
const topBar = ref<HTMLElement | null>(null)
const bottomDelete = ref<HTMLElement | null>(null)
const bottomDeleteInView = ref(false)
let bottomDeleteObserver: IntersectionObserver | null = null
function stopBottomDeleteObserver(): void {
  bottomDeleteObserver?.disconnect()
  bottomDeleteObserver = null
}
// Neu angelegt, wenn der untere Knopf erscheint oder der Tab wieder sichtbar wird: Startet die App in einem anderen
// Tab, ist die Leiste noch ausgeblendet (Höhe 0) und der Abzug für sie stimmte sonst nicht.
watch(
  [bottomDelete, activeTab],
  ([el, tab]) => {
    stopBottomDeleteObserver()
    bottomDeleteInView.value = false
    if (!el || tab !== 'einsatz' || typeof IntersectionObserver === 'undefined') return
    const barHeight = Math.ceil(topBar.value?.getBoundingClientRect().height ?? 0)
    bottomDeleteObserver = new IntersectionObserver(
      (entries) => {
        const e = entries[entries.length - 1]
        bottomDeleteInView.value = !!e && e.isIntersecting && e.intersectionRatio >= 0.9
      },
      { root: tabScrollerOf(el), rootMargin: `-${barHeight}px 0px 0px 0px`, threshold: [0, 0.9] },
    )
    bottomDeleteObserver.observe(el)
  },
  { flush: 'post' },
)
onBeforeUnmount(stopBottomDeleteObserver)

// An Gerät senden (Uebertragung) - Ziel-OS aus den Einstellungen (defaultOs), Bridge via usePicoApi.
// GETRENNT vom Abschluss: bei Fehler erneut triggerbar, loescht NICHTS.
const storage = useStorage()
const pico = usePicoApi()
// Was am Zielgerät anstelle eines nicht tippbaren Zeichens steht (Hinweis unter dem Senden-Knopf).
const marker = computed(() => typingMarker(storage.settings.defaultOs))
// Zielgerät „Dieses Gerät“: dokumentiert wird auf dem Gerät mit der App. Dann gibt es unten statt Bridge-Verbinden
// und Senden NUR „Protokolltext kopieren“ (der Text wechselt nur zwischen zwei Apps). Bei jedem anderen Zielgerät
// bleibt es bei der Bridge, Kopieren als Hauptaktion gibt es dort nicht (Datensparsamkeit, pico/targetDevice.ts).
const thisDevice = computed(() => isThisDevice(storage.settings.defaultOs))
// Im Einsatz nehmen die Textfelder keine Emojis an (die Bridge kann sie nicht tippen). EIN Filter am Dokument
// statt Code in jedem Feld: Er erreicht so auch die Fenster, die außerhalb dieses Tabs im Dokument hängen
// (großes Textfenster, Lückentext, Eingabehilfen der Funktionen). Außerhalb des Einsatzes gilt er nur für
// Felder, die sich mit data-emoji-free dazu bekennen (Text für den Knopf an der Bridge).
let stopEmojiFilter: (() => void) | null = null
// Geteilter Bridge-Status (Singleton, derselbe wie im Header). Senden nur bei reachable === true.
const { reachable: linkReachable, presence, check, markReachable, prepareSend } = useBridgeConnection()
const isBle = computed(() => storage.settings.bridgeTransport === 'ble')
// Bluetooth (Maintainer 2026-12-08, pico/ble/bleReachability.ts): Hier heißt „erreichbar“, ob Senden ohne das
// Verbinden-Fenster geht: bei verbunden und „Bridge bereit“ (Senden verbindet kurz). „Bridge nicht gefunden“ und
// ohne bekannte Bridge zeigt der Einsatz wie im WLAN „Mit ResQDocs-Bridge verbinden“ und dasselbe Fenster, das dort
// sofort sucht (Maintainer 2026-12-08: „Mit ResQDocs-Bridge verbinden soll grundsätzlich gleich sein“).
// Über WLAN wie bisher.
const bleNotFound = computed(() => isBle.value && presence.value === 'notFound')
const bleReady = computed(() => isBle.value && presence.value === 'ready')
const reachable = computed<boolean | null>(() => {
  if (!isBle.value) return linkReachable.value
  if (presence.value === 'unknown') return null
  return presenceSendable(presence.value)
})
// Sichtbare Stufe beim Senden: erst „Verbinde mit Bridge …“ (nur über Bluetooth ohne stehende Leitung), dann „Sende …“.
const sendStage = ref<'connecting' | 'sending'>('sending')
onMounted(() => {
  stopEmojiFilter = installEmojiFreeInput(document, (el) => activeTab.value === 'einsatz' || !!el.closest?.('[data-emoji-free]'))
  if (!thisDevice.value) void check()
  // Der Ablauf wird von AUSSEN ausgeloest (App.vue prueft laufend), der sichtbare Zustand liegt aber
  // hier. Ohne diesen Handler bliebe der Tab nach dem Ablauf vollstaendig ausgefuellt (er wird nur
  // ausgeblendet, nie abgeraeumt) und der naechste Tastendruck schriebe den Entwurf mit frischer Frist
  // zurueck. clearDraftTimer ZUERST — sonst uebermalt ein Trailing-Save das gerade Geloeschte.
  caseDraft.setClearHandler(() => {
    clearDraftTimer()
    caseValues.reset()
    resetKey.value += 1 // Falt-/Open-Zustand frisch (wie beim Abschluss)
    showDraftNotice(CASE_DRAFT_DELETED_NOTICE)
  })
  // Temporaeren Einsatzentwurf laden (Repository prueft TTL -> abgelaufen wird sofort geloescht).
  caseDraft
    .load()
    .then((res) => {
      draftResult.value = res
      if (res.expired) showDraftNotice(CASE_DRAFT_DELETED_NOTICE)
    })
    .catch(() => {
      draftResult.value = { draft: null, expired: false }
    })

  // Pre-Kill-Flush: einen faelligen Entwurf beim App-Hintergrund SOFORT wegschreiben, statt auf den
  // Debounce zu warten (den WKWebView im Hintergrund evtl. gar nicht mehr feuert). appStateChange ist
  // der verlaessliche Native-Trigger (iOS), visibilitychange/pagehide die Web-/Android-Absicherung.
  // Kostet im Normalbetrieb NICHTS — feuert nur beim Wechsel in den Hintergrund.
  document.addEventListener('visibilitychange', onAppHidden)
  window.addEventListener('pagehide', flushDraft)
  void App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) flushDraft()
  }).then((h) => {
    appStateListener = h
  })
})
const sending = ref(false)
// kind 'info': Hinweis, kein Fehler (z. B. „Die Bridge tippt noch.“), im Stil der Zustandszeile darunter („Bridge bereit.“).
const sendMsg = ref<{ kind: 'ok' | 'info' | 'err'; text: string; bleAbsent?: boolean } | null>(null)
// „Bridge nicht gefunden“ aus dem Senden gilt nur, bis die Bridge wieder gesehen wird (eingesteckt): dann nicht mehr
// stehen lassen, sonst widerspräche sie „Bridge bereit“.
watch(presence, (p) => {
  if (sendMsg.value?.bleAbsent && presenceSendable(p)) sendMsg.value = null
})
// Kopplung mit „Meine Bridge“ läuft bald ab (30 Tage vorher): kurzer Hinweis unter dem Senden, blockiert nichts.
const bridgePairing = useBridgePairing()
void bridgePairing.refresh()
const pairingSoon = computed(() => {
  const h = bridgePairing.adminHealth.value
  return h?.state === 'soon' ? BRIDGE_PAIRING_TEXT.expiresSoon(h.daysLeft) : null
})
// Fortschritt des Tippens (Balken ueber der Tab-Leiste). Solange die Bridge nachweislich noch tippt
// oder angehalten ist, bleibt Senden gesperrt - ein zweiter Auftrag wuerde hinten angehaengt.
const typing = useTypingProgress()
async function senden(): Promise<void> {
  if (sending.value) return // Doppeltipp (hier oder im Verbinden-Fenster): nie zweimal senden
  sending.value = true
  sendMsg.value = null
  sendStage.value = 'sending'
  try {
    const sent = text.value
    // Bluetooth: erst sehen, ob die Bridge da ist (bis zu 2 s lauschen, verbinden, kurz prüfen; pico/ble/bleSend.ts).
    // Nicht gefunden (z. B. „bereit“, inzwischen abgezogen; Maintainer 2026-12-08): gleich das Verbinden-Fenster, das
    // sofort weitersucht und nach dem Fund dort senden lässt; der Protokolltext bleibt. Die Suche hier ist vorbei,
    // bevor das Fenster sucht (scanGate, nie zwei zugleich). Ohne bekannte Bridge ebenso das Fenster.
    const ready = await prepareSend(() => { sendStage.value = 'connecting' })
    if (!ready.ok) {
      if (ready.reason === 'noBridge' || ready.reason === 'notFound') {
        openBridgeConnect(senden)
        return
      }
      sendMsg.value = {
        kind: 'err',
        text: ready.reason === 'off' ? BRIDGE_PAIRING_TEXT.bleSearchOff : BRIDGE_PAIRING_TEXT.bleSearchPermission,
        bleAbsent: true,
      }
      return
    }
    // Voriger Auftrag nicht fertig gemeldet (z. B. Verbindung beim Tippen verloren) und die Bridge tippt ihn noch:
    // nicht hinten anhängen (Text doppelt), sondern den Fortschritt wieder zeigen. Gilt auch für „An Zielgerät
    // senden“ im Verbinden-Fenster (ruft dieses senden).
    if (await typing.resumeIfStillTyping()) {
      sendMsg.value = { kind: 'info', text: BRIDGE_SEND_TEXT.stillTyping }
      return
    }
    sendStage.value = 'sending'
    await pico.typeText(sent, bridgeOs(storage.settings.defaultOs), storage.settings.typingDelayMs)
    markReachable(true) // erfolgreicher Kontakt -> Status frisch halten
    typing.start({ total: countChars(sent), delayMs: storage.settings.typingDelayMs })
    // Wiederholbar: KEIN „fertig"-Zustand. Erfolg verschwindet nach kurzer Zeit von selbst,
    // damit erneut-senden als normaler Weg sichtbar bleibt (nicht als abgeschlossen).
    sendMsg.value = { kind: 'ok', text: 'An Gerät übertragen — bei Bedarf erneut senden.' }
    window.setTimeout(() => {
      if (sendMsg.value?.kind === 'ok') sendMsg.value = null
    }, 5000)
  } catch (e) {
    void check(true) // Bridge-Status auffrischen (ggf. weg -> Button sperrt)
    // Technischer Fehler bleibt sichtbar/persistent (nicht auto-ausblenden). Fehlt die Kopplung oder ist sie
    // abgelaufen, sagt die Meldung, wie es weitergeht; der Protokolltext bleibt, Senden geht nach dem Koppeln.
    // Bluetooth: alles geschrieben, aber keine Antwort, auch nicht auf Nachfrage (BleUncertainError): Vielleicht hat
    // die Bridge schon getippt. Dann nicht „erneut versuchen“ sagen, sondern erst am Zielgerät nachsehen lassen.
    const uncertain = (e as { uncertain?: boolean } | null)?.uncertain === true
    // Die Bridge kennt dieses Handy nicht (oder der Gast-Schlüssel ist abgelaufen): gleich „Für diese Schicht
    // koppeln“ im Verbinden-Fenster, das danach selbst sendet (Maintainer 2026-12-08). Direkt nach einer Kopplung
    // dort nicht noch einmal (dann steht die Meldung hier).
    if (e instanceof BridgePairingError && Date.now() - bridgeGuestPaired.at > 15_000) {
      openBridgeConnect(senden, { pairing: e.kind })
      return
    }
    sendMsg.value = {
      kind: 'err',
      text: e instanceof BridgePairingError ? e.rich : uncertain ? (e as Error).message : 'Senden fehlgeschlagen — bitte erneut versuchen.',
    }
    if (e instanceof BridgePairingError) void bridgePairing.refresh()
  } finally {
    sending.value = false
  }
}

// Nur bei Zielgerät „Dieses Gerät“: Protokolltext in die Zwischenablage. „Kopiert“ verschwindet nach kurzer Zeit
// von selbst (wiederholbar wie Senden), ein Fehler bleibt stehen.
const copied = ref(false)
const copyFailed = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
async function kopieren(): Promise<void> {
  copyFailed.value = false
  if (!(await copyToClipboard(text.value))) {
    copied.value = false
    copyFailed.value = true
    return
  }
  haptic('copyOk')
  copied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 2000)
}

// --- Slice 4: Vorlagen-Auswahl im Einsatz (ein Protokoll pro Einsatz) ---
const collapsed = ref(true) // eingeklappt-Default: aktive Protokollvorlage immer sichtbar
const titleOf = (p?: { title?: string; id: string }): string => (p ? templateLabel(p) : '')
const activeTitle = computed(() => titleOf(protocols.value.find((p) => p.id === einsatzActiveId.value)))

// Default-Vorauswahl: persoenlicher Standard -> zuletzt benutzt -> erste. Greift, sobald Settings UND
// Bibliothek geladen sind - und NUR bis der Nutzer bewusst wechselt (sonst wuerde es seine Wahl ueberschreiben).
let userSwitched = false
// Einmalige Aufloesung, sobald Settings + Bibliothek + Draft-Ladung bereit sind: ein gueltiger
// Entwurf wird FORTGESETZT (gewinnt vor der Default-Vorauswahl), sonst Default Standard->zuletzt->erste.
function maybeResolveOnReady(): void {
  // NICHT gegen den Seed aufloesen: erst wenn die persistierte Bibliothek geladen ist (libraryLoaded),
  // sonst trifft resolveInitialProtocolId die persoenliche Standard-Vorlage nicht und verriegelt userSwitched.
  if (userSwitched || !storage.settingsLoaded.value || !libraryLoaded.value || draftResult.value === null) return

  // DATENVERLUST-SPERRE (siehe caseDraftGuard.ts): bei gestoerter Bibliothek weder fortsetzen noch
  // verwerfen. userSwitched bleibt dann offen, damit ein spaeterer gesunder Start den Entwurf
  // regulaer fortsetzt.
  const d = draftResult.value.draft
  const entscheidung = entscheideUeberEntwurf({
    libraryError: libraryError.value,
    vorhandeneProtokollIds: protocols.value.map((p) => p.id),
    entwurfProtokollId: d?.protocolId,
  })
  if (entscheidung === 'unangetastet-lassen') return

  userSwitched = true
  if (d?.protocolId && entscheidung === 'fortsetzen') {
    restoring = true // Resume loest keinen Auto-Save aus; nextTick gibt genau den Restore-Flush frei
    selectEinsatz(d.protocolId)
    caseValues.setAll(d.values)
    void nextTick(() => {
      restoring = false
    })
    resetKey.value += 1
    showDraftNotice('Einsatz fortgesetzt — Entwurf wiederhergestellt.')
    return
  }
  // Entwurf fuer eine geloeschte/unbekannte Vorlage -> verwaiste Patientendaten loeschen (DSGVO).
  // Erreichbar nur im GESUNDEN Zustand: 'verwerfen' liefert entscheideUeberEntwurf nie, solange
  // libraryError gesetzt ist.
  if (d) void caseDraft.remove()
  const id = resolveInitialProtocolId(
    protocols.value.map((p) => p.id),
    storage.settings.defaultProtocolId,
    storage.settings.lastSelectedProtocolId,
  )
  if (id && id !== einsatzActiveId.value) selectEinsatz(id)
}
watch([() => storage.settingsLoaded.value, () => libraryLoaded.value, protocols, draftResult], maybeResolveOnReady, { immediate: true })

// Wechsel mit Verwerfen-Confirm (nur wenn schon Eingaben da). pendingId = transienter Dialog-Zustand.
// Konservativ: JEDE Interaktion (auch ein blosses ✓-Bestaetigen materialisiert einen Key) zaehlt als
// Eingabe -> beim Wechsel wird gefragt, damit die Review-/Bestaetigungs-Arbeit nicht ungewarnt verloren geht.
// Von einer Abhaengigkeit geschaltete Zustaende sind keine Eingabe.
const hasInput = computed(() => hasManualInput(caseValues.values.value))
const pendingId = ref<string | null>(null)
const pendingTitle = computed(() => titleOf(protocols.value.find((p) => p.id === pendingId.value)))
function applySwitch(id: string): void {
  userSwitched = true
  clearDraftTimer() // Trailing-Save des alten Stands abbrechen
  caseValues.reset() // fluechtige Werte loeschen (DSGVO, ein Protokoll pro Einsatz)
  void caseDraft.remove() // alten Entwurf sofort loeschen (ein neuer entsteht beim Ausfuellen)
  selectEinsatz(id)
  resetKey.value += 1 // Re-Mount: Sektionen frisch
  collapsed.value = true
  void storage.saveSettings({ lastSelectedProtocolId: id }) // zuletzt benutzt merken
}
function choose(id: string): void {
  if (id === einsatzActiveId.value) {
    collapsed.value = true
    return
  }
  if (!hasInput.value) applySwitch(id)
  else pendingId.value = id // Dialog auf (Eingaben vorhanden)
}
function confirmSwitch(): void {
  if (pendingId.value) applySwitch(pendingId.value)
  pendingId.value = null
}
function cancelSwitch(): void {
  pendingId.value = null // Auswahl bleibt auf der aktiven Protokollvorlage (Markierung folgt einsatzActiveId)
}
/** Stern einer Vorlage: diese als Standard-Vorlage festlegen; ein Tipp auf den Stern der Standard-Vorlage hebt es auf. */
function setDefault(id: string): void {
  void storage.saveSettings({ defaultProtocolId: storage.settings.defaultProtocolId === id ? null : id })
}

// Auto-Save des temporaeren Entwurfs (debounced). Resume (setAll) loest KEIN Save aus; leerer Stand
// (Abschluss/Wechsel) loescht den Entwurf (in caseDraft.save).
// Schaltet nur eine Abhaengigkeit etwas um, ohne dass der Anwender je etwas erfasst hat, gibt es nichts zu
// sichern. Wichtig beim Start: der Abgleich laeuft sofort, der gespeicherte Entwurf wird aber erst danach
// geladen - ein Speichern des leeren Stands wuerde ihn loeschen.
let hadManualInput = false
watch(
  caseValues.values,
  (now) => {
    const manual = hasManualInput(now)
    const nothingToSave = !manual && !hadManualInput
    hadManualInput = manual
    if (nothingToSave) return
    if (restoring) return // Resume-Save ueberspringen (TTL nicht verlaengern)
    scheduleDraftSave()
  },
  { deep: true },
)
onUnmounted(() => {
  flushDraft() // ausstehenden Save NICHT verwerfen (frueher: clearDraftTimer) — sonst geht die letzte Aenderung verloren
  stopEmojiFilter?.()
  document.removeEventListener('visibilitychange', onAppHidden)
  window.removeEventListener('pagehide', flushDraft)
  void appStateListener?.remove()
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Speicher-Warnung. Bewusst GANZ OBEN, nicht wegklickbar und nicht in den Einstellungen
         versteckt: wer hier dokumentiert, muss sofort sehen, dass nichts gesichert wird. Der Text
         zu libraryError ist in protocolPersistence bereits ausformuliert - er wurde bisher nirgends
         in der App ausgegeben. -->
    <div
      v-if="libraryError || draftSaveError"
      class="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-sm text-error"
      role="alert"
      aria-live="assertive"
    >
      <p class="font-semibold">Achtung: Dieser Einsatz wird gerade NICHT gespeichert.</p>
      <p class="mt-1 text-xs">
        {{ libraryError ?? 'Der Einsatzentwurf ließ sich nicht auf dem Gerät sichern.' }}
      </p>
      <p class="mt-1 text-xs">
        Bitte den Einsatz jetzt sichern: den Protokolltext senden, kopieren oder abschreiben.
        Nicht zurücksetzen und nicht deinstallieren.
      </p>
    </div>

    <p v-if="draftNotice" class="rounded-lg bg-info/10 px-3 py-2 text-center text-xs text-info" role="status" aria-live="polite">{{ draftNotice }}</p>

    <!-- Umschalter: sticky am oberen Rand des Tab-Bereichs (die Kopfzeile liegt außerhalb), damit man jederzeit
         in die Vorschau springen kann. Rechts daneben „Einsatz löschen“ (gleiche Rückfrage wie unten). Der Umschalter
         steht IMMER links, auch ohne den Knopf: so springt er nie zwischen Mitte und Rand. Der Knopf tritt zurück,
         sobald der untere ganz im Bild ist (invisible, Platz bleibt). Ab lg gibt es keinen Umschalter (beide
         Spalten); dann bleibt die Zeile nur für den Knopf, ohne zu kleben (die Vorschau-Spalte klebt selbst). -->
    <div class="sticky top-0 z-[5] flex items-center justify-between gap-2 bg-base-200/95 py-2 backdrop-blur-sm lg:static lg:justify-end" :class="{ 'lg:hidden': !root.children.length }" ref="topBar">
      <div class="join shrink-0 lg:hidden">
        <button class="btn btn-sm join-item px-2! text-[13px]!" :class="view === 'ausfuellen' ? 'btn-primary' : ''" @click="view = 'ausfuellen'">Ausfüllen</button>
        <button class="btn btn-sm join-item px-2! text-[13px]!" :class="view === 'vorschau' ? 'btn-primary' : ''" @click="view = 'vorschau'">Vorschau</button>
      </div>
      <button
        v-if="root.children.length"
        type="button"
        class="btn btn-ghost btn-sm shrink-0 px-2! text-error"
        :class="{ invisible: bottomDeleteInView }"
        data-einsatz-loeschen-oben
        @click="showConfirm = true"
      >Einsatz löschen</button>
    </div>

    <!-- Wide-Screens: asymmetrischer Split — Ausfuell-Formular bleibt lesbar (~34rem), die Vorschau
         fuellt die restliche Breite (nutzt grosse Schirme, ohne das Formular unlesbar breit zu machen). -->
    <div class="lg:grid lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <!-- Ausfüllen: Struktur -->
      <div class="lg:block" :class="{ hidden: view !== 'ausfuellen' }">
        <div class="flex flex-col gap-5">
          <!-- Slice 4: Vorlagen-Auswahl (nur ab >1 Vorlage). Eingeklappt = aktive Vorlage; aufgeklappt = Liste. -->
          <div v-if="protocols.length > 1" class="rounded-lg border border-base-300 bg-base-100 p-2">
            <button type="button" class="flex min-h-11 w-full items-center gap-2 px-1 text-left text-sm" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
              <span aria-hidden="true">{{ collapsed ? '▸' : '▾' }}</span>
              <span class="text-base-content/75">Protokollvorlage:</span>
              <span class="truncate font-semibold">{{ activeTitle }}</span>
            </button>
            <template v-if="!collapsed">
              <!-- Zurueckhaltend gestaltet: Sterne ohne Hintergrund, leer und blass, nur der gesetzte ist gefuellt und
                   farbig. Kein zusaetzliches Schild - der gefuellte Stern samt Erklaerzeile genuegt.
                   Je Zeile: links die Protokollvorlage waehlen, rechts der Stern fuer die Standard-Protokollvorlage. Der Stern steht
                   an JEDER Protokollvorlage und schaltet genau diese um - frueher gab es darunter einen einzelnen
                   Textknopf, bei dem nicht zu sehen war, auf welche Protokollvorlage er wirkt. -->
              <ul class="mt-1 flex flex-col gap-1" aria-label="Protokollvorlage wählen">
                <li v-for="p in protocols" :key="p.id" class="flex items-center gap-1">
                  <button type="button" :aria-current="p.id === einsatzActiveId ? 'true' : undefined" class="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-left text-sm" :class="p.id === einsatzActiveId ? 'bg-primary/10 font-semibold text-primary' : 'hover:bg-base-200'" @click="choose(p.id)">
                    <span v-if="p.id === einsatzActiveId" class="shrink-0" aria-hidden="true">✓</span>
                    <span class="min-w-0 flex-1 truncate">{{ titleOf(p) }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost h-12 min-h-12 w-12 shrink-0 rounded-lg px-0"
                    :class="p.id === storage.settings.defaultProtocolId ? 'text-primary' : 'text-base-content/75'"
                    :aria-pressed="p.id === storage.settings.defaultProtocolId"
                    :aria-label="p.id === storage.settings.defaultProtocolId ? `${titleOf(p)} ist die Standard-Protokollvorlage. Antippen hebt das auf.` : `${titleOf(p)} als Standard-Protokollvorlage festlegen`"
                    :title="p.id === storage.settings.defaultProtocolId ? 'Standard-Protokollvorlage (antippen hebt auf)' : 'Als Standard-Protokollvorlage festlegen'"
                    @click="setDefault(p.id)"
                  >
                    <svg class="size-6" viewBox="0 0 24 24" :fill="p.id === storage.settings.defaultProtocolId ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
                    </svg>
                  </button>
                </li>
              </ul>
              <p class="mt-2 flex items-start gap-1.5 px-1 text-xs text-base-content/75">
                <svg class="mt-px size-3.5 shrink-0 text-primary" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" /></svg>
                <span>Standard-Protokollvorlage: Mit ihr startet jeder neue Einsatz.</span>
              </p>
            </template>
          </div>

          <div>
            <!-- Erklärung der Zeichen auf Abruf (ⓘ) statt als Dauerabsatz: mehr Platz für die Felder. -->
            <h2 class="flex items-center gap-1 text-base font-semibold"><span class="min-w-0 truncate">{{ templateLabel(root) }}</span><InfoTip :info="INFO.fillStates" /></h2>
          </div>

          <!-- Pflichtfeld-Vollstaendigkeit: dezent, nicht blockierend. Antippen springt zum ersten offenen
               Pflichtfeld. Bei 0 offen ausgeblendet (keine „alles gut"-Bestaetigung noetig). -->
          <button
            v-if="openRequired > 0"
            type="button"
            class="flex items-center gap-2 self-start rounded-lg border border-warning/40 bg-warning/10 px-3 py-1.5 text-left text-sm text-warning"
            @click="scrollToFirstOpen"
          >
            <span class="badge badge-warning badge-sm shrink-0">{{ openRequired }}</span>
            <span>{{ openRequired === 1 ? 'Pflichtfeld' : 'Pflichtfelder' }} noch offen — zum ersten springen</span>
          </button>
          <div v-if="root.children.length" class="flex flex-col gap-6">
            <template v-for="child in visibleChildren" :key="resetKey + '-' + child.id">
              <EinsatzSection v-if="child.type === 'container'" :node="child" :depth="0" :inside-collapse="false" />
              <MedplanFunction v-else-if="child.type === 'function' && child.functionKind === 'medikamentenplan'" :node="child" />
              <AerzteFunction v-else-if="child.type === 'function' && child.functionKind === 'aerzte'" :node="child" />
              <ScoreFunction v-else-if="child.type === 'function'" :node="child" />
              <EinsatzField v-else-if="child.type === 'field'" :node="child" />
            </template>
          </div>
          <p v-else class="rounded-lg border border-dashed border-base-300 px-4 py-10 text-center text-sm text-base-content/75">
            Noch keine Abschnitte. Lege in <TabRef tab="vorlagen" /> welche an — sie erscheinen hier sofort.
          </p>
        </div>
      </div>

      <!-- Vorschau: Protokolltext (gleicher reiner Renderer wie die finale Ausgabe) -->
      <div class="lg:block" :class="{ hidden: view !== 'vorschau' }">
        <div class="card bg-base-100 shadow lg:sticky lg:top-4">
          <div class="card-body gap-2 p-4">
            <OutputText :text="text" label="Protokolltext" />
          </div>
        </div>
      </div>
    </div>

    <!-- Untere Aktionen: in BEIDEN Ansichten (Ausfuellen + Vorschau) verfuegbar, daher UNTER dem
         Grid (auf lg unter beiden Spalten). Gestapelt, zentriert, breitenbegrenzt. Senden =
         wiederholbar (kein „fertig"-Zustand); „Einsatz löschen“ destruktiv + getrennt + dezent. -->
    <div v-if="root.children.length" class="border-t border-base-200 pt-4">
      <div class="mx-auto flex w-full max-w-sm flex-col items-center gap-3">
        <!-- Zielgerät „Dieses Gerät“ (Einstellungen): keine Bridge, der Text wechselt nur zwischen zwei Apps auf
             demselben Gerät. NUR hier gibt es Kopieren als Hauptaktion; sonst verlässt der Text die App über die Bridge. -->
        <template v-if="thisDevice">
          <button type="button" class="btn btn-primary w-full" data-einsatz-kopieren :disabled="!text.trim()" @click="kopieren">
            {{ copied ? 'Kopiert' : 'Protokolltext kopieren' }}
          </button>
          <p v-if="copyFailed" class="text-center text-xs text-error" role="status" aria-live="polite">Kopieren hat nicht geklappt, bitte erneut versuchen.</p>
        </template>
        <template v-else>
          <!-- Ohne verbundene Bridge kein gesperrter Hauptknopf, sondern der Weg dorthin: kurze Anleitung zum Verbinden.
               Solange noch nicht geprüft wurde (null), bleibt Senden gesperrt stehen, damit nichts springt. -->
          <button
            v-if="reachable === false && !sending && !typing.busy.value"
            type="button"
            class="btn btn-primary w-full"
            data-connect-bridge
            @click="openBridgeConnect(senden)"
          >
            Mit ResQDocs-Bridge verbinden
          </button>
          <button v-else type="button" class="btn btn-primary w-full" :disabled="sending || reachable !== true || typing.busy.value" @click="senden">
            <span v-if="sending" class="loading loading-spinner loading-sm"></span>
            {{ sending ? (sendStage === 'connecting' ? BRIDGE_SEND_TEXT.connecting : 'Sende …') : typing.busy.value ? 'Bridge tippt noch …' : 'An Zielgerät senden' }}
          </button>
          <!-- Zeichen, die die Bridge nicht tippen kann: nur ein Hinweis, Senden bleibt möglich. -->
          <UntypeableHint :text="text" :marker="marker" class="w-full" />
          <p v-if="sendMsg" class="text-center text-xs" :class="sendMsg.kind === 'ok' ? 'text-success' : sendMsg.kind === 'info' ? 'text-base-content/75' : 'text-error'" role="status" aria-live="polite"><TermText :text="sendMsg.text" /></p>
          <!-- Bluetooth: Stand aus dem Lauschen (ohne Verbindung), nicht während des Sendens oder Tippens. -->
          <p v-else-if="bleNotFound && !sending && !typing.busy.value" class="text-center text-xs text-base-content/75" role="status" aria-live="polite" data-ble-state="notFound">{{ BRIDGE_SEND_TEXT.notFoundAsk }}</p>
          <p v-else-if="reachable === false" class="text-center text-xs text-base-content/75">Bridge nicht verbunden.</p>
          <p v-else-if="bleReady && !sending && !typing.busy.value" class="text-center text-xs text-base-content/75" role="status" aria-live="polite" data-ble-state="ready">{{ BRIDGE_SEND_TEXT.ready }}.</p>
          <p v-if="pairingSoon && !thisDevice" class="text-center text-xs text-base-content/75" data-bridge-pair-soon><TermText :text="pairingSoon" /></p>
          <!-- Den Protokolltext als festen Text fuer den Knopf an der Bridge ablegen (Geruest mit den Werten,
               die immer gleich sind). Oeffnet das Textfeld; gespeichert wird erst dort, mit gedruecktem Knopf. -->
          <!-- Gleiches Stick-Icon wie in der Kopfleiste: so erklaert sich die kurze Beschriftung. -->
          <button
            type="button"
            class="btn btn-outline min-h-11 w-full gap-2"
            aria-label="Als Text für den Knopf an der Bridge speichern"
            :disabled="!text.trim()"
            @click="requestButtonText({ prefill: text })"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" class="size-5" aria-hidden="true">
              <path d="M8.75 16.75h6.5v5.5h-6.5z" />
              <path d="M10.6 18.7h1.1V20h-1.1zM12.3 18.7h1.1V20h-1.1z" fill="currentColor" stroke="none" />
              <rect x="6.25" y="1.75" width="11.5" height="15" rx="3" />
              <circle cx="12" cy="8.5" r="2.6" fill="currentColor" stroke="none" />
            </svg>
            Auf Knopf speichern
          </button>
        </template>

        <div class="divider my-1 w-full"></div>

        <button ref="bottomDelete" type="button" class="btn btn-ghost btn-sm text-error" data-einsatz-loeschen @click="showConfirm = true">Einsatz löschen</button>
        <p class="text-center text-xs text-base-content/75">Löscht alle Eingaben dieses Einsatzes. Deine Vorlagen bleiben.</p>
      </div>
    </div>

    <!-- Loesch-Bestaetigung (DSGVO): bewusster, expliziter Schritt -->
    <div class="modal" :class="{ 'modal-open': showConfirm }" role="dialog" aria-modal="true">
      <div class="modal-box">
        <h3 class="text-base font-semibold">Einsatz löschen?</h3>
        <p class="py-3 text-sm">
          Alle Eingaben dieses Einsatzes werden <strong>endgültig gelöscht</strong>. Deine Vorlagen bleiben.<template v-if="resetsToDefault">
          Danach ist wieder die Standard-Protokollvorlage gewählt.</template> Das lässt sich nicht rückgängig machen.
        </p>
        <div class="modal-action grid grid-cols-1 gap-2 min-[400px]:flex">
          <button type="button" class="btn btn-ghost min-h-11" @click="showConfirm = false">Abbrechen</button>
          <button type="button" class="btn btn-error min-h-11" @click="confirmReset">Endgültig löschen</button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Abbrechen" @click="showConfirm = false"></button>
    </div>

    <!-- Slice 4: Wechsel-Confirm (nur wenn bereits Eingaben erfasst sind) -->
    <div class="modal" :class="{ 'modal-open': pendingId !== null }" role="dialog" aria-modal="true">
      <div class="modal-box">
        <h3 class="text-base font-semibold">Protokollvorlage wechseln?</h3>
        <p class="py-3 text-sm">
          Beim Wechsel zu <strong>{{ pendingTitle }}</strong> werden die bereits erfassten Eingaben dieses Einsatzes <strong>nicht gespeichert</strong> und verworfen.
        </p>
        <!-- Unter 400 px untereinander, der sichere Weg oben; Knöpfe 44 px hoch (Prüfung kleine Bildschirme, Build 53). -->
        <div class="modal-action grid grid-cols-1 gap-2 min-[400px]:flex">
          <button type="button" class="btn btn-ghost min-h-11" @click="cancelSwitch">Weiter bearbeiten</button>
          <button type="button" class="btn btn-error min-h-11" @click="confirmSwitch">Eingaben verwerfen</button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Weiter bearbeiten" @click="cancelSwitch"></button>
    </div>
  </div>
</template>
