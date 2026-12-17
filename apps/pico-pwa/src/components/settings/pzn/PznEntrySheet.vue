<script setup lang="ts">
/**
 * Eintrag der PZN-Bibliothek im Vollbild (Handy): Antippen in der Liste öffnet ihn. Oben ✕ (verwerfen, bei Änderungen
 * mit Rückfrage) und „Fertig“ (speichert). Unten „Eintrag löschen“ (Rückfrage übernimmt die Seite).
 * Zurück (Android) läuft über ✕ (data-back-close, backLayer.ts).
 */
import { computed, ref } from 'vue'
import ConfirmDialog from '@resqdocs/protocol-core-ui/components/ConfirmDialog.vue'
import { useFullscreenKeyboard } from '@resqdocs/protocol-core-ui/fullscreenKeyboard'
import PznEntryForm from './PznEntryForm.vue'
import { draftChanged, draftOf, entryTitle, type PznDraft } from './pznDraft'
import type { PznEntry } from '@/medications/pznLibrary'

const props = defineProps<{ entry: PznEntry; isNew?: boolean }>()
const emit = defineEmits<{ save: [draft: PznDraft]; close: []; delete: [] }>()

const start = draftOf(props.isNew ? { ...props.entry } : props.entry)
const draft = ref<PznDraft>({ ...start })
const changed = computed(() => props.isNew || draftChanged(draft.value, start))
const title = computed(() => entryTitle({ pzn: props.entry.pzn, ...draft.value }))
const { covered } = useFullscreenKeyboard()

const askDiscard = ref(false)
function requestClose(): void {
  if (!props.isNew && changed.value) askDiscard.value = true
  else emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[36] flex flex-col bg-base-100" role="dialog" aria-modal="true" :aria-label="title" data-pzn-entry-sheet>
      <!-- Kopf wie die Listen-Fenster der App (ListSheet): Titel, rechts „Fertig“; links ✕ zum Verwerfen. -->
      <header class="flex shrink-0 items-center gap-2 border-b border-base-300 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <button type="button" class="btn btn-ghost btn-circle -ml-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Verwerfen" data-back-close @click="requestClose">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{{ isNew ? 'Neuer Eintrag' : title }}</h2>
        <button type="button" class="btn btn-primary btn-sm min-h-11 shrink-0" data-pzn-entry-done @click="emit('save', draft)">Fertig</button>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4" :class="covered ? 'pb-4' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'">
        <PznEntryForm v-model="draft" :pzn="entry.pzn" />
        <button v-if="!isNew" type="button" class="btn btn-ghost btn-sm mt-4 min-h-11 px-1 text-error" data-pzn-entry-delete @click="emit('delete')">Eintrag löschen</button>
      </div>
    </div>
    <ConfirmDialog
      v-if="askDiscard"
      title="Änderungen verwerfen?"
      message="Die Änderungen an diesem Eintrag werden nicht gespeichert."
      confirm-label="Verwerfen"
      @confirm="askDiscard = false; emit('close')"
      @cancel="askDiscard = false"
    />
  </Teleport>
</template>
