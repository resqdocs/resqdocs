<script setup lang="ts">
/** 2-stufiger Status eines Containers im Einsatz: ✓ erhoben / − nicht erhoben (excluded).
 *  Gleiche schlichte Optik wie TriStateToggle (size-7 rounded-md Button), nur 2 Zustaende.
 *  @click.stop.prevent, damit ein Tipp in einer collapse-summary nicht das Einklappen ausloest. */
import { nodeLabel } from '@resqdocs/protocol-core-ui/nodeLabel'
import { computed } from 'vue'
import type { Container } from '@resqdocs/protocol-core/model'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'

const props = defineProps<{ node: Container }>()
const caseValues = useCaseValues()

const excluded = computed(() => caseValues.get(props.node.id, props.node).state === 'excluded')
const label = computed(() => nodeLabel(props.node))

function toggle(): void {
  caseValues.toggleExcluded(props.node.id, props.node)
}
</script>

<template>
  <!-- Tippfläche 44 × 44 px (unsichtbar 8 px rundum, after:-inset-2), Aussehen unverändert 28 px (Maintainer 2026-12-16). -->
  <button
    type="button"
    class="relative grid size-7 shrink-0 place-items-center rounded-md border text-base font-bold leading-none after:absolute after:-inset-2 after:content-['']"
    :class="excluded ? 'border-[var(--rd-control-border)] bg-base-200 text-base-content/75' : 'border-[var(--rd-control-border)] bg-base-100 text-base-content/75'"
    :title="excluded ? 'nicht erhoben' : 'erhoben'"
    :aria-label="`${label}: ${excluded ? 'nicht erhoben' : 'erhoben'} - tippen wechselt`"
    data-haptic="statusToggle"
    @click.stop.prevent="toggle"
  >
    <span aria-hidden="true">{{ excluded ? '−' : '✓' }}</span>
  </button>
</template>
