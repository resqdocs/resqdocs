<script setup lang="ts">
/**
 * Auswahl beim Teilen und Exportieren (Maintainer 2026-12-12): Oben steht nur, was geteilt wird - beim Öffnen genau
 * die gewählte Vorlage. Mehr (weitere Vorlagen, Protokollbausteine, Textvorlagen) kommt erst über
 * „Mehr mitteilen“ dazu; die Auswahl dort ist eingeklappt, bis man sie öffnet. Gemeinsam für App (TemplateIO) und
 * Online-Editor (ShareDialog), damit beide gleich aussehen. Das Format baut collectionIO.exportCollection.
 * Leere Textvorlagen sind nicht wählbar (die Gegenseite lehnte sie ab).
 */
import { computed, ref } from 'vue'
import type { Container } from '@resqdocs/protocol-core/model'
import { templateLabel } from '../nodeLabel'

const props = defineProps<{
  templates: readonly Container[]
  blocks: readonly { id: string; title?: string }[]
  snippets: readonly { id: string; title?: string; text: string }[]
}>()
const templateIds = defineModel<string[]>('templateIds', { required: true })
const blockIds = defineModel<string[]>('blockIds', { required: true })
const snippetIds = defineModel<string[]>('snippetIds', { required: true })

const open = ref(false)
const waehlbareSnippets = computed(() => props.snippets.filter((s) => s.text.trim()))
const name = (x: { id: string; title?: string }): string => x.title?.trim() || 'ohne Titel'
function toggle(list: string[], id: string, on: boolean): string[] {
  return on ? [...new Set([...list, id])] : list.filter((x) => x !== id)
}
const checked = (e: Event): boolean => (e.target as HTMLInputElement).checked

// Was geteilt wird, in der Reihenfolge der Bibliotheken (nicht der Klick-Reihenfolge).
type Teil = { key: string; art: string; name: string; remove: () => void }
const chosen = computed<Teil[]>(() => [
  ...props.templates.filter((t) => templateIds.value.includes(t.id)).map((t) => ({ key: 't' + t.id, art: 'Protokollvorlage', name: templateLabel(t), remove: () => (templateIds.value = templateIds.value.filter((x) => x !== t.id)) })),
  ...props.blocks.filter((b) => blockIds.value.includes(b.id)).map((b) => ({ key: 'b' + b.id, art: 'Protokollbaustein', name: name(b), remove: () => (blockIds.value = blockIds.value.filter((x) => x !== b.id)) })),
  ...waehlbareSnippets.value.filter((s) => snippetIds.value.includes(s.id)).map((s) => ({ key: 's' + s.id, art: 'Textvorlage', name: name(s), remove: () => (snippetIds.value = snippetIds.value.filter((x) => x !== s.id)) })),
])
const alleVorlagen = computed(() => props.templates.length > 0 && props.templates.every((t) => templateIds.value.includes(t.id)))
const alleBlocks = computed(() => props.blocks.length > 0 && props.blocks.every((b) => blockIds.value.includes(b.id)))
const alleSnippets = computed(() => waehlbareSnippets.value.length > 0 && waehlbareSnippets.value.every((s) => snippetIds.value.includes(s.id)))
</script>

<template>
  <div class="min-w-0 space-y-2" data-share-pick-root>
    <div class="min-w-0 space-y-1">
      <span class="text-xs font-semibold text-base-content/75">Du teilst</span>
      <ul v-if="chosen.length" class="flex max-h-48 flex-col overflow-y-auto rounded border border-base-300" data-share-chosen>
        <li v-for="c in chosen" :key="c.key" class="flex min-h-11 items-center gap-2 border-b border-base-200 px-3 last:border-b-0">
          <span class="flex min-w-0 flex-1 flex-col py-1">
            <span class="truncate text-sm">{{ c.name }}</span>
            <span class="text-xs text-base-content/75">{{ c.art }}</span>
          </span>
          <button v-if="chosen.length > 1" type="button" class="btn btn-ghost btn-sm min-h-11 shrink-0" :aria-label="`${c.name} nicht mitteilen`" data-share-remove @click="c.remove()">Entfernen</button>
        </li>
      </ul>
      <p v-else class="text-xs text-warning" data-share-empty>Noch nichts gewählt. Unter „Mehr mitteilen“ mindestens eine Protokollvorlage, einen Protokollbaustein oder eine Textvorlage wählen.</p>
    </div>

    <button type="button" class="btn btn-sm min-h-11 w-full justify-between" :aria-expanded="open" data-share-more @click="open = !open">
      <span>Mehr mitteilen</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="h-4 w-4 shrink-0 transition-transform" :class="open ? 'rotate-180' : ''" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6" />
      </svg>
    </button>

    <div v-if="open" class="min-w-0 space-y-2" data-share-more-list>
      <div v-if="templates.length" class="min-w-0 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-base-content/75">Protokollvorlagen</span>
          <button v-if="templates.length > 1" type="button" class="btn btn-ghost btn-xs min-h-8" data-share-all @click="templateIds = alleVorlagen ? [] : templates.map((t) => t.id)">{{ alleVorlagen ? 'Keine' : 'Alle' }}</button>
        </div>
        <div class="flex max-h-48 flex-col overflow-y-auto rounded border border-base-300">
          <label v-for="t in templates" :key="t.id" class="flex min-h-11 cursor-pointer items-center gap-3 border-b border-base-200 px-3 last:border-b-0">
            <input type="checkbox" class="checkbox checkbox-sm" :checked="templateIds.includes(t.id)" :data-share-pick="t.id" @change="templateIds = toggle(templateIds, t.id, checked($event))" />
            <span class="min-w-0 flex-1 truncate text-sm">{{ templateLabel(t) }}</span>
          </label>
        </div>
      </div>
      <div v-if="blocks.length" class="min-w-0 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-base-content/75">Protokollbausteine</span>
          <button v-if="blocks.length > 1" type="button" class="btn btn-ghost btn-xs min-h-8" data-share-blocks-all @click="blockIds = alleBlocks ? [] : blocks.map((b) => b.id)">{{ alleBlocks ? 'Keine' : 'Alle' }}</button>
        </div>
        <div class="flex max-h-48 flex-col overflow-y-auto rounded border border-base-300">
          <label v-for="b in blocks" :key="b.id" class="flex min-h-11 cursor-pointer items-center gap-3 border-b border-base-200 px-3 last:border-b-0">
            <input type="checkbox" class="checkbox checkbox-sm" :checked="blockIds.includes(b.id)" :data-share-block="b.id" @change="blockIds = toggle(blockIds, b.id, checked($event))" />
            <span class="min-w-0 flex-1 truncate text-sm">{{ name(b) }}</span>
          </label>
        </div>
      </div>
      <div v-if="snippets.length" class="min-w-0 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold text-base-content/75">Textvorlagen</span>
          <button v-if="waehlbareSnippets.length > 1" type="button" class="btn btn-ghost btn-xs min-h-8" data-share-snippets-all @click="snippetIds = alleSnippets ? [] : waehlbareSnippets.map((s) => s.id)">{{ alleSnippets ? 'Keine' : 'Alle' }}</button>
        </div>
        <div class="flex max-h-48 flex-col overflow-y-auto rounded border border-base-300">
          <label v-for="s in snippets" :key="s.id" class="flex min-h-11 items-center gap-3 border-b border-base-200 px-3 last:border-b-0" :class="s.text.trim() ? 'cursor-pointer' : 'opacity-60'">
            <input type="checkbox" class="checkbox checkbox-sm" :checked="snippetIds.includes(s.id)" :disabled="!s.text.trim()" :data-share-snippet="s.id" @change="snippetIds = toggle(snippetIds, s.id, checked($event))" />
            <span class="min-w-0 flex-1 truncate text-sm">{{ name(s) }}</span>
            <span v-if="!s.text.trim()" class="text-xs text-base-content/75">leer</span>
          </label>
        </div>
      </div>
    </div>
  </div>
</template>
