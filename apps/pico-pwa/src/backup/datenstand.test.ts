// node --test --experimental-strip-types
// Datenstand-Zähler (SQLite v13, Build 50): Jede Änderung an Vorlagen, Bausteinen, Textvorlagen und PZN-Bibliothek zählt
// hoch, per Trigger. Die Sicherung lädt bei gleichem Stand nichts (sonst las jede Sicherung die ganze PZN-Bibliothek).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import type { SqlClient, SqlRow } from '../storage/sqlite/sqlClient.ts'
import { runMigrations, MIGRATIONS } from '../storage/sqlite/sqliteMigrations.ts'
import { readDataRev } from '../storage/sqlite/dataRev.ts'
import { createPznLibrarySqliteRepository } from '../medications/pznLibrarySqliteRepository.ts'
import { runBackup, type BackupDataSource, type BackupStore } from './backupService.ts'
import type { SnapshotMeta } from './backupRotation.ts'

function client(): SqlClient {
  const db = new DatabaseSync(':memory:')
  return {
    execute: async (s) => void db.exec(s),
    run: async (s, v = []) => void db.prepare(s).run(...(v as never[])),
    query: async (s, v = []) => db.prepare(s).all(...(v as never[])) as SqlRow[],
    async transaction(work) {
      db.exec('BEGIN')
      try {
        await work()
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}

test('v13: Zähler startet bei 0 und steigt bei Einfügen, Ändern und Löschen in allen vier Tabellen', async () => {
  const c = client()
  await runMigrations(c)
  assert.equal(await readDataRev(c), 0)
  let last = 0
  const bumped = async (what: string, sql: string, values: unknown[] = []) => {
    await c.run(sql, values)
    const now = (await readDataRev(c))!
    assert.ok(now > last, `${what}: ${last} -> ${now}`)
    last = now
  }
  for (const t of ['rework_protocols', 'rework_blocks']) {
    const cols = (await c.query(`PRAGMA table_info(${t})`)).map((r) => String(r.name))
    const vals = cols.map((n) => (n === 'id' ? 'x1' : n.endsWith('_at') ? '2026-12-14' : n.includes('json') ? '{}' : ''))
    await bumped(`${t} INSERT`, `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals)
    await bumped(`${t} UPDATE`, `UPDATE ${t} SET ${cols.find((n) => n !== 'id')} = ${cols.find((n) => n !== 'id')} WHERE id = 'x1'`)
    await bumped(`${t} DELETE`, `DELETE FROM ${t} WHERE id = 'x1'`)
  }
  await bumped('library_snippets INSERT', `INSERT INTO library_snippets (id, title, text, created_at, updated_at) VALUES ('s', 't', 'x', 'a', 'a')`)
  await bumped('library_snippets UPDATE', `UPDATE library_snippets SET text = 'y' WHERE id = 's'`)
  await bumped('library_snippets DELETE', `DELETE FROM library_snippets WHERE id = 's'`)
  const pzn = createPznLibrarySqliteRepository(c)
  const before = last
  await pzn.setEntry('00000001', { label: 'A', category: '', note: '' })
  await pzn.setLabel('00000001', 'B')
  await pzn.remove('00000001')
  assert.ok((await readDataRev(c))! >= before + 3, 'PZN über das Repository')
})

test('v13: Trigger einzeilig (Android-Splitter), nur Zusätze, nach v12', () => {
  const v13 = MIGRATIONS.find((m) => m.version === 13)!
  assert.ok(v13 && !v13.apply)
  for (const s of v13.statements) {
    assert.ok(!s.includes('\n'), s.slice(0, 60))
    assert.match(s, /^(CREATE TABLE IF NOT EXISTS data_rev|INSERT OR IGNORE INTO data_rev|CREATE TRIGGER IF NOT EXISTS data_rev_)/)
  }
  assert.equal(v13.statements.filter((s) => s.startsWith('CREATE TRIGGER')).length, 12)
})

test('readDataRev: alte Datenbank ohne Tabelle -> null (dann wie bisher alles laden)', async () => {
  assert.equal(await readDataRev(client()), null)
})

function fakeStore() {
  let index: SnapshotMeta[] = []
  const store: BackupStore = {
    listIndex: async () => index,
    writeSnapshot: async () => {},
    deleteSnapshot: async () => {},
    putIndex: async (m) => void (index = m),
  }
  return { store, index: () => index }
}

test('Sicherung: gleicher Datenstand lädt nichts, Änderung ohne neuen Inhalt trägt den Stand nach, force lädt immer', async () => {
  let rev = 1
  let loads = 0
  let pzn = 1
  const src: BackupDataSource = {
    degradedReason: () => null,
    loadProtocols: async () => (loads++, []),
    loadBlocks: async () => [],
    loadSnippets: async () => [{ title: 't', text: 'x' }],
    loadPzn: async () => ({ version: 2, entries: { '00000001': { label: `L${pzn}`, category: '', note: '' } } }) as never,
    appInfo: () => ({ version: '3.0.0' }),
    dataRev: async () => rev,
  }
  const { store, index } = fakeStore()
  let now = 1_800_000_000_000
  const run = (force = false) => runBackup(src, store, { now: (now += 60_000), hash: async (s) => s, force })

  assert.equal((await run()).written, true)
  assert.equal(index()[0].rev, 1)
  assert.equal(loads, 1)

  assert.deepEqual(await run(), { written: false, reason: 'unchanged' })
  assert.equal(loads, 1, 'gleicher Stand: nichts geladen')

  rev = 2 // gespeichert, aber gleicher Inhalt
  assert.equal((await run()).written, false)
  assert.equal(loads, 2)
  assert.equal(index()[0].rev, 2, 'Stand nachgetragen')
  await run()
  assert.equal(loads, 2, 'danach wieder ohne Laden')

  rev = 3
  pzn = 2
  assert.equal((await run()).written, true)
  assert.equal(loads, 3)

  assert.equal((await run(true)).written, true, 'Sicherheits-Sicherung vor Wiederherstellung')
  assert.equal(loads, 4)
})

test('Sicherung ohne Zähler (null) lädt wie bisher jedes Mal', async () => {
  let loads = 0
  const src: BackupDataSource = {
    degradedReason: () => null,
    loadProtocols: async () => (loads++, []),
    loadBlocks: async () => [],
    loadSnippets: async () => [{ title: 't', text: 'x' }],
    loadPzn: async () => null,
    appInfo: () => ({ version: '3.0.0' }),
    dataRev: async () => null,
  }
  const { store } = fakeStore()
  await runBackup(src, store, { now: 1, hash: async (s) => s })
  await runBackup(src, store, { now: 2, hash: async (s) => s })
  assert.equal(loads, 2)
})

test('Cloud-Abgleich: gleicher Datenstand nimmt Hash und Summe vom letzten Abgleich; geladen wird nur bei Upload', async () => {
  const { readFileSync } = await import('node:fs')
  const s = readFileSync(new URL('./useBackup.ts', import.meta.url), 'utf8')
  const sync = s.slice(s.indexOf('async function cloudSyncNow'), s.indexOf('cloudInflight = run'))
  assert.match(sync, /if \(last && last\.rev === cloudRev\) \{\s*hash = last\.hash\s*total = last\.total/)
  assert.match(sync, /cloudStore\.put\(plan\.name, JSON\.stringify\(env \?\? \(await loadEnv\(\)\)\)\)/)
  // Gemerkt wird nur, was wirklich in der Cloud steht.
  assert.match(sync, /if \(current && cloudRev != null && cloudHashFull\) await writeLastCloud/)
  assert.match(s, /Preferences\.remove\(\{ key: LAST_CLOUD_KEY \}\)/)
})
