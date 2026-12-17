<script setup lang="ts">
/**
 * 3-Zustands-Schalter: Tippen rotiert ✓ (bestätigt/Standard) →
 * ✎ (abweichend/eigen) → − (nicht erhoben) → ✓. Bei required entfällt −.
 * Bewusste UX-Entscheidung; Ersterklärung kommt über den Erklär-Flow.
 */
export type TriState = 'confirmed' | 'custom' | 'excluded'

const props = withDefaults(defineProps<{
  modelValue: TriState
  /** Pflichtpunkt: Zustand 'nicht erhoben' wird nicht angeboten. */
  allowExcluded?: boolean
  /** 'abweichend/eigener Text' (✎) wird angeboten. Bei Select-Feldern ohne allowCustom = false. */
  allowCustom?: boolean
  label: string
}>(), { allowExcluded: true, allowCustom: true })

const emit = defineEmits<{ 'update:modelValue': [v: TriState] }>()

const NEXT: Record<TriState, TriState> = { confirmed: 'custom', custom: 'excluded', excluded: 'confirmed' }
const TITLE: Record<TriState, string> = {
  confirmed: 'bestätigt (Standardwert)',
  custom: 'eigener Wert',
  excluded: 'nicht erhoben - erscheint nicht im Protokolltext',
}

function cycle(): void {
  let next = NEXT[props.modelValue]
  // Nicht angebotene Zustaende ueberspringen (✎ nur bei allowCustom, − nur bei allowExcluded).
  // 'confirmed' ist immer erlaubt -> die Schleife terminiert.
  let guard = 0
  while (((next === 'custom' && !props.allowCustom) || (next === 'excluded' && !props.allowExcluded)) && guard++ < 3) {
    next = NEXT[next]
  }
  emit('update:modelValue', next)
}
</script>

<template>
  <!-- Tippfläche 44 × 44 px (unsichtbar 8 px rundum, after:-inset-2), Aussehen unverändert 28 px (Maintainer 2026-12-16). -->
  <button
    type="button"
    class="relative grid size-7 shrink-0 place-items-center rounded-md border text-base font-bold leading-none after:absolute after:-inset-2 after:content-['']"
    :class="{
      'border-success bg-success text-success-content': modelValue === 'confirmed',
      'border-primary bg-primary text-primary-content': modelValue === 'custom',
      'border-base-300 bg-base-200 text-base-content/75': modelValue === 'excluded',
    }"
    :title="TITLE[modelValue]"
    :aria-label="`${label}: ${TITLE[modelValue]} - tippen wechselt`"
    data-haptic="statusToggle"
    @click="cycle"
  >
    <span v-if="modelValue === 'confirmed'" aria-hidden="true">✓</span>
    <span v-else-if="modelValue === 'custom'" aria-hidden="true">✎</span>
    <span v-else aria-hidden="true">−</span>
  </button>
</template>
