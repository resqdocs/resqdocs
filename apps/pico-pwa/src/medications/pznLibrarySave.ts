// pznLibrarySave.ts — einen Eintrag aus dem Medikationsplan in die eigene PZN-Bibliothek schreiben: neu aufnehmen
// oder, wenn die PZN schon dort steht, Name und Stärke auf den eingetragenen Stand bringen. Immer genau EINE PZN je
// bewusster Handlung (siehe pznLibrary.ts: kein Sammel-Transfer).
import type { PznEntry } from './pznLibrary.ts'

export interface PznLibraryWriter {
  entry(pzn: string): Promise<PznEntry | null>
  addOne(raw: string, label?: string, staerke?: string): Promise<'invalid' | 'added' | 'exists'>
  setWirkstoff(pzn: string, wirkstoff: string): Promise<void>
  setLabel(pzn: string, label: string): Promise<void>
  setStaerke(pzn: string, staerke: string): Promise<void>
  /** Zusatz im Medikationsplan setzen (nur angegebene Felder). Ohne: der Zusatz wird nicht mitgeschrieben. */
  setZusatz?(pzn: string, z: PznZusatz): Promise<void>
}

/** Zusatz im Medikationsplan einer Zeile: '' = nein, undefined = nicht mitschreiben (Angabe in der Vorlage aus). */
export interface PznZusatz {
  blutverduennung?: string
  diabetes?: string
}

/** Name, den die App zu einem Eintrag zeigt: Wirkstoff vor Bezeichnung (wie beim Auflösen nach dem Scan). */
export const shownName = (e: Pick<PznEntry, 'wirkstoff' | 'label'>): string => e.wirkstoff || e.label

export type PznSaveResult = 'added' | 'updated' | 'unchanged' | 'invalid'

/**
 * Bekannte PZN: Der Name ersetzt das Feld, aus dem er heute angezeigt wird (Wirkstoff, sonst Bezeichnung); eine
 * eingetragene Stärke ersetzt die gespeicherte, eine leere löscht nichts. Unbekannte PZN: neuer Eintrag.
 * Zusatz (Blutverdünnung/Diabetes): angegebene Felder werden übernommen, auch „nein“ ('') - die Zeile zeigt sie an
 * und man wählt sie bewusst; nicht angegebene (Angabe in der Vorlage aus) bleiben in der Bibliothek, wie sie sind.
 */
export async function savePznEntry(lib: PznLibraryWriter, pzn: string, name: string, staerke?: string, zusatz?: PznZusatz): Promise<PznSaveResult> {
  const n = name.trim()
  const s = (staerke ?? '').trim()
  const e = await lib.entry(pzn)
  const z = zusatzChange(e, zusatz)
  if (!e) {
    const r = await lib.addOne(pzn, n, s || undefined)
    if (r === 'added' && z && lib.setZusatz) await lib.setZusatz(pzn, z)
    return r === 'exists' ? 'unchanged' : r
  }
  let changed = false
  if (n && n !== shownName(e)) {
    if (e.wirkstoff) await lib.setWirkstoff(e.pzn, n)
    else await lib.setLabel(e.pzn, n)
    changed = true
  }
  if (s && s !== e.staerke) {
    await lib.setStaerke(e.pzn, s)
    changed = true
  }
  if (z && lib.setZusatz) {
    await lib.setZusatz(e.pzn, z)
    changed = true
  }
  return changed ? 'updated' : 'unchanged'
}

/** Was vom Zusatz zu schreiben ist (nur abweichende, angegebene Felder), null wenn nichts. */
function zusatzChange(e: PznEntry | null, z: PznZusatz | undefined): PznZusatz | null {
  if (!z) return null
  const out: PznZusatz = {}
  if (z.blutverduennung !== undefined && z.blutverduennung !== (e?.blutverduennung ?? '')) out.blutverduennung = z.blutverduennung
  if (z.diabetes !== undefined && z.diabetes !== (e?.diabetes ?? '')) out.diabetes = z.diabetes
  return Object.keys(out).length ? out : null
}
