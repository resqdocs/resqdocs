<script setup lang="ts">
/**
 * Ein Lückentext im Einsatz-Formular: der Text mit seinen Lücken und dem aktuellen Stand. Ein Tipp auf
 * eine Lücke oder auf „Ausfüllen" öffnet das Ausfüll-Fenster. Mit eigenem Text (clozeOwn.ts) steht dieser
 * hier, und „Bearbeiten“ öffnet dasselbe Fenster. Dasselbe Bauteil dient der App und dem „Ausprobieren“ im
 * Online-Editor.
 */
import { computed, inject, ref } from 'vue'
import type { Container } from '@resqdocs/protocol-core/model'
import { clozeGaps } from '@resqdocs/protocol-core/cloze'
import { gapState, clozeSummary } from '@resqdocs/protocol-core/clozeFill'
import { isRequiredOpen } from '@resqdocs/protocol-core/required'
import { clozeOwnOf, ownTextOn, ownTextRequiredOpen } from '@resqdocs/protocol-core/clozeOwn'
import { templateRootKey } from '../../injection.ts'
import { useCaseValues } from '../../useCaseValues.ts'
import { useDependencyHidden } from '../../useDependencies.ts'
import ClozeText from './ClozeText.vue'
import ClozeFillDialog from './ClozeFillDialog.vue'

const props = defineProps<{ node: Container }>()
const rootRef = inject(templateRootKey, null)
const root = computed(() => rootRef?.value ?? null)
const caseValues = useCaseValues()
const dependencyHidden = useDependencyHidden()

const gaps = computed(() => clozeGaps(root.value, props.node).filter((g) => !dependencyHidden.value.has(g.id)))
const openCount = computed(() => gaps.value.filter((g) => gapState(g.node, caseValues.values.value[g.id]) === 'open').length)
// Eigener Text (clozeOwn.ts): die Lücken ruhen; offen ist nur ein leerer Text bei Pflicht-Lücken.
const ownOn = computed(() => ownTextOn(props.node, caseValues.values.value))
const ownText = computed(() => clozeOwnOf(caseValues.values.value[props.node.id])?.text ?? '')
const requiredOpen = computed(() =>
  ownOn.value ? (ownTextRequiredOpen(props.node, caseValues.values.value) ? 1 : 0) : gaps.value.filter((g) => isRequiredOpen(g.node, caseValues.values.value[g.id])).length,
)
const status = computed(() =>
  ownOn.value ? (ownText.value.trim() ? 'Eigener Text' : 'Eigener Text, leer') : clozeSummary(gaps.value.length, openCount.value, requiredOpen.value),
)

const win = ref<InstanceType<typeof ClozeFillDialog> | null>(null)
function open(id?: string): void {
  void win.value?.open(id ?? null)
}
</script>

<template>
  <!-- data-required-open: „zum ersten offenen Pflichtfeld springen" findet auch eine offene Pflicht-Lücke. -->
  <div class="rounded-lg border border-base-300 bg-base-100 p-3" data-cloze :data-required-open="requiredOpen > 0 ? '' : undefined">
    <!-- Eigener Text: steht so im Protokoll; ein Tipp darauf öffnet ihn zum Bearbeiten (wie „Bearbeiten“). -->
    <p v-if="ownOn" class="cursor-pointer whitespace-pre-wrap leading-loose [overflow-wrap:anywhere]" data-cloze-own-text @click="open()">
      <template v-if="ownText.trim()">{{ ownText }}</template><span v-else class="italic text-base-content/75">(leer)</span>
    </p>
    <ClozeText v-else :node="node" :root="root" @pick="open" />
    <div class="mt-2 flex items-center gap-3">
      <p class="min-w-0 flex-1 text-sm" :class="requiredOpen > 0 ? 'font-medium' : 'text-base-content/80'" data-cloze-status><span v-if="ownOn" aria-hidden="true">✎ </span>{{ status }}</p>
      <button v-if="ownOn || gaps.length" type="button" class="btn btn-neutral btn-sm min-h-11 shrink-0" data-cloze-open @click="open()">{{ ownOn ? 'Bearbeiten' : 'Ausfüllen' }}</button>
    </div>
    <ClozeFillDialog ref="win" :node="node" :root="root" />
  </div>
</template>
