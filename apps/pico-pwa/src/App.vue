<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch, watchEffect, provide } from 'vue'
import TabIcon from '@resqdocs/protocol-core-ui/components/TabIcon.vue'
import SettingsTab from '@/components/settings/SettingsTab.vue'
import BridgeButtonTextDialog from '@/components/BridgeButtonTextDialog.vue'
import BridgeConnectDialog from '@/components/BridgeConnectDialog.vue'
import DisclaimerGate from '@/components/DisclaimerGate.vue'
import FirmwareNoticeBanner from '@/components/FirmwareNoticeBanner.vue'
import TypingProgressBar from '@/components/TypingProgressBar.vue'
import PznNoticeBanner from '@/components/PznNoticeBanner.vue'
import AppUpdateDialog from '@/components/AppUpdateDialog.vue'
import ImportChoiceDialog from '@/components/ImportChoiceDialog.vue'
import TabGuide, { TAB_GUIDE_HINT_ID } from '@/components/TabGuide.vue'
import BridgeSetupHint from '@/components/BridgeSetupHint.vue'
import BugReportHint from '@/components/BugReportHint.vue'
import { bugHintShown } from '@/composables/bugReportHint'
import { setupHintShown, useBridgeSetup } from '@/composables/useBridgeSetup'
import { BRIDGE_SETUP_TEXT } from '@resqdocs/protocol-core-ui/terms'
import { guideRequested, testNoticeClosed } from '@/components/tabGuideHints'
import TestPhaseScreen from './components/TestPhaseScreen.vue'
import { TEST_PHASE } from './testPhase'
import EinsatzView from '@/components/rebuild/EinsatzView.vue'
import EditorView from '@/components/rebuild/EditorView.vue'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { isThisDevice } from '@/pico/targetDevice'
import { useStorage } from '@/storage/useStorage'
import { useProtocolPersistence } from '@resqdocs/protocol-core-ui/protocolPersistence'
import { configureNativeRepositories } from '@/rebuild/configureNativeRepositories'
import { useMedicationLookup } from '@/medications/useMedicationLookup'
import { usePznNotice } from '@/medications/usePznNotice'
import { PZN_DICTIONARY_ENABLED } from '@/medications/featureFlags'
import { useAppUpdateNotice } from '@/appUpdate/useAppUpdateNotice'
import { useReworkCaseDraft } from '@/rebuild/useReworkCaseDraft'
import { useDisclaimer } from '@/composables/useDisclaimer'
import { startIncomingOpen, setIncomingHold, incomingOpen } from '@/composables/useIncomingOpen'
import { keyboardLayoutKey, listCaptureKey, longTextSizeKey, snippetSourceKey } from '@resqdocs/protocol-core-ui/injection'
import { useLongTextSize } from '@/composables/useLongTextSize'
import { useBausteine } from '@/composables/useBausteine'
import { appListCapture } from '@/components/rebuild/listCapture'
import { scrollTabToTop } from '@/shell/tabScroll'
import { closeSubpages, currentPageHeader } from '@/shell/back'
import { keyboardOpen } from '@/shell/keyboard'
import { syncAppearance, syncSystemBars } from '@/shell/systemBars'
import { activeTab, type AppTab } from '@/composables/useActiveTab'
import { bridgePageRequest } from '@/composables/useBridgePage'
import { pznLibraryRequest } from '@/composables/medZusatzHint'
import MedZusatzHint from '@/components/MedZusatzHint.vue'
import BugReportSheet from '@/components/BugReportSheet.vue'
import { connectDiagSettings, diagLog, diagRecording } from '@/diagnostics/diag'
import { openBugReport } from '@/diagnostics/useBugReport'
import { useAppVersion } from '@/composables/useAppVersion'
import { Capacitor } from '@capacitor/core'
import { BUG_REPORT_TEXT } from '@resqdocs/protocol-core-ui/terms'

// Rework-Repositories auf die native Capacitor/SQLite-Schicht verdrahten (Web bleibt Memory). MUSS vor
// dem ersten Aufloesen (protocolPersistence.init / useBlockLibrary) laufen -> synchron im Setup.
configureNativeRepositories()

// App-Einstellungen laden + Storage-Backend wählen (nativ → SQLite, Web → Memory). Einmalig, idempotent.
const storage = useStorage()
// Medikationsplan/Kontakte im gemeinsamen Paket: Kamera-Scan, PZN-Vorschläge und Prüf-Sheets steckt NUR die App
// ein (listCaptureKey) - an der Wurzel, damit jede Einsatz-Stelle sie bekommt.
provide(listCaptureKey, appListCapture)
// Schriftgröße im großen Textfeld: je Gerät gemerkt, gilt für jedes Schreib-Fenster der App.
provide(longTextSizeKey, useLongTextSize())
// Bildschirmtastatur: die App verkleinert das Layout (@capacitor/keyboard). Vollbild-Fenster füllen deshalb die
// Layout-Höhe und passen sich einmal an, statt dem sichtbaren Bereich zu folgen.
provide(keyboardLayoutKey, { open: keyboardOpen })
// Textvorlagen für die gemeinsame Auswahl (Editor und Einsatz): die SQLite-Bibliothek der App.
{
  const bausteine = useBausteine()
  provide(snippetSourceKey, { snippets: bausteine.snippets, loaded: bausteine.loaded, reload: bausteine.reload })
}
const protocolPersistence = useProtocolPersistence()
const pznLookup = useMedicationLookup()
const pznNotice = usePznNotice()
const appUpdateNotice = useAppUpdateNotice()
const appVersion = useAppVersion()
onMounted(async () => {
  void storage.initLibrary()
  void protocolPersistence.init() // Rework-Bibliothek laden (nativ SQLite / Web Memory) + Auto-Save
  // Settings zuerst (await): der optionale Hintergrund-Check liest das Opt-in.
  await storage.loadSettings()
  // Fehlerprotokoll erst jetzt an die Einstellungen binden: Standard aus, vorher wird nichts gespeichert.
  connectDiagSettings(storage.settings, { version: () => appVersion.version.value, build: () => appVersion.build.value, platform: Capacitor.getPlatform() })
  // Hinweis auf eine neue App-Version (Schalter in den Einstellungen; Abruf bei jedem Oeffnen der App).
  void appUpdateNotice.maybeCheck()
  // PZN-Wörterbuch (Netz-Download) ist deaktiviert (IFA/DSGVO) → nur bei aktivem
  // Flag laden/prüfen. ensureLoaded/maybeCheck sind sonst No-ops (kein Netz).
  if (PZN_DICTIONARY_ENABLED) {
    await pznLookup.ensureLoaded()
    void pznNotice.maybeCheck()
  }
})

// Buch-Symbol im Header: blendet die Tab-Erklaerung (TabGuide) wieder ein.
function reshowGuide(): void {
  guideRequested.value = true
  // Testversion: die Kennung der Einführung nicht anfassen, sie gehört zur echten Version (siehe TabGuide.dismiss).
  if (!TEST_PHASE) {
    storage.settings.dismissedHints = storage.settings.dismissedHints.filter((h) => h !== TAB_GUIDE_HINT_ID)
    void storage.saveSettings()
  }
  scrollTabToTop(activeTab.value)
}

// Thema: Design „resqdocs“ in hell oder dunkel (Erscheinung hell|dunkel|system), beim Start UND live.
// „system“ folgt prefers-color-scheme via matchMedia (reaktiv).
const prefersDark = ref(window.matchMedia('(prefers-color-scheme: dark)').matches)
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  prefersDark.value = e.matches
})
watchEffect(() => {
  const t = storage.settings.theme
  const dark = t === 'dark' || (t === 'system' && prefersDark.value)
  document.documentElement.setAttribute('data-theme', dark ? 'resqdocs-dark' : 'resqdocs')
})
// Android: Farbe hinter den Systemleisten dem Thema nachführen (nach dem Setzen des Attributs, daher 'post').
watch([() => storage.settings.theme, prefersDark], () => syncSystemBars(), { immediate: true, flush: 'post' })
// iOS: Fenster der App auf die gewählte Erscheinung stellen (Statusleiste, Tastatur, Fläche hinter der WebView und
// prefers-color-scheme folgen ihm). Beim Start hat das der native Code schon aus den gespeicherten Einstellungen
// getan; gemeldet wird deshalb erst, wenn die Einstellungen geladen sind, und danach bei jedem Umschalten.
// Bei „System“ folgt das Fenster wieder dem iPhone, und prefersDark oben meldet dessen Wechsel live.
watch([() => storage.settingsLoaded.value, () => storage.settings.theme], ([loaded, theme]) => syncAppearance(loaded, theme), { immediate: true })

// Navigation: 3 Tabs (Maintainer 2026-12-16; der Tab Bausteine ist in Vorlagen aufgegangen). Gerät/Pico + Info/Hilfe liegen unter Einstellungen.
// Der aktive Tab ist geteilt (useActiveTab): Meldungen anderer Stellen richten sich danach.
type Tab = AppTab

// Tab-Leiste. Jeder Tab scrollt in seinem eigenen Bereich (App-Hülle, siehe Template) und behält dort seine
// Position, während er ausgeblendet ist: ein Wechsel zeigt den Tab sofort an seiner alten Stelle, ohne Sprung.
// Erneutes Tippen auf den BEREITS aktiven Tab (Maintainer 2026-12-17): Ein einzelner Tipp schiebt nur den Bereich nach
// oben und schließt nichts, denn man trifft die Tab-Leiste auch versehentlich. Erst ein bewusster Doppeltipp führt zur
// Startseite des Tabs: alle Unterseiten zu (z. B. PZN-Bibliothek, geöffnete Vorlage) und ganz nach oben. Apple führt
// schon beim einfachen Tipp zur Startseite (docs/sources.md); hier bewusst erst beim Doppeltipp.
// Titelzeile: Meldet die sichtbare Unterseite einen Titel, zeigt die Kopfzeile ‹ und den Titel statt der Marke.
const pageHeader = computed(() => currentPageHeader())
const DOUBLE_TAP_MS = 400
let lastTabTap = { tab: '' as Tab | '', at: 0 }
function selectTab(tab: Tab): void {
  const now = Date.now()
  if (activeTab.value === tab) {
    // Nur Tipps auf den schon aktiven Tab zählen: Der Tipp, der den Tab erst wechselt, ist nie der erste eines Doppeltipps.
    const double = lastTabTap.tab === tab && now - lastTabTap.at <= DOUBLE_TAP_MS
    lastTabTap = double ? { tab: '', at: 0 } : { tab, at: now }
    if (double) {
      // Nach dem Schließen stellen manche Seiten ihre alte Stelle wieder her (nextTick); danach erst nach oben.
      if (closeSubpages(tab)) void nextTick(() => requestAnimationFrame(() => scrollTabToTop(tab, false)))
    } else scrollTabToTop(tab)
    return
  }
  lastTabTap = { tab: '', at: 0 }
  activeTab.value = tab
}
// „Weitere Einstellungen“ im Fenster „Mit ResQDocs-Bridge verbinden“: in die Einstellungen (SettingsTab öffnet
// dort die Bridge-Seite und beginnt oben).
watch(bridgePageRequest, () => {
  if (activeTab.value !== 'einstellungen') selectTab('einstellungen')
})
// „Zur PZN-Bibliothek“ in der Erklärung „Blutverdünnung und Diabetes“: ebenso, SettingsTab öffnet die Seite.
watch(pznLibraryRequest, () => {
  if (activeTab.value !== 'einstellungen') selectTab('einstellungen')
})
// Erinnerung nach „Später“ beim Starthinweis „Neu in 3.0: Bridge koppeln“ (Build 43): Punkt am Tab Einstellungen.
const bridgeSetup = useBridgeSetup()

// Angetippter Transfer-Link / geteilte Vorlagen-Datei (nativ): erst anbieten, wenn die Bibliothek geladen
// und kein Start-Gate offen ist, dann auf den Vorlagen-Tab. Nachfrage und Import: LibraryBar/TemplateIO.
// Die Einfuehrung zaehlt mit: sie erscheint nach einem Update allen einmal, die Nachfrage laege sonst
// ueber ihr. Abgerufen wird vorher nichts, das Warten verbraucht also keinen Link.
const disclaimer = useDisclaimer()
startIncomingOpen(import.meta.env.VITE_TRANSFER_URL as string | undefined)
watchEffect(() => {
  setIncomingHold(
    !protocolPersistence.libraryLoaded.value ||
      !disclaimer.ready.value ||
      disclaimer.needsAck.value ||
      !storage.settingsLoaded.value ||
      // Testversion: Die Einführung erscheint dort nicht von selbst; gewartet wird auf den Testhinweis und,
      // falls über ? geöffnet, auf die Einführung. Sonst bliebe ein angetippter Link ohne Wirkung.
      (TEST_PHASE ? !testNoticeClosed.value || guideRequested.value : !storage.settings.dismissedHints.includes(TAB_GUIDE_HINT_ID)) ||
      // Starthinweis „Neu in 3.0: Bridge koppeln“ nach der Tour: die Nachfrage käme sonst über ihm.
      setupHintShown.value ||
      // Hinweis „Fehler melden“ (3.0, für alle) nach dem Bridge-Hinweis: ebenso.
      bugHintShown.value,
  )
})
watch(incomingOpen, (item) => {
  if (item && activeTab.value !== 'protokolle') selectTab('protokolle')
})

// Geteilter Verbindungszustand der Bridge (useBridgeConnection): Die Kopfzeile zeigt ihn nicht mehr, der Einsatz
// liest ihn für „Mit ResQDocs-Bridge verbinden“ und „An Zielgerät senden“. Geprüft wird beim App-Start, beim Öffnen
// des Einsatz-Tabs und beim Zurückkehren in die App.
const { check, startPolling, stopPolling } = useBridgeConnection()
// Zielgerät „Dieses Gerät“ (pico/targetDevice.ts): keine Bridge im Spiel. Dann fragt die App die Bridge nicht ab.
const thisDevice = computed(() => isThisDevice(storage.settings.defaultOs))
onMounted(() => {
  watch(thisDevice, (local) => {
    if (local) stopPolling()
    else { void check(); startPolling() }
  }, { immediate: true })
})
watch(activeTab, (t) => {
  // Beim Wechsel in den Einsatz und in die Einstellungen sofort prüfen; nur dort fragt die App über WLAN im Hintergrund nach.
  if ((t === 'einsatz' || t === 'einstellungen') && !thisDevice.value) void check()
})
// Fehlerprotokoll (nur wenn eingeschaltet): Tabwechsel und Erreichbarkeit der Bridge als Codes.
watch(activeTab, (to, from) => diagLog('app', 'tab', { from, to }))
const { reachable: bridgeReachable } = useBridgeConnection()
watch(bridgeReachable, (now) => diagLog('bridge', 'reachable', { state: String(now), transport: storage.settings.bridgeTransport }))

// Temporärer Einsatzentwurf: Ablaufprüfung beim App-Resume und sparsam
// periodisch, solange die App offen ist. `visibilitychange` deckt iOS/Android-
// WebView (Vorder-/Hintergrund) UND Web ab — ohne zusätzliche Capacitor-Plugins.
// Der LIVE-Entwurf (Rework): ohne diese laufende Prüfung liefe die Ablaufzeit nie
// ab, solange die App offen bleibt — im Dienst also praktisch nie.
const draft = useReworkCaseDraft()
function onVisible(): void {
  if (document.visibilityState === 'visible') {
    void draft.checkExpiry()
    if (!thisDevice.value) void check() // beim Zurückkehren Bridge gleich neu prüfen
    void appUpdateNotice.maybeCheck() // die App bleibt oft tagelang im Speicher; jede Rueckkehr zaehlt als Oeffnen
  }
}
const draftExpiryTimer = window.setInterval(() => {
  if (document.visibilityState === 'visible') void draft.checkExpiry()
}, 60_000)
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  window.clearInterval(draftExpiryTimer)
  stopPolling()
})
</script>

<template>
  <!-- Hinweis beim Start (Haftung und Nutzung, ein Dialog): erster Start und geänderter Text, sperrt bis bestätigt -->
  <DisclaimerGate />
  <!-- Hinweis auf eine neue App-Version im Store (resqdocs.app/app-version.json), erst nach dem Hinweis beim Start. -->
  <AppUpdateDialog />
  <!-- Vorlagen-Import: Auswahl, Name, Überschreiben oder neu, über allen Tabs. -->
  <ImportChoiceDialog />

  <!-- Welcome-Seite: vollflaechig, erscheint nach dem Hinweis beim Start
       (wartet auf dessen Bestaetigung); ueber das ?-Symbol im Header wieder abrufbar. -->
  <TabGuide />
  <!-- Testversion (Testphase): ersetzt die Einführung durch den Hinweis auf die Testanleitung. -->
  <TestPhaseScreen />
  <!-- Nach dem Update auf 3.0, nur bisherige Nutzer: Bridge koppeln, Firmware 0.6.0 (nach der Tour). -->
  <BridgeSetupHint />
  <BugReportHint />
  <MedZusatzHint />

  <!-- App-Hülle: Kopfzeile, Inhalt und Tab-Leiste füllen genau den Bildschirm (h-dvh), das Dokument selbst scrollt
       nie (style.css). Nur der Bereich des aktiven Tabs scrollt; Kopfzeile, Umschalter und Tab-Leiste bleiben
       stehen, auch wenn das System ein Eingabefeld ins Bild holt. -->
  <div class="flex h-dvh flex-col overflow-hidden bg-base-200" data-app-shell>
    <!-- Safe-Area oben: Header weicht der iOS-Statusleiste aus. max(4px, …)
         gibt mind. 4px Abstand, damit das Logo auf Android (env()=0) nicht oben
         klebt; auf iOS bleibt der größere Notch-Inset erhalten. Web: 4px. -->
    <header class="navbar relative z-10 shrink-0 bg-base-100 pt-[max(4px,env(safe-area-inset-top))] shadow-sm">
      <!-- Unterseite mit Titelzeile (z. B. eine geöffnete Vorlage): ‹ führt zurück, daneben der Name der Seite.
           Nur das Zeichen, kein Wort „Zurück“; den Namen des Knopfs liest der Screenreader. min-h wie die Marke
           (45 px + Abstand), damit die Kopfzeile beim Wechsel nicht springt. -->
      <div v-if="pageHeader" class="flex min-h-[61px] min-w-0 flex-1 items-center gap-1 px-1 py-2" data-header-page>
        <button type="button" class="btn btn-ghost btn-sm min-h-11 min-w-11 px-1.5" :aria-label="pageHeader.backLabel" :title="pageHeader.backLabel" data-header-back @click="pageHeader.close()">
          <span aria-hidden="true" class="text-xl leading-none">‹</span>
        </button>
        <h1 class="min-w-0 flex-1 truncate text-base font-semibold" data-header-title>{{ pageHeader.title }}</h1>
      </div>
      <div v-else class="flex-1 px-3 py-2">
        <!-- Wort-Bild-Marke; helle Variante auf dunklen Themes (Regeln in style.css) -->
        <img draggable="false" src="/brand.svg" alt="ResQDocs" class="brand-logo brand-logo-light h-[45px] w-auto" />
        <img draggable="false" src="/brand-dark.svg" alt="ResQDocs" class="brand-logo brand-logo-dark h-[45px] w-auto" />
      </div>
      <div class="flex flex-none items-center gap-1 px-2">
        <!-- Fehler melden (Maintainer 2026-12-11): Käfer im selben getönten Kreis wie das Buch, links daneben, aus jedem
             Tab erreichbar. Läuft das Fehlerprotokoll, trägt er einen Punkt (Stil wie die Erinnerung am Tab
             Einstellungen), damit eine eingeschaltete Aufzeichnung nicht vergessen wird; der Name sagt es dem Screenreader. -->
        <button
          type="button"
          class="relative grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-full"
          :aria-label="diagRecording ? BUG_REPORT_TEXT.buttonRecording : BUG_REPORT_TEXT.button"
          :title="diagRecording ? BUG_REPORT_TEXT.buttonRecording : BUG_REPORT_TEXT.button"
          data-header-bug
          @click="openBugReport()"
        >
          <span class="grid size-8 place-items-center rounded-full bg-primary/15 text-primary" aria-hidden="true">
            <!-- Heroicons bug-ant (wie das Buch: Heroicons book-open), Strichstärke 1.8 wie die übrigen Symbole. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-[22px]">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 12.75c1.148 0 2.278.08 3.383.237 1.037.146 1.866.966 1.866 2.013 0 3.728-2.35 6.75-5.25 6.75S6.75 18.728 6.75 15c0-1.046.83-1.867 1.866-2.013A24.204 24.204 0 0 1 12 12.75Zm0 0c2.883 0 5.647.508 8.207 1.44a23.91 23.91 0 0 1-1.152 6.06M12 12.75c-2.883 0-5.647.508-8.208 1.44.125 2.104.52 4.136 1.153 6.06M12 12.75a2.25 2.25 0 0 0 2.248-2.354M12 12.75a2.25 2.25 0 0 1-2.248-2.354M12 8.25c.995 0 1.971-.08 2.922-.236.403-.066.74-.358.795-.762a3.778 3.778 0 0 0-.399-2.25M12 8.25c-.995 0-1.97-.08-2.922-.236-.402-.066-.74-.358-.795-.762a3.734 3.734 0 0 1 .4-2.253M12 8.25a2.25 2.25 0 0 0-2.248 2.146M12 8.25a2.25 2.25 0 0 1 2.248 2.146M8.683 5a6.032 6.032 0 0 1-1.155-1.002c.07-.63.27-1.222.574-1.747m.581 2.749A3.75 3.75 0 0 1 15.318 5m0 0c.427-.283.815-.62 1.155-.999a4.471 4.471 0 0 0-.575-1.752M4.921 6a24.048 24.048 0 0 0-.392 3.314c1.668.546 3.416.914 5.223 1.082M19.08 6c.205 1.08.337 2.187.392 3.314a23.882 23.882 0 0 1-5.223 1.082" />
            </svg>
          </span>
          <span v-if="diagRecording" class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden="true" data-header-bug-dot></span>
        </button>
        <!-- Einführung und Anleitung (Buch im getönten Kreis). Verbindungs-Anzeige und
             Knopf-Text stehen hier nicht mehr: verbunden wird im Einsatz, der Text für den Knopf an der Bridge
             liegt unter Einstellungen > Bridge. 44-px-Tippfläche, der 32-px-Kreis ist nur die sichtbare Form. -->
        <button
          type="button"
          class="grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-full"
          aria-label="Einführung und Anleitung"
          title="Einführung und Anleitung"
          data-header-guide
          @click="reshowGuide"
        >
          <span class="grid size-8 place-items-center rounded-full bg-primary/15 text-primary" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-[22px]">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
            </svg>
          </span>
        </button>
      </div>
    </header>
    <!-- Testversion: dauerhaft sichtbar, führt zur Testanleitung. -->
    <a draggable="false"
      v-if="TEST_PHASE"
      :href="TEST_PHASE.url"
      target="_blank"
      rel="noopener"
      class="flex min-h-11 shrink-0 items-center justify-center gap-2 bg-neutral px-3 text-sm font-semibold text-neutral-content"
      data-test-phase-strip
    >
      Testversion „{{ TEST_PHASE.title }}“ · Testanleitung öffnen
    </a>

    <!-- Globaler Firmware-Update-Hinweis: erscheint nach einem Bridge-Kontakt
         mit veralteter Firmware, auf allen Tabs; Update direkt im Banner. -->
    <FirmwareNoticeBanner />

    <!-- Globaler PZN-Aktualitaets-Hinweis — deaktiviert (IFA/DSGVO), nur bei aktivem Flag. -->
    <PznNoticeBanner v-if="PZN_DICTIONARY_ENABLED" />

    <!-- Inhalt: je Tab ein eigener Scrollbereich (bleibt per v-show gemountet und behält so seine Position).
         overscroll-y-contain: am Ende der Liste läuft das Wischen nicht auf die Hülle über. Der Abstand oben liegt
         am Inhalt, nicht am Bereich: sonst hielten klebende Umschalter (sticky top-0) diesen Abstand zur Kopfzeile,
         und dazwischen liefe Inhalt sichtbar durch.
         Mobile-first. Bereich voll breit + Padding; die MAX-BREITE liegt PRO ANSICHT, damit der Vorlagen-Editor
         (Werkzeug, 3 Spalten) auf grossen Screens Breite bekommt, Lese-/Formular-Ansichten aber schmal bleiben. -->
    <main class="relative min-h-0 w-full flex-1">
      <!-- Einsatz — Neuaufbau. Die fruehere Einsatz-Ansicht (ProtocolRuntimeView) wurde entfernt;
           bei Bedarf in der Git-Historie nachschlagbar. -->
      <div v-show="activeTab === 'einsatz'" class="absolute inset-0 overflow-y-auto overscroll-y-contain px-4 pb-4 md:px-6 md:pb-6" data-tab-scroll="einsatz">
        <div class="mx-auto pt-4 md:pt-6 flex w-full max-w-xl flex-col gap-4 md:max-w-3xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[110rem]">
          <EinsatzView />
        </div>
      </div>

      <!-- Vorlagen-Editor — Neuaufbau. Der fruehere Editor (ProtocolsTab / protocols/editor/*) wurde
           entfernt; bei Bedarf in der Git-Historie nachschlagbar. -->
      <!-- Editor = Werkzeug: waechst mit dem Screen. Breite aligned mit dem 3-Spalten-Grid (lg) + weiter auf xl/2xl. -->
      <div v-show="activeTab === 'protokolle'" class="absolute inset-0 overflow-y-auto overscroll-y-contain px-4 pb-4 md:px-6 md:pb-6" data-tab-scroll="protokolle">
        <div class="mx-auto pt-4 md:pt-6 w-full max-w-xl md:max-w-3xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[110rem]">
          <EditorView />
        </div>
      </div>

      <!-- Einstellungen -->
      <div v-show="activeTab === 'einstellungen'" class="absolute inset-0 overflow-y-auto overscroll-y-contain px-4 pb-4 md:px-6 md:pb-6" data-tab-scroll="einstellungen">
        <div class="mx-auto pt-4 md:pt-6 w-full max-w-xl md:max-w-3xl lg:max-w-4xl xl:max-w-5xl">
          <SettingsTab />
        </div>
      </div>
    </main>

    <!-- Tipp-Anzeige: steht über der Tab-Leiste und nimmt dem Inhalt Platz weg, statt ihn zu verdecken. -->
    <TypingProgressBar />
    <!-- Textfeld fuer den Knopf an der Bridge: einmal eingehaengt, von Kopfleiste, Bridge-Seite und Einsatz geoeffnet. -->
    <BridgeButtonTextDialog />
    <BridgeConnectDialog />
    <!-- Fehler melden: Blatt über allen Tabs (Käfer in der Kopfzeile, Einstellungen > Fehlerberichte). -->
    <BugReportSheet />

    <!-- Dock mit Icons: inline-SVGs (stroke), kein Icon-Font/CDN (Netzwerk-Policy).
         static: Teil der Hülle statt daisyUI-fixed am Fensterrand. z-10 wie die Kopfzeile: daisyUI setzt das Dock
         nur auf z-index 1 - eine Einsatz-Karte mit offenem Dropdown (z-index 4, style.css) lag sonst darüber. -->
    <nav class="dock static z-10 shrink-0 border-t border-base-300 bg-base-100">
      <button type="button" :class="{ 'dock-active text-primary': activeTab === 'einsatz' }" @click="selectTab('einsatz')">
        <TabIcon tab="einsatz" class="size-5" />
        <span class="dock-label">Einsatz</span>
      </button>
      <button type="button" :class="{ 'dock-active text-primary': activeTab === 'protokolle' }" @click="selectTab('protokolle')">
        <TabIcon tab="vorlagen" class="size-5" />
        <span class="dock-label">Vorlagen</span>
      </button>
      <button type="button" class="relative" :class="{ 'dock-active text-primary': activeTab === 'einstellungen' }" @click="selectTab('einstellungen')">
        <TabIcon tab="einstellungen" class="size-5" />
        <!-- Erinnerung: Bridge-Einrichtung offen (Punkt wie die Seitenpunkte der Tour). -->
        <span v-if="bridgeSetup.reminder.value" class="absolute left-[calc(50%+0.5rem)] top-1.5 h-2 w-2 rounded-full bg-primary" role="img" :aria-label="BRIDGE_SETUP_TEXT.dotLabel" data-bridge-setup-dot></span>
        <span class="dock-label">Einstellungen</span>
      </button>
    </nav>
  </div>
</template>
