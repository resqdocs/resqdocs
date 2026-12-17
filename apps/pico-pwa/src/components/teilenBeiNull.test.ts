// Wächter: Das Teilen-Fenster fängt bei jedem Öffnen und nach jedem Schließen bei null an. Früher blieb der Link
// der vorigen Vorlage stehen, wenn man danach eine andere Vorlage teilen wollte. Dazu: Geteilt wird erst nur die
// gewählte Vorlage; weitere Vorlagen, Protokollbausteine und Textvorlagen kommen über „Mehr mitteilen“ dazu.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const templateIo = read('./rebuild/TemplateIO.vue')
const libraryBar = read('./rebuild/LibraryBar.vue')
const pick = read('../../../../packages/protocol-core-ui/components/SharePick.vue')

test('Teilen fängt bei null an: nur die aktive Vorlage, kein Link von vorher, Auswahl eingeklappt', () => {
  const reset = /function resetShare\(\): void \{([\s\S]*?)\n\}/.exec(templateIo)?.[1] ?? ''
  for (const zeile of ['selectedIds.value = [root.value.id]', 'blockIds.value = []', 'snippetIds.value = []', 'shareLink.value = null', "ttl.value = 'burn'", 'shareRound.value++']) {
    assert.ok(reset.includes(zeile), `resetShare: ${zeile}`)
  }
  // Öffnen über das Teilen-Symbol und über „Als Datei exportieren“ setzt zurück, bevor etwas gezeigt wird.
  assert.match(templateIo, /function openShare\(\): void \{\s*resetShare\(\)/)
  assert.match(templateIo, /function openExport\(\): void \{\s*resetShare\(\)/)
  // Schließen des Blatts setzt ebenfalls zurück (Schließen-Knopf, Hintergrund, nach einem Import).
  assert.match(libraryBar, /watch\(dataOpen, \(open\) => \{ if \(!open\) dataIo\.value\?\.resetShare\(\) \}\)/)
  // Die Auswahl wird je Runde neu eingehängt, damit „Mehr mitteilen“ wieder eingeklappt ist.
  assert.match(templateIo, /<SharePick\s+:key="shareRound"/)
  // Jede Änderung der Auswahl verwirft den alten Link (auch der Wechsel der aktiven Vorlage).
  assert.match(templateIo, /watch\(\[selectedIds, blockIds, snippetIds\], \(\) => \{ shareLink\.value = null \}\)/)
})

test('Auswahl: oben nur, was geteilt wird; mehr erst über „Mehr mitteilen“ (eingeklappt)', () => {
  assert.match(pick, /const open = ref\(false\)/)
  assert.match(pick, />Du teilst</)
  assert.match(pick, /data-share-more @click="open = !open"/)
  assert.match(pick, /<div v-if="open"[^>]*data-share-more-list>/)
  // Das Einzige in der Liste lässt sich nicht entfernen (sonst stünde man mit einem Tipp bei „nichts gewählt“).
  assert.match(pick, /<button v-if="chosen\.length > 1"[^>]*data-share-remove/)
  // Kein Häkchen „… mitteilen“ mehr, das erst eine zweite Liste aufklappt.
  for (const src of [pick, templateIo]) assert.doesNotMatch(src, /withBlocks|withSnippets|Welche Vorlagen\?/)
  // Trefferflächen: Zeilen, „Mehr mitteilen“ und „Entfernen“ mindestens 44 px.
  assert.match(pick, /data-share-more/)
  assert.match(pick, /class="btn btn-sm min-h-11 w-full justify-between"/)
  assert.match(pick, /class="btn btn-ghost btn-sm min-h-11 shrink-0"[^>]*data-share-remove/)
})
