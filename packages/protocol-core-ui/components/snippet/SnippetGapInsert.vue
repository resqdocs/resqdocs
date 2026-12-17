<script setup lang="ts">
/**
 * Kleines Fenster „Lücke einfügen“ beim Schreiben einer Textvorlage: Art der Lücke (Freitext mit Bezeichnung oder
 * Auswahl mit einer Option je Zeile) und darunter, wie die Lücke im Text steht. „Einfügen“ liefert die Lücke
 * ({{Grund}} bzw. {{ja|nein}}); der Aufrufer setzt sie an der Schreibmarke ein. Sichtbarkeit per v-if beim Aufrufer.
 *
 * Lage: In der App öffnet es aus dem großen Textfeld (LongTextDialog, natives Fenster mit showModal). Was an body
 * hängt, läge dort hinter der obersten Ebene des Browsers; deshalb bleibt es ohne `teleport` an Ort und Stelle im
 * Fenster, die ⓘ ebenso. Im Online-Editor (kein natives Fenster darüber) hängt es mit `teleport` an body.
 * Zurück und Escape schließen über „Abbrechen“ (data-back-close, backLayer.ts); Escape nur, wenn es zuoberst liegt.
 */
import { computed, nextTick, onMounted, ref } from 'vue'
import { choiceGapToken, textGapToken } from '@resqdocs/protocol-core/snippetGaps'
import { escapeIfTop } from '../../backLayer.ts'
import { INFO } from '../../terms.ts'
import InfoTip from '../InfoTip.vue'

const props = defineProps<{ teleport?: boolean }>()
const emit = defineEmits<{ insert: [token: string]; cancel: [] }>()

const kind = ref<'text' | 'choice'>('text')
const label = ref('')
const options = ref('')
const token = computed(() => (kind.value === 'text' ? textGapToken(label.value) : choiceGapToken(options.value)))

const layer = ref<HTMLElement | null>(null)
const labelInput = ref<HTMLInputElement | null>(null)
const optionsInput = ref<HTMLTextAreaElement | null>(null)
async function focusField(): Promise<void> {
  await nextTick()
  ;(kind.value === 'text' ? labelInput.value : optionsInput.value)?.focus({ preventScroll: true })
}
function setKind(k: 'text' | 'choice'): void {
  kind.value = k
  void focusField()
}
onMounted(() => void focusField())

function insert(): void {
  if (token.value) emit('insert', token.value)
}
function cancel(): void {
  emit('cancel')
}
</script>

<template>
  <Teleport to="body" :disabled="!props.teleport">
    <!-- Oben am Rand (am Handy liegt unten die Tastatur), ab sm mittig. z-[1000]: über daisyUI-Fenstern (z-999). -->
    <div
      ref="layer"
      class="fixed inset-0 z-[1000] flex items-start justify-center bg-black/40 px-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:items-center sm:pt-0"
      role="dialog"
      aria-modal="true"
      aria-label="Lücke einfügen"
      data-snippet-gap-window
      @keydown="escapeIfTop($event, layer, cancel)"
    >
      <button type="button" class="absolute inset-0 cursor-default" aria-label="Abbrechen" tabindex="-1" @click="cancel"></button>
      <div class="relative w-full max-w-sm space-y-3 rounded-box bg-base-100 p-4 text-base-content shadow-xl">
        <div class="flex items-center gap-2">
          <h3 class="min-w-0 flex-1 text-base font-semibold">Lücke einfügen</h3>
          <InfoTip :info="INFO.snippetGaps" :in-place="!props.teleport" />
        </div>
        <div class="join w-full" role="group" aria-label="Art der Lücke">
          <button type="button" class="btn join-item btn-sm min-h-11 flex-1" :class="kind === 'text' ? 'btn-neutral' : ''" :aria-pressed="kind === 'text'" data-gap-kind="text" @click="setKind('text')">Freitext</button>
          <button type="button" class="btn join-item btn-sm min-h-11 flex-1" :class="kind === 'choice' ? 'btn-neutral' : ''" :aria-pressed="kind === 'choice'" data-gap-kind="choice" @click="setKind('choice')">Auswahl</button>
        </div>
        <label v-if="kind === 'text'" class="block space-y-1">
          <span class="block text-sm">Bezeichnung</span>
          <input ref="labelInput" v-model="label" type="text" class="input w-full text-base" placeholder="z. B. Grund" enterkeyhint="done" data-gap-label @keydown.enter.prevent="insert" />
        </label>
        <label v-else class="block space-y-1">
          <span class="block text-sm">Optionen, eine je Zeile</span>
          <textarea ref="optionsInput" v-model="options" rows="4" class="textarea w-full text-base" placeholder="ja&#10;nein&#10;unklar" data-gap-options></textarea>
        </label>
        <p class="text-sm text-base-content/80 [overflow-wrap:anywhere]" data-gap-preview>
          <template v-if="token">Im Text: <span class="font-mono">{{ token }}</span></template>
          <template v-else-if="kind === 'text'">Bezeichnung eingeben.</template>
          <template v-else>Mindestens zwei Optionen eingeben.</template>
        </p>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-ghost btn-sm min-h-11" data-back-close @click="cancel">Abbrechen</button>
          <button type="button" class="btn btn-primary btn-sm min-h-11" :disabled="!token" data-gap-insert @click="insert">Einfügen</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
