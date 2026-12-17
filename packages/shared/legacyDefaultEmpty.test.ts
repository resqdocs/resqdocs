// node --test --experimental-strip-types
// Altbestand aus 2.x: `defaultEmpty` an einer Einzelauswahl war wirkungslos und wird beim Übergang entfernt; an einer
// Mehrfachauswahl und an Feldern ohne Optionen bleibt alles, wie es ist.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Container } from './model.ts'
import { stripLegacySingleDefaultEmpty, stripLegacySingleDefaultEmptyJson } from './legacyDefaultEmpty.ts'
import { fillValue } from './fill.ts'

const tree: Container = {
  type: 'container',
  id: 'root',
  children: [
    { type: 'field', id: 'einzel', options: ['unauffällig', 'auffällig'], defaultEmpty: true },
    { type: 'field', id: 'mehrfach', options: ['a', 'b'], multiple: true, defaultEmpty: true },
    { type: 'field', id: 'text', default: 'Standard', defaultEmpty: true },
    {
      type: 'container',
      id: 'tief',
      children: [{ type: 'field', id: 'einzel2', options: ['x', 'y'], defaultEmpty: true, required: true }],
    },
  ],
}

test('Einzelauswahl verliert defaultEmpty (auch verschachtelt), Mehrfachauswahl behält es, Rest unverändert', () => {
  const r = stripLegacySingleDefaultEmpty(tree)
  assert.equal(r.changed, 2) // einzel, einzel2; das Textfeld ohne Optionen bleibt (dort ohne Wirkung)
  const f = (id: string) => JSON.stringify(r.tree).includes(`"id":"${id}"`)
  assert.ok(f('einzel') && f('mehrfach'))
  const einzel = r.tree.children[0] as { defaultEmpty?: boolean; options?: string[] }
  assert.equal(einzel.defaultEmpty, undefined)
  assert.deepEqual(einzel.options, ['unauffällig', 'auffällig'])
  const mehrfach = r.tree.children[1] as { defaultEmpty?: boolean }
  assert.equal(mehrfach.defaultEmpty, true)
  assert.equal((r.tree.children[2] as { defaultEmpty?: boolean }).defaultEmpty, true, 'Textfeld unverändert')
  const tief = (r.tree.children[3] as Container).children[0] as { defaultEmpty?: boolean; required?: boolean }
  assert.equal(tief.defaultEmpty, undefined)
  assert.equal(tief.required, true, 'andere Eigenschaften bleiben')
  // Das Original bleibt unberührt, und danach gilt wieder die Standard-Option wie in 2.5.0.
  assert.equal((tree.children[0] as { defaultEmpty?: boolean }).defaultEmpty, true)
  assert.equal(fillValue(r.tree.children[0] as never), 'unauffällig')
  assert.equal(fillValue(tree.children[0] as never), null)
})

test('nichts zu tun: derselbe Baum kommt zurück, 0 geändert', () => {
  const clean: Container = { type: 'container', id: 'r', children: [{ type: 'field', id: 'm', options: ['a'], multiple: true, defaultEmpty: true }, { type: 'field', id: 'e', options: ['a'] }] }
  const r = stripLegacySingleDefaultEmpty(clean)
  assert.equal(r.changed, 0)
  assert.equal(r.tree, clean)
})

test('JSON-Zeile: geänderte Fassung oder null; unlesbares JSON stört nicht', () => {
  const out = stripLegacySingleDefaultEmptyJson(JSON.stringify(tree))
  assert.ok(out && !JSON.parse(out).children[0].defaultEmpty)
  assert.equal(stripLegacySingleDefaultEmptyJson(JSON.stringify({ type: 'container', id: 'r', children: [] })), null)
  assert.equal(stripLegacySingleDefaultEmptyJson('{kaputt'), null)
  assert.equal(stripLegacySingleDefaultEmptyJson('"nur Text"'), null)
})
