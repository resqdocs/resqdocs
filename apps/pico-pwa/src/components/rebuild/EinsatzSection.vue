<script setup lang="ts">
/**
 * Eine Container-Sektion im Einsatz (rekursiv, self-reference ueber den Dateinamen).
 * Regeln (docs/rework/einsatz-display.md):
 *  - Titel IMMER sichtbar (Orientierung) - unabhaengig von showTitle (das wirkt nur im Ausgabetext).
 *  - collapsible -> daisyUI collapse, startet EINGEKLAPPT. Aber NIE collapse-in-collapse (P4):
 *    ist die Sektion bereits in einem Collapse, wird ein klappbares Kind flach (ohne Aufklappen) gezeigt.
 *  - Ebene 1 und 2: Karte mit Kopfband („C überall“, Maintainer 2026-12-08; Band in style.css, .rd-band). Die Karte
 *    gruppiert, deshalb keine zusätzliche Einrückung oder Führungslinie.
 *    Ab Ebene 3 nur das Band (.rd-flach): Zwischenüberschrift über die volle Innenbreite der umgebenden Karte, ohne
 *    eigenen Rahmen und ohne Einzug, sonst wird es in einer Karte in einer Karte zu eng.
 *    „nicht erhoben“: hohl ohne Band, so groß wie das Band des erhobenen Abschnitts (ab Ebene 3 eine hohle Zeile).
 */
import { nodeLabel } from '@resqdocs/protocol-core-ui/nodeLabel'
import { computed, ref } from 'vue'
import type { Container } from '@resqdocs/protocol-core/model'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'
import { useDependencyHidden } from '@resqdocs/protocol-core-ui/useDependencies'
import { countDeviations } from '@resqdocs/protocol-core/deviations'
import { countOpenRequired } from '@resqdocs/protocol-core/required'
import EinsatzField from './EinsatzField.vue'
import MedplanFunction from '@resqdocs/protocol-core-ui/components/functions/MedplanFunction.vue'
import AerzteFunction from '@resqdocs/protocol-core-ui/components/functions/AerzteFunction.vue'
import ScoreFunction from '@resqdocs/protocol-core-ui/components/functions/ScoreFunction.vue'
import ContainerFillToggle from './ContainerFillToggle.vue'
import ClozeFill from '@resqdocs/protocol-core-ui/components/cloze/ClozeFill.vue'
import { clozeOf, clozeLeftovers } from '@resqdocs/protocol-core/cloze'

const props = defineProps<{ node: Container; depth: number; insideCollapse: boolean }>()
const caseValues = useCaseValues()
// Elemente, die eine Abhaengigkeit gerade ausblendet, erscheinen nicht im Formular.
const dependencyHidden = useDependencyHidden()
// Lückentext: der Abschnitt zeigt seinen Text mit Lücken; darunter nur die Kinder, die in keiner Lücke stehen.
const cloze = computed(() => clozeOf(props.node))
const visibleChildren = computed(() =>
  (cloze.value ? clozeLeftovers(props.node, cloze.value) : props.node.children).filter((child) => !dependencyHidden.value.has(child.id)),
)

// excludable + „nicht erhoben" -> Kinder weg (entfallen in der Ausgabe); der Abschnitt behält seine Form (siehe Template).
const excluded = computed(() => Boolean(props.node.excludable) && caseValues.get(props.node.id, props.node).state === 'excluded')

// Abweichungen vom Standard im Teilbaum (reaktiv) -> "N abweichend"-Vorschau im Kopf
// ("abweichend" deckt custom UND excluded ab; "geaendert" passt fuer "nicht erhoben" nicht).
const deviations = computed(() => countDeviations(props.node, caseValues.values.value))
// Offene Pflichtfelder im Teilbaum -> Aggregat-Marker am (evtl. zugeklappten) Container-Kopf, damit
// man ein verstecktes Pflichtfeld sieht, ohne die Sektion aufklappen zu muessen.
const openRequired = computed(() => countOpenRequired(props.node, caseValues.values.value))
// „Default zu, Abweichung auf" (B): collapsible Sektion startet EINGEKLAPPT, wenn alles auf Standard
// steht; bei Abweichungen offen. Danach FREI toggelbar - `open` ist nur der Initialwert aus deviations.
const open = ref(deviations.value > 0)

const label = (n: Container): string => nodeLabel(n)
const renderAsCollapse = computed(() => Boolean(props.node.collapsible) && !props.insideCollapse)
const childInside = computed(() => props.insideCollapse || renderAsCollapse.value)
// Heading-RANG folgt der Schachtelungstiefe (a11y: nicht abwaerts ueberspringen). Die
// Protokoll-Ueberschrift im EinsatzView ist h2 -> Sektionen ab h3; bei h6 deckeln.
// (docs/rework/einsatz-nesting.md)
const headingTag = computed(() => `h${Math.min(props.depth + 3, 6)}`)
// Ebene 2 (depth 1): Karte näher am Rahmen der äußeren Karte und mit 12 px Innenabstand (Platz am Handy).
// Ab Ebene 3 (depth 2) keine eigene Karte mehr, nur das Kopfband (Maintainer 2026-12-08). Regeln in style.css.
const flach = computed(() => ({ 'rd-ebene2': props.depth === 1, 'rd-flach': props.depth >= 2 }))
</script>

<template>
  <!-- nicht erhoben: Der Abschnitt behält seine Form, Kinder entfallen (auch in der Ausgabe). Maintainer 2026-11-25,
       Quellen in docs/sources.md. Als Kasten bleibt er ein Kasten in derselben Größe, nur hohl (ohne Fläche):
       Kästchen, Titel und Status stehen an denselben Stellen wie beim erhobenen Abschnitt, die Liste springt beim
       Umschalten nicht. Abgeschwächt wird nur die Fläche; die Schrift behält ihren vollen Kontrast (der Zustand
       steht ohnehin als − im Kästchen und als Worte da). Gleiche Klassen wie die Kopfzeile des Kastens unten, nur ohne
       Kopfband (Maintainer 2026-12-08: hohl und ohne Band bleibt „nicht erhoben“ von erhobenen Abschnitten unterscheidbar). -->
  <div v-if="excluded && renderAsCollapse" class="collapse rounded-lg border border-base-300" data-section-excluded :class="flach">
    <div class="collapse-title flex min-h-0 cursor-default items-center justify-between gap-2 py-3 pr-10 text-sm font-medium">
      <span class="inline-flex items-center gap-2">
        <ContainerFillToggle :node="node" />
        {{ label(node) }}
      </span>
      <span class="flex shrink-0 items-center gap-1.5">
        <span class="text-xs italic text-base-content/75">nicht erhoben</span>
      </span>
    </div>
  </div>
  <!-- nicht erhoben, Abschnitt ohne Aufklappen: ebenso eine hohle Karte ohne Band, so groß wie das Band der <section>
       unten; Kästchen, Titel und Hinweis an denselben Stellen. -->
  <div v-else-if="excluded" class="rounded-lg border border-base-300" data-section-excluded :class="flach">
    <div class="flex items-center gap-2 py-3 pl-4 pr-10">
      <ContainerFillToggle :node="node" />
      <component :is="headingTag" class="text-sm font-medium">{{ label(node) }}</component>
      <span class="ml-auto shrink-0 text-xs italic text-base-content/75">nicht erhoben</span>
    </div>
  </div>

  <!-- Kopfband (rd-band, style.css): zugeklappt ist der ganze Kasten das Band, aufgeklappt sitzt der Inhalt darunter. -->
  <details v-else-if="renderAsCollapse" class="collapse-arrow collapse rounded-lg border border-base-300 bg-base-100" :class="flach" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary class="rd-band collapse-title flex min-h-0 items-center justify-between gap-2 py-3 pr-10 text-sm font-medium">
      <span class="inline-flex items-center gap-2">
        <ContainerFillToggle v-if="node.excludable" :node="node" />
        {{ label(node) }}
      </span>
      <span class="flex shrink-0 items-center gap-1.5">
        <!-- Pflichtfeld-Aggregat: zeigt AM ZUGEKLAPPTEN Container, dass darin N Pflichtfelder offen sind
             (der „*"-Sprachcode der Felder; amber = noch offen). -->
        <span v-if="openRequired > 0" class="badge badge-warning badge-sm gap-0.5" :title="`${openRequired} Pflichtfeld${openRequired === 1 ? '' : 'er'} noch offen`"><span aria-hidden="true">*</span>{{ openRequired }}<span class="sr-only"> Pflichtfeld(er) noch offen</span></span>
        <span v-if="deviations > 0" class="badge badge-warning badge-sm">{{ deviations }} abweichend</span>
        <span v-else-if="openRequired === 0" class="text-xs text-base-content/75">Standard</span>
      </span>
    </summary>
    <div class="collapse-content">
      <div class="flex flex-col gap-1.5 pt-1">
        <ClozeFill v-if="cloze" :node="node" />
        <template v-for="child in visibleChildren" :key="child.id">
          <EinsatzSection v-if="child.type === 'container'" :node="child" :depth="depth + 1" :inside-collapse="childInside" />
          <MedplanFunction v-else-if="child.type === 'function' && child.functionKind === 'medikamentenplan'" :node="child" />
          <AerzteFunction v-else-if="child.type === 'function' && child.functionKind === 'aerzte'" :node="child" />
          <ScoreFunction v-else-if="child.type === 'function'" :node="child" />
          <EinsatzField v-else-if="child.type === 'field'" :node="child" />
        </template>
        <p v-if="!node.children.length" class="text-xs italic text-base-content/75">(noch keine Elemente)</p>
      </div>
    </div>
  </details>

  <!-- Abschnitt ohne Aufklappen: dieselbe Karte wie ein aufgeklappter Abschnitt, Kopf im Band (gleiche Innenabstände,
       Kästchen, Titel und Abzeichen an denselben Stellen wie in der Kopfzeile oben). -->
  <section v-else class="flex flex-col gap-1.5 rounded-lg border border-base-300 bg-base-100 px-4 pb-4" :class="flach">
    <div class="rd-band -mx-4 flex items-center gap-2 py-3 pl-4 pr-10">
      <ContainerFillToggle v-if="node.excludable" :node="node" />
      <component :is="headingTag" class="text-sm font-medium">{{ label(node) }}</component>
      <span v-if="openRequired > 0" class="badge badge-warning badge-sm ml-auto gap-0.5 shrink-0" :title="`${openRequired} Pflichtfeld${openRequired === 1 ? '' : 'er'} noch offen`"><span aria-hidden="true">*</span>{{ openRequired }}<span class="sr-only"> Pflichtfeld(er) noch offen</span></span>
    </div>
    <ClozeFill v-if="cloze" :node="node" />
    <template v-if="node.children.length">
      <template v-for="child in visibleChildren" :key="child.id">
        <EinsatzSection v-if="child.type === 'container'" :node="child" :depth="depth + 1" :inside-collapse="childInside" />
        <MedplanFunction v-else-if="child.type === 'function' && child.functionKind === 'medikamentenplan'" :node="child" />
        <AerzteFunction v-else-if="child.type === 'function' && child.functionKind === 'aerzte'" :node="child" />
        <ScoreFunction v-else-if="child.type === 'function'" :node="child" />
        <EinsatzField v-else :node="child" />
      </template>
    </template>
  </section>
</template>
