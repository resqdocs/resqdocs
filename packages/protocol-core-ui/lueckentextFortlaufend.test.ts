// Läuft mit:  node --test --experimental-strip-types
// Lückentext „fortlaufend“ (Maintainer 2026-12-14, Rückmeldung zweier Tester): Eine Funktion wie PERRLA, die in einen
// Lückentext-Abschnitt eingefügt wird (nicht als Lücke in den Satz), stand immer auf einer neuen Zeile, auch mit dem
// Schalter. Jetzt: neu eingefügte Felder und Funktionen im Lückentext stehen fortlaufend hinter dem Satz, der Schalter
// wirkt auch dort; bestehende Elemente ohne Schalter bleiben auf eigener Zeile (Ausgabe bestehender Vorlagen gleich).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { render } from '@resqdocs/protocol-core/render'
import { findNode } from '@resqdocs/protocol-core/creator'
import type { Container, FieldFill, Node } from '@resqdocs/protocol-core/model'
import { useProtocolTree } from './useProtocolTree.ts'

const perrla = (extra: Record<string, unknown> = {}): Node =>
  ({ type: 'function', id: 'p', functionKind: 'perrla', title: 'PERRLA', showTitle: true, titleInline: true, heading: { prefix: '', suffix: ' ', fill: '', width: 0 }, ...extra }) as Node
const fill = { state: 'function', rows: [{ perrlaWeite: 'mittel', perrlaGleich: 'ja', perrlaRund: 'ja', perrlaLicht: 'prompt', perrlaAkko: 'ok' }] } as unknown as FieldFill
const tree = (sentence: string, child: Node, sep?: string): Container => ({
  type: 'container',
  id: 'root',
  children: [{ type: 'container', id: 'neuro', cloze: { parts: [sentence] }, ...(sep ? { separator: sep } : {}), children: [child] } as Container],
})
const PERRLA_TEXT = 'PERRLA unauffällig: Pupillen mittelweit, isokor, rund, prompt lichtreagibel. Akkommodation unauffällig.'

test('fortlaufend hinter dem Satz: nach Satzzeichen mit Leerzeichen, sonst mit dem Trenner, ohne Trenner direkt', () => {
  assert.equal(render(tree('Patient wach, orientiert.', perrla({ inline: true })), { p: fill }), `Patient wach, orientiert. ${PERRLA_TEXT}`)
  assert.equal(render(tree('Patient wach', perrla({ inline: true })), { p: fill }), `Patient wach, ${PERRLA_TEXT}`)
  assert.equal(render(tree('Patient wach', perrla({ inline: true }), ' / '), { p: fill }), `Patient wach / ${PERRLA_TEXT}`)
  assert.equal(render(tree('Patient wach', perrla({ inline: true, noSeparatorBefore: true })), { p: fill }), `Patient wach${PERRLA_TEXT}`)
})

test('ohne Schalter wie bisher auf eigener Zeile (bestehende Vorlagen geben gleich aus)', () => {
  assert.equal(render(tree('Patient wach, orientiert.', perrla()), { p: fill }), `Patient wach, orientiert.\n${PERRLA_TEXT}`)
})

test('mit Titel als eigene Zeile bleibt es ein eigener Block, auch mit Schalter', () => {
  const out = render(tree('Patient wach.', perrla({ inline: true, titleInline: false, heading: undefined })), { p: fill })
  assert.ok(out.startsWith('Patient wach.\n'), out)
})

test('neu eingefügt im Lückentext-Abschnitt: Feld und Funktion fortlaufend, Abschnitt nicht; außerhalb wie bisher', () => {
  const t = useProtocolTree()
  const rootId = t.root.value.id
  const cloze = t.insertSnippet(rootId, 'Über {{Grund}} aufgeklärt.', 'Aufklärung')
  assert.equal(cloze.type, 'container')
  const fn = t.addChild(cloze.id, 'function', 'perrla')
  const field = t.addChild(cloze.id, 'field')
  const sub = t.addChild(cloze.id, 'container')
  const outside = t.addChild(rootId, 'function', 'perrla')
  const get = (id: string) => findNode(t.root.value, id) as { inline?: boolean } | null
  assert.equal(get(fn.id)?.inline, true)
  assert.equal(get(field.id)?.inline, true)
  assert.notEqual(get(sub.id)?.inline, true)
  assert.notEqual(get(outside.id)?.inline, true)
  const snippet = t.insertSnippet(cloze.id, 'Text ohne Lücken')
  assert.equal(get(snippet.id)?.inline, true)
})
