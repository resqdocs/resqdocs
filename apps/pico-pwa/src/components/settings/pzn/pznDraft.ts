// pznDraft.ts — Entwurf eines Eintrags der PZN-Bibliothek in der Oberfläche (rein, node-testbar).
// Vollbild „Eintrag“ und Tablet-Detail bearbeiten einen Entwurf; „Fertig“ bzw. „Speichern“ schreibt ihn, ✕ verwirft.
import { sanitizeBlutverduennung, sanitizeDiabetes, entryName, type PznBlutverduennung, type PznDiabetes, type PznEntry } from '../../../medications/pznLibrary.ts'
import { blutverduennungLabel } from '@resqdocs/protocol-core/functions/medZusatz'

export interface PznDraft {
  wirkstoff: string
  staerke: string
  label: string
  category: string
  note: string
  blutverduennung: PznBlutverduennung
  diabetes: PznDiabetes
}

export function draftOf(e: PznEntry | null): PznDraft {
  return {
    wirkstoff: e?.wirkstoff ?? '',
    staerke: e?.staerke ?? '',
    label: e?.label ?? '',
    category: e?.category ?? '',
    note: e?.note ?? '',
    blutverduennung: sanitizeBlutverduennung(e?.blutverduennung),
    diabetes: sanitizeDiabetes(e?.diabetes),
  }
}

/** Hat der Entwurf etwas geändert? (Rückfrage beim Verwerfen.) Vergleich auf getrimmte Werte wie beim Speichern. */
export function draftChanged(a: PznDraft, b: PznDraft): boolean {
  return (Object.keys(a) as (keyof PznDraft)[]).some((k) => String(a[k]).trim() !== String(b[k]).trim())
}

/** Tablet: Steht am Eintrag rechts etwas Ungespeichertes (neu oder geändert)? Dann fragt die Seite vor dem Wechsel
 *  des Eintrags und vor dem Verlassen („‹ Einstellungen“, Zurück von Android, Wischen von iOS) „Änderungen verwerfen?“. */
export function asideUnsaved(aside: { isNew: boolean } | null, draft: PznDraft, start: PznDraft): boolean {
  return !!aside && (aside.isNew || draftChanged(draft, start))
}

/** Tablet: Ändert sich die Bibliothek außerhalb der Seite (z. B. Übernahme aus dem Einsatz), zeigt der Eintrag rechts
 *  den neuen Stand. Mit ungespeicherter Änderung oder als neuer Eintrag bleibt er, wie er ist: nichts wird überschrieben. */
export function asideFollowsLibrary(aside: { isNew: boolean } | null, draft: PznDraft, start: PznDraft): boolean {
  return !!aside && !asideUnsaved(aside, draft, start)
}

/** Diabetes-Angabe kurz, wie in der Liste („Antidiabetikum“ statt „anderes Antidiabetikum“). */
export function diabetesKurz(v: string | undefined): string {
  return v === 'insulin' ? 'Insulin' : v === 'antidiabetikum' ? 'Antidiabetikum' : ''
}

/** Zusatz-Teile eines Eintrags für Liste und Tabelle, z. B. ["Blutverdünnung (NOAK)", "Diabetes (Insulin)"]. */
export function zusatzTeileOf(e: Pick<PznEntry, 'blutverduennung' | 'diabetes'>): { text: string; kind: 'bv' | 'dm' }[] {
  const out: { text: string; kind: 'bv' | 'dm' }[] = []
  const bv = blutverduennungLabel(e.blutverduennung)
  if (bv) out.push({ text: `Blutverdünnung (${bv})`, kind: 'bv' })
  const dm = diabetesKurz(e.diabetes)
  if (dm) out.push({ text: `Diabetes (${dm})`, kind: 'dm' })
  return out
}

/** Zeile „Zusatz: …“ unter dem Namen in der Liste, '' wenn nichts markiert. */
export function zusatzListText(e: Pick<PznEntry, 'blutverduennung' | 'diabetes'>): string {
  const t = zusatzTeileOf(e)
  return t.length ? `Zusatz: ${t.map((x) => x.text).join(', ')}` : ''
}

/** Unterzeile in der Liste: Bezeichnung (wenn sie nicht schon der Name ist) und PZN. */
export function listSub(e: PznEntry): string {
  const name = entryName(e)
  return [e.label && e.label !== name ? e.label : '', `PZN ${e.pzn}`].filter(Boolean).join(' · ')
}

/** Titel im Vollbild: Name und Stärke, sonst die PZN. */
export function entryTitle(e: Pick<PznEntry, 'pzn' | 'wirkstoff' | 'label' | 'staerke'>): string {
  const name = entryName(e)
  return name ? [name, e.staerke.trim()].filter(Boolean).join(' ') : `PZN ${e.pzn}`
}
