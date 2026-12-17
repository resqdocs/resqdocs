<script setup lang="ts">
/**
 * „Wirkstärke nachtragen“: Einträge ohne Wirkstärke der Reihe nach, ein Eintrag je Bildschirm. Enter auf der Tastatur
 * speichert und springt weiter; „Überspringen“ lässt den Eintrag unverändert. Vorschlag aus der Bezeichnung per Tipp.
 * Die Liste kommt seitenweise aus dem Backend (SQL-Filter staerke = ''), nie die ganze Menge im Speicher.
 * Zurück (Android) und ✕ beenden (data-back-close).
 */
import { computed, onMounted, ref, watch } from 'vue'
import { usePznLibrary } from '@/medications/usePznLibrary'
import { suggestStaerkeFromLabel } from '@/medications/staerkeSuggestion'
import { entryName, type PznEntry } from '@/medications/pznLibrary'
import { useFullscreenKeyboard } from '@resqdocs/protocol-core-ui/fullscreenKeyboard'
import { focusWhenAttached } from '@resqdocs/protocol-core-ui/focusAttached'

const emit = defineEmits<{ close: [changed: boolean] }>()
const lib = usePznLibrary()
const { covered } = useFullscreenKeyboard()

const total = ref(0)
const done = ref(0) // gespeichert oder übersprungen
const skipped = ref(0) // übersprungene bleiben in der SQL-Menge vorn: Offset
const cur = ref<PznEntry | null>(null)
const value = ref('')
const loading = ref(true)
const error = ref<string | null>(null)
let changed = false
const field = ref<HTMLInputElement | null>(null)
// Fokus ins Stärke-Feld, sobald es da ist; beim Weiterspringen bleibt es dasselbe Feld (Tastatur bleibt offen).
watch(field, (el) => {
  if (el) focusWhenAttached(el)
})

async function loadNext(): Promise<void> {
  loading.value = true
  try {
    const [next] = await lib.page({ offset: skipped.value, limit: 1, missingStaerke: true })
    cur.value = next ?? null
    value.value = ''
    error.value = null
  } catch {
    error.value = 'Die Bibliothek ist gerade nicht lesbar.'
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  try {
    total.value = await lib.countMissingStaerke()
  } catch {
    total.value = 0
  }
  await loadNext()
})

const vorschlag = computed(() => (cur.value && value.value.trim() === '' ? suggestStaerkeFromLabel(cur.value.label) : null))
const position = computed(() => Math.min(done.value + 1, Math.max(total.value, 1)))
const percent = computed(() => (total.value ? Math.round((Math.min(done.value, total.value) / total.value) * 100) : 0))
const sub = computed(() => (cur.value ? [cur.value.label && cur.value.label !== entryName(cur.value) ? cur.value.label : '', `PZN ${cur.value.pzn}`].filter(Boolean).join(' · ') : ''))

let busy = false
async function save(): Promise<void> {
  const e = cur.value
  if (!e || busy) return
  const v = value.value.trim()
  if (!v) return skip()
  busy = true
  try {
    await lib.setStaerke(e.pzn, v)
    changed = true
    done.value++
    await loadNext() // der gepflegte Eintrag fällt aus der Menge, der nächste rückt an dieselbe Stelle
  } catch (err) {
    error.value = `Speichern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy = false
  }
}
async function skip(): Promise<void> {
  if (!cur.value || busy) return
  busy = true
  try {
    skipped.value++
    done.value++
    await loadNext()
  } finally {
    busy = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[36] flex flex-col bg-base-100" role="dialog" aria-modal="true" aria-label="Wirkstärke nachtragen" data-pzn-nachtragen>
      <!-- Kopf wie die Listen-Fenster der App (ListSheet). -->
      <header class="flex shrink-0 items-center gap-2 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <button type="button" class="btn btn-ghost btn-circle -ml-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Beenden" data-back-close @click="emit('close', changed)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <h2 class="min-w-0 flex-1 truncate text-base font-semibold">Wirkstärke nachtragen</h2>
        <span v-if="cur" class="shrink-0 text-xs text-base-content/75" data-pzn-nachtragen-progress>{{ position.toLocaleString('de-DE') }} von {{ total.toLocaleString('de-DE') }}</span>
      </header>
      <div class="h-1 shrink-0 bg-base-300" aria-hidden="true"><div class="h-full bg-secondary transition-[width] duration-200" :style="{ width: percent + '%' }"></div></div>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5">
        <template v-if="cur">
          <div class="space-y-1">
            <p class="text-[22px] font-bold leading-tight">{{ entryName(cur) || `PZN ${cur.pzn}` }}</p>
            <p class="text-sm text-base-content/75">{{ sub }}</p>
          </div>
          <label class="block space-y-1">
            <span class="block text-sm font-semibold">Wirkstärke</span>
            <input
              ref="field"
              v-model="value"
              class="input input-lg w-full"
              placeholder="z. B. 5 mg"
              autocomplete="off"
              enterkeyhint="next"
              data-pzn-nachtragen-input
              @keydown.enter.prevent="save"
            />
          </label>
          <div v-if="vorschlag" class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-base-content/75">Aus der Bezeichnung:</span>
            <button type="button" class="btn btn-outline btn-sm min-h-11" @click="value = vorschlag ?? ''">{{ vorschlag }} übernehmen</button>
          </div>
          <p class="text-sm text-base-content/75">Enter auf der Tastatur speichert und springt zum nächsten Eintrag. Überspringen lässt den Eintrag unverändert.</p>
        </template>
        <p v-else-if="loading" class="text-sm text-base-content/75">Lädt…</p>
        <div v-else class="space-y-2" role="status" data-pzn-nachtragen-fertig>
          <p class="text-lg font-semibold">{{ done ? 'Fertig.' : 'Alle Einträge haben eine Wirkstärke.' }}</p>
          <p v-if="skipped" class="text-sm text-base-content/75">{{ skipped === 1 ? '1 Eintrag übersprungen.' : `${skipped} Einträge übersprungen.` }}</p>
        </div>
        <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
      </div>

      <div class="grid shrink-0 grid-cols-2 gap-2.5 border-t border-base-300 px-4 pt-3" :class="covered ? 'pb-3' : 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]'">
        <template v-if="cur">
          <button type="button" class="btn btn-outline min-h-12" :disabled="loading" @click="skip">Überspringen</button>
          <button type="button" class="btn btn-primary min-h-12" :disabled="loading" data-pzn-nachtragen-save @click="save">Speichern &amp; weiter</button>
        </template>
        <button v-else type="button" class="btn btn-primary col-span-2 min-h-12" @click="emit('close', changed)">Zur Liste</button>
      </div>
    </div>
  </Teleport>
</template>
