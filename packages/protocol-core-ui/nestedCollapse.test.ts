// node --test --experimental-strip-types
// Keine Klappbox in einer Klappbox (P4): der Schalter „einklappbar“ sagt, wenn er wirkungslos ist (Maintainer 2026-12-16).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Container } from '@resqdocs/protocol-core/model'
import { collapsingAncestor } from './nestedCollapse.ts'
import { INFO, NESTED_COLLAPSE_TEXT } from './terms.ts'

const c = (id: string, children: Container['children'] = [], extra: Partial<Container> = {}): Container =>
  ({ type: 'container', id, title: id, children, ...extra }) as Container

test('nächster einklappbarer Vorfahr, ohne Wurzel und ohne den Abschnitt selbst', () => {
  const inner = c('innen', [], { collapsible: true })
  const mid = c('mitte', [inner])
  const outer = c('aussen', [mid], { collapsible: true })
  const root = c('wurzel', [outer], { collapsible: true })
  assert.equal(collapsingAncestor(root, 'innen')?.id, 'aussen')
  assert.equal(collapsingAncestor(root, 'aussen'), null, 'die Wurzel zählt nicht')
  const flat = c('wurzel', [c('a', [c('b')])])
  assert.equal(collapsingAncestor(flat, 'b'), null)
})

test('Eigenschaften: Schalter ausgegraut, solange nicht gesetzt, Hinweis mit Namen; ⓘ erklärt es', () => {
  const v = readFileSync(new URL('./components/ContainerProperties.vue', import.meta.url), 'utf8')
  assert.match(v, /:disabled="!!collapseOuter && node\.collapsible !== true"/)
  assert.match(v, /data-nested-collapse-note>\{\{ NESTED_COLLAPSE_TEXT\.note\(nodeLabel\(collapseOuter\)\) \}\}/)
  assert.match(NESTED_COLLAPSE_TEXT.note('Atmung'), /Wirkt hier nicht: Der übergeordnete Abschnitt „Atmung“ ist schon einklappbar/)
  assert.match(INFO.collapsible.text, /keine Klappbox in einer Klappbox/)
})
