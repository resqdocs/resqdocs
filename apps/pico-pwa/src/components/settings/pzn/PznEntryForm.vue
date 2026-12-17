<script setup lang="ts">
/**
 * Felder eines Eintrags der PZN-Bibliothek: im Vollbild „Eintrag“ (Handy) und rechts neben der Tabelle (ab 640 px).
 * Der Zusatz im Medikationsplan ist ein EIGENER umrandeter Abschnitt mit zwei Feldern zum Antippen, unabhängig von der
 * Kategorie (Maintainer 2026-12-08: nicht in der Kategorie, anklickbar, keine Auswahlliste).
 */
import { computed } from 'vue'
import { PZN_CATEGORIES } from '@/medications/pznCategories'
import { suggestStaerkeFromLabel } from '@/medications/staerkeSuggestion'
import { BLUTVERDUENNUNG_OPTIONS, DIABETES_OPTIONS } from '@resqdocs/protocol-core/functions/medZusatz'
import ChoiceChips from '@resqdocs/protocol-core-ui/components/functions/ChoiceChips.vue'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { INFO } from '@resqdocs/protocol-core-ui/terms'
import type { PznDraft } from './pznDraft'

defineProps<{ pzn: string }>()
const draft = defineModel<PznDraft>({ required: true })

const BV_CHOICES = [{ value: '', label: 'nein' }, ...BLUTVERDUENNUNG_OPTIONS]
const DM_CHOICES = [{ value: '', label: 'nein' }, ...DIABETES_OPTIONS]

function set<K extends keyof PznDraft>(key: K, value: PznDraft[K]): void {
  draft.value = { ...draft.value, [key]: value }
}
const input = (e: Event): string => (e.target as HTMLInputElement).value
// Wirkstärke-Vorschlag aus der Bezeichnung: nur bei leerer Stärke, Übernehmen per Tipp (die Bezeichnung bleibt).
const vorschlag = computed(() => (draft.value.staerke.trim() === '' ? suggestStaerkeFromLabel(draft.value.label) : null))
</script>

<template>
  <div class="space-y-4" data-pzn-form>
    <div class="flex items-center gap-2 rounded-xl bg-base-200 px-3 py-2.5">
      <span class="text-xs text-base-content/75">PZN</span>
      <span class="flex-1 font-mono text-base font-semibold tracking-wide">{{ pzn }}</span>
      <span class="text-xs text-base-content/75">fest</span>
    </div>

    <label class="block space-y-1">
      <span class="block text-sm font-semibold">Wirkstoff</span>
      <input class="input w-full" :value="draft.wirkstoff" placeholder="z. B. Ibuprofen" autocomplete="off" @input="set('wirkstoff', input($event))" />
    </label>
    <div class="space-y-1">
      <label class="block space-y-1">
        <span class="block text-sm font-semibold">Wirkstärke</span>
        <input class="input w-full" :value="draft.staerke" placeholder="z. B. 400 mg" autocomplete="off" data-pzn-staerke @input="set('staerke', input($event))" />
      </label>
      <button v-if="vorschlag" type="button" class="btn btn-ghost btn-sm min-h-11 px-2" @click="set('staerke', vorschlag)">„{{ vorschlag }}“ aus der Bezeichnung übernehmen</button>
    </div>
    <label class="block space-y-1">
      <span class="block text-sm font-semibold">Bezeichnung <span class="font-normal text-base-content/75">(Handelsname)</span></span>
      <input class="input w-full" :value="draft.label" placeholder="z. B. Ibuflam 400" autocomplete="off" @input="set('label', input($event))" />
    </label>
    <label class="block space-y-1">
      <span class="block text-sm font-semibold">Kategorie</span>
      <select class="select w-full" :value="draft.category" @change="set('category', ($event.target as HTMLSelectElement).value)">
        <option value="">keine</option>
        <option v-for="c in PZN_CATEGORIES" :key="c" :value="c">{{ c }}</option>
      </select>
    </label>
    <label class="block space-y-1">
      <span class="block text-sm font-semibold">Bemerkung <span class="font-normal text-base-content/75">(Funktion, Hinweis)</span></span>
      <textarea class="textarea w-full" rows="2" :value="draft.note" placeholder="z. B. Schmerz, Fieber" @input="set('note', input($event))"></textarea>
    </label>

    <!-- Eigener Abschnitt, NICHT die Kategorie: zwei Felder zum Antippen. -->
    <section class="space-y-3 rounded-2xl border border-base-300 p-3" aria-labelledby="pzn-zusatz-title" data-pzn-zusatz>
      <div class="flex items-start gap-1">
        <div class="min-w-0 flex-1 space-y-0.5">
          <h3 id="pzn-zusatz-title" class="text-sm font-bold">Zusatz im Medikationsplan</h3>
          <p class="text-xs text-base-content/75">Eigene Angaben, unabhängig von der Kategorie. Steht das Präparat im Plan, erscheint es in der Zeile „Zusatz“.</p>
        </div>
        <InfoTip :info="INFO.zusatzSection" />
      </div>
      <ChoiceChips label="Blutverdünnung" :options="BV_CHOICES" :model-value="draft.blutverduennung" @update:model-value="set('blutverduennung', $event as PznDraft['blutverduennung'])" />
      <ChoiceChips label="Diabetes" :options="DM_CHOICES" :model-value="draft.diabetes" @update:model-value="set('diabetes', $event as PznDraft['diabetes'])" />
    </section>
    <p class="text-xs text-base-content/75">Nur Angaben zum Präparat, keine Patientendaten.</p>
  </div>
</template>
