// Wächter: Schalter „Inline“ auch an Abschnitten (Maintainer 2026-12-11). Anlass: Eine Mehrfachauswahl allein in
// einem Abschnitt ohne Titel konnte nicht an die vorige Zeile anhängen, obwohl der Renderer `inline` am Abschnitt
// seit 1.0.0 beachtet.
// - Dieselbe Beschriftung wie bei Feldern und Funktionen (App-Aufbau und Online-Editor teilen das Panel).
// - Der Schalter erscheint genau dann, wenn er im Protokolltext etwas ändert: nicht an der Wurzel, nicht solange der
//   Titel des Abschnitts in einer eigenen Zeile ausgegeben wird (dann bleibt er ein Block).
// - Am Abschnitt erklärt ein eigenes ⓘ, was angehängt wird.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { render } from '@resqdocs/protocol-core/render'
import type { Container, Node } from '@resqdocs/protocol-core/model'
import { inlineSwitchShown, showTitlePatch } from './titleFormat.ts'
import { INFO } from './terms.ts'

const panel = readFileSync(new URL('components/ContainerProperties.vue', import.meta.url), 'utf8')

test('ein Schalter „Fortlaufend“ (früher „Inline“) für Feld, Funktion und Abschnitt, gesteuert über inlineSwitchShown', () => {
  assert.equal(panel.match(/Fortlaufend \(direkt hinter dem vorigen Element\)/g)?.length, 1)
  assert.match(panel, /<template v-if="inlineSwitchShown\(node, isRoot\)">\s*<label[^>]*>\s*<input[^>]*:checked="node\.inline === true"/)
  assert.match(panel, /:info="node\.type === 'container' \? INFO\.sectionInline : INFO\.inline"/)
  // „Kein Trenner davor“ hängt weiter am eingeschalteten Inline, auch am Abschnitt (der Renderer beachtet beides).
  assert.match(panel, /<label v-if="node\.inline"[^>]*>\s*<input[^>]*:checked="node\.noSeparatorBefore === true"/)
})

test('Abschnitt: Schalter sichtbar ohne Titel, mit Titel in der Zeile und mit verstecktem Titel; nie an der Wurzel', () => {
  const s = (extra: Partial<Container>): Node => ({ type: 'container', id: 's', children: [], ...extra })
  assert.equal(inlineSwitchShown(s({}), false), true)
  assert.equal(inlineSwitchShown(s({}), true), false, 'Wurzel')
  assert.equal(inlineSwitchShown(s({ showTitle: true, title: '' }), false), true, 'Titel leer: nichts steht in eigener Zeile')
  assert.equal(inlineSwitchShown(s({ showTitle: false, title: 'Qualität' }), false), true)
  assert.equal(inlineSwitchShown(s({ showTitle: true, title: 'Qualität', titleInline: true }), false), true)
  assert.equal(inlineSwitchShown(s({ showTitle: true, title: 'Qualität' }), false), false, 'Titel als eigene Zeile')
})

test('Feld und Funktion: unverändert (aus, solange der Titel in einer eigenen Zeile steht)', () => {
  const f = (extra: object): Node => ({ type: 'field', id: 'f', title: 'Puls', ...extra }) as Node
  assert.equal(inlineSwitchShown(f({}), false), true)
  assert.equal(inlineSwitchShown(f({ showTitle: true }), false), true)
  assert.equal(inlineSwitchShown(f({ showTitle: true, multiline: true }), false), false)
  assert.equal(inlineSwitchShown(f({ showTitle: true, titleInline: false }), false), false)
  const fn = (extra: object): Node => ({ type: 'function', id: 'n', functionKind: 'packYears', title: 'PY', ...extra }) as Node
  assert.equal(inlineSwitchShown(fn({ showTitle: true }), false), false)
  assert.equal(inlineSwitchShown(fn({ showTitle: true, titleInline: true }), false), true)
})

test('am Abschnitt erscheint der Schalter genau dann, wenn er den Protokolltext ändert', () => {
  const variants: Partial<Container>[] = [
    {},
    { title: 'Qualität' },
    { title: 'Qualität', showTitle: true },
    { title: 'Qualität', showTitle: true, titleInline: true },
    { title: 'Qualität', showTitle: true, titleInline: false },
    { title: '', showTitle: true },
  ]
  for (const v of variants) {
    const abschnitt = (inline: boolean): Container => ({ type: 'container', id: 's', heading: { prefix: '', suffix: ': ', fill: '', width: 0, fillMode: 'inclusive' }, ...v, inline, children: [{ type: 'field', id: 'a', default: 'rhythmisch' }] })
    const tree = (inline: boolean): Container => ({ type: 'container', id: 'r', children: [{ type: 'field', id: 'p', default: 'Puls 80' }, abschnitt(inline)] })
    const wirkt = render(tree(true)) !== render(tree(false))
    assert.equal(inlineSwitchShown(abschnitt(false), false), wirkt, JSON.stringify(v))
  }
})

// Begriff „Fortlaufend“ statt „Inline“ (Maintainer 2026-12-14). Übergang: Der Hinweis nennt den alten Namen noch
// mindestens fünf Versionen, also nicht vor 3.5.0 entfernen (dann diesen Test anpassen).
test('Schalter heißt „Fortlaufend“, der Hinweis nennt im Übergang noch den alten Namen „Inline“', () => {
  assert.match(panel, />Fortlaufend \(direkt hinter dem vorigen Element\)</)
  assert.doesNotMatch(panel, />Inline \(/)
  for (const info of [INFO.inline, INFO.sectionInline]) {
    assert.equal(info.title, 'Fortlaufend')
    assert.match(info.text!, /Früher hieß der Schalter „Inline“\./)
    assert.deepEqual(info.examples!.map((e) => e.label), ['Fortlaufend', 'Nicht fortlaufend'])
  }
})

test('das ⓘ am Abschnitt nennt, was angehängt wird und wann er auf einer neuen Zeile bleibt', () => {
  assert.equal(INFO.sectionInline.title, 'Fortlaufend')
  assert.match(INFO.sectionInline.text!, /erste Zeile/)
  assert.match(INFO.sectionInline.text!, /Titel als eigene Zeile/)
  // Der Name des Schalters, auf den das ⓘ verweist, steht so im Panel.
  assert.match(panel, />Titel als eigene Zeile \(/)
})

test('Titel eines Abschnitts einblenden räumt Inline, wenn er damit in einer eigenen Zeile steht', () => {
  const s = (extra: Partial<Container>): Node => ({ type: 'container', id: 's', title: 'Qualität', children: [], inline: true, ...extra })
  assert.deepEqual(showTitlePatch(s({}), true), { showTitle: true, inline: false, noSeparatorBefore: false })
  assert.deepEqual(showTitlePatch(s({ titleInline: true }), true), { showTitle: true }, 'Titel in der Zeile: Inline bleibt')
  assert.deepEqual(showTitlePatch(s({ title: '' }), true), { showTitle: true }, 'ohne Titel steht nichts in eigener Zeile')
  assert.deepEqual(showTitlePatch(s({}), false), { showTitle: false })
  assert.deepEqual(showTitlePatch(s({ inline: undefined }), true), { showTitle: true }, 'nichts zu räumen')
})
