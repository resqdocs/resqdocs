// Läuft mit:  node --test --experimental-strip-types --experimental-sqlite
//
// Testet das PZN-SQLite-Repo gegen ECHTES In-Memory-SQLite (node:sqlite) — verlässlicher
// als ein Regex-Fake (ORDER BY/LIMIT/COUNT/LIKE/UPDATE/Transaktionen real geprüft).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import type { SqlClient, SqlRow } from '../storage/sqlite/sqlClient.ts'
import { runMigrations } from '../storage/sqlite/sqliteMigrations.ts'
import { ALL_SORTED_CHUNK, createPznLibrarySqliteRepository } from './pznLibrarySqliteRepository.ts'

function nodeSqlClient(): SqlClient {
  const db = new DatabaseSync(':memory:')
  return {
    async execute(statement: string): Promise<void> {
      db.exec(statement)
    },
    async run(statement: string, values: unknown[] = []): Promise<void> {
      db.prepare(statement).run(...(values as never[]))
    },
    async query(statement: string, values: unknown[] = []): Promise<SqlRow[]> {
      return db.prepare(statement).all(...(values as never[])) as SqlRow[]
    },
    async transaction(work: () => Promise<void>): Promise<void> {
      db.exec('BEGIN')
      try {
        await work()
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
  }
}

async function freshRepo() {
  const client = nodeSqlClient()
  await runMigrations(client)
  return createPznLibrarySqliteRepository(client)
}

test('Migration v3: pzn_entries existiert und ist leer', async () => {
  const repo = await freshRepo()
  assert.equal(await repo.count(), 0)
  assert.equal(await repo.getEntry('12345678'), null)
})

test('setEntry/getEntry + Sanitizing (PZN normalisiert, Kategorie gegen feste Liste)', async () => {
  const repo = await freshRepo()
  await repo.setEntry('524306', { label: 'Ibu', category: 'Analgetikum (Nicht-Opioid)', note: 'Schmerz' }) // 6-stellig → 8
  const e = await repo.getEntry('00524306')
  assert.ok(e)
  assert.deepEqual([e!.pzn, e!.label, e!.category, e!.note], ['00524306', 'Ibu', 'Analgetikum (Nicht-Opioid)', 'Schmerz'])
  // ungültige Kategorie (nicht in der Admin-Liste) → ''
  await repo.setEntry('12345678', { label: 'X', category: 'Phantasiegruppe', note: '' })
  assert.equal((await repo.getEntry('12345678'))!.category, '')
})

test('granulare Setter ändern nur ihr Feld; UPDATE ist No-Op bei fehlender PZN', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { label: 'Alt', category: '', note: '' })
  await repo.setLabel('12345678', 'Neu')
  await repo.setCategory('12345678', 'Antidot')
  await repo.setNote('12345678', 'Hinweis')
  const e = await repo.getEntry('12345678')
  assert.deepEqual([e!.label, e!.category, e!.note], ['Neu', 'Antidot', 'Hinweis'])
  await repo.setLabel('99999999', 'Geist') // fehlende PZN → kein Insert
  assert.equal(await repo.getEntry('99999999'), null)
})

test('page: ORDER BY pzn, LIMIT/OFFSET, asc/desc', async () => {
  const repo = await freshRepo()
  for (const p of ['00000003', '00000001', '00000002']) await repo.setEntry(p, { label: '', category: '', note: '' })
  assert.deepEqual((await repo.page({ offset: 0, limit: 2 })).map((e) => e.pzn), ['00000001', '00000002'])
  assert.deepEqual((await repo.page({ offset: 2, limit: 2 })).map((e) => e.pzn), ['00000003'])
  assert.deepEqual((await repo.page({ offset: 0, limit: 1, dir: 'desc' })).map((e) => e.pzn), ['00000003'])
})

test('search (FTS + pzn-LIKE): Treffer über alle Felder; leerer Query = Seite', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { label: 'Ibuprofen', category: 'Analgetikum (Nicht-Opioid)', note: 'Schmerz' })
  await repo.setEntry('00524306', { label: 'Aspirin', category: 'Antidot', note: 'ACS' })
  const ids = (rs: { pzn: string }[]) => rs.map((e) => e.pzn)
  assert.deepEqual(ids(await repo.search('ibu', { offset: 0, limit: 10 })), ['12345678'])
  assert.deepEqual(ids(await repo.search('Antidot', { offset: 0, limit: 10 })), ['00524306'])
  assert.deepEqual(ids(await repo.search('ACS', { offset: 0, limit: 10 })), ['00524306'])
  assert.deepEqual(ids(await repo.search('5243', { offset: 0, limit: 10 })), ['00524306'])
  assert.equal((await repo.search('', { offset: 0, limit: 10 })).length, 2)
})

test('FTS5: Präfix-Token-Suche; Trigger halten den Index bei Upsert/Delete konsistent', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { wirkstoff: 'Buprenorphin', label: 'Temgesic', category: 'Opioid', note: '' })
  const ids = (rs: { pzn: string }[]) => rs.map((e) => e.pzn)
  assert.deepEqual(ids(await repo.search('bupre', { offset: 0, limit: 10 })), ['12345678']) // Präfix
  // Upsert (ON CONFLICT DO UPDATE) → AU-Trigger: alter Treffer weg, neuer da (kein stale FTS)
  await repo.setEntry('12345678', { wirkstoff: 'Naloxon', label: 'Narcanti', category: 'Antidot', note: '' })
  assert.equal((await repo.search('bupre', { offset: 0, limit: 10 })).length, 0)
  assert.deepEqual(ids(await repo.search('nalox', { offset: 0, limit: 10 })), ['12345678'])
  // setWirkstoff (UPDATE) → AU-Trigger
  await repo.setWirkstoff('12345678', 'Flumazenil')
  assert.deepEqual(ids(await repo.search('fluma', { offset: 0, limit: 10 })), ['12345678'])
  // Delete → AD-Trigger
  await repo.remove('12345678')
  assert.equal((await repo.search('fluma', { offset: 0, limit: 10 })).length, 0)
})

test('remove/clear', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { label: 'A', category: '', note: '' })
  await repo.setEntry('00524306', { label: 'B', category: '', note: '' })
  await repo.remove('12345678')
  assert.equal(await repo.count(), 1)
  await repo.clear()
  assert.equal(await repo.count(), 0)
})

test('bulkPut: skip überspringt Duplikate, overwrite lässt Import gewinnen; keine Löschung; Chunking', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { label: 'Lokal', category: 'Analgetikum (Nicht-Opioid)', note: 'alt' })
  const incoming = [
    { pzn: '12345678', label: 'Import', category: 'Antidot', note: 'neu' }, // Duplikat
    { pzn: '00524306', label: 'Frisch', category: '', note: '' }, // nur im Import
  ]
  await repo.bulkPut(incoming, 'skip', 1) // chunkSize 1 erzwingt mehrere Transaktionen
  assert.equal((await repo.getEntry('12345678'))!.label, 'Lokal') // übersprungen
  assert.equal((await repo.getEntry('00524306'))!.label, 'Frisch') // ergänzt
  await repo.bulkPut(incoming, 'overwrite', 1)
  const e = await repo.getEntry('12345678')
  assert.deepEqual([e!.label, e!.category, e!.note], ['Import', 'Antidot', 'neu']) // Import gewinnt
  assert.equal(await repo.count(), 2) // nichts gelöscht
})

test('bulkPut: mehrere Chunks (je eine Transaktion) — alle Einträge landen', async () => {
  const repo = await freshRepo()
  const entries = Array.from({ length: 12 }, (_, i) => ({
    pzn: String(i + 1).padStart(8, '0'), wirkstoff: '', label: `M${i + 1}`, category: '', note: '',
  }))
  await repo.bulkPut(entries, 'overwrite', 5) // chunkSize 5 → 3 Transaktionen
  assert.equal(await repo.count(), 12)
  assert.equal((await repo.getEntry('00000007'))!.label, 'M7')
})

test('Wirkstoff (Migration v4): setEntry/getEntry/setWirkstoff + Suche matcht Wirkstoff', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { wirkstoff: 'Ibuprofen', label: 'Ibu 600', category: 'Analgetikum (Nicht-Opioid)', note: '' })
  assert.equal((await repo.getEntry('12345678'))!.wirkstoff, 'Ibuprofen')
  await repo.setWirkstoff('12345678', 'Ibuprofen-Lysinat')
  assert.equal((await repo.getEntry('12345678'))!.wirkstoff, 'Ibuprofen-Lysinat')
  assert.deepEqual((await repo.search('lysinat', { offset: 0, limit: 10 })).map((e) => e.pzn), ['12345678'])
})

test('getEntry normalisiert: 6-stellige Scan-Eingabe matcht 8-stelligen Key in der DB', async () => {
  const repo = await freshRepo()
  await repo.setEntry('00524306', { wirkstoff: 'Atorvastatin', label: 'Ator 40', category: '', note: '' })
  assert.equal((await repo.getEntry('524306'))!.wirkstoff, 'Atorvastatin') // 6-stellig → 00524306
  assert.equal((await repo.getEntry('00524306'))!.label, 'Ator 40')
})

test('allSorted: große Bibliothek seitenweise, keine Abfrage liefert mehr als ALL_SORTED_CHUNK Zeilen, Liste vollständig und sortiert', async () => {
  // Eine Abfrage über die ganze Bibliothek ließ Android beim Zurückgeben an die WebView ohne Speicher (Sicherung).
  const base = nodeSqlClient()
  await runMigrations(base)
  let largest = 0
  const client: SqlClient = { ...base, async query(s, v) { const rows = await base.query(s, v); largest = Math.max(largest, rows.length); return rows } }
  const repo = createPznLibrarySqliteRepository(client)
  const n = ALL_SORTED_CHUNK * 2 + 5
  const ids = Array.from({ length: n }, (_, i) => String(10_000_000 + ((i * 7919) % n)).padStart(8, '0'))
  await base.transaction(async () => {
    for (const p of ids) await repo.setEntry(p, { label: `M${p}`, category: '', note: '' })
  })
  largest = 0
  const all = await repo.allSorted()
  assert.equal(all.length, n)
  assert.deepEqual(all.map((e) => e.pzn), [...ids].sort())
  assert.ok(largest <= ALL_SORTED_CHUNK, `größte Antwort ${largest} Zeilen`)
  // Genau ein Vielfaches: die letzte Seite ist leer, nichts doppelt.
  await repo.remove(all[all.length - 1].pzn)
  for (let i = 0; i < 4; i++) await repo.remove(all[i].pzn)
  assert.equal((await repo.allSorted()).length, ALL_SORTED_CHUNK * 2)
})

test('allSorted: vollständige Liste nach pzn (für Export)', async () => {
  const repo = await freshRepo()
  for (const p of ['00000002', '00000001']) await repo.setEntry(p, { label: '', category: '', note: '' })
  assert.deepEqual((await repo.allSorted()).map((e) => e.pzn), ['00000001', '00000002'])
})

test('Wirkstärke (Migration v8): setEntry/getEntry/setStaerke/search/bulkPut-Roundtrip', async () => {
  const repo = await freshRepo()
  await repo.setEntry('12345678', { wirkstoff: 'Ibuprofen', staerke: '400 mg', label: 'Ibuflam', category: '', note: '' })
  assert.equal((await repo.getEntry('12345678'))!.staerke, '400 mg')
  await repo.setStaerke('12345678', '600 mg')
  assert.equal((await repo.getEntry('12345678'))!.staerke, '600 mg')
  await repo.setStaerke('99999999', '1 mg') // fehlende PZN -> No-op, kein Insert
  assert.equal(await repo.getEntry('99999999'), null)
  const hit = await repo.search('Ibuprofen', { offset: 0, limit: 10 })
  assert.equal(hit[0]?.staerke, '600 mg', 'search liefert die Staerke-Spalte mit')
  await repo.bulkPut([{ pzn: '12345678', wirkstoff: 'Ibuprofen', staerke: '800 mg', label: 'Ibuflam', category: '', note: '' }], 'skip')
  assert.equal((await repo.getEntry('12345678'))!.staerke, '600 mg', 'skip laesst Bestand stehen')
  await repo.bulkPut([{ pzn: '12345678', wirkstoff: 'Ibuprofen', staerke: '800 mg', label: 'Ibuflam', category: '', note: '' }], 'overwrite')
  assert.equal((await repo.getEntry('12345678'))!.staerke, '800 mg', 'overwrite uebernimmt den Import')
})

test('Nachpflege-Filter: page/search mit missingStaerke + countMissingStaerke', async () => {
  const repo = await freshRepo()
  await repo.setEntry('00000001', { wirkstoff: 'Ibuprofen', staerke: '400 mg', label: 'Ibuflam', category: '', note: '' })
  await repo.setEntry('00000002', { wirkstoff: 'Ibuprofen', staerke: '', label: 'Ibu akut', category: '', note: '' })
  await repo.setEntry('00000003', { wirkstoff: 'Ramipril', staerke: '', label: 'Rami', category: '', note: '' })
  assert.equal(await repo.countMissingStaerke(), 2)
  const page = await repo.page({ offset: 0, limit: 10, missingStaerke: true })
  assert.deepEqual(page.map((e) => e.pzn), ['00000002', '00000003'])
  // Suche kombiniert mit Filter: FTS-Zweig (Wort) und LIKE-Zweig (PZN-Fragment)
  const fts = await repo.search('ibu', { offset: 0, limit: 10, missingStaerke: true })
  assert.deepEqual(fts.map((e) => e.pzn), ['00000002'])
  const like = await repo.search('0000000', { offset: 0, limit: 10, missingStaerke: true })
  assert.deepEqual(like.map((e) => e.pzn), ['00000002', '00000003'])
  // Ohne Filter unveraendert
  assert.equal((await repo.page({ offset: 0, limit: 10 })).length, 3)
  // Nachpflegen senkt den Zaehler
  await repo.setStaerke('00000002', '600 mg')
  assert.equal(await repo.countMissingStaerke(), 1)
})

// --- Typeahead-Suche (Infix + Wildcard, Fragmente ab 3) ---------------------------------------------
// Prueft zugleich Migration v10: das CREATE VIRTUAL TABLE ... tokenize='trigram' muss durchlaufen
// (node:sqlite bringt ein Trigram-faehiges SQLite). suggest matcht ueber den Trigram-Index.

async function repoMit(...eintraege: Array<[string, { wirkstoff?: string; staerke?: string; label?: string }]>) {
  const repo = await freshRepo()
  for (const [pzn, d] of eintraege) await repo.setEntry(pzn, { wirkstoff: d.wirkstoff ?? '', staerke: d.staerke ?? '', label: d.label ?? '', category: '', note: '' })
  return repo
}

test('suggest: blosses Fragment aus der Wortmitte findet den Treffer (Infix)', async () => {
  const repo = await repoMit(
    ['00000001', { wirkstoff: 'Metformin', staerke: '1000 mg' }],
    ['00000002', { wirkstoff: 'Ramipril' }],
  )
  const hits = await repo.suggest('for', 10) // mitten in metFORmin
  assert.deepEqual(hits.map((e) => e.pzn), ['00000001'])
})

test('suggest: * ist Platzhalter fuer beliebige Zeichen', async () => {
  const repo = await repoMit(
    ['00000001', { wirkstoff: 'Metformin' }],
    ['00000002', { wirkstoff: 'Metoprolol' }],
    ['00000003', { wirkstoff: 'Valsartan' }],
  )
  assert.deepEqual((await repo.suggest('me*min', 10)).map((e) => e.pzn), ['00000001'], 'me…min nur Metformin')
  assert.deepEqual((await repo.suggest('*sartan', 10)).map((e) => e.pzn), ['00000003'], 'Endung')
  assert.deepEqual((await repo.suggest('met', 10)).map((e) => e.pzn), ['00000001', '00000002'], 'Praefix trifft beide')
})

test('suggest: Label wird mitgesucht, Ausgabe nach Name (nicht nach pzn)', async () => {
  const repo = await repoMit(
    ['00000009', { wirkstoff: '', label: 'Aspirin' }],
    ['00000002', { wirkstoff: '', label: 'Aspirin protect' }],
  )
  // 'Aspirin' < 'Aspirin protect' -> 009 vor 002, obwohl 002 die kleinere PZN hat.
  assert.deepEqual((await repo.suggest('aspir', 10)).map((e) => e.pzn), ['00000009', '00000002'])
})

test('suggest: Namen mit passendem Wortanfang stehen ueber blossen Infix-Treffern', async () => {
  // Der Kern des Reihungs-Fix: sonst versinkt das gesuchte Medikament unter zufaellig
  // niedrigen PZN. 'Comet' enthaelt 'met' nur mittig und stuende alphabetisch VOR 'Metformin' -
  // trotzdem gehoert der Praefix-Treffer nach oben.
  const repo = await repoMit(
    ['00000001', { wirkstoff: 'Metformin' }],
    ['00000002', { wirkstoff: 'Comet' }],
  )
  assert.deepEqual((await repo.suggest('met', 10)).map((e) => e.pzn), ['00000001', '00000002'])
})

test('suggest: PZN-Ziffern werden zusaetzlich gematcht', async () => {
  const repo = await repoMit(['00524306', { wirkstoff: 'Ibuprofen' }])
  assert.deepEqual((await repo.suggest('524306', 10)).map((e) => e.pzn), ['00524306'])
})

test('suggest: unter 3 Zeichen und leer -> keine Treffer (keine Volltabellensuche)', async () => {
  const repo = await repoMit(['00000001', { wirkstoff: 'Metformin' }])
  assert.deepEqual(await repo.suggest('me', 10), [])
  assert.deepEqual(await repo.suggest('', 10), [])
  assert.deepEqual(await repo.suggest('  ', 10), [])
})

test('suggest: limit begrenzt die Trefferzahl', async () => {
  const repo = await repoMit(
    ['00000001', { wirkstoff: 'Metformin' }],
    ['00000002', { wirkstoff: 'Metoprolol' }],
    ['00000003', { wirkstoff: 'Metamizol' }],
  )
  assert.equal((await repo.suggest('met', 2)).length, 2)
})

test('suggest: das eingebaute % im Namen wirkt nicht als Platzhalter', async () => {
  const repo = await repoMit(
    ['00000001', { wirkstoff: 'ab%cd' }],
    ['00000002', { wirkstoff: 'abXcd' }],
  )
  // "b%c" (3 Zeichen) muss das Prozentzeichen LITERAL suchen; waere % ein Platzhalter, traefe es beide.
  assert.deepEqual((await repo.suggest('b%c', 10)).map((e) => e.pzn), ['00000001'])
})

// --- Zusatz im Medikationsplan (Blutverdünnung/Diabetes), Migration v11 -----------------------------------------
import { MIGRATIONS } from '../storage/sqlite/sqliteMigrations.ts'

test('Migration v11: Einträge aus v10 bleiben vollständig, Zusatz = nein, nichts neu einzugeben', async () => {
  const client = nodeSqlClient()
  for (const m of MIGRATIONS.filter((x) => x.version <= 10)) for (const st of m.statements) await client.execute(st)
  await client.execute('PRAGMA user_version = 10')
  await client.run(`INSERT INTO pzn_entries (pzn, wirkstoff, staerke, label, category, note) VALUES ('00000001', 'Apixaban', '5 mg', 'Eliquis', 'Antikoagulans', 'Bemerkung')`)
  assert.ok((await runMigrations(client)) >= 11)
  const repo = createPznLibrarySqliteRepository(client)
  assert.deepEqual(await repo.getEntry('00000001'), {
    pzn: '00000001', wirkstoff: 'Apixaban', staerke: '5 mg', label: 'Eliquis', category: 'Antikoagulans', note: 'Bemerkung', blutverduennung: '', diabetes: '',
  })
  assert.equal(await repo.count(), 1, 'keine Neueingabe, keine Löschung')
  assert.ok((await runMigrations(client)) >= 11, 'zweiter Lauf ändert nichts')
  // Suche über FTS/Trigram geht weiter
  assert.equal((await repo.search('Apix', { offset: 0, limit: 10 })).length, 1)
  assert.equal((await repo.suggest('pix', 10))[0].blutverduennung, '')
})

test('Zusatz: setZusatz/setEntry, Filter „markiert“ und Kategorie, Zähler, nur feste Werte', async () => {
  const repo = await freshRepo()
  await repo.setEntry('00000001', { wirkstoff: 'Apixaban', staerke: '5 mg', label: '', category: 'Antikoagulans', note: '', blutverduennung: 'noak', diabetes: '' })
  await repo.setEntry('00000002', { wirkstoff: 'Ibuprofen', staerke: '', label: '', category: '', note: '' })
  await repo.setEntry('00000003', { wirkstoff: 'Metformin', staerke: '1000 mg', label: '', category: '', note: '' })
  await repo.setZusatz('00000003', { diabetes: 'antidiabetikum' })
  await repo.setZusatz('00000002', { blutverduennung: 'marcumar' as never }) // unbekannt -> nein
  assert.equal(await repo.countMarked(), 2)
  assert.deepEqual((await repo.page({ offset: 0, limit: 10, marked: true })).map((e) => e.pzn), ['00000001', '00000003'])
  assert.deepEqual((await repo.page({ offset: 0, limit: 10, category: 'Antikoagulans' })).map((e) => e.pzn), ['00000001'])
  assert.deepEqual((await repo.search('met', { offset: 0, limit: 10, marked: true })).map((e) => e.pzn), ['00000003'])
  assert.deepEqual((await repo.search('ibu', { offset: 0, limit: 10, marked: true })).map((e) => e.pzn), [])
  assert.equal((await repo.getEntry('00000002'))!.blutverduennung, '')
  await repo.setZusatz('00000001', { diabetes: 'insulin' })
  const e = (await repo.getEntry('00000001'))!
  assert.equal(e.blutverduennung, 'noak', 'nicht angegeben bleibt')
  assert.equal(e.diabetes, 'insulin')
})

test('Sortierung nach Name (Wirkstoff, sonst Bezeichnung), Einträge ohne Namen am Ende; PZN bleibt Standard', async () => {
  const repo = await freshRepo()
  await repo.setEntry('00000001', { wirkstoff: 'Torasemid', staerke: '', label: '', category: '', note: '' })
  await repo.setEntry('00000002', { wirkstoff: '', staerke: '', label: 'aspirin protect', category: '', note: '' })
  await repo.setEntry('00000003', { wirkstoff: '', staerke: '', label: '', category: '', note: '' })
  await repo.setEntry('00000004', { wirkstoff: 'Bisoprolol', staerke: '', label: 'Concor', category: '', note: '' })
  assert.deepEqual((await repo.page({ offset: 0, limit: 10, sort: 'name' })).map((e) => e.pzn), ['00000002', '00000004', '00000001', '00000003'])
  assert.deepEqual((await repo.page({ offset: 0, limit: 10 })).map((e) => e.pzn), ['00000001', '00000002', '00000003', '00000004'])
  assert.deepEqual((await repo.search('0000000', { offset: 0, limit: 10, sort: 'name' })).map((e) => e.pzn), ['00000002', '00000004', '00000001', '00000003'])
})

test('bulkPut: Datei mit Zusatz überschreibt ihn, ältere Datei ohne Zusatz lässt Markierungen stehen (auch „überschreiben“)', async () => {
  const repo = await freshRepo()
  await repo.setEntry('00000001', { wirkstoff: 'Apixaban', staerke: '', label: '', category: '', note: '', blutverduennung: 'noak', diabetes: '' })
  // ältere Datei: kein Zusatz-Feld (undefined)
  await repo.bulkPut([{ pzn: '00000001', wirkstoff: 'Apixaban', staerke: '5 mg', label: 'Eliquis', category: '', note: '' }, { pzn: '00000002', wirkstoff: 'Neu', staerke: '', label: '', category: '', note: '' }], 'overwrite')
  const a = (await repo.getEntry('00000001'))!
  assert.equal(a.staerke, '5 mg', 'Werte aus der Datei kommen an')
  assert.equal(a.blutverduennung, 'noak', 'Markierung bleibt')
  assert.equal((await repo.getEntry('00000002'))!.blutverduennung, '', 'neu ohne Angabe = nein')
  // neue Datei mit Zusatz: „nein“ überschreibt, Insulin kommt dazu
  await repo.bulkPut([{ pzn: '00000001', wirkstoff: 'Apixaban', staerke: '5 mg', label: '', category: '', note: '', blutverduennung: '', diabetes: 'insulin' }], 'overwrite')
  const b = (await repo.getEntry('00000001'))!
  assert.equal(b.blutverduennung, '')
  assert.equal(b.diabetes, 'insulin')
  // „Meine behalten“ (skip): vorhandene unverändert
  await repo.bulkPut([{ pzn: '00000001', wirkstoff: 'X', staerke: '', label: '', category: '', note: '', blutverduennung: 'vka', diabetes: '' }], 'skip')
  assert.equal((await repo.getEntry('00000001'))!.diabetes, 'insulin')
})
