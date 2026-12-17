<script setup lang="ts">
/**
 * Zusatz zum Medikationsplan im Einsatz als kompakte Label-Zeile (Maintainer 2026-12-08: „Die App braucht auf wenig
 * Raum sehr viele Infos“, kein großer Block): je eingeschalteter Angabe ein kleines Label „Blutverdünnung ✓“ bzw. „–“,
 * „Diabetes ✓ Typ 2“ bzw. „–“, mit farbigem Punkt (rot Blutverdünnung, blau Diabetes) wie an den Medikamenten.
 * Antippen öffnet ein kleines Fenster mit der Herkunft („wegen …“) und, bei Diabetes, der Wahl des Typs. Der
 * Protokolltext (Bezeichnung, Stelle) bleibt davon unberührt. Diabetes nur aus anderen Antidiabetika (ohne Insulin)
 * ist ein Vorschlag „Diabetes ?“ (Maintainer 2026-12-08): erst die Wahl eines Typs, auch „Typ offen“, bringt ihn in
 * den Protokolltext; das Fenster sagt kurz, warum. Erneutes Antippen des gewählten Typs nimmt die Wahl zurück.
 *
 * Das Fenster ist ein daisyUI-Modal an body (kein natives showModal), damit es über dem Listen-Fenster liegt und der
 * Treffertest von Zurück/Esc (backLayer.ts) es als oberstes findet.
 */
import { computed, ref } from 'vue'
import { DIABETES_TYPEN, diabetesTypNachAntippen, type ZusatzTeile } from '@resqdocs/protocol-core/functions/medZusatz'
import ChoiceChips from './ChoiceChips.vue'

const props = defineProps<{
  teile: ZusatzTeile
  zeigeBv: boolean
  zeigeDm: boolean
  /** Diabetes-Typ des Einsatzes, '' = noch keiner gewählt. */
  diabetesTyp: string
}>()
const emit = defineEmits<{ 'update:diabetesTyp': [typ: string] }>()

const TYP_CHOICES = DIABETES_TYPEN.map((t) => ({ value: t.value, label: t.label }))
/** Typ am Label, nur wenn einer gewählt ist; „Typ offen“ zeigt keinen Zusatz (wie bisher). */
const typKurz = computed(() => (props.diabetesTyp && props.diabetesTyp !== 'offen' ? (DIABETES_TYPEN.find((t) => t.value === props.diabetesTyp)?.label ?? '') : ''))
/** Diabetes nur aus anderen Antidiabetika, noch kein Typ gewählt: Vorschlag „Diabetes ?“, nicht im Protokolltext. */
const dmVorschlag = computed(() => !!props.teile.diabetes && !props.teile.diabetes.bestaetigt)
const dmZeichen = computed(() => (!props.teile.diabetes ? '–' : dmVorschlag.value ? '?' : '✓'))
const dmAria = computed(() => (!props.teile.diabetes ? 'nein' : dmVorschlag.value ? 'Vorschlag, Typ noch nicht gewählt' : `ja${typKurz.value ? `, ${typKurz.value}` : ''}`))
const offen = ref<'bv' | 'dm' | null>(null)
/** Erneutes Antippen des gewählten Typs nimmt die Wahl zurück (Maintainer 2026-12-09): wie vor der Wahl, also ohne
 *  Insulin wieder der Vorschlag „Diabetes ?“ (nicht im Protokolltext). Muster wie die Zeitangabe bei FAST-4D. */
function waehleTyp(typ: string): void {
  emit('update:diabetesTyp', diabetesTypNachAntippen(props.diabetesTyp, typ))
}
</script>

<template>
  <div v-if="zeigeBv || zeigeDm" class="flex flex-wrap items-center gap-x-2" role="group" aria-label="Zusatz" data-zusatz-labels>
    <button
      v-if="zeigeBv"
      type="button"
      class="inline-flex min-h-11 items-center"
      :aria-label="`Blutverdünnung: ${teile.blutverduennung ? 'ja' : 'nein'}. Details`"
      aria-haspopup="dialog"
      data-zusatz-label="bv"
      @click="offen = 'bv'"
    >
      <span class="inline-flex items-center gap-1.5 rounded-full border border-base-300 bg-base-200 px-2.5 py-1 text-xs font-semibold">
        <span class="h-2 w-2 shrink-0 rounded-full bg-error" aria-hidden="true"></span>
        Blutverdünnung <span aria-hidden="true">{{ teile.blutverduennung ? '✓' : '–' }}</span>
      </span>
    </button>
    <button
      v-if="zeigeDm"
      type="button"
      class="inline-flex min-h-11 items-center"
      :aria-label="`Diabetes: ${dmAria}. Details und Typ`"
      aria-haspopup="dialog"
      data-zusatz-label="dm"
      @click="offen = 'dm'"
    >
      <span class="inline-flex items-center gap-1.5 rounded-full border border-base-300 bg-base-200 px-2.5 py-1 text-xs font-semibold">
        <span class="h-2 w-2 shrink-0 rounded-full bg-info" aria-hidden="true"></span>
        Diabetes <span aria-hidden="true">{{ dmZeichen }}</span><span v-if="teile.diabetes && typKurz" class="font-normal">{{ typKurz }}</span>
      </span>
    </button>
  </div>

  <Teleport v-if="offen" to="body">
    <div class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" :aria-label="offen === 'bv' ? 'Blutverdünnung' : 'Diabetes'" data-zusatz-sheet>
      <div class="modal-box space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div class="flex items-center gap-2">
          <span class="h-2.5 w-2.5 shrink-0 rounded-full" :class="offen === 'bv' ? 'bg-error' : 'bg-info'" aria-hidden="true"></span>
          <h3 class="flex-1 text-base font-semibold">{{ offen === 'bv' ? 'Blutverdünnung' : 'Diabetes' }}</h3>
          <button type="button" class="btn btn-ghost btn-sm min-h-11" data-back-close @click="offen = null">Fertig</button>
        </div>
        <template v-if="offen === 'bv'">
          <template v-if="teile.blutverduennung">
            <p class="text-sm font-medium">{{ teile.blutverduennung.text.replace(/^Blutverdünnung: /, '') }}</p>
            <p class="text-xs text-base-content/75" data-zusatz-wegen>wegen {{ teile.blutverduennung.wegen.join(', ') }}</p>
          </template>
          <p v-else class="text-sm text-base-content/75">Kein Medikament im Plan ist als Blutverdünnung markiert.</p>
        </template>
        <template v-else>
          <template v-if="teile.diabetes">
            <p class="text-sm font-medium">{{ dmVorschlag ? 'Diabetes ?' : teile.diabetes.text }}</p>
            <p class="text-xs text-base-content/75" data-zusatz-wegen>wegen {{ teile.diabetes.wegen.join(', ') }}</p>
            <p v-if="!teile.diabetes.insulinpflichtig" class="text-xs text-base-content/75" data-zusatz-dm-warum>
              Antidiabetika wie SGLT2-Hemmer werden auch ohne Diabetes verordnet, z. B. bei Herzinsuffizienz.<template v-if="dmVorschlag"> Erst mit einem Typ steht Diabetes im Protokolltext.</template>
            </p>
            <ChoiceChips label="Typ" :options="TYP_CHOICES" :model-value="diabetesTyp" @update:model-value="waehleTyp" />
          </template>
          <p v-else class="text-sm text-base-content/75">Kein Medikament im Plan ist als Diabetes-Mittel markiert.</p>
        </template>
        <p class="text-xs text-base-content/75">Die Markierung je Medikament kommt aus deiner PZN-Bibliothek oder aus der Karte des Medikaments.</p>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" tabindex="-1" @click="offen = null"></button>
    </div>
  </Teleport>
</template>
