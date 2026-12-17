// sqliteMigrations.ts — versionierte, idempotente Migrationsschicht.
//
// Nutzt SQLite `PRAGMA user_version` als Schema-Versionsmarker (kein
// Migrationsframework, keine Dependency). `runMigrations` wendet nur Migrationen
// mit Version > aktueller user_version an und setzt user_version hoch — dadurch
// idempotent. Aktuell nur library.protocols. Keine Patientendaten, kein caseState.
//
// Quelle: https://sqlite.org/pragma.html#pragma_user_version
import type { SqlClient } from './sqlClient'
import { stripLegacySingleDefaultEmptyJson } from '@resqdocs/protocol-core/legacyDefaultEmpty'

export const LIBRARY_PROTOCOLS_TABLE = 'library_protocols'
export const LIBRARY_BLOCKS_TABLE = 'library_blocks'
export const LIBRARY_SNIPPETS_TABLE = 'library_snippets'
export const PZN_ENTRIES_TABLE = 'pzn_entries'
export const REWORK_PROTOCOLS_TABLE = 'rework_protocols'
export const REWORK_BLOCKS_TABLE = 'rework_blocks'

export interface Migration {
  version: number
  statements: string[]
  /** Schritt in Code nach den Statements; `from` ist die user_version vor diesem Lauf (0 = neue Installation). */
  apply?: (client: SqlClient, from: number) => Promise<void>
}

/** Letzte Schema-Version von 2.5.0: Eine Datenbank, die darunter liegt, kommt von einer 2.x-App. */
export const LAST_VERSION_2_X = 10

/**
 * Vorlagen und Protokollbausteine aus 2.x: `defaultEmpty` an einer Einzelauswahl war dort ohne Wirkung und wirkt
 * seit 3.0.0 (legacyDefaultEmpty.ts). Die Angabe wird einmal entfernt, damit nichts nach dem Update anders startet.
 * Nur beim Übergang von 2.x (from <= LAST_VERSION_2_X): Wer eine 3.0.0 vor diesem Schritt hatte, hat sie bewusst gesetzt.
 * SELECT vor den Schreibvorgängen (das native Plugin verträgt kein query() in einer offenen Transaktion).
 */
export async function stripLegacyDefaultEmpty(client: SqlClient): Promise<number> {
  let changed = 0
  for (const [table, col, cols] of [
    [REWORK_PROTOCOLS_TABLE, 'protocol_json', ['id', 'title', 'protocol_json', 'created_at', 'updated_at', 'order_index']],
    [REWORK_BLOCKS_TABLE, 'block_json', ['id', 'title', 'block_json', 'created_at', 'updated_at']],
  ] as const) {
    const rows = await client.query(`SELECT ${cols.join(', ')} FROM ${table}`)
    for (const row of rows) {
      const json = typeof row[col] === 'string' ? stripLegacySingleDefaultEmptyJson(row[col] as string) : null
      if (json === null) continue
      const values = cols.map((c) => (c === col ? json : c === 'order_index' ? (Number(row[c]) || 0) : (row[c] ?? '')))
      await client.run(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, values)
      changed++
    }
  }
  return changed
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS library_protocols (
         id TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         schema_version TEXT NOT NULL,
         protocol_json TEXT NOT NULL,
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL
       );`,
    ],
  },
  {
    // Neutrale Bausteine + Snippets.
    version: 2,
    statements: [
      `CREATE TABLE IF NOT EXISTS library_blocks (
         id TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         block_json TEXT NOT NULL,
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL
       );`,
      `CREATE TABLE IF NOT EXISTS library_snippets (
         id TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         text TEXT NOT NULL,
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL
       );`,
    ],
  },
  {
    // PZN-Bibliothek als DSGVO-entkoppelte Menge eindeutiger PZN.
    // BEWUSST OHNE created_at/updated_at und ohne jede Reihenfolge-/Quelle-Spalte:
    // die Tabelle darf NICHT rekonstruieren, welche PZN zusammen erfasst wurden.
    // pzn ist der natürliche Schlüssel (Set/Dedup); sortiert/paginiert wird NUR nach pzn,
    // nie nach rowid/Einfügereihenfolge.
    version: 3,
    statements: [
      `CREATE TABLE IF NOT EXISTS pzn_entries (
         pzn TEXT PRIMARY KEY NOT NULL,
         label TEXT NOT NULL DEFAULT '',
         category TEXT NOT NULL DEFAULT '',
         note TEXT NOT NULL DEFAULT ''
       );`,
    ],
  },
  {
    // PZN-Bibliothek um den Wirkstoff erweitern (wichtiger als die Bezeichnung).
    // Additiv via ALTER (frische DBs aus v3 wie bestehende Dev-DBs erhalten die Spalte);
    // bestehende Zeilen bekommen den Default ''.
    version: 4,
    statements: [
      `ALTER TABLE pzn_entries ADD COLUMN wirkstoff TEXT NOT NULL DEFAULT '';`,
    ],
  },
  {
    // FTS5-Volltextindex für flüssige Suche bei ~317k. External-content über
    // pzn_entries (keine Datenverdopplung), gehalten durch AFTER-Trigger; `rebuild`
    // indiziert vorhandene Zeilen einmalig. DSGVO: pzn_fts.rowid dient NUR dem Join,
    // wird NIE ausgegeben/sortiert — kanonische Ordnung bleibt ORDER BY pzn. Alles
    // IF NOT EXISTS → idempotent/race-sicher.
    version: 5,
    statements: [
      `CREATE VIRTUAL TABLE IF NOT EXISTS pzn_fts USING fts5(wirkstoff, label, category, note, content='pzn_entries', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');`,
      // WICHTIG: Die drei Trigger MÜSSEN EINZEILIG bleiben (kein internes ";\n").
      // Der Android-Plugin-Splitter (getStatementsArray) zerschneidet Statements an
      // ";\n" und würde mehrzeilige BEGIN…END-Trigger zerreißen → execSQL wirft → die
      // ganze Migration bricht auf JEDEM Android-Start ab. Einzeilig ⇒ 1 Element ⇒ ok.
      `CREATE TRIGGER IF NOT EXISTS pzn_fts_ai AFTER INSERT ON pzn_entries BEGIN INSERT INTO pzn_fts(rowid, wirkstoff, label, category, note) VALUES (new.rowid, new.wirkstoff, new.label, new.category, new.note); END;`,
      `CREATE TRIGGER IF NOT EXISTS pzn_fts_ad AFTER DELETE ON pzn_entries BEGIN INSERT INTO pzn_fts(pzn_fts, rowid, wirkstoff, label, category, note) VALUES ('delete', old.rowid, old.wirkstoff, old.label, old.category, old.note); END;`,
      `CREATE TRIGGER IF NOT EXISTS pzn_fts_au AFTER UPDATE ON pzn_entries BEGIN INSERT INTO pzn_fts(pzn_fts, rowid, wirkstoff, label, category, note) VALUES ('delete', old.rowid, old.wirkstoff, old.label, old.category, old.note); INSERT INTO pzn_fts(rowid, wirkstoff, label, category, note) VALUES (new.rowid, new.wirkstoff, new.label, new.category, new.note); END;`,
      `INSERT INTO pzn_fts(pzn_fts) VALUES('rebuild');`,
    ],
  },
  {
    // Rework: eigene Tabelle fuer die Rework-Protokoll-Bibliothek - Container-Baeume
    // (rebuild/model.ts) als JSON. BEWUSST getrennt von library_protocols (dev-Protocol-Format);
    // beide koexistieren in derselben DB, die Formate duerfen sich NICHT vermischen.
    // Einzelnes CREATE TABLE (kein internes ";\n") -> Android-Splitter-sicher.
    version: 6,
    statements: [
      `CREATE TABLE IF NOT EXISTS rework_protocols (
         id TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         protocol_json TEXT NOT NULL,
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL
       );`,
    ],
  },
  {
    // Reihenfolge der Rework-Vorlagen persistieren (Slice 3): eigene Spalte statt Sortierung ueber
    // updated_at -> stabile, vom Nutzer kontrollierbare Reihenfolge. ALTER ist via duplicate-column-
    // Guard (runMigrations) gegen Doppellauf abgesichert; einzelnes Statement -> Android-splitter-sicher.
    version: 7,
    statements: [
      `ALTER TABLE rework_protocols ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;`,
    ],
  },
  {
    // PZN-Bibliothek um die Wirkstärke erweitern (eigenes nutzergepflegtes Sachfeld
    // statt im Namen/Label vermischt). Additiv via ALTER wie v4 (wirkstoff); bestehende
    // Zeilen bekommen den Default ''. BEWUSST OHNE FTS-Anpassung: FTS5 kennt kein
    // ALTER ADD COLUMN, ein Drop+Rebuild lohnt für ein kurzes Zahlenfeld nicht —
    // die Suche matcht die Stärke nicht (Name/Wirkstoff/Kategorie/Bemerkung reichen).
    version: 8,
    statements: [
      `ALTER TABLE pzn_entries ADD COLUMN staerke TEXT NOT NULL DEFAULT '';`,
    ],
  },
  {
    // Rework Slice 2: eigene Tabelle fuer wiederverwendbare Bausteine (Bloecke) - v1-Container-Baeume
    // (rebuild/model.ts) als JSON, GLEICHES Format wie rework_protocols, nur bewusst getrennt gehalten.
    // BEWUSST ohne order_index (stabile Sortierung ueber created_at). Einzelnes CREATE TABLE (kein
    // internes ";\n") -> Android-Splitter-sicher (vgl. v6).
    version: 9,
    statements: [
      `CREATE TABLE IF NOT EXISTS rework_blocks (
         id TEXT PRIMARY KEY,
         title TEXT NOT NULL,
         block_json TEXT NOT NULL,
         created_at TEXT NOT NULL,
         updated_at TEXT NOT NULL
       );`,
    ],
  },
  {
    // Zweiter FTS5-Index mit tokenize='trigram' fuer INFIX-/Wildcard-Suche im
    // Medikamenten-Suchfeld (Fragmente ab 3 Zeichen aus der Wortmitte, `*` als Platzhalter).
    // Der bestehende pzn_fts (unicode61) kann NUR Praefix (meto*) — Trigram indiziert
    // 3-Gramme und beschleunigt `col LIKE '%frag%'`, genau das hier Gebrauchte.
    //
    // BEWUSST content-tragend (kein content='pzn_entries'): die LIKE-Beschleunigung greift nur
    // auf den EIGENEN Spalten der Trigram-Tabelle. Nur wirkstoff+label werden gespiegelt (die
    // Suchziele des Suchfelds; category/note sind fuer die Auswahl irrelevant) — die Verdopplung
    // bleibt klein. rowid = pzn_entries.rowid dient nur dem Join, wird NIE ausgegeben/sortiert;
    // kanonische Ordnung bleibt ORDER BY pzn. Ein regulaerer (nicht-external) FTS5 laesst
    // DELETE FROM ... WHERE rowid=? zu -> einfachere Trigger als bei pzn_fts.
    //
    // Trigram ist Teil des FTS5-Kerns (ab SQLite 3.34) — verfuegbar, da pzn_fts bereits FTS5 nutzt.
    // Alle Statements EINZEILIG (Android-Splitter schneidet an ";\n"; vgl. v5). IF NOT EXISTS -> idempotent.
    version: 10,
    statements: [
      `CREATE VIRTUAL TABLE IF NOT EXISTS pzn_tri USING fts5(wirkstoff, label, tokenize='trigram');`,
      `CREATE TRIGGER IF NOT EXISTS pzn_tri_ai AFTER INSERT ON pzn_entries BEGIN INSERT INTO pzn_tri(rowid, wirkstoff, label) VALUES (new.rowid, new.wirkstoff, new.label); END;`,
      `CREATE TRIGGER IF NOT EXISTS pzn_tri_ad AFTER DELETE ON pzn_entries BEGIN DELETE FROM pzn_tri WHERE rowid = old.rowid; END;`,
      `CREATE TRIGGER IF NOT EXISTS pzn_tri_au AFTER UPDATE ON pzn_entries BEGIN DELETE FROM pzn_tri WHERE rowid = old.rowid; INSERT INTO pzn_tri(rowid, wirkstoff, label) VALUES (new.rowid, new.wirkstoff, new.label); END;`,
      `INSERT INTO pzn_tri(rowid, wirkstoff, label) SELECT rowid, wirkstoff, label FROM pzn_entries WHERE (SELECT count(*) FROM pzn_tri) = 0;`,
    ],
  },
  {
    // PZN-Bibliothek: Zusatz im Medikationsplan als zwei EIGENE Felder (nicht die Kategorie, Maintainer 2026-12-08).
    // Additiv via ALTER wie v8 (staerke): bestehende Zeilen bekommen '' = nein, nichts muss neu eingegeben werden.
    // Feste Werte (pznLibrary.ts sanitisiert vor jedem Write). Ohne FTS-Anpassung: die Suche braucht sie nicht.
    // Je ein Statement, einzeilig (Android-Splitter); doppelter Lauf über den duplicate-column-Guard abgesichert.
    version: 11,
    statements: [
      `ALTER TABLE pzn_entries ADD COLUMN blutverduennung TEXT NOT NULL DEFAULT '';`,
      `ALTER TABLE pzn_entries ADD COLUMN diabetes TEXT NOT NULL DEFAULT '';`,
    ],
  },
  {
    // 3.0.0: Altbestand aus 2.x bereinigen (stripLegacyDefaultEmpty). Kein Schema, nur Daten; läuft nur, wenn die
    // Datenbank von v10 oder älter kommt, also von einer 2.x-App (Review 2026-12-12, Maintainer: „muss sauber
    // nachgezogen werden“).
    version: 12,
    statements: [],
    apply: async (client, from) => {
      if (from <= LAST_VERSION_2_X) await stripLegacyDefaultEmpty(client)
    },
  },
  {
    // Datenstand-Zähler. Jede Änderung an den
    // Tabellen, die in eine Sicherung gehen, zählt `data_rev.rev` hoch, per Trigger in der Datenbank selbst: Auch
    // Wiederherstellung, Import und künftige Migrationen zählen mit, ohne dass Code daran denken muss. Sicherung und
    // Cloud-Abgleich laden bei gleichem Stand nichts (sonst las jede Sicherung die ganze PZN-Bibliothek). Nur Zusätze;
    // ältere App-Versionen stört das nicht. Trigger einzeilig (Android-Splitter, Wächter in sqliteLibraryRepository.test.ts).
    version: 13,
    statements: [
      `CREATE TABLE IF NOT EXISTS data_rev (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);`,
      `INSERT OR IGNORE INTO data_rev (id, rev) VALUES (1, 0);`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_protocols_ai AFTER INSERT ON rework_protocols BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_protocols_au AFTER UPDATE ON rework_protocols BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_protocols_ad AFTER DELETE ON rework_protocols BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_blocks_ai AFTER INSERT ON rework_blocks BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_blocks_au AFTER UPDATE ON rework_blocks BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_rework_blocks_ad AFTER DELETE ON rework_blocks BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_library_snippets_ai AFTER INSERT ON library_snippets BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_library_snippets_au AFTER UPDATE ON library_snippets BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_library_snippets_ad AFTER DELETE ON library_snippets BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_pzn_entries_ai AFTER INSERT ON pzn_entries BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_pzn_entries_au AFTER UPDATE ON pzn_entries BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
      `CREATE TRIGGER IF NOT EXISTS data_rev_pzn_entries_ad AFTER DELETE ON pzn_entries BEGIN UPDATE data_rev SET rev = rev + 1 WHERE id = 1; END;`,
    ],
  },
]

/** Höchste definierte Schema-Version. */
export const LATEST_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)

export async function getUserVersion(client: SqlClient): Promise<number> {
  const rows = await client.query('PRAGMA user_version')
  const v = rows[0]?.user_version ?? rows[0]?.['user_version']
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Initialisiert/aktualisiert das Schema auf LATEST_VERSION. Idempotent (über
 * user_version). Meldet Fehler klar. Gibt die erreichte Version zurück.
 */
export async function runMigrations(client: SqlClient): Promise<number> {
  const from = await getUserVersion(client)
  let current = from
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue
    try {
      for (const statement of migration.statements) {
        try {
          await client.execute(statement)
        } catch (err) {
          // ALTER ... ADD COLUMN ist nicht idempotent: existiert die Spalte bereits
          // (z. B. durch einen nebenläufigen/vorherigen Lauf), als erledigt behandeln.
          if (/duplicate column/i.test((err as Error).message)) continue
          throw err
        }
      }
      if (migration.apply) await migration.apply(client, from)
      // PRAGMA akzeptiert keine gebundenen Parameter → Version ist eine feste Zahl.
      await client.execute(`PRAGMA user_version = ${migration.version}`)
    } catch (err) {
      throw new Error(`SQLite-Migration v${migration.version} fehlgeschlagen: ${(err as Error).message}`)
    }
    current = migration.version
  }
  return current
}
