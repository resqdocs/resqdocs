<script setup lang="ts">
/**
 * Durchsuchbare Optionsliste fuer LANGE Auswahlfelder im Einsatz - ab OPTION_SEARCH_MIN Optionen,
 * fuer Einfach- UND Mehrfachauswahl gleich (bewusste Entscheidung). Die Suche filtert nur die Anzeige; der Wert
 * aendert sich ausschliesslich durch Antippen einer Option.
 *
 * Im Einsatz steht eine Zeile mit der Auswahl (wie bei Medikationsplan und Kontakten); ein Tipp oeffnet die Liste
 * ueber den ganzen Bildschirm (Maintainer 2026-11-30 nach bedienbarer Vorschau: „große Auswahl mit der Suche unten
 * besser"). Das Suchfeld steht standardmaessig unten ueber der Tastatur, in den Einstellungen nach oben stellbar
 * (settings.optionSearchPosition). Quellen: docs/sources.md („Große Auswahl: Liste über den ganzen Bildschirm").
 *
 * Suchsemantik = gemeinsamer Such-Kern (wie die Medikamentensuche): Teiltreffer, `*`, Anfangstreffer
 * zuerst - die Nummer vom Pieper steht oben. Bei Mehrfachauswahl stehen gewaehlte Optionen oben; Ankreuzen laesst die
 * Suche markiert stehen (weiter ankreuzen aus denselben Treffern oder lostippen fuer die naechste Nummer).
 *
 * Das Fenster ist immer im DOM (hidden) und wird im Klick-Handler direkt am DOM eingeblendet: Nur wenn der Fokus
 * im SELBEN Tipp im Suchfeld landet, oeffnet iOS die Tastatur. Kein natives <dialog>/showModal(): Rueckfragen
 * und weitere Fenster muessen darueber liegen koennen (wie ListSheet).
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { visibleOptions } from '@resqdocs/protocol-core/textSearch'
import { useFullscreenKeyboard } from '@resqdocs/protocol-core-ui/fullscreenKeyboard'
import { escapeIfTop } from '@resqdocs/protocol-core-ui/backLayer'
import { useStorage } from '@/storage/useStorage'
import SelectionRank from '@resqdocs/protocol-core-ui/components/SelectionRank.vue'

const props = defineProps<{
  options: readonly string[]
  label: string
  /** Text im geschlossenen Zustand (aktuelle Auswahl). */
  summary: string
  multiple?: boolean
  /** Mehrfachauswahl: gewaehlte Optionen. */
  selected?: readonly string[]
  /** Mehrfachauswahl mit „Reihenfolge wie angeklickt“: Stelle jeder gewaehlten Option im Protokolltext (Nummern-Marke). */
  ranks?: ReadonlyMap<string, number>
  /** Einfachauswahl: gewaehlte Option. */
  selectedOption?: string | null
  required?: boolean
  /** Gesetzt = fester Eintrag unter der Liste (z. B. „individuell"), unabhaengig von Suche und Scrollstand
   *  immer sichtbar. Antippen meldet `custom` und schliesst die Liste. */
  customLabel?: string
}>()
const emit = defineEmits<{ toggle: [opt: string]; pick: [opt: string]; custom: [] }>()

const { settings } = useStorage()
const searchAtTop = computed(() => settings.optionSearchPosition === 'top')

const win = ref<HTMLElement | null>(null)
const opener = ref<HTMLButtonElement | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const query = ref('')
const isOpen = ref(false)
const kb = useFullscreenKeyboard()
const { covered, boxStyle, dialogStyle } = kb

const selectedSet = computed(() => (props.multiple ? new Set(props.selected ?? []) : undefined))
const visible = computed(() => visibleOptions(props.options, query.value, selectedSet.value))
const chosenVisible = computed(() => (props.multiple ? visible.value.filter((o) => selectedSet.value?.has(o)) : []))
// Eben abgehakte Optionen bleiben bis zum nächsten Suchwechsel stehen, auch wenn sie nicht zur Suche passen: Sonst
// verschwände eine versehentlich abgehakte Option aus dem Bild und man müsste sie neu suchen.
const unticked = ref<readonly string[]>([])
const restVisible = computed(() => {
  if (!props.multiple) return visible.value
  const rest = visible.value.filter((o) => !selectedSet.value?.has(o))
  const kept = unticked.value.filter((o) => !selectedSet.value?.has(o) && !rest.includes(o))
  return kept.length ? [...kept, ...rest] : rest
})
watch(query, () => {
  unticked.value = []
})
const hasSummary = computed(() => props.summary !== '' && props.summary !== 'auswählen …')

function open(): void {
  const w = win.value
  if (!w) return
  kb.prepare()
  w.hidden = false // direkt am DOM: das Feld ist beim focus() schon sichtbar
  searchInput.value?.focus({ preventScroll: true })
  isOpen.value = true
  void nextTick(() => kb.follow())
}
function close(): void {
  kb.stop()
  if (win.value) win.value.hidden = true
  isOpen.value = false
  query.value = ''
  unticked.value = []
  searchTap = 0
  replaceOnTap = false
  opener.value?.focus({ preventScroll: true })
}
onBeforeUnmount(() => kb.stop())

// Nach dem Ankreuzen bleiben Suchbegriff und Treffer stehen, der Begriff ist aber markiert wie in der Adresszeile
// von Safari (Maintainer 2026-12-01: „Den Kompromiss finde ich sehr gut!“): Weitere Treffer derselben Suche kreuzt
// man einfach an; wer die nächste Nummer sucht, tippt los und ersetzt den Begriff. Die Tastatur bleibt offen: Der Tipp
// auf eine Option nimmt dem Suchfeld den Fokus nicht weg; die gewählte Option rückt unter „Gewählt“ nach oben.
// Gilt nur WÄHREND einer Suche: Bei leerem Suchfeld schließt das Ankreuzen die Tastatur wie bisher, die Liste hat
// dann die volle Höhe.
let searchTap = 0 // der laufende Tipp begann bei aktiver Suche (Nummer des Tipps, 0 = nein)
let tapSeq = 0
let replaceOnTap = false // der Begriff ist markiert: ein Tipp ins Suchfeld markiert ihn noch einmal
function keepSearch(e: PointerEvent): void {
  const input = searchInput.value
  const searching = !!input && document.activeElement === input && query.value.trim() !== ''
  searchTap = searching ? ++tapSeq : 0
  if (searching) e.preventDefault()
}
/** Der Merker gehört zu genau einem Tipp: Bricht er ab (die Liste scrollt) oder folgt kein Ankreuzen, verfällt er. */
function endTap(e: PointerEvent): void {
  if (e.type === 'pointercancel') {
    searchTap = 0
    return
  }
  const mine = searchTap
  if (mine) setTimeout(() => (searchTap === mine ? (searchTap = 0) : 0), 500)
}
function toggle(opt: string, e: Event): void {
  const wasChosen = !!selectedSet.value?.has(opt)
  emit('toggle', opt)
  if (wasChosen && !unticked.value.includes(opt)) unticked.value = [...unticked.value, opt]
  const input = searchInput.value
  if (searchTap && input) {
    // Rückfallweg: Hat der Tipp das Feld doch verlassen, im selben Tipp zurück (so bleibt die Tastatur offen).
    if (document.activeElement !== input) input.focus({ preventScroll: true })
    if (input.value) {
      input.setSelectionRange(0, input.value.length)
      replaceOnTap = true
    }
  }
  searchTap = 0
  // Das Kästchen zeigt, was wirklich gilt: Lehnt das Feld die Änderung ab (Pflichtfeld, einzige Standard-Option
  // abgehakt), bliebe es sonst leer, obwohl die Option gewählt ist.
  const box = e.target as HTMLInputElement | null
  void nextTick(() => {
    if (box?.isConnected) box.checked = !!selectedSet.value?.has(opt)
  })
}
/** Tipp ins Suchfeld, solange der Begriff zum Ersetzen markiert ist: wieder ganz markieren (wie die Adresszeile von
 *  Safari). Sonst würde der Tipp die Schreibmarke setzen und die nächste Nummer hinge am alten Begriff. Ein zweiter
 *  Tipp setzt die Schreibmarke wie gewohnt. */
function onSearchTap(e: Event): void {
  if (!replaceOnTap) return
  replaceOnTap = false
  const input = e.target as HTMLInputElement
  // Erst nach dem Klick: Der Browser setzt die Schreibmarke beim Tipp auf markierten Text NACH dem click-Ereignis
  // (im Browser nachgemessen), eine Markierung im Ereignis selbst ginge gleich wieder verloren.
  setTimeout(() => {
    if (document.activeElement === input && input.value) input.setSelectionRange(0, input.value.length)
  }, 0)
}
function onSearchInput(): void {
  replaceOnTap = false
}
function pick(opt: string): void {
  emit('pick', opt)
  close()
}
function pickCustom(): void {
  close()
  emit('custom')
}
</script>

<template>
  <!-- Ergebnis-Zeile wie bei Medikationsplan und Kontakten: zeigt die Auswahl, Antippen oeffnet die Liste. -->
  <button
    ref="opener"
    type="button"
    class="flex min-h-11 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
    :aria-label="`${label}: ${hasSummary ? summary : 'nichts gewählt'} — auswählen`"
    :aria-required="required || undefined"
    aria-haspopup="dialog"
    :aria-expanded="isOpen"
    data-option-search-open
    @click="open"
  >
    <span v-if="hasSummary" class="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{{ summary }}</span>
    <span v-else class="min-w-0 flex-1 truncate text-sm italic text-base-content/75">auswählen …</span>
    <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
  </button>

  <Teleport to="body">
    <!-- Ebene wie ListSheet (z-[35]): ueber der App-Huelle, unter Rueckfragen und weiteren Fenstern.
         Zurueck (Android) und Esc laufen ueber „Fertig“ (data-back-close, backLayer.ts). -->
    <div
      ref="win"
      hidden
      class="modal modal-open modal-top z-[35] max-sm:bg-transparent sm:modal-middle"
      :style="dialogStyle"
      role="dialog"
      aria-modal="true"
      :aria-label="label"
      data-option-search-sheet
      @keydown="escapeIfTop($event, win, close)"
    >
      <div
        class="modal-box flex h-[var(--lt-h,100dvh)] max-h-none w-full max-w-none translate-none flex-col overflow-hidden rounded-none p-0 sm:h-[min(85vh,var(--lt-h,100dvh))] sm:w-11/12 sm:max-w-2xl sm:rounded-box"
        :style="boxStyle"
      >
        <header class="flex shrink-0 items-center gap-2 border-b border-base-300 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:pt-2">
          <h3 class="min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere]">{{ label }}</h3>
          <button type="button" class="btn btn-primary btn-sm min-h-11 shrink-0" data-back-close data-option-search-done @click="close">Fertig</button>
        </header>

        <div v-if="searchAtTop" class="shrink-0 border-b border-base-300 px-4 py-2" data-option-search-field="top">
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            class="input w-full text-base"
            placeholder="Nummer oder Text suchen"
            :aria-label="`${label} durchsuchen`"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="search"
            @click="onSearchTap"
            @input="onSearchInput"
          />
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-1" data-option-search-list>
          <ul class="w-full" :role="multiple ? 'group' : 'listbox'" :aria-label="label">
            <template v-if="multiple && chosenVisible.length">
              <li class="pb-1 pt-3 text-xs font-semibold tracking-wide text-base-content/75 uppercase" aria-hidden="true">Gewählt</li>
              <li v-for="opt in chosenVisible" :key="`c-${opt}`" class="border-b border-base-300">
                <label class="flex min-h-12 cursor-pointer items-center gap-3 py-2" @pointerdown="keepSearch" @pointerup="endTap" @pointercancel="endTap">
                  <input type="checkbox" class="checkbox shrink-0" checked @change="toggle(opt, $event)" />
                  <span class="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{{ opt }}</span>
                  <SelectionRank v-if="ranks?.has(opt)" :n="ranks.get(opt)!" />
                </label>
              </li>
              <li v-if="restVisible.length" class="pb-1 pt-3 text-xs font-semibold tracking-wide text-base-content/75 uppercase" aria-hidden="true">{{ query.trim() ? 'Treffer' : 'Alle' }}</li>
            </template>
            <li v-for="opt in restVisible" :key="opt" class="border-b border-base-300">
              <label v-if="multiple" class="flex min-h-12 cursor-pointer items-center gap-3 py-2" @pointerdown="keepSearch" @pointerup="endTap" @pointercancel="endTap">
                <input type="checkbox" class="checkbox shrink-0" :checked="false" @change="toggle(opt, $event)" />
                <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{{ opt }}</span>
              </label>
              <button v-else type="button" role="option" :aria-selected="opt === selectedOption" class="flex min-h-12 w-full items-center gap-3 py-2 text-left" @click="pick(opt)">
                <span class="w-5 shrink-0 text-center" aria-hidden="true">{{ opt === selectedOption ? '✓' : '' }}</span>
                <span class="min-w-0 flex-1 [overflow-wrap:anywhere]" :class="opt === selectedOption ? 'font-medium' : ''">{{ opt }}</span>
              </button>
            </li>
            <li v-if="!visible.length" class="px-1 py-3 text-sm italic text-base-content/75">Keine Treffer</li>
          </ul>
        </div>

        <button v-if="customLabel" type="button" class="flex min-h-12 w-full shrink-0 items-center gap-3 border-t border-base-300 px-4 text-left" data-option-search-custom @click="pickCustom">
          <span class="w-5 shrink-0 text-center" aria-hidden="true">✎</span>
          <span>{{ customLabel }}</span>
        </button>

        <!-- Suchfeld unten (Standard): direkt ueber der Tastatur, in Daumenreichweite. Ueber der Tastatur braucht der
             Fuss keinen Abstand fuer den Home-Balken. -->
        <div
          v-if="!searchAtTop"
          class="shrink-0 border-t border-base-300 px-4 pt-2"
          :class="covered ? 'pb-2' : 'pb-[calc(0.5rem+env(safe-area-inset-bottom))]'"
          data-option-search-field="bottom"
        >
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            class="input w-full text-base"
            placeholder="Nummer oder Text suchen"
            :aria-label="`${label} durchsuchen`"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="search"
            @click="onSearchTap"
            @input="onSearchInput"
          />
        </div>
        <div v-else class="shrink-0" :class="covered ? '' : 'pb-[env(safe-area-inset-bottom)]'"></div>
      </div>
      <button type="button" class="modal-backdrop max-sm:hidden" aria-label="Schließen" tabindex="-1" @click="close"></button>
    </div>
  </Teleport>
</template>
