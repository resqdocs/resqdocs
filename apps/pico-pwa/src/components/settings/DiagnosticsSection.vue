<script setup lang="ts">
/**
 * Einstellungen > Fehlerberichte (Maintainer 2026-12-11). Standard: kein Fehlerprotokoll. Erst „Fehlerprotokoll
 * aufzeichnen“ schaltet es ein; darunter, nur wenn an, die zweite Stufe und die Aufbewahrung. Ausschalten und Löschen
 * fragen nach (ConfirmDialog, wie bei anderen löschenden Aktionen). Der Stand (Einträge, Zeitraum) steht im Titel des
 * Bereichs (SettingsTab), also auch zugeklappt sichtbar. Schalter-Zeilen wie „Auf neue App-Versionen hinweisen“ (AppSettingsSection),
 * Auswahl wie „Laufenden Einsatz … löschen nach“ (PrivacyDataSection), ⓘ wie in der PZN-Bibliothek.
 */
import { onMounted, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import ConfirmDialog from '@resqdocs/protocol-core-ui/components/ConfirmDialog.vue'
import { BUG_REPORT_TEXT as T, INFO, type BugReportPlatform } from '@resqdocs/protocol-core-ui/terms'
import { useStorage } from '@/storage/useStorage'
import { diag, diagCount } from '@/diagnostics/diag'
import { clearNative, nativeNoteCount } from '@/diagnostics/nativeDiagnostics'
import { RETENTION_DAYS } from '@/diagnostics/logCore'
import { openBugReport } from '@/diagnostics/useBugReport'

const storage = useStorage()
const platform = Capacitor.getPlatform() as BugReportPlatform
const confirm = ref<'off' | 'extendedOff' | 'clear' | null>(null)
/** Eigene native Notizen (Absturz, WebView-Ende …): „Fehlerprotokoll löschen“ räumt auch sie weg. */
const nativeNotes = ref(0)
onMounted(async () => {
  nativeNotes.value = await nativeNoteCount()
})

function onRecord(e: Event): void {
  const input = e.target as HTMLInputElement
  if (input.checked) {
    void storage.saveSettings({ diagLog: true })
    return
  }
  // Ausschalten löscht: erst nachfragen. Bis dahin bleibt der Schalter an.
  input.checked = true
  confirm.value = 'off'
}
function onExtended(e: Event): void {
  const input = e.target as HTMLInputElement
  if (input.checked) {
    void storage.saveSettings({ diagLogExtended: true })
    return
  }
  input.checked = true
  confirm.value = 'extendedOff'
}
function onRetention(e: Event): void {
  void storage.saveSettings({ diagRetentionDays: Number((e.target as HTMLSelectElement).value) })
}
async function onConfirm(): Promise<void> {
  const what = confirm.value
  confirm.value = null
  // Das Löschen selbst übernimmt diag.ts beim Übernehmen der Einstellung (connectDiagSettings).
  if (what === 'off') await storage.saveSettings({ diagLog: false, diagLogExtended: false })
  else if (what === 'extendedOff') await storage.saveSettings({ diagLogExtended: false })
  else if (what === 'clear') {
    await diag.clear()
    await clearNative()
    nativeNotes.value = await nativeNoteCount()
  }
}
</script>

<template>
  <div class="flex flex-col gap-3" data-diag-section>
    <p class="text-sm text-base-content/75">{{ T.settingsIntro }}</p>

    <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" class="toggle toggle-primary shrink-0" :checked="storage.settings.diagLog" data-diag-record @change="onRecord" />
      <span class="min-w-0 flex-1">
        {{ T.recordLabel }}
        <span class="block text-xs text-base-content/75">{{ T.recordHint }}</span>
      </span>
      <InfoTip :info="INFO.diagLog" />
    </label>

    <template v-if="storage.settings.diagLog">
      <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" class="toggle toggle-primary shrink-0" :checked="storage.settings.diagLogExtended" data-diag-extended @change="onExtended" />
        <span class="min-w-0 flex-1">
          {{ T.extendedLabel }}
          <span class="block text-xs text-base-content/75">{{ T.extendedHint }}</span>
        </span>
        <InfoTip :info="INFO.diagLogExtended" />
      </label>

      <div class="rounded-lg bg-base-200/60 p-3">
        <label class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-sm font-medium">{{ T.retentionLabel }}</span>
          <select class="select select-bordered select-sm min-h-11" :value="storage.settings.diagRetentionDays" :aria-label="T.retentionLabel" data-diag-retention @change="onRetention">
            <option v-for="d in RETENTION_DAYS" :key="d" :value="d">{{ T.retentionOption(d) }}</option>
          </select>
        </label>
        <p class="mt-1 text-xs text-base-content/75">{{ T.retentionHint }}</p>
      </div>

      <button type="button" class="btn btn-outline btn-error btn-sm min-h-11 self-start" :disabled="diagCount === 0 && nativeNotes === 0" data-diag-clear @click="confirm = 'clear'">{{ T.clear }}</button>
    </template>

    <p v-if="platform !== 'web'" class="text-xs text-base-content/75" data-diag-system>{{ T.systemNote(platform) }}</p>

    <button type="button" class="btn btn-outline btn-sm min-h-11 self-start" data-diag-open-report @click="openBugReport()">{{ T.openReport }}</button>

    <ConfirmDialog
      v-if="confirm"
      :title="confirm === 'off' ? T.offTitle : confirm === 'extendedOff' ? T.extendedOffTitle : T.clearTitle"
      :message="confirm === 'off' ? T.offMessage : confirm === 'extendedOff' ? T.extendedOffMessage : T.clearMessage"
      :confirm-label="confirm === 'off' ? T.offConfirm : confirm === 'extendedOff' ? T.extendedOffConfirm : T.clearConfirm"
      @confirm="onConfirm"
      @cancel="confirm = null"
    />
  </div>
</template>
