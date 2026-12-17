<script setup lang="ts">
import { computed } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { useAppUpdateNotice } from '@/appUpdate/useAppUpdateNotice'
import { hapticsLevelLabel, normalizeHapticsLevel, HAPTICS_LEVEL_MIN, HAPTICS_LEVEL_MAX } from '@/shell/hapticsRules'
import { previewHaptics } from '@/shell/haptics'
import { openBridgePage } from '@/composables/useBridgePage'
import { BRIDGE_PAGE_TEXT } from '@resqdocs/protocol-core-ui/terms'

/** App-Einstellungen (Design, Erscheinung, Vibration). Über die
 * gekapselte Storage-Schicht — kein Backend-Wissen.
 * Zielgerät und Tippgeschwindigkeit stehen seit Version 3 unter Einstellungen > Bridge („Tippen auf dem
 * Zielgerät“, bridge/BridgeTypingSection.vue); hier nur ein Verweis dorthin. Gespeicherte Werte unverändert.
 * Das Überschriftenmuster wurde hier entfernt; es wird beim
 * Vorlagen-/Protokoll-Rework auf der Vorlagen-Ebene neu verortet. Die
 * gespeicherten Werte + die Renderer-Default-Logik bleiben unberührt. */
const { settings, saveSettings } = useStorage()
const appUpdateNotice = useAppUpdateNotice()

function onAppUpdateCheck(e: Event): void {
  const on = (e.target as HTMLInputElement).checked
  void saveSettings({ appUpdateCheck: on }).then(() => {
    if (on) void appUpdateNotice.maybeCheck()
  })
}

/**
 * Regler „Vibration“: an wie vielen Stellen die App eine Rückmeldung gibt (0 Aus, 1 Wenig, 2 Normal, 3 Viel).
 * Beim Loslassen wird gespeichert, und die neue Stufe ist einmal kurz zu spüren (außer bei „Aus“).
 */
const hapticsLevel = computed({
  get: () => normalizeHapticsLevel(settings.hapticsLevel),
  set: (v: number) => {
    settings.hapticsLevel = normalizeHapticsLevel(v)
  },
})
function onHapticsLevel(): void {
  void saveSettings()
  previewHaptics(settings.hapticsLevel)
}
</script>

<template>
  <section class="card bg-base-100 shadow">
    <div class="card-body gap-3 p-4">
      <h3 class="font-medium">App-Einstellungen</h3>

      <!-- Reihenfolge nach Häufigkeit: Aussehen, Rückmeldung, Listen, dann der Hinweis auf neue Versionen. -->
      <!-- Design: derzeit nur ResQDocs. Das Feld bleibt, weil später weitere Designs dazukommen sollen. -->
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Design</legend>
        <select v-model="settings.themeFamily" class="select select-sm w-full min-h-11" data-design-select @change="saveSettings()">
          <option value="resqdocs">ResQDocs</option>
        </select>
      </fieldset>
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Erscheinung</legend>
        <select v-model="settings.theme" class="select select-sm w-full min-h-11" @change="saveSettings()">
          <option value="system">System</option>
          <option value="light">Hell</option>
          <option value="dark">Dunkel</option>
        </select>
      </fieldset>
      <!-- Haptik: gleiche Bauart wie die Tippgeschwindigkeit. Stufen statt Ein/Aus (hapticsRules.ts). -->
      <fieldset class="fieldset">
        <div class="flex items-center justify-between">
          <legend class="fieldset-legend">Vibration</legend>
          <span class="text-xs text-base-content/75" data-haptics-level-label>{{ hapticsLevelLabel(settings.hapticsLevel) }}</span>
        </div>
        <input
          v-model.number="hapticsLevel"
          type="range"
          :min="HAPTICS_LEVEL_MIN"
          :max="HAPTICS_LEVEL_MAX"
          step="1"
          class="range range-sm w-full"
          aria-label="Vibration als Rückmeldung — weiter rechts an mehr Stellen"
          :aria-valuetext="hapticsLevelLabel(settings.hapticsLevel)"
          data-haptics-level
          @change="onHapticsLevel"
        />
        <div class="mt-1 flex justify-between text-xs text-base-content/75">
          <span>Aus</span>
          <span>Viel</span>
        </div>
      </fieldset>

      <!-- Lange Listen: Auswahllisten im Einsatz (z. B. Einsatzstichwort) und die PZN-Bibliothek am Handy. Suchfeld
           unten über der Tastatur oder oben. -->
      <fieldset class="fieldset">
        <legend class="fieldset-legend">Suche in langen Listen</legend>
        <select v-model="settings.optionSearchPosition" class="select select-sm w-full min-h-11" data-option-search-position @change="saveSettings()">
          <option value="bottom">Unten, über der Tastatur</option>
          <option value="top">Oben, unter dem Titel</option>
        </select>
        <p class="text-xs text-base-content/75">Auswahllisten im Einsatz und PZN-Bibliothek</p>
      </fieldset>

      <!-- Ein/Aus ist ein Schalter (wie in Sicherung und in den Funktionsfenstern), kein Kästchen. Die ganze Zeile
           ist die Trefferfläche (mindestens 44 px). -->
      <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          class="toggle toggle-primary shrink-0"
          :checked="settings.appUpdateCheck"
          data-app-update-switch
          @change="onAppUpdateCheck"
        />
        <span>
          Auf neue App-Versionen hinweisen
          <span class="block text-xs text-base-content/75">
            Fragt bei jedem Öffnen der App die kleine Versionsangabe von resqdocs.app ab. Dabei werden
            keine Einsatz- oder Gerätedaten übertragen.
          </span>
        </span>
      </label>

      <!-- Verschoben nach Einstellungen > Bridge: dorthin führt diese Zeile (wie die Navi-Zeilen der Übersicht). Steht
           unten, seit die Bridge in der Übersicht direkt über dieser Karte liegt. -->
      <button type="button" class="-mx-1 flex min-h-11 items-center justify-between gap-3 rounded-lg px-1 text-left" data-moved-to-bridge @click="openBridgePage()">
        <span>
          <span class="block text-sm font-medium">{{ BRIDGE_PAGE_TEXT.movedRow }}</span>
          <span class="block text-xs text-base-content/75">{{ BRIDGE_PAGE_TEXT.movedHint }}</span>
        </span>
        <span class="text-base-content/75" aria-hidden="true">›</span>
      </button>

      <p class="text-xs text-base-content/75">Einstellungen werden lokal gespeichert (keine Cloud).</p>
    </div>
  </section>
</template>
