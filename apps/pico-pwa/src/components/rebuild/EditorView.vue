<script setup lang="ts">
/**
 * Vorlagen-Editor - Neuaufbau, Slice 1: der rekursive Container.
 * Schreibt den GETEILTEN Protokoll-Baum (useProtocolTree) - dieselbe Definition, die der
 * Einsatz liest (eine Quelle der Wahrheit). Editor-lokal sind nur Auswahl + Segment-Ansicht.
 * Small-screen-first: drei Segmente (Aufbau / Eigenschaften / Vorschau) einzeln am Handy,
 * ab lg drei Spalten. Zentrale Tree-API per provide/inject an die rekursiven Knoten.
 */
import { ref, computed, nextTick, provide, toRaw, watch, onMounted, onUnmounted } from 'vue'
import { useTreeHistory } from '@resqdocs/protocol-core-ui/useTreeHistory'
import { duplicateNode } from '@resqdocs/protocol-core/treeOps'
import { useProtocolTree } from '@resqdocs/protocol-core-ui/useProtocolTree'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'
import { findNode, collectIds, canMoveUp as canMoveUpOp, canMoveDown as canMoveDownOp, canIndent as canIndentOp, canOutdent as canOutdentOp, moveTargets as moveTargetsOp } from '@resqdocs/protocol-core/creator'
import { TREE_EDITOR, type TreeEditorApi } from '@resqdocs/protocol-core-ui/treeEditor'
import { TREE_FOLD, sectionIds, useTreeFold } from '@resqdocs/protocol-core-ui/treeFold'
import { useBlockLibrary } from '@resqdocs/protocol-core-ui/useBlockLibrary'
import type { Container, FieldFill } from '@resqdocs/protocol-core/model'
import ContainerTreeNode from '@resqdocs/protocol-core-ui/components/ContainerTreeNode.vue'
import ContainerProperties from '@resqdocs/protocol-core-ui/components/ContainerProperties.vue'
import ContainerPreview from '@resqdocs/protocol-core-ui/components/ContainerPreview.vue'
import LibraryBar from './LibraryBar.vue'
import LibraryGroup from '@/components/library/LibraryGroup.vue'
import SnippetLibrarySection from '@/components/library/SnippetLibrarySection.vue'
import BlockLibrarySection from '@/components/library/BlockLibrarySection.vue'
import { gruppeOffen } from '@/components/library/vorlagenGruppen'
import { useBausteine } from '@/composables/useBausteine'
import { INFO, VORLAGEN_TAB_TEXT as VT } from '@resqdocs/protocol-core-ui/terms'
import SaveStatusBadge from './SaveStatusBadge.vue'
import AiToolNotice from './AiToolNotice.vue'
import SnippetPicker from '@resqdocs/protocol-core-ui/components/SnippetPicker.vue'
import { snippetPickerKey } from '@resqdocs/protocol-core-ui/injection'
import { registerSubpage } from '@/shell/back'
import { scrollTabToTop, tabScroller } from '@/shell/tabScroll'
import { incomingOpen } from '@/composables/useIncomingOpen'
import { nodeLabel, templateLabel } from '@resqdocs/protocol-core-ui/nodeLabel'
import { snippetClozeNotice } from '@resqdocs/protocol-core/snippetGaps'

const tree = useProtocolTree()
const caseValues = useCaseValues()
const blocks = useBlockLibrary()
const root = tree.root
const selectedId = ref<string | null>(root.value.id)
const view = ref<'aufbau' | 'eigenschaften' | 'vorschau'>('aufbau')
// Rückgängig/Wiederholen wie im Online-Editor (gemeinsamer Verlauf). Jede Änderung am Baum läuft über change();
// Tipp-Folgen an derselben Eigenschaft zählen als ein Schritt.
const hist = useTreeHistory(tree, selectedId)
const change = hist.change
// Abschnitte im Aufbau einklappen (nur Ansicht, je Vorlage gemerkt, solange die App offen ist). Was neu eingefügt,
// gewählt oder verschoben wird, klappt seine Abschnitte auf, damit es zu sehen ist.
const fold = useTreeFold(tree.editorActiveId, root)
provide(TREE_FOLD, fold)
watch(selectedId, (id) => id && fold.reveal(id))
const hasSections = computed(() => sectionIds(root.value).length > 0)

// Ab lg alle drei Segmente gleichzeitig; darunter nur das aktive. Reaktiv per matchMedia (lg=1024px),
// damit die teuren Ganzbaum-Segmente (Aufbau/Vorschau) mobil per v-if GAR NICHT gemountet sind, wenn man
// in "Eigenschaften" editiert. Sonst laeuft bei JEDEM Property-Toggle das render()-computed der Vorschau
// (ContainerPreview) + der rekursive Baum-Diff ueber das GANZE Protokoll mit (immutable Root-Swap) -> spuerbarer
// Jank/Reflow bei grossen Protokollen. Eigenschaften bleibt bewusst via hidden-Klasse gemountet (kein State-Reset).
const mql = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null
const isLg = ref(mql?.matches ?? false)
function onLgChange(): void {
  isLg.value = mql?.matches ?? false
}
onMounted(() => mql?.addEventListener('change', onLgChange))
onUnmounted(() => mql?.removeEventListener('change', onLgChange))
// Am Handy zwei Seiten: erst die Liste der Vorlagen, ein Tipp öffnet die Vorlage als eigene Seite. Die Kopfzeile
// zeigt dann ‹ und den Namen der Vorlage statt der Marke (registerSubpage mit Titelzeile). Ab lg steht alles
// nebeneinander wie bisher. Die Liste behält beim Zurückgehen ihre Stelle.
const screen = ref<'liste' | 'vorlage'>('liste')
const showList = computed(() => isLg.value || screen.value === 'liste')
const showEditor = computed(() => isLg.value || screen.value === 'vorlage')
let listScrollTop = 0
function openTemplate(): void {
  listScrollTop = tabScroller('protokolle')?.scrollTop ?? 0
  screen.value = 'vorlage'
  view.value = 'aufbau'
  void nextTick(() => scrollTabToTop('protokolle', false))
}
function backToList(): void {
  screen.value = 'liste'
  view.value = 'aufbau'
  void nextTick(() => tabScroller('protokolle')?.scrollTo({ top: listScrollTop }))
}
// Ein eingehender Link oder eine geöffnete Datei wird in der Liste angenommen (LibraryBar zeigt das Fenster dazu).
watch(incomingOpen, (item) => {
  if (item) screen.value = 'liste'
})

// Tab Vorlagen mit drei Gruppen (Maintainer 2026-12-16): Textvorlagen und Protokollbausteine aus dem früheren Tab
// Bausteine stehen jetzt hier. Ihre Listen lädt der Tab beim Einhängen (vorher BausteineTab).
const libraryBar = ref<InstanceType<typeof LibraryBar> | null>(null)
const protocolCount = computed(() => tree.protocols.value.length)
const bausteine = useBausteine()
onMounted(() => {
  bausteine.reload().catch((err) => console.error('Textvorlagen laden fehlgeschlagen:', err))
  blocks.reload().catch((err) => console.error('Protokollbausteine laden fehlgeschlagen:', err))
})
// Tablet (ab lg): Liste und Editor stehen untereinander. Nach dem Antippen einer Protokollvorlage springt die Ansicht
// zum Editor, sonst ändert er sich außerhalb des Bildes (Review Build 52).
const editorStart = ref<HTMLElement | null>(null)
function scrollToEditor(): void {
  void nextTick(() => editorStart.value?.scrollIntoView({ block: 'start' }))
}
// Kommt eine Textvorlage oder ein Protokollbaustein dazu (Empfangen, Import, „Als Protokollbaustein speichern“), klappt
// ihre Gruppe auf: Sonst änderte sich nur die Zahl am zugeklappten Kopf (Review Build 52). Nicht beim ersten Laden.
watch(() => bausteine.snippets.value.length, (n, old) => { if (bausteine.loaded.value && n > old) gruppeOffen.text = true }, { flush: 'sync' })
watch(() => blocks.blocks.value.length, (n, old) => { if (blocks.loaded.value && n > old) gruppeOffen.block = true }, { flush: 'sync' })
/** Ein gemeinsames „Empfangen“ für alle drei Arten (TemplateIO sortiert selbst ein). */
function receive(): void {
  void libraryBar.value?.receiveNewTemplate()
}
onUnmounted(registerSubpage('protokolle', () => !isLg.value && screen.value === 'vorlage', backToList, () => ({ title: templateLabel(root.value), backLabel: 'Zurück zu den Vorlagen' })))
// „Zurück“ (Android): aus Eigenschaften oder Vorschau zurück in den Aufbau, erst danach zur Liste. Nur am Handy, wo
// immer eine der drei Ansichten allein zu sehen ist; ab lg stehen alle nebeneinander, dort gibt es nichts zu schließen.
onUnmounted(registerSubpage('protokolle', () => !isLg.value && screen.value === 'vorlage' && view.value !== 'aufbau', () => { view.value = 'aufbau' }))

// Löschen im Aufbau fragt nicht nach, sondern bietet „Rückgängig“ an (Maintainer 2026-11-25; Quellen in
// docs/sources.md). Die Meldung steht ein paar Sekunden über der Tab-Leiste; danach holt ↶ das Gelöschte weiter
// zurück. Zurück kommen auch die Eingaben des laufenden Einsatzes zu diesen Elementen: Sie werden beim Löschen
// entfernt und hier nur im Arbeitsspeicher zurückgehalten, höchstens für die letzten Löschungen und nur für
// denselben Einsatz (caseValues.epoch).
interface Removed {
  id: string
  ids: string[]
  values: Record<string, FieldFill>
  epoch: number
  dropped: boolean
}
const REMOVED_KEEP = 20
const REMOVED_NOTE_MS = 8000
const removedStash: Removed[] = []
const removedNote = ref<{ label: string; inside: number } | null>(null)
const removedText = computed(() => {
  const n = removedNote.value
  if (!n) return ''
  if (n.inside <= 0) return `„${n.label}“ gelöscht.`
  return `„${n.label}“ mit ${n.inside === 1 ? '1 Element' : `${n.inside} Elementen`} gelöscht.`
})
let removedTimer: number | undefined
let removedAt: unknown = null
function hideRemoved(): void {
  window.clearTimeout(removedTimer)
  removedNote.value = null
}
function showRemoved(label: string, inside: number): void {
  window.clearTimeout(removedTimer)
  removedNote.value = { label, inside }
  removedAt = tree.protocols.value
  removedTimer = window.setTimeout(hideRemoved, REMOVED_NOTE_MS)
}
// Kurze Meldung ohne Knopf an derselben Stelle (Textvorlage mit Lücken wurde zum Lückentext).
const infoNote = ref<string | null>(null)
let infoTimer: number | undefined
function showInfo(message: string): void {
  window.clearTimeout(infoTimer)
  infoNote.value = message
  infoTimer = window.setTimeout(() => (infoNote.value = null), REMOVED_NOTE_MS)
}
// Jede weitere Änderung am Baum nimmt die Meldung weg: „Rückgängig“ gälte sonst dem neueren Schritt.
watch(tree.protocols, (v) => {
  if (removedNote.value && v !== removedAt) hideRemoved()
})
/** Nach Rückgängig/Wiederholen: Ist ein gelöschtes Element wieder da, bekommt es seine Eingaben zurück; ist es
 *  wieder weg, werden sie erneut entfernt. */
function syncRemoved(): void {
  for (let i = removedStash.length - 1; i >= 0; i--) {
    const r = removedStash[i]
    if (r.epoch !== caseValues.epoch.value) {
      removedStash.splice(i, 1) // anderer Einsatz: nichts zurückgeben, nichts behalten
      continue
    }
    const present = !!findNode(root.value, r.id)
    if (present && r.dropped) {
      caseValues.values.value = { ...r.values, ...caseValues.values.value }
      r.dropped = false
    } else if (!present && !r.dropped) {
      caseValues.drop(r.ids)
      r.dropped = true
    }
  }
}
function undo(): void {
  hideRemoved()
  hist.undo()
  syncRemoved()
}
function redo(): void {
  hideRemoved()
  hist.redo()
  syncRemoved()
}
onUnmounted(() => {
  window.clearTimeout(removedTimer)
  removedStash.length = 0
})

const api: TreeEditorApi = {
  selectedId,
  root,
  isSelected: (id) => selectedId.value === id,
  select(id) {
    selectedId.value = id
    view.value = 'eigenschaften'
  },
  selectProtocol(id) {
    tree.selectEditor(id) // editorActiveId = id
    selectedId.value = tree.root.value.id // neue aktive Wurzel
    view.value = 'aufbau'
  },
  update(id, patch) {
    const newId = patch.id
    change(`u:${id}:${Object.keys(patch).sort().join(',')}`, () => tree.update(id, patch))
    // id ist der Key im Einsatz-Werte-Store -> beim Umbenennen den Wert mit-migrieren.
    if (typeof newId === 'string' && newId.length > 0 && newId !== id) {
      caseValues.rename(id, newId)
      fold.rename(id, newId) // ein eingeklappter Abschnitt bleibt eingeklappt
      if (selectedId.value === id) selectedId.value = newId
    }
  },
  transform(fn) {
    change(null, () => tree.replace(fn(tree.root.value)))
  },
  addChild(parentId, kind, functionKind) {
    let childId = ''
    change(null, () => (childId = tree.addChild(parentId, kind, functionKind).id))
    selectedId.value = childId
    view.value = 'eigenschaften'
  },
  insertSnippet(parentId, text, title) {
    let childId = ''
    change(null, () => (childId = tree.insertSnippet(parentId, text, title).id))
    selectedId.value = childId
    view.value = 'eigenschaften'
    // Mit Lücken wurde daraus ein Lückentext: kurz sagen, was entstanden ist.
    const node = findNode(root.value, childId)
    const notice = node && node.type !== 'function' ? snippetClozeNotice(node) : null
    if (notice) showInfo(notice)
  },
  insertBlock(parentId, block) {
    let childId = ''
    change(null, () => (childId = tree.insertBlock(parentId, block).id))
    selectedId.value = childId
    view.value = 'eigenschaften'
  },
  async saveContainerAsBaustein(id) {
    const live = findNode(root.value, id)
    if (!live || live.type !== 'container' || id === root.value.id) {
      return { ok: false, error: 'Nur ein Abschnitt lässt sich als Protokollbaustein speichern, nicht die ganze Protokollvorlage.' }
    }
    // toRaw + JSON-Klon: entproxyt den reaktiven Baum (structuredClone wuerfe DataCloneError) und
    // entkoppelt den Baustein von der Vorlage - spaetere Editor-Aenderungen wirken nicht zurueck.
    const copy = JSON.parse(JSON.stringify(toRaw(live))) as Container
    return blocks.addBausteinFromContainer(copy, live.title ?? 'Protokollbaustein')
  },
  remove(id) {
    if (id === root.value.id) return
    const node = findNode(root.value, id)
    const ids = node ? collectIds(node) : [id]
    // Eingaben des laufenden Einsatzes zu diesen Elementen: für „Rückgängig“ zurückhalten (nur im Arbeitsspeicher).
    const kept: Record<string, FieldFill> = {}
    for (const i of ids) {
      const v = caseValues.values.value[i]
      if (v !== undefined) kept[i] = v
    }
    change(null, () => tree.remove(id))
    if (findNode(root.value, id)) return // nichts gelöscht
    caseValues.drop(ids) // verwaiste Einsatz-Werte (inkl. Gesundheitsdaten) mit raus
    if (selectedId.value === id) selectedId.value = root.value.id
    removedStash.push({ id, ids, values: kept, epoch: caseValues.epoch.value, dropped: true })
    if (removedStash.length > REMOVED_KEEP) removedStash.shift()
    showRemoved(node ? nodeLabel(node) : id, ids.length - 1)
  },
  move(childId, delta) {
    change(null, () => tree.move(childId, delta))
    fold.reveal(childId)
  },
  moveUp(id) {
    change(null, () => tree.moveUp(id))
    fold.reveal(id)
  },
  moveDown(id) {
    change(null, () => tree.moveDown(id))
    fold.reveal(id)
  },
  indent(id) {
    change(null, () => tree.indent(id))
    fold.reveal(id)
  },
  outdent(id) {
    change(null, () => tree.outdent(id))
    fold.reveal(id)
  },
  reparent(id, targetParentId, index) {
    change(null, () => tree.reparent(id, targetParentId, index))
    fold.reveal(id)
  },
  duplicate(id) {
    if (id === root.value.id) return
    const result = duplicateNode(root.value, id, tree.nextId)
    if (!result) return
    change(null, () => tree.replace(result.root))
    selectedId.value = result.copyId
  },
  canMoveUp(id) {
    return canMoveUpOp(root.value, id)
  },
  canMoveDown(id) {
    return canMoveDownOp(root.value, id)
  },
  canIndent(id) {
    return canIndentOp(root.value, id)
  },
  canOutdent(id) {
    return canOutdentOp(root.value, id)
  },
  moveTargets(id) {
    return moveTargetsOp(root.value, id)
  },
}
provide(TREE_EDITOR, api)
// Snippet-Auswahl für die Baum-Knoten bereitstellen (App-Bausteine-Sammlung); der Online-Editor liefert
// hier später seine eigene Quelle oder nichts (dann entfällt „Snippet einfügen").
provide(snippetPickerKey, SnippetPicker)
</script>

<template>
  <div class="flex flex-col gap-3">
    <!-- Vorlagen-Bibliothek: auswaehlen/anlegen/umbenennen/duplizieren/loeschen + Save-Status -->
    <!-- v-show statt v-if: Die Liste nimmt auch eingehende Links und Dateien an und muss dafür eingehängt bleiben. -->
    <!-- Liste: drei Gruppen untereinander (Textvorlagen, Protokollvorlagen, Protokollbausteine), oben ein Empfangen.
         v-show statt v-if: Die Liste nimmt auch eingehende Links und Dateien an und muss dafür eingehängt bleiben. -->
    <div v-show="showList" class="space-y-3" data-vorlagen-liste>
      <div>
        <h2 class="text-[22px] font-bold">{{ VT.title }}</h2>
        <p class="text-[15px] text-base-content/75">{{ VT.intro }}</p>
      </div>
      <button type="button" class="card flex min-h-14 w-full flex-row items-center gap-3 bg-base-100 px-4 py-3 text-left shadow" data-vorlagen-empfangen @click="receive">
        <svg class="size-6 shrink-0 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0 1 3.75 9.375v-4.5ZM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 0 1-1.125-1.125v-4.5ZM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0 1 13.5 9.375v-4.5Z" /><path d="M6.75 6.75h.75v.75h-.75v-.75ZM6.75 16.5h.75v.75h-.75v-.75ZM16.5 6.75h.75v.75h-.75v-.75ZM13.5 13.5h.75v.75h-.75v-.75ZM13.5 19.5h.75v.75h-.75v-.75ZM19.5 13.5h.75v.75h-.75v-.75ZM19.5 19.5h.75v.75h-.75v-.75ZM16.5 16.5h.75v.75h-.75v-.75Z" /></svg>
        <span class="min-w-0 flex-1">
          <span class="block font-semibold">{{ VT.receive }}</span>
          <span class="block text-sm text-base-content/75">{{ VT.receiveSub }}</span>
        </span>
      </button>

      <LibraryGroup v-model:open="gruppeOffen.text" group="text" :title="VT.groups.text.title" :count="bausteine.snippets.value.length" :info="INFO.snippets">
        <SnippetLibrarySection grouped />
      </LibraryGroup>

      <LibraryGroup v-model:open="gruppeOffen.proto" group="proto" :title="VT.groups.proto.title" :count="protocolCount" :info="INFO.protocolTemplates">
        <!-- Empfehlung oben in der aufgeklappten Gruppe (Maintainer 2026-12-16). Der Link öffnet den System-Browser
             (wie „KI-Tool öffnen“): eine bewusste Handlung, die App selbst lädt nichts. -->
        <div class="mb-2 flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug" role="note" data-vorlagen-editor-hinweis>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span class="min-w-0 flex-1">
            {{ VT.editorHint }}
            <a draggable="false" href="https://editor.resqdocs.app/" target="_blank" rel="noopener" class="mt-1 flex min-h-11 items-center font-semibold text-primary">{{ VT.editorLink }} ›</a>
          </span>
        </div>
        <template #persistent>
          <div :class="gruppeOffen.proto ? 'px-3 pb-3' : ''">
            <LibraryBar ref="libraryBar" :navigate="!isLg" :hide-list="!gruppeOffen.proto" @open="openTemplate" @picked="scrollToEditor" />
          </div>
        </template>
      </LibraryGroup>

      <!-- KI-Empfehlung fuer die erste Vorlage (einmalig wegklickbar) -->
      <AiToolNotice />

      <LibraryGroup v-model:open="gruppeOffen.block" group="block" :title="VT.groups.block.title" :count="blocks.blocks.value.length" :info="INFO.savedSections">
        <BlockLibrarySection grouped />
      </LibraryGroup>

      <p class="px-1 text-xs text-base-content/75">{{ VT.neutral }}</p>
    </div>

    <template v-if="showEditor">
    <div ref="editorStart" class="[scroll-margin-block-start:0.75rem]" data-editor-start>
      <p class="text-sm text-base-content/75">
        Abschnitte anlegen, verschachteln und konfigurieren. Die Vorschau zeigt den Protokolltext.
      </p>
      <!-- Am Handy ist die Liste (mit ihrem Speicher-Status) auf dieser Seite nicht zu sehen. Eigene Zeile mit
           fester Höhe: Der Status kommt und geht beim Speichern und darf den Text darüber nicht umbrechen lassen. -->
      <div v-if="!isLg" class="flex min-h-4 justify-end" data-editor-save-status><SaveStatusBadge /></div>
    </div>

    <!-- small-screen-first: ein Bereich nach dem anderen; ab lg alle drei nebeneinander -->
    <!-- Umschalter: oben zentriert + sticky am oberen Rand des Tab-Bereichs (die Kopfzeile liegt außerhalb).
         Nur < lg (ab lg drei Spalten nebeneinander). Volle Breite (-mx-4), damit ↶/↷ mit 44 px und die drei
         Knöpfe (13 px wie ein iOS-Segment) auch bei 360 px passen und nichts seitlich durchscheint. Unter 360 px (320er
         Handys) etwas schmaler und 12 px, sonst wäre die Leiste 10 px zu breit (Prüfung kleine Bildschirme, Build 53). -->
    <div class="sticky top-0 z-[5] -mx-4 flex items-center justify-center gap-0.5 bg-base-200/95 px-1 py-2 backdrop-blur-sm lg:hidden">
      <button class="btn btn-ghost btn-sm min-h-11 min-w-11 px-1.5" :disabled="!hist.canUndo.value" aria-label="Rückgängig" title="Rückgängig" data-undo @click="undo">↶</button>
      <div class="join">
        <button class="btn btn-sm join-item px-2! text-[13px]! max-[359px]:px-1! max-[359px]:text-[12px]!" :class="view === 'aufbau' ? 'btn-primary' : ''" @click="view = 'aufbau'">Aufbau</button>
        <button class="btn btn-sm join-item px-2! text-[13px]! max-[359px]:px-1! max-[359px]:text-[12px]!" :class="view === 'eigenschaften' ? 'btn-primary' : ''" @click="view = 'eigenschaften'">Eigenschaften</button>
        <button class="btn btn-sm join-item px-2! text-[13px]! max-[359px]:px-1! max-[359px]:text-[12px]!" :class="view === 'vorschau' ? 'btn-primary' : ''" @click="view = 'vorschau'">Vorschau</button>
      </div>
      <button class="btn btn-ghost btn-sm min-h-11 min-w-11 px-1.5" :disabled="!hist.canRedo.value" aria-label="Wiederholen" title="Wiederholen" data-redo @click="redo">↷</button>
    </div>

    <div class="lg:grid lg:grid-cols-3 lg:items-start lg:gap-4">
      <!-- v-if statt hidden: mobil den Ganzbaum-Aufbau aus dem Render-/Mount-Pfad nehmen (Jank-Ursache) -->
      <section v-if="isLg || view === 'aufbau'" class="lg:block">
        <!-- overflow-visible: das absolute ⋮-Aktionsmenue darf ueber den Kartenrand hinausragen -->
        <div class="card overflow-visible bg-base-100 shadow">
          <div class="card-body gap-2 p-3">
            <!-- flex-wrap: ab lg (schmale Spalte) rutschen Rückgängig/Wiederholen in eine zweite Zeile statt aus der Karte -->
            <div class="flex flex-wrap items-center gap-1">
              <h3 class="text-sm font-semibold text-base-content/75">Aufbau</h3>
              <!-- Alle Abschnitte ein- oder ausklappen, Wörter wie im Online-Editor -->
              <span v-if="hasSections" class="ml-auto flex gap-1">
                <button type="button" class="btn btn-ghost btn-sm min-h-11 px-2!" title="Alle Abschnitte einklappen: nur die Überschriften bleiben" data-fold-all @click="fold.foldAll()">Einklappen</button>
                <button type="button" class="btn btn-ghost btn-sm min-h-11 px-2!" title="Alle Abschnitte ausklappen" data-unfold-all @click="fold.unfoldAll()">Ausklappen</button>
              </span>
              <!-- ab lg (drei Spalten, kein Umschalter) sitzen Rückgängig/Wiederholen hier -->
              <span class="hidden gap-1 lg:flex" :class="hasSections ? '' : 'ml-auto'">
                <button class="btn btn-ghost btn-sm min-h-11 min-w-11 px-1.5" :disabled="!hist.canUndo.value" aria-label="Rückgängig" title="Rückgängig" @click="undo">↶</button>
                <button class="btn btn-ghost btn-sm min-h-11 min-w-11 px-1.5" :disabled="!hist.canRedo.value" aria-label="Wiederholen" title="Wiederholen" @click="redo">↷</button>
              </span>
            </div>
            <ContainerTreeNode :node="root" :depth="0" />
          </div>
        </div>
      </section>

      <section class="lg:block" :class="{ hidden: view !== 'eigenschaften' }">
        <ContainerProperties :root="root" />
      </section>

      <!-- v-if statt hidden: das teure render()-computed der Vorschau mobil nur mounten, wenn sichtbar -->
      <section v-if="isLg || view === 'vorschau'" class="lg:block">
        <ContainerPreview :root="root" />
      </section>
    </div>
    </template>

    <!-- Gelöscht: Meldung mit „Rückgängig“ über der Tab-Leiste. Die Live-Region steht immer im DOM, damit
         Screenreader die Meldung vorlesen. Nach dem Ausblenden holt ↶ das Gelöschte weiter zurück. -->
    <div class="pointer-events-none fixed inset-x-0 z-[1000] flex justify-center px-4" style="bottom: calc(4.5rem + env(safe-area-inset-bottom))" role="status" aria-live="polite">
      <div v-if="removedNote" class="pointer-events-auto flex max-w-md items-center gap-2 rounded-box border border-base-300 bg-base-100 py-1 pl-4 pr-1 text-sm shadow-lg" data-removed-note>
        <span class="min-w-0 flex-1">{{ removedText }}</span>
        <button type="button" class="btn btn-ghost btn-sm min-h-11 shrink-0 text-primary" data-removed-undo @click="undo">Rückgängig</button>
      </div>
      <div v-else-if="infoNote" class="pointer-events-auto max-w-md rounded-box border border-base-300 bg-base-100 px-4 py-3 text-sm shadow-lg" data-info-note>{{ infoNote }}</div>
    </div>
  </div>
</template>
