// pznLibraryBackend.ts — async Persistenz-Abstraktion der PZN-Bibliothek.
//
// EINE async Schnittstelle, zwei Implementierungen:
//  - nativ (iOS/Android): SQLite (pznLibraryNativeBackend.ts) — skaliert auf ~317k,
//    granulare Writes, SQL-Paging/Suche.
//  - Web/Dev: Capacitor Preferences als ein JSON-Blob, vollständig im Speicher
//    (hier, createPreferencesPznBackend) — Web ist kein Skalierungsziel.
//
// Alle fachliche Logik (Sanitizing, feste Kategorien, Merge-/Konfliktregeln) liegt in
// der geteilten reinen pznLibrary.ts; die Backends sind reine Persistenz.
import type { KeyValueAdapter } from '../storage/types.ts'
import { PZN_LIBRARY_KEY } from './pznLibraryRepository.ts'
import {
  count as countPure,
  emptyLibrary,
  exportLibrary,
  filterEntries,
  getEntry as getEntryPure,
  listSorted,
  normalizePzn,
  parseImport,
  removePzn,
  sanitizeCategory,
  sanitizeLabel,
  sanitizeNote,
  sanitizeStaerke,
  sanitizeWirkstoff,
  setCategory as setCategoryPure,
  setLabel as setLabelPure,
  setNote as setNotePure,
  setStaerke as setStaerkePure,
  setWirkstoff as setWirkstoffPure,
  setZusatz as setZusatzPure,
  sanitizeBlutverduennung,
  sanitizeDiabetes,
  isMarked,
  sortEntries,
  upsertEntry,
  type ImportMode,
  type PznEntry,
  type PznEntryData,
  type PznLibrary,
} from './pznLibrary.ts'
import { toSuggestRegExp, pznDigits, queryHead } from './pznSuggest.ts'
import type { PznPageOpts, PznSearchOpts, PznFilterOpts } from './pznLibrarySqliteRepository.ts'

export type { PznPageOpts, PznSearchOpts, PznFilterOpts }

/** Filter der Liste auf eine Eintragsliste anwenden (Web-Backend; das SQLite-Backend filtert per SQL). */
export function applyFilter(rows: PznEntry[], f: PznFilterOpts): PznEntry[] {
  return rows.filter((e) => (!f.missingStaerke || e.staerke === '') && (!f.marked || isMarked(e)) && (!f.category || e.category === f.category))
}

/** Async Persistenz der PZN-Bibliothek. Liste/Suche/Count laufen seitenweise. */
export interface PznLibraryBackend {
  ensureReady(): Promise<void>
  count(): Promise<number>
  countMissingStaerke(): Promise<number>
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
  setZusatz(pzn: string, z: { blutverduennung?: string; diabetes?: string }): Promise<void>
  remove(pzn: string): Promise<void>
  clear(): Promise<void>
  /** Import/Backfill: 'overwrite' = Import gewinnt, 'skip' = Duplikate überspringen. Nie Löschung. */
  bulkPut(
    entries: PznEntry[],
    mode: ImportMode,
    chunkSize?: number,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void>
}

/**
 * Web-/Fallback-Backend: hält die gesamte Bibliothek im Speicher und persistiert sie
 * als EIN Preferences-JSON-Blob (wie bisher). Für Web ausreichend (kein Skalierungsfall);
 * nutzt die reine pznLibrary.ts-Logik, damit Verhalten 1:1 zum nativen Backend passt.
 */
/** Gelesen gilt ein unbekannter Zusatz als „nein“ (wie die SQLite-Spalte mit Default ''). */
const withZusatz = (e: PznEntry): PznEntry => ({ ...e, blutverduennung: e.blutverduennung ?? '', diabetes: e.diabetes ?? '' })

export function createPreferencesPznBackend(adapter: KeyValueAdapter): PznLibraryBackend {
  let lib: PznLibrary = emptyLibrary()
  let loaded = false
  const persist = (): Promise<void> => adapter.set(PZN_LIBRARY_KEY, JSON.stringify(exportLibrary(lib)))

  return {
    async ensureReady() {
      if (loaded) return
      const raw = await adapter.get(PZN_LIBRARY_KEY)
      if (raw) {
        try {
          lib = parseImport(JSON.parse(raw)) ?? emptyLibrary()
        } catch {
          lib = emptyLibrary()
        }
      }
      loaded = true
    },
    async count() {
      return countPure(lib)
    },
    async countMissingStaerke() {
      return listSorted(lib).filter((e) => e.staerke === '').length
    },
    async countMarked() {
      return listSorted(lib).filter(isMarked).length
    },
    async getEntry(pzn) {
      return getEntryPure(lib, pzn)
    },
    async page({ offset, limit, dir = 'asc', sort = 'pzn', ...filter }) {
      const rows = applyFilter(sortEntries(listSorted(lib).map(withZusatz), sort, dir), filter)
      return rows.slice(offset, offset + limit)
    },
    async search(query, { offset, limit, sort = 'pzn', ...filter }) {
      const rows = applyFilter(sortEntries(filterEntries(listSorted(lib).map(withZusatz), query), sort), filter)
      return rows.slice(offset, offset + limit)
    },
    async suggest(query, limit) {
      const re = toSuggestRegExp(query)
      const digits = pznDigits(query)
      if (!re && !digits) return []
      const hits = listSorted(lib).filter(
        (e) =>
          (re && (re.test(e.wirkstoff.toLowerCase()) || re.test(e.label.toLowerCase()))) ||
          (digits ? e.pzn.includes(digits) : false),
      )
      // Gleiche Reihung wie der SQLite-Pfad: Praefix-Treffer oben, dann Name, dann pzn.
      const head = queryHead(query)
      const name = (e: PznEntry): string => (e.wirkstoff || e.label).toLowerCase()
      const startsHead = (e: PznEntry): boolean =>
        head !== '' && (e.wirkstoff.toLowerCase().startsWith(head) || e.label.toLowerCase().startsWith(head))
      hits.sort((a, b) => {
        const pa = startsHead(a) ? 0 : 1
        const pb = startsHead(b) ? 0 : 1
        if (pa !== pb) return pa - pb
        return name(a).localeCompare(name(b)) || a.pzn.localeCompare(b.pzn)
      })
      return hits.slice(0, limit)
    },
    async allSorted() {
      return listSorted(lib).map(withZusatz)
    },
    async setEntry(pzn, data) {
      lib = upsertEntry(lib, pzn, { wirkstoff: data.wirkstoff, staerke: data.staerke, label: data.label, category: data.category, note: data.note, blutverduennung: data.blutverduennung ?? '', diabetes: data.diabetes ?? '' })
      await persist()
    },
    async setWirkstoff(pzn, wirkstoff) {
      lib = setWirkstoffPure(lib, pzn, wirkstoff)
      await persist()
    },
    async setStaerke(pzn, staerke) {
      lib = setStaerkePure(lib, pzn, staerke)
      await persist()
    },
    async setLabel(pzn, label) {
      lib = setLabelPure(lib, pzn, label)
      await persist()
    },
    async setCategory(pzn, category) {
      lib = setCategoryPure(lib, pzn, category)
      await persist()
    },
    async setNote(pzn, note) {
      lib = setNotePure(lib, pzn, note)
      await persist()
    },
    async setZusatz(pzn, z) {
      lib = setZusatzPure(lib, pzn, z)
      await persist()
    },
    async remove(pzn) {
      lib = removePzn(lib, pzn)
      await persist()
    },
    async clear() {
      lib = emptyLibrary()
      await persist()
    },
    async bulkPut(entries, mode, _chunkSize, onProgress) {
      // EIN Ziel-Objekt in einem Durchlauf (O(n)) - upsertEntry pro Zeile waere die
      // O(n^2)-Vollkopie, vor der pznLibrary.ts selbst warnt (bei 8k+ schon spuerbar).
      const next = { ...lib.entries }
      let i = 0
      for (const e of entries) {
        const norm = normalizePzn(e.pzn)
        i++
        if (norm && !(mode === 'skip' && norm in next)) {
          // Zusatz unbekannt (ältere Datei): vorhandene Markierung bleibt, sonst „nein“.
          const vorher = next[norm]
          next[norm] = {
            wirkstoff: sanitizeWirkstoff(e.wirkstoff),
            staerke: sanitizeStaerke(e.staerke),
            label: sanitizeLabel(e.label),
            category: sanitizeCategory(e.category),
            note: sanitizeNote(e.note),
            blutverduennung: e.blutverduennung !== undefined ? sanitizeBlutverduennung(e.blutverduennung) : (vorher?.blutverduennung ?? ''),
            diabetes: e.diabetes !== undefined ? sanitizeDiabetes(e.diabetes) : (vorher?.diabetes ?? ''),
          }
        }
        if (i % 500 === 0) onProgress?.(i, entries.length)
      }
      lib = { version: 2, entries: next }
      await persist()
      onProgress?.(entries.length, entries.length)
    },
  }
}
