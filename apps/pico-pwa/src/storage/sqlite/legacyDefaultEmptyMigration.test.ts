// node --test --experimental-strip-types
// Migration v12: `defaultEmpty` an einer Einzelauswahl aus 2.x wird einmal entfernt (legacyDefaultEmpty.ts), und zwar nur,
// wenn die Datenbank von v10 oder älter kommt (2.5.0). Wer eine 3.0.0 vor diesem Schritt hatte (v11), behält die Angabe.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFakeSqlClient } from './fakeSqlClient.ts'
import { LAST_VERSION_2_X, LATEST_VERSION, MIGRATIONS, runMigrations, stripLegacyDefaultEmpty } from './sqliteMigrations.ts'

const legacy = JSON.stringify({ type: 'container', id: 'p', children: [{ type: 'field', id: 'e', options: ['a', 'b'], defaultEmpty: true }, { type: 'field', id: 'm', options: ['a', 'b'], multiple: true, defaultEmpty: true }] })
const row = (table: string, col: string) => ({ table, col })

async function bestand(from: number) {
  const client = createFakeSqlClient()
  await runMigrations(client) // Tabellen anlegen (neue Installation: nichts zu bereinigen)
  await client.run('INSERT OR REPLACE INTO rework_protocols (id, title, protocol_json, created_at, updated_at, order_index) VALUES (?, ?, ?, ?, ?, ?)', ['p', 'Vorlage', legacy, '2026-01-01', '2026-01-02', 3])
  await client.run('INSERT OR REPLACE INTO rework_blocks (id, title, block_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['b', 'Abschnitt', legacy, '2026-01-01', '2026-01-02'])
  await client.execute(`PRAGMA user_version = ${from}`)
  return client
}
const feld = (json: unknown, id: string) => (JSON.parse(String(json)) as { children: { id: string; defaultEmpty?: boolean }[] }).children.find((c) => c.id === id)!

test('v12 bereinigt, v13 (Datenstand) folgt; LAST_VERSION_2_X = 10 (v11 kam mit 3.0.0)', () => {
  assert.equal(LATEST_VERSION, 13)
  assert.equal(LAST_VERSION_2_X, 10)
  assert.equal(MIGRATIONS.find((m) => m.version === 12)?.statements.length, 0)
})

test('von 2.5.0 (v10): Einzelauswahl verliert defaultEmpty in Vorlagen und Abschnitten, Mehrfachauswahl und übrige Spalten bleiben', async () => {
  const client = await bestand(10)
  assert.equal(await runMigrations(client), LATEST_VERSION)
  const p = client.rows('rework_protocols')[0]
  assert.equal(feld(p.protocol_json, 'e').defaultEmpty, undefined)
  assert.equal(feld(p.protocol_json, 'm').defaultEmpty, true)
  assert.deepEqual([p.id, p.title, p.created_at, p.updated_at, p.order_index], ['p', 'Vorlage', '2026-01-01', '2026-01-02', 3], 'Reihenfolge und Zeiten bleiben')
  const b = client.rows('rework_blocks')[0]
  assert.equal(feld(b.block_json, 'e').defaultEmpty, undefined)
  assert.equal(b.created_at, '2026-01-01')
})

test('von einer 3.0.0 vor diesem Schritt (v11): nichts wird angefasst, die Angabe ist gewollt', async () => {
  const client = await bestand(11)
  await runMigrations(client)
  assert.equal(feld(client.rows('rework_protocols')[0].protocol_json, 'e').defaultEmpty, true)
  assert.equal(feld(client.rows('rework_blocks')[0].block_json, 'e').defaultEmpty, true)
})

test('stripLegacyDefaultEmpty zählt nur geänderte Zeilen; ein zweiter Lauf ändert nichts mehr', async () => {
  const client = await bestand(10)
  assert.equal(await stripLegacyDefaultEmpty(client), 2)
  assert.equal(await stripLegacyDefaultEmpty(client), 0)
  void row
})
