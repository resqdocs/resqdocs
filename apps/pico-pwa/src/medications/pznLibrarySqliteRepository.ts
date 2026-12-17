// pznLibrarySqliteRepository.ts — SQLite-Backend der PZN-Bibliothek.
//
// Reine Logik gegen den SqlClient (KEIN Capacitor-Import) → gegen echtes
// In-Memory-SQLite (node:sqlite) testbar. Granulare Einzelzeilen-Writes statt
// Voll-Blob; Lesen/Suchen/Paging laufen SQL-seitig (skaliert auf ~317k Einträge).
//
// DSGVO/Entkopplung: Tabelle `pzn_entries` trägt KEINE Zeit-/Reihenfolge-/Quelle-
// Spalte; sortiert/paginiert wird ausschließlich nach `pzn` (nie rowid/Einfüge-
// reihenfolge). Sanitizing (Längen, feste Kategorienliste) läuft über die geteilte
// reine Logik (`pznLibrary.ts`) VOR jedem Write — die Tabelle speichert nie
// ungeprüften Text. Suche hier per LIKE (Increment 1a); FTS5 folgt additiv (v4).
import type { SqlClient, SqlRow } from '../storage/sqlite/sqlClient'
import {
  normalizePzn,
  sanitizeWirkstoff,
  sanitizeStaerke,
  sanitizeLabel,
  sanitizeCategory,
  sanitizeNote,
  sanitizeBlutverduennung,
  sanitizeDiabetes,
  type PznEntry,
  type PznEntryData,
  type ImportMode,
} from './pznLibrary.ts'
import { toLikePattern, pznDigits, toPrefixPattern } from './pznSuggest.ts'

const TABLE = 'pzn_entries'
const COLS = 'pzn, wirkstoff, staerke, label, category, note, blutverduennung, diabetes'
const B_COLS = 'b.pzn, b.wirkstoff, b.staerke, b.label, b.category, b.note, b.blutverduennung, b.diabetes'
/** Angezeigter Name (Wirkstoff, sonst Bezeichnung) zum Sortieren; Einträge ganz ohne Namen ans Ende. */
const NAME_ORDER = `CASE WHEN wirkstoff <> '' THEN lower(wirkstoff) WHEN label <> '' THEN lower(label) ELSE char(65533) END`

function toEntry(r: SqlRow): PznEntry {
  return {
    pzn: String(r.pzn ?? ''),
    wirkstoff: String(r.wirkstoff ?? ''),
    staerke: String(r.staerke ?? ''),
    label: String(r.label ?? ''),
    category: String(r.category ?? ''),
    note: String(r.note ?? ''),
    blutverduennung: sanitizeBlutverduennung(r.blutverduennung),
    diabetes: sanitizeDiabetes(r.diabetes),
  }
}

export interface PznPageOpts {
  offset: number
  limit: number
  dir?: 'asc' | 'desc'
  /** Nur Eintraege OHNE Wirkstaerke (Nachpflege-Arbeitsvorrat). */
  missingStaerke?: boolean
  /** Nur Eintraege mit Zusatz fuer den Medikationsplan (Filter „Für den Plan markiert“). */
  marked?: boolean
  /** Nur Eintraege dieser Kategorie. */
  category?: string
  /** Reihenfolge: nach PZN (Standard, kanonisch) oder nach angezeigtem Namen (Wirkstoff, sonst Bezeichnung). */
  sort?: 'pzn' | 'name'
}

/** Filter der Liste (ohne Fenster/Reihenfolge). */
export type PznFilterOpts = Pick<PznPageOpts, 'missingStaerke' | 'marked' | 'category'>
export type PznSearchOpts = PznFilterOpts & { offset: number; limit: number; sort?: 'pzn' | 'name' }

/** WHERE-Bedingungen der Filter (Spaltennamen mit optionalem Tabellen-Präfix) und ihre Parameter. */
function filterSql(f: PznFilterOpts, t = ''): { conds: string[]; params: unknown[] } {
  const conds: string[] = []
  const params: unknown[] = []
  if (f.missingStaerke) conds.push(`${t}staerke = ''`)
  if (f.marked) conds.push(`(${t}blutverduennung <> '' OR ${t}diabetes <> '')`)
  if (f.category) {
    conds.push(`${t}category = ?`)
    params.push(f.category)
  }
  return { conds, params }
}

export interface PznSqliteRepository {
  count(): Promise<number>
  /** Anzahl Eintraege ohne Wirkstaerke (Fortschritts-Zaehler der Nachpflege). */
  countMissingStaerke(): Promise<number>
  /** Anzahl Eintraege mit Zusatz fuer den Medikationsplan. */
  countMarked(): Promise<number>
  getEntry(pzn: string): Promise<PznEntry | null>
  page(opts: PznPageOpts): Promise<PznEntry[]>
  search(query: string, opts: PznSearchOpts): Promise<PznEntry[]>
  /** Typeahead fuer das manuelle Medikamentenfeld: Infix + `*`, Fragmente ab 3 Zeichen. */
  suggest(query: string, limit: number): Promise<PznEntry[]>
  allSorted(): Promise<PznEntry[]>
  setEntry(pzn: string, data: PznEntryData): Promise<void>
  setWirkstoff(pzn: string, wirkstoff: string): Promise<void>
  setStaerke(pzn: string, staerke: string): Promise<void>
  setLabel(pzn: string, label: string): Promise<void>
  setCategory(pzn: string, category: string): Promise<void>
  setNote(pzn: string, note: string): Promise<void>
  /** Zusatz im Medikationsplan setzen; nicht angegeben = unverändert. */
  setZusatz(pzn: string, z: { blutverduennung?: string; diabetes?: string }): Promise<void>
  remove(pzn: string): Promise<void>
  clear(): Promise<void>
  /**
   * Bulk-Übernahme (Import/Backfill) in gechunkten Transaktionen. `mode` mappt direkt
   * auf SQL: 'overwrite' → INSERT OR REPLACE (Import gewinnt), 'skip' → INSERT OR IGNORE
   * (Duplikate überspringen). Nicht-importierte Einträge bleiben (kein DELETE). Ein Eintrag OHNE Zusatz-Angabe
   * (undefined, ältere Datei) lässt bei 'overwrite' die vorhandene Markierung stehen; neu angelegt heißt er „nein“.
   */
  bulkPut(
    entries: PznEntry[],
    mode: ImportMode,
    chunkSize?: number,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void>
}

/**
 * Gibt dem Renderer einen Frame, damit die Import-Progressbar tatsächlich neu zeichnet.
 * Im WebView via requestAnimationFrame; sonst (node:test) Fallback setTimeout(0) —
 * beide nur ein kurzer Macrotask-Yield. Wird in bulkPut NUR ZWISCHEN committeten Chunk-
 * Transaktionen aufgerufen (nach dem awaiteten client.transaction → Verbindung idle),
 * nie innerhalb einer offenen Transaktion.
 */
function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
    else setTimeout(resolve, 0)
  })
}

/** Zeilen je Abfrage in allSorted. Eine einzige Abfrage über die ganze Bibliothek (Sicherung, ~160.000 Einträge) ließ
 *  Android abstürzen: Das Plugin baut das Ergebnis als EINE Zeichenkette für die Brücke zur WebView und lief dabei aus
 *  dem Speicher (OutOfMemoryError in PluginResult.toString, Galaxy S21, 3.0.0 Build 47). Seitenweise nach pzn bleibt
 *  jede Antwort klein. */
export const ALL_SORTED_CHUNK = 2000

export function createPznLibrarySqliteRepository(client: SqlClient): PznSqliteRepository {
  function orderBy(sort: 'pzn' | 'name' = 'pzn', dir: 'asc' | 'desc' = 'asc'): string {
    const ord = dir === 'desc' ? 'DESC' : 'ASC'
    return sort === 'name' ? `ORDER BY ${NAME_ORDER} ${ord}, pzn ${ord}` : `ORDER BY pzn ${ord}`
  }
  async function pageQuery(offset: number, limit: number, dir: 'asc' | 'desc' = 'asc', filter: PznFilterOpts = {}, sort: 'pzn' | 'name' = 'pzn'): Promise<PznEntry[]> {
    const { conds, params } = filterSql(filter)
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
    const rows = await client.query(
      `SELECT ${COLS} FROM ${TABLE} ${where} ${orderBy(sort, dir)} LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    )
    return rows.map(toEntry)
  }
  async function countWhere(cond: string): Promise<number> {
    const rows = await client.query(`SELECT COUNT(*) AS n FROM ${TABLE} WHERE ${cond}`)
    const n = Number(rows[0]?.n ?? 0)
    return Number.isFinite(n) ? n : 0
  }

  async function setField(pzn: string, col: 'wirkstoff' | 'staerke' | 'label' | 'category' | 'note' | 'blutverduennung' | 'diabetes', value: string): Promise<void> {
    const norm = normalizePzn(pzn)
    if (!norm) return
    // Nur vorhandene Zeile ändern (UPDATE ist No-Op, falls die PZN fehlt) — wie setLabel/… in pznLibrary.ts.
    await client.run(`UPDATE ${TABLE} SET ${col} = ? WHERE pzn = ?`, [value, norm])
  }

  return {
    async count() {
      const rows = await client.query(`SELECT COUNT(*) AS n FROM ${TABLE}`)
      const n = Number(rows[0]?.n ?? 0)
      return Number.isFinite(n) ? n : 0
    },

    countMissingStaerke() {
      return countWhere(`staerke = ''`)
    },

    countMarked() {
      return countWhere(`(blutverduennung <> '' OR diabetes <> '')`)
    },

    async getEntry(pzn) {
      const norm = normalizePzn(pzn)
      if (!norm) return null
      const rows = await client.query(`SELECT ${COLS} FROM ${TABLE} WHERE pzn = ?`, [norm])
      return rows[0] ? toEntry(rows[0]) : null
    },

    page({ offset, limit, dir, missingStaerke, marked, category, sort }) {
      return pageQuery(offset, limit, dir, { missingStaerke, marked, category }, sort)
    },

    async search(query, { offset, limit, missingStaerke, marked, category, sort }) {
      const q = query.trim()
      const filter = { missingStaerke, marked, category }
      if (!q) return pageQuery(offset, limit, 'asc', filter, sort)
      const pznNeedle = `%${q}%`
      // Filter als zusaetzliche Bedingung in BEIDEN Zweigen (LIKE + FTS-Join).
      const fa = filterSql(filter)
      const fb = filterSql(filter, 'b.')
      const missing = fa.conds.map((c) => `AND ${c}`).join(' ')
      const missingB = fb.conds.map((c) => `AND ${c}`).join(' ')
      // FTS5 über die Textfelder (Wirkstoff/Bezeichnung/Kategorie/Bemerkung): nur
      // alphanumerische Tokens, jeweils als PRÄFIX (Token*) — verhindert FTS-Syntaxfehler
      // bei Sonderzeichen. Die PZN (Ziffern) matcht ein FTS-Präfix nicht mittig, daher
      // separat per LIKE auf pzn, mit dem FTS-Treffer VEREINIGT. Reihenfolge IMMER nach pzn
      // (FTS-rowid dient nur dem Join, wird nie ausgegeben/sortiert).
      const tokens = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
      if (tokens.length === 0) {
        const rows = await client.query(
          `SELECT ${COLS} FROM ${TABLE} WHERE pzn LIKE ? ${missing} ${orderBy(sort)} LIMIT ? OFFSET ?`,
          [pznNeedle, ...fa.params, limit, offset],
        )
        return rows.map(toEntry)
      }
      const match = tokens.map((t) => `${t}*`).join(' ')
      const rows = await client.query(
        `SELECT * FROM (
         SELECT ${COLS} FROM ${TABLE} WHERE pzn LIKE ? ${missing}
         UNION
         SELECT ${B_COLS}
           FROM pzn_fts f JOIN ${TABLE} b ON b.rowid = f.rowid
           WHERE pzn_fts MATCH ? ${missingB}
         ) ${orderBy(sort)} LIMIT ? OFFSET ?`,
        [pznNeedle, ...fa.params, match, ...fb.params, limit, offset],
      )
      return rows.map(toEntry)
    },

    async suggest(query, limit) {
      // Infix + `*` ueber wirkstoff/label (Trigram-Index), zusaetzlich PZN per Ziffern-LIKE.
      // Beide Zweige mit UNION vereint. Reihung fuer die AUSWAHL (nicht die kanonische pzn-Ordnung
      // der Bibliotheksliste): Namen, deren Anfang zur Query passt, zuerst - sonst versinkt das
      // gesuchte Medikament unter zufaellig niedrigen PZN. Danach alphabetisch nach Name, dann pzn.
      const like = toLikePattern(query)
      const digits = pznDigits(query)
      if (!like && !digits) return []
      const zweige: string[] = []
      const params: unknown[] = []
      if (like) {
        // ESCAPE '\' passt zu toLikePattern (escapt \ % _). Trigram beschleunigt das '%frag%'.
        zweige.push(
          `SELECT ${B_COLS}
             FROM pzn_tri t JOIN ${TABLE} b ON b.rowid = t.rowid
            WHERE t.wirkstoff LIKE ? ESCAPE '\\' OR t.label LIKE ? ESCAPE '\\'`,
        )
        params.push(like, like)
      }
      if (digits) {
        zweige.push(`SELECT ${COLS} FROM ${TABLE} WHERE pzn LIKE ?`)
        params.push(`%${digits}%`)
      }
      const prefix = toPrefixPattern(query)
      const nameSort = `COALESCE(NULLIF(lower(wirkstoff), ''), lower(label))`
      let orderBy: string
      if (prefix) {
        // 0 = Name beginnt mit dem Fragment (oben), 1 = nur Infix-/PZN-Treffer.
        orderBy = `ORDER BY CASE WHEN lower(wirkstoff) LIKE ? ESCAPE '\\' OR lower(label) LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, ${nameSort}, pzn ASC`
        params.push(prefix, prefix)
      } else {
        orderBy = `ORDER BY ${nameSort}, pzn ASC`
      }
      params.push(limit)
      const rows = await client.query(
        `SELECT * FROM (\n         ${zweige.join('\n         UNION\n         ')}\n         ) ${orderBy} LIMIT ?`,
        params,
      )
      return rows.map(toEntry)
    },

    async allSorted() {
      // Seitenweise nach pzn (Schlüssel statt OFFSET: jede Seite gleich schnell), siehe ALL_SORTED_CHUNK.
      const out: PznEntry[] = []
      let after = ''
      for (;;) {
        const rows = await client.query(`SELECT ${COLS} FROM ${TABLE} WHERE pzn > ? ORDER BY pzn ASC LIMIT ?`, [after, ALL_SORTED_CHUNK])
        for (const row of rows) out.push(toEntry(row))
        if (rows.length < ALL_SORTED_CHUNK) return out
        after = String(rows[rows.length - 1].pzn)
      }
    },

    async setEntry(pzn, data) {
      const norm = normalizePzn(pzn)
      if (!norm) return
      // Upsert via ON CONFLICT DO UPDATE (NICHT INSERT OR REPLACE): so feuert bei
      // bestehender PZN der UPDATE-Trigger (FTS bleibt konsistent) und die rowid bleibt
      // stabil. REPLACE würde den DELETE-Trigger ohne recursive_triggers überspringen
      // → stale FTS-Einträge.
      await client.run(
        `INSERT INTO ${TABLE} (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(pzn) DO UPDATE SET
           wirkstoff = excluded.wirkstoff, staerke = excluded.staerke, label = excluded.label,
           category = excluded.category, note = excluded.note,
           blutverduennung = excluded.blutverduennung, diabetes = excluded.diabetes`,
        [norm, sanitizeWirkstoff(data.wirkstoff), sanitizeStaerke(data.staerke), sanitizeLabel(data.label), sanitizeCategory(data.category), sanitizeNote(data.note), sanitizeBlutverduennung(data.blutverduennung), sanitizeDiabetes(data.diabetes)],
      )
    },

    setWirkstoff(pzn, wirkstoff) {
      return setField(pzn, 'wirkstoff', sanitizeWirkstoff(wirkstoff))
    },
    setStaerke(pzn, staerke) {
      return setField(pzn, 'staerke', sanitizeStaerke(staerke))
    },
    setLabel(pzn, label) {
      return setField(pzn, 'label', sanitizeLabel(label))
    },
    setCategory(pzn, category) {
      return setField(pzn, 'category', sanitizeCategory(category))
    },
    setNote(pzn, note) {
      return setField(pzn, 'note', sanitizeNote(note))
    },
    async setZusatz(pzn, z) {
      if (z.blutverduennung !== undefined) await setField(pzn, 'blutverduennung', sanitizeBlutverduennung(z.blutverduennung))
      if (z.diabetes !== undefined) await setField(pzn, 'diabetes', sanitizeDiabetes(z.diabetes))
    },

    async remove(pzn) {
      const norm = normalizePzn(pzn)
      if (!norm) return
      await client.run(`DELETE FROM ${TABLE} WHERE pzn = ?`, [norm])
    },

    async clear() {
      await client.run(`DELETE FROM ${TABLE}`)
    },

    async bulkPut(entries, mode, chunkSize = 1000, onProgress) {
      // In Blöcken à chunkSize, jeder Block in EINER Transaktion (über client.transaction
      // — kein manuelles BEGIN, das mit der Plugin-Auto-Transaktion kollidieren würde):
      // bei 317k entscheidend, sonst committet SQLite jede Zeile einzeln (fsync pro Zeile).
      // chunkSize 1000 (statt 5000): feinere Fortschritts-Schritte ohne Transaktions-
      // strukturänderung — je Block weiterhin eine eigene, vollständig committete Transaktion.
      // mode: overwrite = Upsert (ON CONFLICT DO UPDATE, FTS-Trigger-konsistent, Import
      // gewinnt) / skip = INSERT OR IGNORE (Duplikate überspringen). KEIN INSERT OR REPLACE
      // (würde ohne recursive_triggers den DELETE-Trigger überspringen → stale FTS).
      const base = `INSERT INTO ${TABLE} (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(pzn) DO UPDATE SET
             wirkstoff = excluded.wirkstoff, staerke = excluded.staerke, label = excluded.label,
             category = excluded.category, note = excluded.note`
      // Zusatz nur überschreiben, wenn die Datei ihn führt; je Feld eigenes Statement (ältere Datei: Feld undefined).
      const sqlFor = (e: PznEntry): string => {
        if (mode === 'skip') return `INSERT OR IGNORE INTO ${TABLE} (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        const set = [
          e.blutverduennung !== undefined ? 'blutverduennung = excluded.blutverduennung' : '',
          e.diabetes !== undefined ? 'diabetes = excluded.diabetes' : '',
        ].filter(Boolean)
        return set.length ? `${base}, ${set.join(', ')}` : base
      }
      for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize)
        await client.transaction(async () => {
          for (const e of chunk) {
            const norm = normalizePzn(e.pzn)
            if (!norm) continue
            await client.run(sqlFor(e), [
              norm,
              sanitizeWirkstoff(e.wirkstoff),
              sanitizeStaerke(e.staerke),
              sanitizeLabel(e.label),
              sanitizeCategory(e.category),
              sanitizeNote(e.note),
              sanitizeBlutverduennung(e.blutverduennung),
              sanitizeDiabetes(e.diabetes),
            ])
          }
        })
        onProgress?.(Math.min(i + chunkSize, entries.length), entries.length)
        // Paint-Yield ZWISCHEN den Chunks: nach dem COMMIT, Verbindung idle — lässt die
        // Progressbar zeichnen, statt erst am Import-Ende. Insert-/Transaktion/FTS unverändert.
        await yieldToPaint()
      }
    },
  }
}
