<script setup lang="ts">
/**
 * „Sichern und übernehmen“: die eigene PZN-Bibliothek als Datei exportieren (gezipptes JSON, gestreamt) und aus einer
 * Datei oder von einer selbst eingegebenen Adresse übernehmen. Übernehmen ist immer ein Zusammenführen: Es löscht nie
 * etwas; vorher wählt man, was bei schon vorhandenen PZN gilt. Der Zusatz im Medikationsplan reist im Export mit; eine
 * ältere Datei ohne ihn lässt die eigenen Markierungen stehen (pznLibrary.ts, Format 3).
 *
 * Adresse: nur für die EIGENE Bibliothek, nur https, erst auf Tipp abgerufen, nicht gespeichert (pznUrlImport.ts,
 * Datenschutzerklärung Nr. 7.8).
 */
import { computed, ref } from 'vue'
import { usePznLibrary } from '@/medications/usePznLibrary'
import type { ImportMode } from '@/medications/pznLibrary'
import { readBinaryFile } from '@/utils/fileTransfer'
import { decodeMaybeGzip } from '@/utils/gzip'
import { checkImportUrl, downloadImportBytes, NOT_A_LIBRARY_MESSAGE, PznUrlImportError } from '@/medications/pznUrlImport'
import { pznImportHttpGet } from '@/medications/pznUrlImportHttp'
import { requestScreenWakeLock } from '@/utils/wakeLock'

const props = defineProps<{ total: number }>()
const emit = defineEmits<{ close: []; imported: []; deleteAll: [] }>()
const lib = usePznLibrary()

const status = ref<string | null>(null)
const error = ref<string | null>(null)
const busy = computed(() => exporting.value || importing.value)

// --- Exportieren: gestreamt, Bildschirm bleibt an ---
const exporting = ref(false)
const exportProgress = ref<{ done: number; total: number } | null>(null)
const percentOf = (p: { done: number; total: number } | null): number => (p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0)
async function onExport(): Promise<void> {
  status.value = null
  error.value = null
  exporting.value = true
  exportProgress.value = null
  const wake = await requestScreenWakeLock()
  let last = 0
  try {
    await lib.exportToFile('pzn-bibliothek.json.gz', (done, total) => {
      const now = Date.now()
      if (done >= total || now - last >= 80) {
        last = now
        exportProgress.value = { done, total }
      }
    })
    status.value = 'Bibliothek exportiert (.json.gz).'
  } catch (err) {
    error.value = `Export fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    await wake.release()
    exporting.value = false
    exportProgress.value = null
  }
}

// --- Übernehmen: erst wählen, was bei vorhandenen PZN gilt, dann Datei oder Adresse ---
const mode = ref<ImportMode>('skip')
const importing = ref(false)
const importProgress = ref<{ done: number; total: number } | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
async function runImport(loadBytes: () => Promise<Uint8Array>, invalidMessage: string, m: ImportMode): Promise<boolean> {
  if (importing.value) return false
  status.value = null
  error.value = null
  importing.value = true
  importProgress.value = null
  const wake = await requestScreenWakeLock()
  let last = 0
  try {
    const bytes = await loadBytes()
    const text = await decodeMaybeGzip(bytes)
    const ok = text !== null && await lib.importJson(text, m, (done, total) => {
      const now = Date.now()
      if (done >= total || now - last >= 80) {
        last = now
        importProgress.value = { done, total }
      }
    })
    if (ok) {
      status.value = `Übernommen (${m === 'overwrite' ? 'Werte aus der Datei' : 'nur neue PZN ergänzt'}).`
      emit('imported')
    } else error.value = invalidMessage
    return ok
  } catch (err) {
    error.value = err instanceof PznUrlImportError ? err.message : `Übernehmen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
    return false
  } finally {
    await wake.release()
    importing.value = false
    importProgress.value = null
  }
}
function chooseFile(): void {
  urlOpen.value = false
  fileInput.value?.click()
}
async function onImportFile(e: Event): Promise<void> {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    await runImport(() => readBinaryFile(file), 'Übernehmen fehlgeschlagen (ungültige Datei).', mode.value)
  } finally {
    if (fileInput.value) fileInput.value.value = ''
  }
}

const urlOpen = ref(false)
const urlInput = ref('')
async function importFromUrl(): Promise<void> {
  if (importing.value) return
  const check = checkImportUrl(urlInput.value)
  if (!check.ok) {
    error.value = check.error
    return
  }
  const ok = await runImport(() => downloadImportBytes(check.url, pznImportHttpGet), NOT_A_LIBRARY_MESSAGE, mode.value)
  if (ok) {
    urlOpen.value = false
    urlInput.value = ''
  }
}
const tile = (on: boolean): string =>
  `flex w-full flex-col items-start rounded-2xl px-3.5 py-3 text-left ${on ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'}`
</script>

<template>
  <Teleport to="body">
    <div class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" aria-label="Sichern und übernehmen" data-pzn-sichern>
      <!-- Aufbau wie die Fenster der Seite Bridge (BridgeSheet): Titel links, Schließen rechts. -->
      <div class="modal-box relative max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)] space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-lg font-bold leading-tight">Sichern und übernehmen</h2>
          <button type="button" class="btn btn-ghost btn-circle -mr-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Schließen" :disabled="busy" data-back-close @click="emit('close')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <section class="space-y-2" aria-labelledby="pzn-sichern-export">
          <h3 id="pzn-sichern-export" class="text-xs font-semibold uppercase tracking-wide text-base-content/75">Sichern</h3>
          <button type="button" class="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-base-300 px-3.5 py-2 text-left" :disabled="!total || busy" data-pzn-export @click="onExport">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6 shrink-0" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5" /><path d="M4 17v3h16v-3" /></svg>
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ exporting ? 'Exportiere…' : 'Exportieren' }}</span>
              <span class="block text-sm text-base-content/75">{{ total.toLocaleString('de-DE') }} {{ total === 1 ? 'Eintrag' : 'Einträge' }} als Datei, zum Teilen oder Aufbewahren</span>
            </span>
          </button>
          <div v-if="exporting" role="status" class="space-y-1 rounded-lg bg-base-200 p-2">
            <span class="block text-xs font-medium text-warning">⚠ Bitte das Telefon anlassen und die App geöffnet halten, bis der Export fertig ist.</span>
            <div class="h-2 w-full overflow-hidden rounded-full bg-base-300" role="progressbar" :aria-valuenow="percentOf(exportProgress)" aria-valuemin="0" aria-valuemax="100">
              <div class="h-full rounded-full bg-secondary transition-[width] duration-200 ease-linear" :style="{ width: percentOf(exportProgress) + '%' }" />
            </div>
          </div>
        </section>

        <section class="space-y-2" aria-labelledby="pzn-sichern-import">
          <h3 id="pzn-sichern-import" class="text-xs font-semibold uppercase tracking-wide text-base-content/75">Übernehmen</h3>
          <span class="block text-sm font-semibold">Wenn eine PZN schon da ist</span>
          <div class="space-y-2" role="group" aria-label="Wenn eine PZN schon da ist">
            <button type="button" :class="tile(mode === 'skip')" :aria-pressed="mode === 'skip'" :disabled="busy" data-pzn-import-mode="skip" @click="mode = 'skip'">
              <span class="font-semibold">Meine behalten</span>
              <span class="text-sm text-base-content/75">Nur neue PZN werden ergänzt.</span>
            </button>
            <button type="button" :class="tile(mode === 'overwrite')" :aria-pressed="mode === 'overwrite'" :disabled="busy" data-pzn-import-mode="overwrite" @click="mode = 'overwrite'">
              <span class="font-semibold">Aus der Datei übernehmen</span>
              <span class="text-sm text-base-content/75">Vorhandene Einträge bekommen die Werte aus der Datei.</span>
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" class="btn btn-outline min-h-12" :disabled="busy" data-pzn-import-file @click="chooseFile">{{ importing && !urlOpen ? 'Übernehme…' : 'Aus Datei' }}</button>
            <button type="button" class="btn btn-outline min-h-12" :disabled="busy" :aria-expanded="urlOpen" data-pzn-import-url @click="urlOpen = !urlOpen; error = null">Von Adresse</button>
          </div>
          <div v-if="urlOpen" class="space-y-2 rounded-xl bg-base-200 p-3" role="group" aria-label="Von Adresse übernehmen">
            <span class="block text-sm text-base-content/80">
              Nur für <strong>deine eigene, selbst gesammelte</strong> PZN-Bibliothek, die du zum Beispiel in deinem eigenen
              Cloud-Speicher abgelegt hast. Fremde Datenbestände darfst du hier nicht importieren.
            </span>
            <input v-model="urlInput" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" class="input w-full" placeholder="https://…/meine-pzn.json.gz" aria-label="Adresse der eigenen PZN-Bibliothek" :disabled="importing" @keydown.enter.prevent="importFromUrl" />
            <span class="block text-xs text-base-content/75">
              Erlaubt sind .json und .json.gz über https. Die App lädt die Datei erst auf deinen Tipp direkt von dieser
              Adresse; der Betreiber des Servers sieht dabei wie bei jedem Abruf deine IP-Adresse. Die Adresse wird nicht
              gespeichert.
            </span>
            <button type="button" class="btn btn-outline min-h-11 w-full" :disabled="importing" @click="importFromUrl">{{ importing ? 'Lädt…' : 'Laden und übernehmen' }}</button>
          </div>
          <div v-if="importing" role="status" class="space-y-1 rounded-lg bg-base-200 p-2">
            <span class="block text-xs font-medium text-warning">⚠ Bitte das Telefon anlassen und die App geöffnet halten, bis das Übernehmen fertig ist.</span>
            <div v-if="importProgress" class="h-2 w-full overflow-hidden rounded-full bg-base-300" role="progressbar" :aria-valuenow="percentOf(importProgress)" aria-valuemin="0" aria-valuemax="100">
              <div class="h-full rounded-full bg-secondary transition-[width] duration-200 ease-linear" :style="{ width: percentOf(importProgress) + '%' }" />
            </div>
            <progress v-else class="progress w-full" />
            <span class="block text-xs text-base-content/75">{{ importProgress ? `${importProgress.done} von ${importProgress.total} übernommen…` : 'Datei wird geladen…' }}</span>
          </div>
          <input ref="fileInput" type="file" accept=".json,.gz,application/json,application/gzip" class="hidden" @change="onImportFile" />
        </section>

        <p v-if="status" class="text-sm text-success" role="status">{{ status }}</p>
        <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>

        <div class="flex items-start gap-3 rounded-xl bg-base-200 p-3 text-sm">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
          <span>Übernehmen löscht nie etwas: Einträge, die nicht in der Datei stehen, bleiben erhalten. Die Markierung für den Medikationsplan wird mit gesichert; eine ältere Datei ohne Markierung lässt deine Markierungen stehen. Alles bleibt auf diesem Gerät.</span>
        </div>

        <button type="button" class="btn btn-ghost btn-sm min-h-11 px-1 text-error" :disabled="!total || busy" data-pzn-delete-all-open @click="emit('deleteAll')">Gesamte Bibliothek löschen</button>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" tabindex="-1" :disabled="busy" @click="emit('close')"></button>
    </div>
  </Teleport>
</template>
