<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { useAppVersion } from '@/composables/useAppVersion'
import { usePznLibrary } from '@/medications/usePznLibrary'
import { PZN_DICTIONARY_ENABLED } from '@/medications/featureFlags'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { bridgeShown, type BridgeShown } from '@/pico/ble/bleReachability'
import { bridgePageRequest } from '@/composables/useBridgePage'
import { pznLibraryRequest } from '@/composables/medZusatzHint'
import { useBridgeSetup } from '@/composables/useBridgeSetup'
import { BRIDGE_SETUP_TEXT } from '@resqdocs/protocol-core-ui/terms'
import AppSettingsSection from './AppSettingsSection.vue'
import BridgePage from './bridge/BridgePage.vue'
import VersionHistoryPage from './VersionHistoryPage.vue'
import ThirdPartyLicensesPage from './ThirdPartyLicensesPage.vue'
import PznSection from './PznSection.vue'
import PznLibraryPage from './PznLibraryPage.vue'
import ScannerSection from './ScannerSection.vue'
import PrivacyDataSection from './PrivacyDataSection.vue'
import BackupSection from './BackupSection.vue'
import InfoHelpSection from './InfoHelpSection.vue'
import LegalSection from './LegalSection.vue'
import OpenSourceSection from './OpenSourceSection.vue'
import DiagnosticsSection from './DiagnosticsSection.vue'
import { diagCount, diagRecording } from '@/diagnostics/diag'
import { BUG_REPORT_TEXT } from '@resqdocs/protocol-core-ui/terms'
import { scrollTabToTop, tabScroller } from '@/shell/tabScroll'
import { registerSubpage } from '@/shell/back'

/**
 * Einstellungen-Tab. Strukturierte Shell: App-Einstellungen · Gerät/Pico
 * (Vorschau) · Datenschutz & lokale Daten · Info/Hilfe · Open Source. Alle
 * Storage-/Reset-Aktionen laufen über die gekapselte Schicht (useStorage) — keine
 * Komponente greift direkt auf SQLite/Preferences zu. Keine Patientendaten, kein
 * persistenter caseState.
 *
 * Die PZN-Bibliothek ist ein eigener Unterpunkt: aus der Übersicht öffnet
 * eine Navi-Zeile die dedizierte Seite (eigene Suche/Liste für bis zu ~1000
 * Einträge); „Zurück" kehrt in die Übersicht zurück. Reiner Sub-Seiten-State,
 * kein Router (App ist tab-basiert).
 */
const storage = useStorage()
const { loadSettings } = storage
const lib = usePznLibrary()
// Geteilter Bridge-Status (Singleton, derselbe wie im Header) für das Badge auf der Gerät-Navi-Zeile.
const { reachable, presence } = useBridgeConnection()
// Abzeichen (Maintainer 2026-12-08): WLAN wie bisher; Bluetooth „verbunden“ bei stehender Leitung, „bereit“, wenn die
// Bridge beim Lauschen gehört wurde, „nicht gefunden“ nur nach einer echten Suche ohne Fund (bzw. Trennung durch die
// Bridge), ohne bekannte Bridge oder noch nicht gesucht „nicht verbunden“. Grün nur bei verbunden. Dieselbe Regel wie
// die Seite Bridge (bridgeShown).
const BRIDGE_BADGE: Record<BridgeShown, string> = { connected: 'verbunden', ready: 'bereit', notFound: 'nicht gefunden', notConnected: 'nicht verbunden' }
const bridgeBadge = computed(() => BRIDGE_BADGE[bridgeShown({ reachable: reachable.value, ble: storage.settings.bridgeTransport === 'ble', presence: presence.value })])
// Erinnerung nach „Später“ (Build 43): Abzeichen „einrichten“, solange Firmware oder Kopplung fehlen und die Karte auf
// der Seite Bridge nicht bestätigt ist (pico/bridgeSetup.ts reminderActive).
const bridgeSetup = useBridgeSetup()

// Version + Build-Nummer für die dezente Fußzeile (nativ aus App.getInfo(), Web-Fallback Version).
const { display: appVersion } = useAppVersion()

// Eintragszahl async (SQLite, ~317k): kein In-Memory-Voll-Spiegel. Beim Start und bei
// jeder Rückkehr aus der Bibliotheks-Seite frisch laden.
const pznCount = ref(0)
async function refreshPznCount(): Promise<void> {
  pznCount.value = await lib.count()
}
onMounted(() => {
  void loadSettings()
  void refreshPznCount()
})

type Page = 'overview' | 'device' | 'pznLibrary' | 'versions' | 'licenses'
const page = ref<Page>('overview')
// Eine Unterseite öffnet oben (Zurück-Knopf und Verbindungsstatus im Bild), „‹ Einstellungen“ führt an die Stelle
// der Übersicht zurück, von der aus sie geöffnet wurde. Der Watcher läuft vor dem Umbau der Seite: die Position der
// Übersicht ist dann noch die alte; gesetzt wird nach dem Umbau, noch vor dem nächsten Bild.
let overviewTop = 0
watch(page, (p, before) => {
  if (p === 'overview') void refreshPznCount()
  const scroller = tabScroller('einstellungen')
  if (!scroller) return
  if (before === 'overview') overviewTop = scroller.scrollTop
  const top = p === 'overview' ? overviewTop : 0
  void nextTick(() => scroller.scrollTo({ top }))
})
// „Zurück“ (Android) und Wischen (iOS) auf einer Unterseite wirken wie „‹ Einstellungen“. Die PZN-Bibliothek fragt
// dabei wie ihr eigener Knopf nach, wenn am Eintrag rechts (Tablet) etwas ungespeichert ist.
const pznPage = ref<InstanceType<typeof PznLibraryPage> | null>(null)
onBeforeUnmount(registerSubpage('einstellungen', () => page.value !== 'overview', () => {
  if (page.value === 'pznLibrary' && pznPage.value) pznPage.value.requestBack()
  else page.value = 'overview'
}))
// Aus dem Einsatz („Mit ResQDocs-Bridge verbinden“): direkt die Bridge-Seite.
watch(bridgePageRequest, () => {
  // Schon auf der Bridge-Seite (früher geöffnet, heruntergescrollt): der Seiten-Watcher läuft dann nicht.
  if (page.value === 'device') scrollTabToTop('einstellungen', false)
  page.value = 'device'
})
// Aus der Erklärung „Blutverdünnung und Diabetes“: direkt die PZN-Bibliothek.
watch(pznLibraryRequest, () => {
  if (page.value === 'pznLibrary') scrollTabToTop('einstellungen', false)
  page.value = 'pznLibrary'
})
</script>

<template>
  <!-- Eigene Unterseite: PZN-Bibliothek -->
  <PznLibraryPage v-if="page === 'pznLibrary'" ref="pznPage" @back="page = 'overview'" />

  <!-- Eigene Unterseite: Versionsverlauf -->
  <VersionHistoryPage v-else-if="page === 'versions'" :app-version="appVersion" @back="page = 'overview'" />

  <!-- Eigene Unterseite: Drittanbieter-Lizenzen (aus Info & Rechtliches > Open Source) -->
  <ThirdPartyLicensesPage v-else-if="page === 'licenses'" @back="page = 'overview'" />

  <!-- Eigene Unterseite: Bridge/Gerät (großer Bereich, aus der Übersicht ausgelagert — Muster wie PZN). -->
  <div v-else-if="page === 'device'" class="space-y-3">
    <button type="button" class="btn btn-ghost btn-sm -ml-2 min-h-11 gap-1 px-2" @click="page = 'overview'">
      <span aria-hidden="true">‹</span> Einstellungen
    </button>
    <BridgePage />
  </div>

  <!-- Übersicht, geordnet nach Aufgabe und Häufigkeit (Maintainer 2026-12-12): oben, was im Dienst gebraucht wird
       (Bridge mit ihrem Stand, Bedienung der App), dann die eigenen Daten, unten Hilfe und Technik. Namen der
       Bereiche bleiben, damit Anleitung, Hinweise und Rechtstexte weiter stimmen; gespeicherte Werte ändern sich nicht.
       Selten Gebrauchtes ist eingeklappt (einzeln auf/zu), große Bereiche sind eigene Unterseiten. -->
  <div v-else class="flex flex-col gap-4" data-settings-overview>
    <h2 class="text-base font-semibold">Einstellungen</h2>
    <p class="text-sm text-base-content/75">
      Bridge, App, deine Daten, Hilfe und Rechtliches.
    </p>

    <!-- Zuerst die Bridge: im Dienst das Wichtigste, ihr Stand steht direkt auf der Zeile. Eigene Unterseite. -->
    <button
      type="button"
      class="card bg-base-100 text-left shadow transition hover:bg-base-200"
      aria-label="Bridge öffnen"
      @click="page = 'device'"
    >
      <div class="card-body flex-row items-center justify-between gap-3 p-4">
        <!-- Untertitel bricht links vom Abzeichen um (min-w-0), das Abzeichen bleibt einzeilig daneben. -->
        <div class="min-w-0 flex-1 space-y-0.5">
          <span class="block font-medium">Bridge</span>
          <span class="block text-xs text-base-content/75">Verbindung · Meine Bridges · Zielgerät · Firmware</span>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <span v-if="bridgeSetup.reminder.value" class="badge badge-primary badge-sm shrink-0 whitespace-nowrap" data-bridge-setup-badge>{{ BRIDGE_SETUP_TEXT.badge }}</span>
          <!-- Kein „unbekannt“ (noch nicht geprüft), das sagte dem Nutzer nichts (Maintainer 2026-12-08). -->
          <span class="badge badge-sm shrink-0 whitespace-nowrap" :class="reachable === true ? 'badge-success' : 'badge-ghost'" data-bridge-nav-badge>
            {{ bridgeBadge }}
          </span>
          <span class="text-base-content/75" aria-hidden="true">›</span>
        </div>
      </div>
    </button>

    <!-- Bedienung der App: immer sichtbar. -->
    <AppSettingsSection />

    <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75 px-1 pt-2" data-settings-group>Deine Daten</h3>
    <!-- Navi-Zeile zur eigenen PZN-Bibliothek-Seite: nutzergepflegt, lokal, protokollentkoppelt. -->
    <button
      type="button"
      class="card bg-base-100 text-left shadow transition hover:bg-base-200"
      aria-label="PZN-Bibliothek öffnen"
      @click="page = 'pznLibrary'"
    >
      <div class="card-body flex-row items-center justify-between gap-3 p-4">
        <div class="flex flex-col">
          <span class="font-medium">PZN-Bibliothek (persönlich)</span>
          <span class="text-xs text-base-content/75">
            {{ pznCount.toLocaleString('de-DE') }} {{ pznCount === 1 ? 'Eintrag' : 'Einträge' }} · lokal, eigene Bezeichnungen
          </span>
        </div>
        <span class="text-base-content/75" aria-hidden="true">›</span>
      </div>
    </button>

    <div class="collapse collapse-arrow bg-base-100 shadow">
      <input type="checkbox" aria-label="Sicherung und Wiederherstellung ein- oder ausklappen" />
      <div class="collapse-title min-h-11 font-semibold">Sicherung &amp; Wiederherstellung</div>
      <div class="collapse-content flex flex-col gap-4">
        <BackupSection />
      </div>
    </div>

    <!-- Unabhängige Collapses (checkbox, NICHT radio-gruppiert -> einzeln auf/zu). -->
    <div class="collapse collapse-arrow bg-base-100 shadow">
      <input type="checkbox" aria-label="Daten und lokale Daten ein- oder ausklappen" />
      <div class="collapse-title min-h-11 font-semibold">Datenschutz &amp; lokale Daten</div>
      <div class="collapse-content flex flex-col gap-4">
        <PrivacyDataSection />
        <!-- Altes PZN-Wörterbuch (Netz-Download) — deaktiviert (IFA/DSGVO), nur sichtbar wenn Flag an. -->
        <PznSection v-if="PZN_DICTIONARY_ENABLED" />
      </div>
    </div>

    <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75 px-1 pt-2" data-settings-group>Hilfe und Technik</h3>
    <!-- Fehlerberichte: gleich nach den Daten, weil es um Daten geht, die das Gerät verlassen können. Eingeklappt wie
         die anderen selten genutzten Bereiche; läuft die Aufzeichnung, steht ihr Stand schon im Titel (Maintainer
         2026-12-11: Aufzeichnung muss erkennbar sein). -->
    <div class="collapse collapse-arrow bg-base-100 shadow" data-diag-collapse>
      <input type="checkbox" aria-label="Fehlerberichte ein- oder ausklappen" />
      <div class="collapse-title min-h-11 font-semibold">
        {{ BUG_REPORT_TEXT.settingsTitle }}
        <span v-if="diagRecording" class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-normal text-base-content/75" data-diag-title-status>
          <span class="badge badge-primary badge-sm shrink-0 whitespace-nowrap">{{ BUG_REPORT_TEXT.recordingBadge }}</span>
          {{ BUG_REPORT_TEXT.status(diagCount, storage.settings.diagRetentionDays, storage.settings.diagLogExtended) }}
        </span>
      </div>
      <div class="collapse-content flex flex-col gap-4">
        <DiagnosticsSection />
      </div>
    </div>

    <!-- Technik des Scanners: selten gebraucht, deshalb eingeklappt (vorher eine eigene Karte ganz oben). -->
    <div class="collapse collapse-arrow bg-base-100 shadow" data-scanner-collapse>
      <input type="checkbox" aria-label="Scanner für den Medikationsplan ein- oder ausklappen" />
      <div class="collapse-title min-h-11 font-semibold">Scanner für den Medikationsplan</div>
      <div class="collapse-content flex flex-col gap-4">
        <ScannerSection />
      </div>
    </div>

    <!-- Navi-Zeile zum Versionsverlauf: was mit welcher Version dazugekommen ist. -->
    <button
      type="button"
      class="card bg-base-100 text-left shadow transition hover:bg-base-200"
      aria-label="Versionsverlauf öffnen"
      @click="page = 'versions'"
    >
      <div class="card-body flex-row items-center justify-between gap-3 p-4">
        <div class="flex flex-col">
          <span class="font-medium">Versionsverlauf</span>
          <span class="text-xs text-base-content/75">Was mit welcher Version dazugekommen ist</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="badge badge-ghost badge-sm">{{ appVersion }}</span>
          <span class="text-base-content/75" aria-hidden="true">›</span>
        </div>
      </div>
    </button>

    <div class="collapse collapse-arrow bg-base-100 shadow">
      <input type="checkbox" aria-label="Info und Rechtliches ein- oder ausklappen" />
      <div class="collapse-title min-h-11 font-semibold">Info &amp; Rechtliches</div>
      <div class="collapse-content flex flex-col gap-4">
        <InfoHelpSection />
        <LegalSection />
        <OpenSourceSection @open-licenses="page = 'licenses'" />
      </div>
    </div>

    <!-- Dezente Fusszeile: Version/Build (nativ „X.Y.Z (Build)", Web nur „X.Y.Z") + Herausgeber + Entwickler. -->
    <p class="mt-1 text-center text-xs leading-relaxed text-base-content/75">
      ResQDocs {{ appVersion }}<br />
      Herausgeber: [Anbieter] · Entwicklung: [Name]
    </p>
  </div>
</template>
