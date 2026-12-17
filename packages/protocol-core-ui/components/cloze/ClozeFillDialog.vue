<script setup lang="ts">
/**
 * Ausfüll-Fenster eines Lückentexts. Oben der Text mit seinen Lücken, darunter groß die Abfrage der
 * gewählten Lücke; man tippt sich mit „Weiter" durch oder tippt eine Lücke direkt an.
 *
 * - Am Handy füllt das Fenster den Bildschirm und endet über der Tastatur, sonst lägen Abfrage und „Weiter"
 *   hinter ihr. In der App verkleinert die Tastatur das Layout, das Fenster passt sich einmal an; im
 *   Online-Editor folgt es dem sichtbaren Bereich von iOS-Safari (fullscreenKeyboard.ts).
 * - Abschluss („Fertig") steht im Kopf und ist nie verdeckt. Jede Antwort gilt sofort, es gibt kein
 *   Abbrechen und nichts zu verlieren.
 * - Beim Durchtippen kommt jede Lücke der Reihe nach dran, auch Auswahl-Lücken und solche mit Standardwert
 *   („Weiter“ übernimmt ihn). Antippen geht immer.
 * - „✎ Eigener Text“ im Kopf (Maintainer 2026-12-05): Im selben Fenster wird aus dem Lückentext ein großes
 *   Textfeld, vorbelegt mit dem Text, wie er gerade im Protokoll steht. „Lückentext“ an derselben Stelle führt
 *   zurück. Beide Stände bleiben erhalten (clozeOwn.ts); nur „Neu übernehmen“ ersetzt den eigenen Text, mit
 *   Rückfrage. Kein zweites Fenster: aus diesem Fenster darf keins aufgehen, das dahinter läge.
 * - `snippet` (Lücken einer Textvorlage, SnippetFillDialog): dasselbe Fenster ohne „Eigener Text“, ohne Standardwert
 *   und ohne „nicht erhoben“. „Fertig“ setzt den Text ins Feld; leere Lücken stehen dort als „…“. „Abbrechen“ bringt
 *   SnippetFillDialog über den Slot `head` mit; der Lückentext der Vorlage hat keins.
 */
import { nodeLabel } from '../../nodeLabel'
import { computed, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { Container, FieldFill } from '@resqdocs/protocol-core/model'
import { clozeGaps } from '@resqdocs/protocol-core/cloze'
import { gapState, nextAsking, clozeSummary } from '@resqdocs/protocol-core/clozeFill'
import { findNode, findPath } from '@resqdocs/protocol-core/creator'
import { resolveDefaults, syncDependencies } from '@resqdocs/protocol-core/dependencies'
import { isRequiredOpen } from '@resqdocs/protocol-core/required'
import { clozeOwnOf, ownTextOn, startOwn } from '@resqdocs/protocol-core/clozeOwn'
import { renderClozeSentence } from '@resqdocs/protocol-core/render'
import { longTextSizeKey } from '../../injection.ts'
import { LONG_TEXT_SIZES, LONG_TEXT_SIZE_DEFAULT, LONG_TEXT_SIZE_LABEL, LONG_TEXT_SIZE_PX, type LongTextSize } from '../../longTextSize.ts'
import { useFullscreenKeyboard } from '../../fullscreenKeyboard.ts'
import { escapeIfTop } from '../../backLayer.ts'
import { useCaseValues } from '../../useCaseValues.ts'
import { useDependencyHidden } from '../../useDependencies.ts'
import RequiredMark from '../RequiredMark.vue'
import MedplanFunction from '../functions/MedplanFunction.vue'
import AerzteFunction from '../functions/AerzteFunction.vue'
import ScoreFunction from '../functions/ScoreFunction.vue'
import ConfirmDialog from '../ConfirmDialog.vue'
import ClozeText from './ClozeText.vue'
import GapAnswer from './GapAnswer.vue'

const props = defineProps<{ node: Container; root: Container | null; snippet?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const caseValues = useCaseValues()
const dependencyHidden = useDependencyHidden()

const title = computed(() => (props.node.title && props.node.title.trim()) || 'Lückentext')
const gaps = computed(() => clozeGaps(props.root, props.node).filter((g) => !dependencyHidden.value.has(g.id)))
const states = computed(() => gaps.value.map((g) => gapState(g.node, caseValues.values.value[g.id])))
const currentId = ref<string | null>(null)
const index = computed(() => gaps.value.findIndex((g) => g.id === currentId.value))
const current = computed(() => (index.value >= 0 ? gaps.value[index.value] : null))
const currentLabel = computed(() => (current.value?.node.title && current.value.node.title.trim()) || 'Lücke')
const requiredOpen = computed(() => gaps.value.filter((g) => isRequiredOpen(g.node, caseValues.values.value[g.id])).length)
const summary = computed(() => clozeSummary(gaps.value.length, states.value.filter((s) => s === 'open').length, requiredOpen.value))
/** Wo das Element liegt, dessen Wert die Lücke übernimmt (Abschnitt › Feld). */
const sourcePath = computed(() => {
  const gap = current.value
  if (!gap || gap.own || !props.root) return ''
  return findPath(props.root, gap.id)
    .slice(1)
    .map((n) => nodeLabel(n))
    .join(' › ')
})

// --- Eigener Text (clozeOwn.ts) ---
const own = computed(() => clozeOwnOf(caseValues.values.value[props.node.id]))
const ownOn = computed(() => ownTextOn(props.node, caseValues.values.value))
/** Der Lückentext, wie er gerade im Protokoll stünde (auch während der eigene Text gilt). Während der eigene Text
 *  gilt, ruhen die Lücken und blenden abhängige Lücken aus; verglichen wird deshalb mit dem Stand, der bei
 *  ausgeschaltetem eigenem Text gälte - sonst meldete der Hinweis „seither geändert“ gleich nach dem Wechsel. */
const sentenceNow = computed(() => {
  const values = caseValues.values.value
  const o = clozeOwnOf(values[props.node.id])
  if (!o?.on) return renderClozeSentence(props.node, values, props.root)
  const off: Record<string, FieldFill> = { ...values, [props.node.id]: { ...values[props.node.id], own: { ...o, on: false } } as FieldFill }
  const root = resolveDefaults(props.root ?? props.node, off)
  const node = findNode(root, props.node.id)
  return renderClozeSentence(node?.type === 'container' ? node : props.node, syncDependencies(root, off), root)
})
/** Seit dem Übernehmen hat sich der Lückentext geändert: Hinweis mit „Neu übernehmen“. */
const changedSince = computed(() => ownOn.value && !!own.value && own.value.basis !== sentenceNow.value)
const takeHint = computed(() => {
  const o = own.value
  if (!ownOn.value || !o || changedSince.value || (!o.defaults && !o.open)) return ''
  const bits: string[] = []
  if (o.defaults) bits.push(`${o.defaults} ${o.defaults === 1 ? 'Standardwert' : 'Standardwerte'} der Protokollvorlage`)
  if (o.open) bits.push(`${o.open === 1 ? 'eine offene Lücke fehlt' : `${o.open} offene Lücken fehlen`}`)
  return `Wie im Protokoll übernommen: ${bits.join(', ')}. Bitte prüfen.`
})
const ownArea = ref<HTMLTextAreaElement | null>(null)
function takeOver(): void {
  caseValues.setClozeOwn(
    props.node.id,
    props.node,
    startOwn(sentenceNow.value, states.value.filter((s) => s === 'default').length, states.value.filter((s) => s === 'open').length),
  )
}
async function focusOwn(): Promise<void> {
  await nextTick()
  ownArea.value?.focus({ preventScroll: true })
}
function toggleMode(): void {
  const o = own.value
  if (ownOn.value && o) {
    caseValues.setClozeOwn(props.node.id, props.node, { ...o, on: false }) // eigener Text ruht
    currentId.value = null
    return
  }
  if (o) caseValues.setClozeOwn(props.node.id, props.node, { ...o, on: true }) // wörtlich zurück
  else takeOver()
  void focusOwn()
}
function writeOwn(text: string): void {
  const o = own.value
  if (o) caseValues.setClozeOwn(props.node.id, props.node, { ...o, text })
}
const confirmRenew = ref(false)
function renew(): void {
  confirmRenew.value = false
  takeOver()
  void focusOwn()
}

// In diesem Durchgang schon abgefragt - kommt beim Durchtippen nicht noch einmal.
let seen = new Set<string>()
function askingAfter(from: number): number {
  return nextAsking(states.value, gaps.value.map((g) => seen.has(g.id)), from)
}
async function next(): Promise<void> {
  if (current.value) seen.add(current.value.id)
  // Erst die Regeln der Vorlage nachziehen lassen: Blendet die eben gegebene Antwort Lücken ein oder aus
  // (z. B. „kritisch“ → Leitsymptom), gehören sie schon zu diesem Schritt. Ohne das Warten zählte der Zähler
  // noch die alten Lücken, und der Durchgang endete, bevor die neuen dran waren.
  await nextTick()
  let i = askingAfter(index.value)
  if (i < 0) i = askingAfter(-1) // weiter vorn ist noch etwas offen (man war direkt zu einer späteren Lücke gesprungen)
  currentId.value = i >= 0 ? gaps.value[i].id : null
}
function prev(): void {
  const i = index.value < 0 ? gaps.value.length - 1 : index.value - 1
  if (i >= 0) currentId.value = gaps.value[i].id
}

const dialog = ref<HTMLElement | null>(null)
const answer = ref<{ focusText: () => boolean } | null>(null)
watch(currentId, async () => {
  await nextTick()
  // Freitext: Tastatur gleich auf. Sonst die Tastatur der vorigen Lücke schließen.
  if (!answer.value?.focusText()) {
    const active = document.activeElement as HTMLElement | null
    if (active && dialog.value?.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) active.blur()
  }
  dialog.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
})

const provided = inject(longTextSizeKey, null)
const local = ref<LongTextSize>(LONG_TEXT_SIZE_DEFAULT)
const size = computed<LongTextSize>({
  get: () => provided?.value ?? local.value,
  set: (v) => {
    if (provided) provided.value = v
    else local.value = v
  },
})
const GLYPH: Record<LongTextSize, string> = { sm: '0.8rem', md: '1rem', lg: '1.25rem' }

// Höhe und Lage bei offener Tastatur (App: Layout-Höhe; Online-Editor: sichtbarer Bereich).
const kb = useFullscreenKeyboard()
const { covered, boxStyle, dialogStyle } = kb
// Der Inhalt entsteht erst beim Öffnen: ein geschlossenes Fenster rechnet und rendert nichts mit.
const active = ref(false)

/** Öffnen. Mit `startId` direkt an dieser Lücke, sonst an der ersten, die abzufragen ist. */
// Wer das Fenster geöffnet hat (Knopf „Ausfüllen“ oder eine Lücke der Karte): bekommt den Fokus beim Schließen zurück.
let opener: HTMLElement | null = null
async function open(startId?: string | null): Promise<void> {
  seen = new Set()
  opener = document.activeElement instanceof HTMLElement && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) ? document.activeElement : null
  active.value = true
  kb.prepare()
  await nextTick()
  kb.follow()
  // Fokus ins Fenster (wie früher showModal): Sonst bliebe er auf dem Knopf dahinter, Leertaste/Enter öffnete erneut
  // und ein Bildschirmleser bliebe auf der Seite. Eine Freitext-Lücke holt ihn danach in ihr Feld.
  dialog.value?.focus({ preventScroll: true })
  if (ownOn.value) {
    currentId.value = null
    void focusOwn()
    return
  }
  const first = askingAfter(-1)
  currentId.value = startId ?? (first >= 0 ? gaps.value[first].id : null)
}
/** Schließen: erst auf volle Höhe (nur ausblenden, nicht gegen die Tastatur fahren), dann zu. */
// Gegen doppeltes Schließen im selben Moment (Doppeltipp auf „Fertig“, Escape und Rand zugleich).
let closing = false
async function close(): Promise<void> {
  if (!active.value || closing) return
  closing = true
  kb.release()
  await nextTick()
  onClosed()
  closing = false
}
function onClosed(): void {
  kb.stop()
  currentId.value = null
  confirmRenew.value = false
  active.value = false
  emit('close')
  if (opener?.isConnected) opener.focus({ preventScroll: true })
  opener = null
}
onBeforeUnmount(() => kb.stop())
defineExpose({ open, close })
</script>

<template>
  <!-- Aufbau und Tastatur-Verhalten wie beim großen Textfeld (LongTextDialog).
       Bewusst KEIN natives <dialog> mit showModal(): Eine Funktion in einer Lücke öffnet ihr eigenes Fenster (ZOPS,
       NEWS2, Medikationsplan …), das an body hängt. Neben einem showModal-Fenster lag es unsichtbar dahinter und war
       nicht bedienbar („Antippen zum Eingeben“ tat nichts). Wie beim Listen-Fenster (ListSheet) entscheidet die Ebene:
       z-[34] liegt über der App-Hülle (bis z-30) und UNTER allem, was aus einer Lücke heraus öffnet: Listen-Fenster
       (z-[35]), Prüf-Fenster nach dem Scan (z-40), Kamera (z-50), Rechner und Rückfragen (daisyUI .modal, z-999).
       Zurück (Android) und Escape im Browser schließen über „Fertig“ (data-back-close, backLayer.ts). Escape per
       Hardware-Tastatur in der App behandelt das Fenster selbst (escapeIfTop), aber nur, wenn es zuoberst liegt; ein
       einfaches Escape am Fenster schlösse bei offenem Rechner beide. tabindex="-1": nimmt beim Öffnen den Fokus. -->
  <Teleport v-if="active" to="body">
  <div ref="dialog" class="modal modal-open modal-top z-[34] outline-none max-sm:bg-transparent sm:modal-middle" :style="dialogStyle" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1" data-cloze-fill-window @keydown="escapeIfTop($event, dialog, close)">
    <div
      class="modal-box flex h-[var(--lt-h,100dvh)] max-h-none w-full max-w-none translate-none flex-col overflow-hidden rounded-none p-0 transition-[height,opacity,transform] duration-200 ease-out motion-reduce:transition-none sm:h-[min(85vh,var(--lt-h,100dvh))] sm:w-11/12 sm:max-w-2xl sm:rounded-box"
      :style="boxStyle"
      data-cloze-fill
    >
      <template v-if="active">
      <header class="flex shrink-0 items-center gap-2 border-b border-base-300 px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:pt-2">
        <h3 class="min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere]">{{ title }}</h3>
        <!-- Ausgeschrieben, damit die Funktion auffindbar ist (Maintainer); dieselbe Stelle führt zurück. -->
        <button v-if="!snippet" type="button" class="btn btn-ghost btn-sm min-h-11 shrink-0 px-2" data-cloze-own-toggle @click="toggleMode">
          <template v-if="ownOn">Lückentext</template><template v-else><span aria-hidden="true">✎</span> Eigener Text</template>
        </button>
        <!-- Weitere Knöpfe des Aufrufers im Kopf (Textvorlage: Verwerfen ohne Einfügen). Zurück schließt weiter über „Fertig“. -->
        <slot name="head" :close="close" />
        <button type="button" class="btn btn-primary btn-sm min-h-11 shrink-0" data-cloze-done data-back-close @click="close">Fertig</button>
      </header>

      <!-- Eigener Text: großes Textfeld wie LongTextDialog, im selben Fenster. -->
      <div v-if="ownOn" class="flex min-h-0 flex-1 flex-col" data-cloze-own>
        <div v-if="changedSince" class="mx-4 mt-2 flex items-center gap-2 rounded-lg bg-base-200 px-3 py-1" data-cloze-own-changed>
          <p class="min-w-0 flex-1 text-sm">Lückentext seither geändert.</p>
          <button type="button" class="btn btn-ghost btn-sm min-h-11 shrink-0" data-cloze-own-renew @click="confirmRenew = true">Neu übernehmen</button>
        </div>
        <p v-else-if="takeHint" class="px-4 pt-2 text-sm text-base-content/80" data-cloze-own-hint>{{ takeHint }}</p>
        <textarea
          ref="ownArea"
          :value="own?.text ?? ''"
          class="min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-4 py-3 leading-normal text-base-content outline-none placeholder:text-base-content/70"
          :style="{ fontSize: `${LONG_TEXT_SIZE_PX[size]}px` }"
          :aria-label="`${title}: eigener Text`"
          placeholder="Eigenen Text schreiben oder diktieren …"
          data-cloze-own-input
          @input="writeOwn(($event.target as HTMLTextAreaElement).value)"
        />
      </div>
      <template v-else>

      <!-- Über der Tastatur wird es eng: der Text behält mindestens eine Zeile, die Abfrage gibt Platz ab.
           scroll-py-6: Beim Durchtippen rollt der Text die aktuelle Lücke mit etwas Abstand zum Rand ins Bild
           (ohne klebte sie am unteren Rand und war angeschnitten). -->
      <div class="min-h-10 flex-1 scroll-py-6 overflow-y-auto px-4" :class="covered ? 'py-1.5' : 'py-3'" :style="{ fontSize: `${LONG_TEXT_SIZE_PX[size]}px` }" data-cloze-sentence>
        <ClozeText :node="node" :root="root" :selected="currentId" @pick="currentId = $event" />
      </div>

      <section class="min-h-0 shrink overflow-y-auto border-t border-base-300 px-4 py-3" :class="current ? 'max-h-[62%]' : ''" data-cloze-panel>
        <template v-if="current">
          <div class="mb-2 flex items-baseline gap-2">
            <h4 class="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]" :class="current.node.type === 'function' ? 'sr-only' : ''">
              {{ currentLabel }}
              <RequiredMark v-if="current.node.required" :open="isRequiredOpen(current.node, caseValues.values.value[current.id])" />
            </h4>
            <span class="ml-auto shrink-0 text-sm text-base-content/80" data-cloze-count>{{ index + 1 }} von {{ gaps.length }}</span>
          </div>
          <p v-if="!current.own" class="mb-2 text-sm text-base-content/80" data-cloze-source>Wert aus „{{ sourcePath }}“. Eine Änderung gilt auch dort.</p>
          <GapAnswer v-if="current.node.type === 'field'" ref="answer" :key="current.id" :node="current.node" :plain="snippet" @advance="next" />
          <MedplanFunction v-else-if="current.node.functionKind === 'medikamentenplan'" :key="`m-${current.id}`" :node="current.node" in-dialog />
          <AerzteFunction v-else-if="current.node.functionKind === 'aerzte'" :key="`a-${current.id}`" :node="current.node" />
          <ScoreFunction v-else :key="`s-${current.id}`" :node="current.node" />
        </template>
        <div v-else class="space-y-1" data-cloze-summary>
          <p class="text-base font-medium">{{ summary }}</p>
          <p v-if="gaps.length" class="text-sm text-base-content/80">Jede Lücke lässt sich im Text antippen und ändern.</p>
          <p v-if="snippet" class="text-sm text-base-content/80" data-snippet-fill-hint>Mit „Fertig“ kommt der Text ins Feld, offene Lücken als „…“.</p>
        </div>
      </section>
      </template>

      <!-- Über der Tastatur braucht der Fuß keinen Abstand für den Home-Balken.
           pointerdown.prevent: der Fokus bleibt im Feld, die Tastatur klappt zwischen zwei Freitext-Lücken nicht zu. -->
      <footer class="flex shrink-0 items-center gap-2 border-t border-base-300 px-4 pt-2" :class="covered ? 'pb-2' : 'pb-[calc(0.5rem+env(safe-area-inset-bottom))]'">
        <div class="join shrink-0" role="group" aria-label="Schriftgröße">
          <button
            v-for="s in LONG_TEXT_SIZES"
            :key="s"
            type="button"
            class="btn join-item btn-sm min-h-11 w-11 px-0"
            :class="size === s ? 'btn-neutral' : ''"
            :aria-pressed="size === s"
            :aria-label="`Schrift ${LONG_TEXT_SIZE_LABEL[s]}`"
            :title="`Schrift ${LONG_TEXT_SIZE_LABEL[s]}`"
            :data-cloze-size="s"
            @pointerdown.prevent
            @click="size = s"
          >
            <span aria-hidden="true" :style="{ fontSize: GLYPH[s] }">A</span>
          </button>
        </div>
        <span class="min-w-0 flex-1" />
        <template v-if="!ownOn">
        <button type="button" class="btn btn-sm min-h-11 w-11 shrink-0 px-0" aria-label="Vorherige Lücke" title="Vorherige Lücke" :disabled="!gaps.length || index === 0" data-cloze-prev @pointerdown.prevent @click="prev">
          <svg aria-hidden="true" viewBox="0 0 20 20" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
        </button>
        <button type="button" class="btn btn-neutral btn-sm min-h-11 shrink-0" :disabled="!current" data-cloze-next @pointerdown.prevent @click="next">Weiter</button>
        </template>
      </footer>
      </template>
    </div>
    <button type="button" class="modal-backdrop max-sm:hidden" aria-label="Schließen" tabindex="-1" @click="close"></button>
  </div>
  </Teleport>
  <!-- Einzige Stelle, an der der eigene Text ersetzt wird: nur mit Rückfrage (Muster ConfirmDialog, z-999 über dem Fenster). -->
  <ConfirmDialog
    v-if="confirmRenew"
    title="Eigenen Text ersetzen?"
    message="Dein eigener Text wird durch den aktuellen Stand des Lückentexts ersetzt. Das lässt sich nicht rückgängig machen."
    confirm-label="Ersetzen"
    @confirm="renew"
    @cancel="confirmRenew = false"
  />
</template>
