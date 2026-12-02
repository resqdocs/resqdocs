// Struktur-Test auf EinsatzField.vue: haelt die bewusste Entscheidung fest, dass lange Optionslisten
// fuer Einfach- UND Mehrfachauswahl gleich durchsuchbar sind und die Schwelle EINMAL zentral definiert ist.
// Kein DOM-Testsetup im Projekt - deshalb wie templateRefs.test.ts ueber den echten Vue-Compiler.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sfc = require_('@vue/compiler-sfc/dist/compiler-sfc.cjs.js') as any

const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any

const source = readFileSync(fileURLToPath(new URL('EinsatzField.vue', import.meta.url)), 'utf8')
const { descriptor } = sfc.parse(source)

function collect(node: Node, out: Node[] = []): Node[] {
  if (node.type === ELEMENT && node.tag === 'OptionSearchList') out.push(node)
  for (const child of node.children ?? []) collect(child, out)
  return out
}
const hasAttr = (el: Node, name: string): boolean => (el.props ?? []).some((p: Node) => p.type === ATTRIBUTE && p.name === name)
const guard = (el: Node): string =>
  (el.props ?? []).find((p: Node) => p.type === DIRECTIVE && p.name === 'else-if')?.exp?.content ?? ''

test('die durchsuchbare Liste gibt es fuer Einfach- UND Mehrfachauswahl', () => {
  const lists = collect(descriptor.template.ast)
  assert.equal(lists.length, 2, 'je eine OptionSearchList im Multi- und im Single-Zweig')
  assert.equal(lists.filter((l) => hasAttr(l, 'multiple')).length, 1, 'genau eine davon im Mehrfachauswahl-Zweig')
  for (const l of lists) assert.equal(guard(l), 'useSearch', 'beide haengen an derselben Schwelle (useSearch)')
})

test('die Schwelle kommt aus dem gemeinsamen Kern, nicht als feste Zahl im Feld', () => {
  const script = descriptor.scriptSetup?.content ?? ''
  assert.match(script, /useSearch\s*=\s*computed\(\(\)\s*=>\s*options\.value\.length\s*>=\s*OPTION_SEARCH_MIN\)/)
})

test('ein offenes Dropdown hebt seine Karte ueber die folgenden Abschnitte - unter die Sticky-Leiste', () => {
  // Bewusste Entscheidung: schwebend statt aufklappen. Ohne diese Regel malen spaetere Karten (collapse =
  // eigener Stapel-Kontext) und „nicht erhoben"-Zeilen ueber die offene Liste (Geraetetest).
  const css = readFileSync(fileURLToPath(new URL('../../style.css', import.meta.url)), 'utf8')
  const rule = css.match(/\.collapse:has\(\.dropdown\[open\]\)\s*\{([^}]*)\}/)
  assert.ok(rule, 'Regel .collapse:has(.dropdown[open]) fehlt in style.css')
  assert.match(rule[1], /position:\s*relative/)
  const z = Number(rule[1].match(/z-index:\s*(\d+)/)?.[1])
  assert.ok(z > 0 && z < 5, `z-index ${z}: muss ueber den Karten (>0) und unter der Sticky-Leiste z-[5] liegen`)

  // Die Tab-Leiste (daisyUI-dock, von Haus aus nur z-index 1) muss UEBER der angehobenen Karte liegen -
  // sonst verdeckt das offene Dropdown die Navigation (Geraetetest).
  const app = readFileSync(fileURLToPath(new URL('../../App.vue', import.meta.url)), 'utf8')
  const dock = app.match(/<nav class="dock\b([^"]*)"/)
  assert.ok(dock, 'Dock-Navigation nicht gefunden')
  const dz = Number(dock[1].match(/\bz-(?:\[)?(\d+)\]?/)?.[1] ?? 1)
  assert.ok(dz > z, `Dock z-index ${dz} muss ueber der angehobenen Karte (${z}) liegen`)
})

test('der Eintrag „individuell" steht in JEDER Listen-Darstellung und fuehrt direkt in den ✎-Modus', () => {
  // individuell ist eine Option der Liste, nicht nur der Schalter vor dem Titel.
  // Sechs Darstellungen: offene Liste, Dropdown, durchsuchbare Liste - je Einfach- und Mehrfachauswahl.
  const all: Node[] = []
  const walk = (n: Node): void => {
    if (n.type === ELEMENT) all.push(n)
    for (const c of n.children ?? []) walk(c)
  }
  walk(descriptor.template.ast)
  const on = (el: Node, event: string): string =>
    (el.props ?? []).find((p: Node) => p.type === DIRECTIVE && p.name === 'on' && p.arg?.content === event)?.exp?.content ?? ''
  const buttons = all.filter((el) => el.tag === 'button' && on(el, 'click') === 'openIndividuell')
  assert.equal(buttons.length, 3, 'offene Liste (Einfach + Mehrfach) und Mehrfach-Dropdown')
  const lists = all.filter((el) => el.tag === 'OptionSearchList')
  for (const l of lists) assert.equal(on(l, 'custom'), 'openIndividuell', 'durchsuchbare Liste meldet den Eintrag')
  const nativeOption = all.filter((el) => el.tag === 'option' && hasAttr(el, 'value'))
  assert.equal(nativeOption.length, 1, 'natives Dropdown der Einfachauswahl fuehrt den Eintrag als value -1')
  const script = descriptor.scriptSetup?.content ?? ''
  assert.match(script, /if \(i < 0\) openIndividuell\(\)/)
})

test('abgehakte letzte Option: die Mehrfachauswahl bleibt offen statt einzuklappen', () => {
  const script = descriptor.scriptSetup?.content ?? ''
  assert.match(script, /emptiedByUncheck\.value = next\.state === 'excluded' && !props\.node\.required/)
  assert.match(source, /<div v-if="showMultiOptions" class="pl-9">/)
})

test('große Auswahl: Liste über den ganzen Bildschirm, Suchfeld standardmäßig unten (Maintainer 2026-11-30)', () => {
  const list = readFileSync(fileURLToPath(new URL('OptionSearchList.vue', import.meta.url)), 'utf8')
  // Fenster wie ListSheet: an body, eigene Ebene, kein natives showModal (darüber muss noch etwas öffnen können).
  assert.match(list, /<Teleport to="body">/)
  assert.match(list, /class="modal modal-open modal-top z-\[35\]/)
  assert.doesNotMatch(list, /\.showModal\(/)
  // Zurück (Android) und Esc laufen über „Fertig“.
  assert.match(list, /data-back-close data-option-search-done/)
  // iOS öffnet die Tastatur nur, wenn der Fokus im selben Tipp im Suchfeld landet: Fenster direkt am DOM einblenden.
  assert.match(list, /w\.hidden = false[^\n]*\n\s*searchInput\.value\?\.focus/)
  // Standard unten; nur die Einstellung „top“ stellt das Suchfeld nach oben.
  assert.match(list, /searchAtTop = computed\(\(\) => settings\.optionSearchPosition === 'top'\)/)
  const types = readFileSync(fileURLToPath(new URL('../../storage/types.ts', import.meta.url)), 'utf8')
  assert.match(types, /optionSearchPosition: 'bottom',/)
})

test('große Auswahl: Ankreuzen lässt die Suche markiert stehen, das Suchfeld behält den Fokus (Maintainer 2026-12-01)', () => {
  const list = readFileSync(fileURLToPath(new URL('OptionSearchList.vue', import.meta.url)), 'utf8')
  const toggle = list.slice(list.indexOf('function toggle('), list.indexOf('function onSearchTap('))
  assert.doesNotMatch(toggle, /query\.value = ''/, 'Suchbegriff bleibt nach dem Ankreuzen')
  assert.equal(list.split('@pointerdown="keepSearch"').length - 1, 2, 'beide Checkbox-Zeilen (Gewählt und Treffer)')
  // nur WÄHREND einer Suche: bei leerem Suchfeld schließt das Ankreuzen die Tastatur, die Liste hat die volle Höhe
  assert.match(list, /const searching = !!input && document\.activeElement === input && query\.value\.trim\(\) !== ''/)
  assert.match(list, /if \(searching\) e\.preventDefault\(\)/)
  // Kompromiss: Begriff bleibt, ist markiert; lostippen ersetzt ihn
  assert.match(toggle, /input\.setSelectionRange\(0, input\.value\.length\)/)
  // Rückfallweg (Android: der Tipp auf die Zeile nimmt den Fokus doch): zurück ins Suchfeld, Tastatur bleibt
  assert.match(toggle, /if \(document\.activeElement !== input\) input\.focus\(\{ preventScroll: true \}\)/)
})

test('große Auswahl: der Merker gehört zu einem Tipp, ein Tipp ins Suchfeld markiert den Begriff erneut', () => {
  const list = readFileSync(fileURLToPath(new URL('OptionSearchList.vue', import.meta.url)), 'utf8')
  // abgebrochener Tipp (die Liste scrollt): Merker sofort weg, sonst risse ein späteres Ankreuzen den Fokus ins Suchfeld
  assert.match(list, /if \(e\.type === 'pointercancel'\) \{\n\s*searchTap = 0/)
  assert.equal(list.split('@pointerup="endTap" @pointercancel="endTap"').length - 1, 2)
  // Tipp ins Suchfeld bei markiertem Begriff: wieder alles markieren (sonst hinge die neue Nummer am alten Begriff)
  const tap = list.slice(list.indexOf('function onSearchTap('), list.indexOf('function pick('))
  assert.match(tap, /if \(!replaceOnTap\) return\n\s*replaceOnTap = false/, 'nur der erste Tipp, der zweite setzt die Schreibmarke')
  assert.match(tap, /setTimeout\(\(\) => \{\n\s*if \(document\.activeElement === input && input\.value\) input\.setSelectionRange\(0, input\.value\.length\)/, 'nach dem Klick: der Browser setzt die Schreibmarke erst danach')
  assert.equal(list.split('@click="onSearchTap"').length - 1, 2, 'Suchfeld oben und unten')
  assert.equal(list.split('@input="onSearchInput"').length - 1, 2)
})

test('große Auswahl: eben Abgehaktes bleibt bis zum Suchwechsel stehen, das Kästchen zeigt den echten Stand', () => {
  const list = readFileSync(fileURLToPath(new URL('OptionSearchList.vue', import.meta.url)), 'utf8')
  assert.match(list, /const kept = unticked\.value\.filter\(\(o\) => !selectedSet\.value\?\.has\(o\) && !rest\.includes\(o\)\)/)
  assert.match(list, /watch\(query, \(\) => \{\n\s*unticked\.value = \[\]/)
  // Pflichtfeld: einzige Standard-Option abgehakt -> das Feld lehnt ab, das Kästchen darf nicht leer stehen bleiben
  assert.match(list, /if \(box\?\.isConnected\) box\.checked = !!selectedSet\.value\?\.has\(opt\)/)
  assert.match(source, /box\.isConnected \? \(box\.checked = selectedOptionSet\.value\.has\(opt\)\) : 0/)
  assert.equal(source.split('@change="toggleMulti(opt, $event)"').length - 1, 2, 'beide Checkbox-Listen im Feld')
})
