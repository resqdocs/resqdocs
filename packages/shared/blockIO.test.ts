// Laeuft mit:  node --test --experimental-strip-types
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportBlock, parseBlock, BLOCK_SCHEMA, BLOCK_VERSION } from './blockIO.ts'
import { exportTemplate, parseTemplate } from './templateIO.ts'
import { createContainer, createField, addChild } from './creator.ts'
import type { Container } from './model.ts'

const sample = (id = 'blk-1', title = 'Anamnese'): Container => {
  let root: Container = createContainer(id)
  root = addChild(root, id, createField('f1')) as Container
  return { ...root, title }
}

test('exportBlock -> parseBlock: Roundtrip, eigene Instanz, ids/Titel/Kinder erhalten', () => {
  const b = sample()
  const r = parseBlock(exportBlock(b))
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.tree.id, 'blk-1')
  assert.equal(r.tree.title, 'Anamnese')
  assert.equal(r.tree.children.length, 1)
  assert.notEqual(r.tree, b) // eigene Instanz (kein geteilter Ref)
})

test('exportBlock: versioniertes Huelle-Format mit eigenem Schema', () => {
  const o = JSON.parse(exportBlock(sample())) as { schema: string; version: number; tree: unknown }
  assert.equal(o.schema, BLOCK_SCHEMA)
  assert.equal(o.version, BLOCK_VERSION)
  assert.ok(o.tree)
})

test('parseBlock: klare Fehler bei kaputtem JSON / falschem Schema / zu neuer Version / ohne Container', () => {
  assert.equal(parseBlock('{kaputt').ok, false)
  assert.equal(parseBlock(JSON.stringify({ schema: 'resqdocs-protocol', version: 1, tree: sample() })).ok, false)
  assert.equal(parseBlock(JSON.stringify({ schema: BLOCK_SCHEMA, version: BLOCK_VERSION + 1, tree: sample() })).ok, false)
  assert.equal(parseBlock(JSON.stringify({ schema: BLOCK_SCHEMA, version: 1, tree: { type: 'field', id: 'x' } })).ok, false)
})

test('Trennung: parseTemplate lehnt Block-Datei ab, parseBlock lehnt Vorlagen-Datei ab; jeder parst SEINE', () => {
  const blockFile = exportBlock(sample('blk-9', 'Block'))
  const templateFile = exportTemplate(sample('proto-9', 'Vorlage'))
  assert.equal(parseTemplate(blockFile).ok, false) // Block-Datei ist keine Vorlage
  assert.equal(parseBlock(templateFile).ok, false) // Vorlagen-Datei ist kein Block
  assert.equal(parseBlock(blockFile).ok, true)
  assert.equal(parseTemplate(templateFile).ok, true)
})

test('KOMPAT: Block mit multiple/exclusiveOptions-Feld (Version 1) wird akzeptiert (kein Versions-Bump)', () => {
  const json = JSON.stringify({
    schema: BLOCK_SCHEMA, version: BLOCK_VERSION,
    tree: { type: 'container', id: 'blk-x', children: [
      { type: 'field', id: 'm', title: 'Auskultation', multiple: true,
        options: ['Beidseits belüftet', 'Giemen'], exclusiveOptions: ['Beidseits belüftet'] },
    ] },
  })
  const r = parseBlock(json)
  assert.equal(r.ok, true)
  // Feld-Properties bleiben erhalten (kein Whitelist-Stripping) -> neue App nutzt sie, alte ignoriert sie.
  if (r.ok) {
    const f = r.tree.children[0] as { multiple?: boolean; exclusiveOptions?: string[] }
    assert.equal(f.multiple, true)
    assert.deepEqual(f.exclusiveOptions, ['Beidseits belüftet'])
  }
})

test('KOMPAT: Feld mit customMultiline (Version 1) wird akzeptiert und bleibt erhalten (kein Versions-Bump)', () => {
  const json = JSON.stringify({
    schema: BLOCK_SCHEMA, version: BLOCK_VERSION,
    tree: { type: 'container', id: 'blk-y', children: [
      { type: 'field', id: 'a', title: 'Atmung', options: ['unauffällig', 'Dyspnoe'], allowCustom: true, customMultiline: true },
    ] },
  })
  const r = parseBlock(json)
  assert.equal(r.ok, true)
  // Additive Eigenschaft: neue App zeigt bei „individuell" das grosse Textfeld, aeltere die einzelne Zeile.
  if (r.ok) {
    const f = r.tree.children[0] as { allowCustom?: boolean; customMultiline?: boolean }
    assert.equal(f.allowCustom, true)
    assert.equal(f.customMultiline, true)
  }
})

test('Verneinte/„individuell“-Bedingungen tragen beim Export und Import den Platzhalter für ältere Apps (wie Vorlagen)', async () => {
  const { LEGACY_GUARD_OPTION } = await import('./dependencies.ts')
  const { exportCollection } = await import('./collectionIO.ts')
  const block: Container = {
    ...sample(),
    children: [
      { type: 'field', id: 'rea', title: 'Reanimation', options: ['ja', 'nein'] } as never,
      { type: 'field', id: 'z', title: 'Z', default: 'x', dependsOn: { conditions: [{ fieldId: 'rea', options: [], notOptions: ['ja'] }] }, defaultWhen: [{ fieldId: 'rea', options: [], custom: true, value: 'y' }] } as never,
    ],
  }
  const guardedOf = (tree: Container) => {
    const z = tree.children[1] as unknown as { dependsOn: { conditions: { options: string[] }[] }; defaultWhen: { options: string[] }[] }
    return [z.dependsOn.conditions[0].options, z.defaultWhen[0].options]
  }
  // Export (Datei, Link/QR, Sicherung): Platzhalter drin
  const exported = JSON.parse(exportBlock(block)).tree as Container
  assert.deepEqual(guardedOf(exported), [[LEGACY_GUARD_OPTION], [LEGACY_GUARD_OPTION]])
  // Sammlung mit mehreren Teilen nutzt exportBlock
  const items = JSON.parse(exportCollection({ templates: [], blocks: [block, sample('blk-2')], snippets: [] })) as { tree: Container }[]
  assert.deepEqual(guardedOf(items[0].tree), [[LEGACY_GUARD_OPTION], [LEGACY_GUARD_OPTION]])
  // Import fremd erzeugter Datei ohne Platzhalter: wird ergänzt
  const raw = JSON.stringify({ schema: BLOCK_SCHEMA, version: BLOCK_VERSION, tree: block })
  const r = parseBlock(raw)
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(guardedOf(r.tree), [[LEGACY_GUARD_OPTION], [LEGACY_GUARD_OPTION]])
  // Ohne Verneinung ändert sich nichts (gleiche Datei wie vorher)
  const plain = sample()
  assert.deepEqual(JSON.parse(exportBlock(plain)).tree, plain)
})
