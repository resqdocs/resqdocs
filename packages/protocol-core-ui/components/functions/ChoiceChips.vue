<script setup lang="ts">
/**
 * Anklickbare Auswahl (eine Option) als Knöpfe zum Antippen statt Auswahlliste: Zusatz im Medikationsplan
 * (Blutverdünnung, Diabetes, Diabetes-Typ) im Einsatz und in der PZN-Bibliothek (Maintainer 2026-12-08: „anklickbar
 * als Feld“, keine Dropdowns). Bauart wie die Seiten-Wahl bei PERRLA: gewählt `btn-neutral` (nie `btn-primary`),
 * sonst `btn-outline`; Trefferfläche mindestens 44 px; die Knöpfe brechen um, statt die Seite zu verbreitern.
 */
defineProps<{
  label: string
  options: readonly { value: string; label: string }[]
  modelValue: string
  /** Beschriftung über den Knöpfen ausblenden (steht schon daneben). */
  hideLabel?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <div class="space-y-1" role="group" :aria-label="label" data-choice-chips>
    <span v-if="!hideLabel" class="block text-xs font-medium text-base-content/75">{{ label }}</span>
    <div class="flex flex-wrap gap-1.5">
      <button
        v-for="o in options"
        :key="o.value"
        type="button"
        class="btn btn-sm h-auto min-h-11 min-w-11 px-3 py-1 font-normal leading-tight whitespace-normal"
        :class="modelValue === o.value ? 'btn-neutral' : 'btn-outline border-base-300'"
        :aria-pressed="modelValue === o.value"
        @click="emit('update:modelValue', o.value)"
      >
        {{ o.label }}
      </button>
    </div>
  </div>
</template>
