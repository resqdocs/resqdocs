<script setup lang="ts">
/** Eine Bedingung bearbeiten: „im Auswahlfeld X ist eine dieser Optionen gewaehlt" (oder ein eigener Text,
 *  „individuell“), verneint „... keine davon“ (`notOptions`). Geteilt von den Regeln fuer das Erscheinen und
 *  fuer den abhaengigen Standardwert (ContainerProperties). */
import { computed } from 'vue'
import type { Condition, Container, Field } from '@resqdocs/protocol-core/model'
import { findNode } from '@resqdocs/protocol-core/creator'
import { guardedCondition, realOptions } from '@resqdocs/protocol-core/dependencies'
import InfoTip from './InfoTip.vue'
import { INFO } from '../terms.ts'

const props = defineProps<{
  root: Container
  condition: Condition
  /** Felder, die als Quelle erlaubt sind (ohne Kreis). Das gesetzte Feld wird immer mit angeboten. */
  choices: Field[]
  /** Ueberschrift ueber den Optionen, z. B. „Trifft zu, wenn eine davon gewählt ist" */
  optionsLabel: string
  /** Dieselbe Ueberschrift verneint, z. B. „Trifft zu, wenn keine davon gewählt ist" */
  notOptionsLabel: string
}>()
const emits = defineEmits<{ update: [condition: Condition] }>()
/** Jede Änderung mit dem Platzhalter für ältere Apps ablegen (guardedCondition). */
const emit = (event: 'update', condition: Condition): void => emits(event, guardedCondition(condition))

const label = (f: Field): string => f.title?.trim() || f.id
const source = computed<Field | null>(() => {
  const found = props.condition.fieldId ? findNode(props.root, props.condition.fieldId) : null
  return found && found.type === 'field' && found.options?.some((o) => o !== '') ? found : null
})
const sourceOptions = computed<string[]>(() => [...new Set((source.value?.options ?? []).filter((o) => o !== ''))])
/** Verneint („ist nicht“)? Dann stehen die angekreuzten Optionen in `notOptions`, `options` bleibt leer. */
const negated = computed(() => Array.isArray(props.condition.notOptions))
const ticked = computed<string[]>(() => (negated.value ? props.condition.notOptions ?? [] : realOptions(props.condition)))
/** Angekreuzte Optionen, die es im Feld nicht mehr gibt (umbenannt oder geloescht). */
const stale = computed<string[]>(() => ticked.value.filter((o) => !sourceOptions.value.includes(o)))
const fieldChoices = computed<Field[]>(() => {
  const s = source.value
  return s && !props.choices.some((f) => f.id === s.id) ? [s, ...props.choices] : props.choices
})

function without(c: Condition, ...keys: ('custom' | 'notOptions')[]): Condition {
  const out = { ...c }
  for (const k of keys) delete out[k]
  return out
}
function withTicked(list: string[]): Condition {
  return negated.value ? { ...props.condition, options: [], notOptions: list } : { ...props.condition, options: list }
}
function setField(fieldId: string): void {
  // anderes Feld, andere Optionen: Auswahl beginnt neu, die Verneinung bleibt
  emit('update', { ...without(props.condition, 'custom', 'notOptions'), fieldId, options: [], ...(negated.value ? { notOptions: [] } : {}) })
}
function setNegated(on: boolean): void {
  const rest = without(props.condition, 'notOptions')
  emit('update', on ? { ...rest, options: [], notOptions: realOptions(props.condition) } : { ...rest, options: [...(props.condition.notOptions ?? [])] })
}
/** „individuell“ (eigener Text) als Zustand der Bedingung - angeboten, wenn das Feld „individuell“ erlaubt
 *  oder die Bedingung es schon enthält (dann bleibt es abwählbar, auch wenn das Feld es nicht mehr erlaubt). */
const offerCustom = computed(() => !!source.value && (source.value.allowCustom === true || props.condition.custom === true))
function toggleCustom(on: boolean): void {
  const rest = without(props.condition, 'custom')
  emit('update', on ? { ...rest, custom: true } : rest)
}
function toggle(option: string, on: boolean): void {
  const chosen = new Set(ticked.value.filter((o) => o !== option))
  if (on) chosen.add(option)
  // Reihenfolge wie im Feld; Optionen, die es dort nicht mehr gibt, bleiben hinten stehen, bis man sie abwaehlt.
  emit('update', withTicked([...sourceOptions.value.filter((o) => chosen.has(o)), ...[...chosen].filter((o) => !sourceOptions.value.includes(o))]))
}
</script>

<template>
  <div class="space-y-2">
    <p v-if="!source" role="alert" class="flex items-start gap-1 text-sm text-error">
      <span aria-hidden="true">⚠</span>
      <span>Dieses Feld gibt es nicht mehr oder es hat keine Auswahl-Optionen mehr. Die Bedingung wirkt nicht.</span>
    </p>
    <fieldset class="fieldset">
      <legend class="fieldset-legend">Feld</legend>
      <select class="select w-full" :value="source ? condition.fieldId : ''" aria-label="Feld der Bedingung" @change="setField(($event.target as HTMLSelectElement).value)">
        <option v-if="!source" value="" disabled>Feld wählen …</option>
        <option v-for="f in fieldChoices" :key="f.id" :value="f.id">{{ label(f) }}</option>
      </select>
    </fieldset>
    <label v-if="source" class="flex w-full cursor-pointer items-center gap-2 py-0" data-condition-not>
      <input type="checkbox" class="toggle toggle-sm shrink-0" :checked="negated" @change="setNegated(($event.target as HTMLInputElement).checked)" />
      <span class="text-sm">Verneinen <span class="text-base-content/75">(„ist nicht“)</span></span>
      <InfoTip :info="INFO.conditionNot" class="ml-auto" />
    </label>
    <fieldset v-if="source" class="fieldset">
      <legend class="fieldset-legend">{{ negated ? notOptionsLabel : optionsLabel }}</legend>
      <label v-for="o in sourceOptions" :key="o" class="flex min-h-9 cursor-pointer items-center gap-2 py-0.5">
        <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="ticked.includes(o)" @change="toggle(o, ($event.target as HTMLInputElement).checked)" />
        <span class="text-sm">{{ o }}</span>
      </label>
      <label v-for="o in stale" :key="'alt-' + o" class="flex min-h-9 cursor-pointer items-center gap-2 py-0.5 text-error">
        <input type="checkbox" class="checkbox checkbox-sm shrink-0" checked @change="toggle(o, false)" />
        <span class="text-sm">{{ o }} <span class="text-xs">(gibt es im Feld nicht mehr)</span></span>
      </label>
      <label v-if="offerCustom" class="flex min-h-9 cursor-pointer items-center gap-2 border-t border-base-300 pt-1.5 pb-0.5" data-condition-custom>
        <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="condition.custom === true" @change="toggleCustom(($event.target as HTMLInputElement).checked)" />
        <span class="text-sm"><i>„individuell“</i> (eigener Text, auch aus einer Option weitergeschrieben)</span>
      </label>
      <p v-if="!ticked.length && condition.custom !== true" class="text-xs text-warning">Noch keine Option gewählt: Die Bedingung wirkt erst mit mindestens einer.</p>
    </fieldset>
  </div>
</template>
