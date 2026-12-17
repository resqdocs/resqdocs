<script setup lang="ts">
/**
 * Lücken einer Textvorlage im Einsatz ausfüllen. Kein eigenes Fenster: Es ist das Ausfüll-Fenster des Lückentexts
 * (ClozeFillDialog), Lücke für Lücke mit „Weiter“, Freitext als Textfeld, Auswahl zum Antippen. Die Textvorlage wird
 * dafür zu einem Abschnitt mit Lückentext (snippetCloze), der nur in diesem Fenster lebt. Seine Werte stehen in einem
 * eigenen Speicher (provideLocalCaseValues), nicht in den Werten des Einsatzes.
 *
 * Der Aufrufer öffnet mit `open(text, titel)` und bekommt bei „Fertig“ den fertigen Text (`done`), den er wie jeden
 * Textvorlage einsetzt. Leere Lücken stehen darin als „…“. Gleiche Lücken (gleicher Name bzw. gleiche Optionen) fragt
 * das Fenster nur einmal ab und setzt die Antwort an jeder Stelle ein (snippetCloze, Maintainer 2026-12-09).
 */
import { nextTick, ref, shallowRef } from 'vue'
import type { Container, FieldFill } from '@resqdocs/protocol-core/model'
import { fillSnippet, snippetAnswers, snippetCloze, snippetStartValues } from '@resqdocs/protocol-core/snippetGaps'
import { provideLocalCaseValues } from '../../useCaseValues.ts'
import ClozeFillDialog from '../cloze/ClozeFillDialog.vue'

const emit = defineEmits<{ done: [text: string] }>()

const values = ref<Record<string, FieldFill>>({})
provideLocalCaseValues(values)

const node = shallowRef<Container | null>(null)
let source = ''
const win = ref<InstanceType<typeof ClozeFillDialog> | null>(null)

async function open(text: string, title = ''): Promise<void> {
  source = text
  discard = false
  const n = snippetCloze(text, title)
  values.value = snippetStartValues(n)
  node.value = n
  await nextTick()
  await win.value?.open()
}
// „Abbrechen“ im Kopf (Maintainer 2026-12-08): schließt, ohne einzufügen; die Antworten verfallen. Rand, Zurück und
// Escape fügen ein wie „Fertig“ (wie beim Lückentext, nichts geht verloren).
let discard = false
function cancel(close: () => Promise<void>): void {
  discard = true
  void close()
}
function onClose(): void {
  const n = node.value
  if (!n) return
  const text = fillSnippet(source, snippetAnswers(n, values.value))
  const keep = !discard
  discard = false
  node.value = null
  values.value = {}
  if (keep) emit('done', text)
}
defineExpose({ open })
</script>

<template>
  <ClozeFillDialog v-if="node" ref="win" :node="node" :root="node" snippet @close="onClose">
    <template #head="{ close }">
      <button type="button" class="btn btn-ghost btn-sm min-h-11 shrink-0 px-2" data-snippet-fill-cancel @click="cancel(close)">Abbrechen</button>
    </template>
  </ClozeFillDialog>
</template>
