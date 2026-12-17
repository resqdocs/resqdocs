<script setup lang="ts">
/**
 * Einsatz-Komponente der Funktion „Kontakte/Ärzte". Spiegelt das Medikamentenplan-Muster (kompakte Summary-
 * Zeile + Edit-Karte, GENAU EINE offen). Die Karte beginnt bewusst mit der Rolle: Jede
 * Rolle hat ihren eigenen Feldsatz (Arzt: Name/Ort/Telefon/Arztnummer, Kontaktperson: Name/Telefon + zwei
 * Häkchen) - stuende der Arzt-Name vorn, wirkte die Funktion wie eine reine Ärzte-Liste. Eigener Zustand
 * im selben Werte-Store (getRows/setRows) -> Entwurf-Persistenz + DSGVO-Reset gratis.
 *
 * Scan: derselbe BMP-Parser wie der Medikamentenplan (ein Parse liefert Arzt UND Medikamente). Hier ist der
 * AUSSTELLENDE ARZT primaer; existiert auch ein Medikamentenplan im Protokoll, koennen die Medikamente
 * optional mit angelegt werden (Cross-Uebernahme, AerzteReviewSheet).
 */
import { computed, inject, nextTick, ref } from 'vue'
import type { FunctionNode, ArztRow, MedikamenteRow } from '@resqdocs/protocol-core/model'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'
import { useProtocolTree } from '@resqdocs/protocol-core-ui/useProtocolTree'
import { collectFunctionNodes } from '@resqdocs/protocol-core/creator'
import { FUNCTION_REGISTRY, formatArzt, arztRowHasData, medikamentRowHasData } from '@resqdocs/protocol-core/functions/registry'
import { listCaptureKey } from '@resqdocs/protocol-core-ui/injection'
import ConfirmDialog from '@resqdocs/protocol-core-ui/components/ConfirmDialog.vue'
import FunctionFillToggle from '@resqdocs/protocol-core-ui/components/functions/FunctionFillToggle.vue'
import RequiredMark from '@resqdocs/protocol-core-ui/components/RequiredMark.vue'
import { isRequiredOpen } from '@resqdocs/protocol-core/required'
import ListSheet from '@resqdocs/protocol-core-ui/components/functions/ListSheet.vue'
import { focusWhenAttached } from '@resqdocs/protocol-core-ui/focusAttached'

const props = defineProps<{ node: FunctionNode }>()
const caseValues = useCaseValues()
// „Arzt aus Medikationsplan scannen“ steckt die App ein (listCaptureKey); ohne Provider (Browser) kein Scan-Knopf.
const scanSheet = inject(listCaptureKey, null)?.aerzteScanSheet ?? null
// Wurzel der aktiven Einsatz-Vorlage (Singleton) -> Cross-Funktion-Suche, ohne root durchzureichen.
const { einsatzRoot } = useProtocolTree()

const rows = computed<ArztRow[]>(() => caseValues.getRows(props.node.id) as ArztRow[])
const filledCount = computed(() => rows.value.filter((r) => r.name.trim()).length)
const label = computed(() => (props.node.title && props.node.title.trim()) || 'Kontakte/Ärzte')
// Pflicht-Funktion „noch offen": keine Zeilen/kein Freitext/kein Standardtext -> reiner visueller Hinweis.
const isOpen = computed(() => // Funktionen fuehren ihren Status eigenstaendig (state:'function' mit status), nicht ueber den
// Feld-Tri-State. UNO Reverse ist fuer sie deshalb NICHT entschieden - bewusst kein Knoten hier.
isRequiredOpen(props.node, caseValues.get(props.node.id)))
// BEWAHREN: ruhend gemerkter Funktions-Freitext (prevText) -> antippbarer „zurueckholen"-Hinweis. Nie in der Ausgabe.
const preservedText = computed(() => caseValues.getFunctionPrevText(props.node.id))
function restorePreserved(): void {
  caseValues.setFunctionText(props.node.id, caseValues.getFunctionPrevText(props.node.id) || (props.node.default ?? ''))
}
const excluded = computed(() => caseValues.getFunctionStatus(props.node.id, props.node) === 'excluded') // Tri-State (Slice 2): nicht erhoben
// Tri-State (Slice 3): ✎ Freitext - ein eigener Text ersetzt in der Ausgabe die Zeilen (Zeilen bleiben erhalten).
const custom = computed(() => caseValues.getFunctionStatus(props.node.id, props.node) === 'custom')
const customText = computed(() => caseValues.getFunctionText(props.node.id))
function setCustomText(v: string): void {
  caseValues.setFunctionText(props.node.id, v)
}

const editingIndex = ref<number | null>(null)
// Zustand beim OEFFNEN der Karte (wie Medikamentenplan): eine leergeraeumte
// Bestandszeile bleibt rueckfragepflichtig; still loeschen nur die leer geborene ＋-Zeile.
const editingHadData = ref(false)
const editingLabel = ref('')
let focusNext = false
function setEditName(el: unknown): void {
  if (el && focusNext) {
    focusNext = false
    focusWhenAttached(el as HTMLInputElement)
    // Die neue Karte ganz ins Bild holen: Die Knöpfe stehen fest unten (ListSheet, Slot „actions“), sonst lägen
    // Stärke/Hinweis bzw. Telefon unter ihnen.
    requestAnimationFrame(() => (el as HTMLElement).closest?.('[data-list-edit-card]')?.scrollIntoView({ block: 'nearest' }))
  }
}

const summary = (r: ArztRow): string => formatArzt(r) || 'Leerer Eintrag'

/** Kontakt-Rollen (Angehörige/Betreuer): eigener Feldsatz (Name/Telefon + 2 Häkchen, kein Ort/Arztnummer). */
function isKontakt(r: ArztRow): boolean {
  return r.rolle === 'Angehöriger' || r.rolle === 'Betreuer'
}

function setRow(i: number, patch: Partial<ArztRow>): void {
  caseValues.setRows(
    props.node.id,
    rows.value.map((r, j) => (j === i ? { ...r, ...patch } : r)),
  )
}
function removeRow(i: number): void {
  caseValues.setRows(
    props.node.id,
    rows.value.filter((_, j) => j !== i),
  )
  if (editingIndex.value === i) editingIndex.value = null
  else if (editingIndex.value !== null && i < editingIndex.value) editingIndex.value--
}
// Lösch-Schutz: identisches Muster wie im Medikamentenplan — Rückfrage vor Datenverlust,
// still nur die leer geborene Zeile; gemerkt wird das ZEILEN-OBJEKT (indexOf beim Bestätigen, fail-safe).
const pendingRemove = ref<ArztRow | 'all' | null>(null)
function requestRemove(i: number): void {
  const r = rows.value[i]
  if (!r) return
  const freshEmpty = editingIndex.value === i && !editingHadData.value && !arztRowHasData(r)
  if (freshEmpty) removeRow(i)
  else pendingRemove.value = r
}
function clearAll(): void {
  caseValues.setRows(props.node.id, [])
  editingIndex.value = null
}
function requestRemoveAll(): void {
  // Nur Leerzeilen? Nichts zu verlieren -> ohne Rückfrage leeren (konsistent zum Einzel-✕).
  if (rows.value.some(arztRowHasData)) pendingRemove.value = 'all'
  else clearAll()
}
const confirmTitle = computed(() => {
  const p = pendingRemove.value
  if (p === 'all') return 'Alle Kontakte/Ärzte zurücksetzen?'
  const current = p ? formatArzt(p) : ''
  return `„${current || editingLabel.value || 'Eintrag'}“ löschen?`
})
const confirmMessage = computed(() => {
  if (pendingRemove.value !== 'all') return 'Das lässt sich nicht rückgängig machen.'
  const n = rows.value.filter(arztRowHasData).length
  return `${n === 1 ? 'Der erfasste Eintrag wird' : `Alle ${n} erfassten Einträge werden`} gelöscht. Das lässt sich nicht rückgängig machen.`
})
function confirmPendingRemove(): void {
  const p = pendingRemove.value
  pendingRemove.value = null
  if (p === 'all') clearAll()
  else if (p) {
    const i = rows.value.indexOf(p)
    if (i >= 0) removeRow(i)
  }
}
function openEdit(i: number): void {
  editingIndex.value = i
  const r = rows.value[i]
  editingHadData.value = r ? arztRowHasData(r) : false
  editingLabel.value = r ? formatArzt(r) : ''
}
function closeEdit(): void {
  editingIndex.value = null
}
// Die Liste liegt in einem Fenster (ListSheet); im Einsatz steht nur die Ergebnis-Zeile, wie bei den Rechnern.
// Im Fenster schließt eine Karte nicht mehr beim Verlassen des Fokus: Das verschob beim Tipp auf „＋ Eintrag“ den
// Knopf unter dem Finger, der Tipp ging verloren. Sie schließt über „＋ Eintrag“, eine andere Zeile oder „Fertig“.
const sheetOpen = ref(false)
const opener = ref<HTMLButtonElement | null>(null)
/** Text der Zeile: die Einträge so, wie sie im Protokolltext stehen (dieselbe Quelle wie der Renderer). */
const ergebnis = computed(() => FUNCTION_REGISTRY[props.node.functionKind]?.renderBody(caseValues.get(props.node.id), props.node.config) ?? '')
const standardText = computed(() => (props.node.default ?? '').trim())
function openSheet(): void {
  sheetOpen.value = true
}
function closeSheet(): void {
  // Leer gebliebene Zeilen aufräumen (wie „＋ Eintrag“ es tut); Zeilen mit Inhalt bleiben immer.
  if (rows.value.some((r) => !arztRowHasData(r))) caseValues.setRows(props.node.id, rows.value.filter(arztRowHasData))
  editingIndex.value = null
  bmpOpen.value = false
  sheetOpen.value = false
  void nextTick(() => opener.value?.focus({ preventScroll: true })) // Fokus zurück auf die Zeile, von der man kam
}
// Leere Liste: die Knöpfe stehen direkt unter der Zeile, untereinander (Maintainer 2026-11-30). „＋ Eintrag“
// öffnet das Fenster gleich mit einem neuen Eintrag, der Scan startet ohne Umweg über das Fenster.
const leer = computed(() => !rows.value.some(arztRowHasData))
function startAdd(): void {
  openSheet()
  addRow()
}
function addRow(): void {
  const cleaned = rows.value.filter(arztRowHasData) // nur WIRKLICH leere Zeilen aufraeumen
  focusNext = true
  caseValues.setRows(props.node.id, [...cleaned, { name: '' }])
  editingIndex.value = cleaned.length
  editingHadData.value = false // leer geboren -> ✕ darf ohne Rueckfrage aufraeumen
  editingLabel.value = ''
}

// --- BMP-Scan: zieht den ausstellenden Arzt (+ optional die Medikamente in einen vorhandenen Plan) ---
const bmpOpen = ref(false)
function onScanApply(doctor: ArztRow, meds?: MedikamenteRow[]): void {
  const cleaned = rows.value.filter(arztRowHasData)
  caseValues.setRows(props.node.id, [...cleaned, doctor])
  // Cross-Uebernahme: gewaehlte Medikamente an die erste Medikamentenplan-Funktion anhaengen (falls vorhanden).
  if (meds && meds.length) {
    const medNodes = collectFunctionNodes(einsatzRoot.value, 'medikamentenplan')
    if (medNodes.length) {
      const id = medNodes[0].id
      // id ist eine medikamentenplan-Funktion -> ihre rows sind MedikamenteRow (nur MedplanFunction schreibt sie).
      const existing = caseValues.getRows(id) as MedikamenteRow[]
      caseValues.setRows(id, [...existing.filter(medikamentRowHasData), ...meds])
      // Cross-Scan bringt echte Daten -> NUR „nicht erhoben" aufheben. Einen ✎-Freitext NICHT antasten:
      // setFunctionStatus('confirmed') wuerde dessen text stumm verwerfen (Slice 3). rows sind via setRows schon erhalten.
      if (caseValues.getFunctionStatus(id, medNodes[0]) === 'excluded') caseValues.setFunctionStatus(id, 'confirmed')
    }
  }
  editingIndex.value = null
  bmpOpen.value = false
  closeSheet() // Arzt aus dem Plan übernommen: zurück in den Einsatz, wie nach dem Plan-Scan im Medikationsplan
}
</script>

<template>
  <div class="flex flex-col gap-2" :data-required-open="node.required && isOpen ? '' : undefined">
    <!-- flex-wrap: Auf kleinen Handys (320/360 px) rutscht „Zurücksetzen“ in die nächste Zeile, statt aus der Karte zu ragen
         und den Einsatz seitlich verschiebbar zu machen (Prüfung kleine Bildschirme, Build 53). -->
    <div class="flex flex-wrap items-center gap-x-2">
      <!-- Tri-State (Slice 2): ✓ erhoben / − nicht erhoben; bei − entfaellt die Funktion in der Ausgabe. -->
      <FunctionFillToggle :node="node" />
      <span class="min-w-0 text-sm font-semibold">{{ label }}<RequiredMark v-if="node.required" :open="isOpen" /></span>
      <span v-if="!excluded && !custom && filledCount" class="badge badge-neutral badge-sm">{{ filledCount }}</span>
      <button v-if="!excluded && !custom && rows.length" type="button" class="btn btn-ghost btn-sm ml-auto min-h-11 text-error" :aria-label="`Alle zurücksetzen: ${label}`" @click="requestRemoveAll">Alle zurücksetzen</button>
    </div>

    <p v-if="node.required && isOpen" class="pl-9 text-sm text-warning">Pflichtfeld – noch offen</p>


    <!-- nicht erhoben: Zeilen-Verwaltung aus, nur Hinweis. Daten bleiben erhalten und kommen beim Zurueckschalten wieder. -->
    <p v-if="excluded" class="text-right text-xs italic text-base-content/75">nicht erhoben</p>

    <div v-else-if="custom" class="flex flex-col gap-1">
      <!-- Freitext ersetzt in der Ausgabe die Zeilen; vorbelegt mit dem Standardtext, Zeilen bleiben erhalten. -->
      <textarea
        class="textarea textarea-bordered textarea-sm w-full"
        rows="3"
        :value="customText"
        :aria-label="`${label}: Freitext`"
        :placeholder="node.default || 'z. B. Arzt bekannt, Kontakt siehe Akte'"
        @input="setCustomText(($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <p class="text-xs italic text-base-content/75">Freitext — ersetzt im Protokolltext die Einträge. Erfasste Einträge bleiben erhalten.</p>
    </div>

    <template v-else>
    <!-- Ergebnis-Zeile wie bei den Rechnern: zeigt die Einträge wie im Protokolltext; Antippen öffnet das Fenster. -->
    <button
      ref="opener"
      type="button"
      class="flex min-h-11 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
      :aria-label="`${label}: ${ergebnis || standardText || 'noch nichts erfasst'} — eingeben`"
      aria-haspopup="dialog"
      data-list-open
      @click="openSheet"
    >
      <span v-if="ergebnis || standardText" class="min-w-0 flex-1 whitespace-pre-line break-words text-sm">{{ ergebnis || standardText }}</span>
      <span v-else class="min-w-0 flex-1 truncate text-sm italic text-base-content/75">Noch nichts erfasst — antippen zum Eingeben</span>
      <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
    </button>
    <!-- Leere Liste: Knöpfe untereinander direkt unter der Zeile („Arzt aus Medikationsplan scannen“ ist lang). -->
    <div v-if="leer" class="flex flex-col space-y-2" data-list-empty-actions>
      <button type="button" class="btn btn-sm h-auto min-h-11 w-full gap-2 whitespace-normal py-2 leading-tight btn-primary" data-list-empty-add @click="startAdd"><span aria-hidden="true">＋</span> Eintrag</button>
      <button v-if="scanSheet" type="button" class="btn btn-sm h-auto min-h-11 w-full gap-2 whitespace-normal py-2 leading-tight btn-outline" data-list-empty-scan @click="bmpOpen = true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-5 w-5 shrink-0" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" /></svg>
        Arzt aus Medikationsplan scannen
      </button>
    </div>

    <ListSheet v-if="sheetOpen" :title="label" @close="closeSheet">
    <template v-for="(r, i) in rows" :key="i">
      <!-- READ: kompakte Summary-Zeile (Antippen -> bearbeiten) -->
      <button
        v-if="editingIndex !== i"
        type="button"
        class="flex min-h-11 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
        :aria-expanded="false"
        :aria-label="`Eintrag ${i + 1}: ${summary(r)} — bearbeiten`"
        @click="openEdit(i)"
      >
        <span class="min-w-0 flex-1 truncate text-sm">{{ summary(r) }}</span>
        <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
      </button>

      <!-- EDIT: Karte (Ring + Inputs + Fertig) -->
      <div
        v-else
        class="flex flex-col gap-2 rounded-xl border border-primary/40 bg-base-200 p-3 ring-1 ring-primary/20"
        data-list-edit-card
        @keydown.esc.stop="closeEdit"
      >
        <!-- Rolle zuerst: zeigt sofort, dass jede Rolle ihren eigenen Feldsatz hat. „Arzt" ist der Wert
             OHNE Rolle (Datenmodell unveraendert: rolle bleibt leer, Ausgabe ohne Klammerzusatz) und damit
             der Standard jeder neuen Zeile. -->
        <div class="flex items-center gap-2">
          <label class="select select-sm min-w-0 flex-1">
            <span class="label">Rolle</span>
            <select :value="r.rolle ?? ''" aria-label="Rolle" @change="setRow(i, { rolle: (($event.target as HTMLSelectElement).value || undefined) as ArztRow['rolle'] })">
              <option value="">Arzt</option>
              <option value="Hausarzt">Hausarzt</option>
              <option value="Facharzt">Facharzt</option>
              <option value="Angehöriger">Angehöriger</option>
              <option value="Betreuer">Betreuer</option>
            </select>
          </label>
          <button type="button" class="btn btn-ghost btn-sm btn-circle min-h-11 min-w-11 text-error" :aria-label="`${r.name || 'Eintrag ' + (i + 1)} löschen`" @click="requestRemove(i)">✕</button>
        </div>
        <div class="flex gap-2">
          <input
            :ref="setEditName"
            class="input input-sm min-w-0 flex-1 font-medium"
            :value="r.name"
            :placeholder="isKontakt(r) ? 'Name' : 'Arzt / Praxis'"
            :aria-label="`Eintrag ${i + 1} Name`"
            @input="setRow(i, { name: ($event.target as HTMLInputElement).value })"
          />
          <!-- Arzt: Ort; Kontaktperson: Ort entfällt (im Zweifel nicht relevant) -->
          <input v-if="!isKontakt(r)" class="input input-sm w-32 shrink-0" :value="r.ort ?? ''" placeholder="Ort" aria-label="Ort" @input="setRow(i, { ort: ($event.target as HTMLInputElement).value })" />
        </div>
        <div class="flex gap-2">
          <input class="input input-sm min-w-0 flex-1" :value="r.telefon ?? ''" placeholder="Telefon" inputmode="tel" aria-label="Telefon" @input="setRow(i, { telefon: ($event.target as HTMLInputElement).value })" />
          <!-- Arztnummer nur bei Arzt-Rollen (Kontaktperson hat keine) -->
          <input v-if="!isKontakt(r)" class="input input-sm min-w-0 flex-1" :value="r.arztnummer ?? ''" placeholder="Arztnummer" aria-label="Arztnummer" @input="setRow(i, { arztnummer: ($event.target as HTMLInputElement).value })" />
        </div>
        <!-- Kontaktperson: rechtliche Flags. Patientenverfügung = Dokument (§ 1827 BGB, WAS); Vollmacht/
             Betreuung = wer entscheiden darf (Vorsorgevollmacht § 1820 / rechtl. Betreuung § 1814). -->
        <div v-if="isKontakt(r)" class="flex flex-col gap-1">
          <label class="flex min-h-11 items-center gap-2 py-2">
            <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="!!r.patientenverfuegung" aria-label="Patientenverfügung liegt vor" @change="setRow(i, { patientenverfuegung: ($event.target as HTMLInputElement).checked })" />
            <span class="text-sm">Patientenverfügung liegt vor</span>
          </label>
          <label class="flex min-h-11 items-center gap-2 py-2">
            <input type="checkbox" class="checkbox checkbox-sm shrink-0" :checked="!!r.vollmacht" aria-label="Vollmacht oder Betreuung liegt vor" @change="setRow(i, { vollmacht: ($event.target as HTMLInputElement).checked })" />
            <span class="text-sm">Vollmacht/Betreuung liegt vor</span>
          </label>
        </div>
      </div>
    </template>

    <!-- Unterer Zurücksetzen-Button; mb-1 setzt ihn von der Aktionsleiste ab (Proximity, Apple ≥12pt). -->
    <button v-if="rows.length" type="button" class="btn btn-ghost btn-sm mb-1 min-h-11 self-end text-error" :aria-label="`Alle zurücksetzen: ${label}`" @click="requestRemoveAll">Alle zurücksetzen</button>
    <p v-if="!rows.length" class="text-xs italic text-base-content/75">Noch nichts erfasst.</p>

    <template #actions>
      <!-- Aktionsleiste: manuell anlegen + Plan scannen (zieht den ausstellenden Arzt aus dem BMP).
           flex-wrap + whitespace-normal: „Arzt aus Medikationsplan scannen" passt bei grosser Schrift nicht
           neben „Eintrag" - ohne Umbruch wurde die ganze Seite breiter als das Display (Geraetefund).
           shrink + min-w-0: daisyUI setzt .btn auf flex-shrink:0; ohne die beiden bliebe ein einzelner Knopf,
           der allein breiter als die Zeile ist, trotzdem zu breit. -->
      <div class="flex flex-wrap gap-2" data-aktionsleiste>
        <button type="button" class="btn btn-primary btn-sm h-auto min-h-11 min-w-0 shrink grow gap-1 whitespace-normal py-2 leading-tight" @click="addRow"><span aria-hidden="true">＋</span> Eintrag</button>
        <button v-if="scanSheet" type="button" class="btn btn-outline btn-sm h-auto min-h-11 min-w-0 shrink grow gap-2 whitespace-normal py-2 leading-tight" @click="bmpOpen = true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-5 w-5 shrink-0" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" /></svg>
          Arzt aus Medikationsplan scannen
        </button>
      </div>
    </template>
    </ListSheet>

    </template>

    <!-- BEWAHREN: getippter Freitext ruht (Status ✓/−) -> antippbar zum verlustfreien Zurueckholen. UNTER der Eingabe (Maintainer), wie beim Feld. -->
    <button v-if="preservedText" type="button" class="flex min-h-11 items-center gap-1.5 pl-9 text-left text-sm text-info hover:underline" :title="preservedText" @click="restorePreserved">
      <span aria-hidden="true">✎</span>
      <span>Getippter Text gemerkt — zurückholen</span>
    </button>

    <!-- BMP-Scan + Review (teleportet sich selbst) -->
    <component :is="scanSheet" v-if="bmpOpen && scanSheet" @apply="onScanApply" @close="bmpOpen = false" />

    <!-- Lösch-Rückfrage: Einzelzeile mit Daten oder „alle zurücksetzen" (teleportet sich selbst) -->
    <ConfirmDialog
      v-if="pendingRemove !== null"
      :title="confirmTitle"
      :message="confirmMessage"
      :confirm-label="pendingRemove === 'all' ? 'Alle zurücksetzen' : 'Löschen'"
      @confirm="confirmPendingRemove"
      @cancel="pendingRemove = null"
    />
  </div>
</template>
