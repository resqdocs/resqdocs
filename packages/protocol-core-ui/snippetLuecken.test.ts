// Wächter für Lücken in Textvorlagen: Entscheidungen, die am Gerät nicht von selbst auffielen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')
const template = (src: string): string => src.slice(src.indexOf('<template>'))
const fill = read('components/snippet/SnippetFillDialog.vue')
const insert = read('components/snippet/SnippetGapInsert.vue')
const long = read('components/LongTextDialog.vue')
const einsatz = read('../../apps/pico-pwa/src/components/rebuild/EinsatzField.vue')
const appList = read('../../apps/pico-pwa/src/components/library/SnippetLibrarySection.vue')
const edList = read('../../apps/protocol-editor/src/SnippetLibraryPanel.vue')

test('Ausfüllen: dasselbe Fenster wie der Lückentext, kein Nachbau; Werte bleiben aus dem Einsatz heraus', () => {
  assert.match(template(fill), /<ClozeFillDialog [^>]*\bsnippet\b/)
  assert.doesNotMatch(fill, /<Teleport|\.showModal\(|data-gap-option/, 'kein eigenes Fenster und keine eigene Abfrage')
  assert.match(fill, /provideLocalCaseValues\(values\)/)
  assert.match(fill, /snippetStartValues\(/, 'jedes Öffnen beginnt leer, Auswahl ohne vorgewählte Option')
})

test('„Abbrechen“ nur bei der Textvorlage: Knopf im Kopf über den Slot, Zurück schließt weiter über „Fertig“', () => {
  const dialog = template(read('components/cloze/ClozeFillDialog.vue'))
  assert.ok(dialog.indexOf('<slot name="head"') > dialog.indexOf('<header') && dialog.indexOf('<slot name="head"') < dialog.indexOf('data-cloze-done'))
  const head = template(fill).slice(template(fill).indexOf('<template #head'))
  assert.match(head, /data-snippet-fill-cancel[^>]*>Abbrechen</)
  assert.doesNotMatch(head.slice(0, head.indexOf('</template>')), /data-back-close|btn-primary/)
  assert.match(fill, /if \(keep\) emit\('done', text\)/)
})

test('Vorlage: Textvorlage mit Lücken wird zum Lückentext, App und Online-Editor melden es', () => {
  assert.match(read('useProtocolTree.ts'), /snippetTemplateNode\(text, title, nextId\)/)
  assert.match(read('../../apps/protocol-editor/src/useEditorTree.ts'), /snippetTemplateNode\(text, title, tree\.nextId\)/)
  assert.match(read('components/ContainerTreeNode.vue'), /tree\.insertSnippet\(props\.node\.id, text, title\)/)
  assert.match(read('../../apps/pico-pwa/src/components/rebuild/EditorView.vue'), /snippetClozeNotice\(node\)/)
  assert.match(read('../../apps/protocol-editor/src/App.vue'), /snippetClozeNotice\(node\)/)
})

test('Einsatz: mit Lücken erst die Auswahl schließen, dann ausfüllen; das Ergebnis geht durch dieselbe Einfüge-Logik', () => {
  const pick = einsatz.slice(einsatz.indexOf('function onPickSnippet'), einsatz.indexOf('}', einsatz.indexOf('function onPickSnippet')))
  assert.ok(pick.indexOf('snippetPickerOpen.value = false') < pick.indexOf('.open('), 'Auswahl zu, bevor das Fenster öffnet')
  assert.match(pick, /hasSnippetGaps\(text\)/)
  assert.match(pick, /else onInsertSnippet\(text\)/, 'ohne Lücken unverändert')
  assert.match(einsatz, /<SnippetPicker [^>]*@select="onPickSnippet"/)
  assert.match(einsatz, /<SnippetFillDialog [^>]*@done="onInsertSnippet"/)
  // Emoji-Filter gilt auch für den ausgefüllten Text (onInsertSnippet).
  assert.match(einsatz.slice(einsatz.indexOf('function onInsertSnippet')), /stripEmoji\(combined\)/)
})

test('„Lücke einfügen“: kleines Fenster ohne showModal, im nativen Schreib-Fenster an Ort und Stelle (samt ⓘ)', () => {
  assert.doesNotMatch(insert, /\.showModal\(|<dialog/)
  assert.match(template(insert), /<Teleport to="body" :disabled="!props\.teleport">/)
  assert.match(template(insert), /<InfoTip [^>]*:in-place="!props\.teleport"/)
  assert.match(template(insert), /data-back-close/, 'Zurück und Escape schließen über „Abbrechen“')
  assert.match(insert, /escapeIfTop\(/)
  // Gewählte Art nie btn-primary.
  assert.doesNotMatch(insert, /kind === '(text|choice)' \? 'btn-primary'/)
  // Im Schreib-Fenster liegt das kleine Fenster neben der Box (die skaliert), nicht in ihr.
  const t = template(long)
  assert.ok(t.indexOf('<slot name="layer"') > t.indexOf('class="modal-backdrop"'), 'Slot layer nach der Box')
  assert.ok(t.indexOf('<slot name="layer"') < t.indexOf('</dialog>'), 'Slot layer im Fenster')
})

test('App und Online-Editor: gleiche Beschriftung, Zähler und Hervorhebung', () => {
  for (const [name, src] of [['App', appList], ['Editor', edList]] as const) {
    assert.match(src, />Lücke einfügen</, name)
    assert.match(src, /gapCountLabel\(countSnippetGaps\(s\.text\)\)/, name)
    assert.match(src, /<SnippetText /, name)
    assert.match(src, /<SnippetGapInsert /, name)
  }
  assert.match(appList, /<template #layer="\{ insert, refocus \}">/, 'App: im Schreib-Fenster an der Schreibmarke')
  assert.match(edList, /<SnippetGapInsert [^>]*\bteleport\b/, 'Editor: an body')
})
