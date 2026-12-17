// Tri-State-Fuellzustand eines Felds (Einsatz) - reine Logik, node-getestet.
// Trennung Definition (Field.default) vs Werte (FieldFill): der Default wird ZUR RENDER-ZEIT
// aufgeloest (fillValue), NIE in den Werte-Store materialisiert -> fehlender Key == DEFAULT_FILL.
// (quellenbelegt: SurveyJS defaultValue in der Definition, JSONForms data/scope getrennt;
//  siehe docs/rework/field-impl.md)

import type { Field, FieldFill } from './model.ts'

export const DEFAULT_FILL: FieldFill = Object.freeze({ state: 'confirmed' })

/** „Nicht erhoben" als Ausgangszustand (UNO Reverse, siehe defaultFill). */
export const EXCLUDED_FILL: FieldFill = Object.freeze({ state: 'excluded' })

/**
 * Der Ausgangszustand EINES Knotens - was ein fehlender Eintrag im Werte-Store bedeutet.
 *
 * Normalfall: „bestaetigt" (der Standardwert der Vorlage steht in der Ausgabe).
 * Mit `defaultExcluded` (UNO Reverse) dreht sich das um: der Knoten startet auf „nicht erhoben" und
 * erscheint erst in der Ausgabe, wenn der Anwender ihn bewusst einschaltet. Gedacht fuer Felder und
 * Abschnitte, die man nur in bestimmten Lagen braucht - etwa einen neurologischen Befund.
 *
 * Wie der normale Default wird auch dieser NIE in den Werte-Store materialisiert: fehlender Key
 * bedeutet weiterhin „Ausgangszustand", er wird nur knotenabhaengig aufgeloest.
 */
export function defaultFill(node?: { defaultExcluded?: boolean } | null): FieldFill {
  return node?.defaultExcluded ? EXCLUDED_FILL : DEFAULT_FILL
}

/** Steht dieser Knoten in seinem Ausgangszustand? Grundlage der Abweichungszaehlung: nicht „ist es
 *  bestaetigt", sondern „weicht es von dem ab, was die Vorlage vorgibt". */
export function isDefaultFill(node: { defaultExcluded?: boolean } | null | undefined, fill: FieldFill | undefined): boolean {
  return (fill ?? defaultFill(node)).state === defaultFill(node).state
}

/** Status EINER Funktion (✓ erhoben / ✎ Freitext / − nicht erhoben) - die eine Stelle, die den
 *  Ausgangszustand aufloest. Der Status lebt in der 'function'-Fill; fehlt der Eintrag, gilt der
 *  Ausgangszustand des Knotens: „nicht erhoben" bei `defaultExcluded` (UNO Reverse), sonst „erhoben".
 *  Wie bei Feld und Abschnitt wird der Ausgangszustand NIE in den Werte-Store geschrieben. */
export function functionStatus(
  node: { defaultExcluded?: boolean } | null | undefined,
  fill: FieldFill | undefined,
): 'confirmed' | 'custom' | 'excluded' {
  if (fill?.state === 'function') return fill.status ?? 'confirmed'
  return node?.defaultExcluded ? 'excluded' : 'confirmed'
}

/** Tri-State-Zyklus: confirmed -> custom(value=default) -> excluded -> confirmed.
 *  Verlustbehaftet by design: Verlassen von 'custom' verwirft den eingetippten Wert
 *  (ein Re-Edit INNERHALB von custom behaelt ihn - das macht der Store via setCustom). */
export function cycleFill(fill: FieldFill, def: string): FieldFill {
  switch (fill.state) {
    case 'confirmed':
      return { state: 'custom', value: def }
    case 'custom':
      return { state: 'excluded' }
    default:
      return DEFAULT_FILL
  }
}

/** Reiner Textwert eines Felds gemaess Fuellzustand (OHNE Titel).
 *  null = excluded (entfaellt in der Ausgabe). */
export function fillValue(field: Field, fill?: FieldFill): string | null {
  // Fehlender Eintrag = Ausgangszustand, und der ist knotenabhaengig (UNO Reverse). Die Aufloesung
  // sitzt bewusst HIER: so bekommt jeder Aufrufer sie automatisch richtig, ohne sie zu kennen.
  const f = fill ?? defaultFill(field)
  if (f.state === 'excluded' || f.state === 'function') return null // 'function' gehoert nicht ans Feld
  if (f.state === 'custom') return multiText(field, f) ?? f.value // Einfachauswahl/Freitext: der gespeicherte Text
  // confirmed bei „startet ohne Auswahl": nichts gewaehlt -> nichts auszugeben (null, damit auch ein
  // eingeschalteter Feldtitel keine leere Zeile erzeugt; isFilled bleibt false -> Pflichtfeld „noch offen").
  if (startsEmpty(field)) return null
  return defaultOptionValue(field) // confirmed: Standardwert
}

/** Auswahl mit `defaultEmpty` („startet ohne Auswahl“): keine Option vorausgewaehlt. Bei Mehrfachauswahl seit 1.6.0,
 *  bei Einzelauswahl seit 3.0.0 (Maintainer 2026-12-09). Nur mit echten Optionen wirksam - ein Textfeld bleibt beim
 *  Bestand (Standardwert). */
export function startsEmpty(field: Field): boolean {
  return !!field.defaultEmpty && !!field.options?.some((o) => o !== '')
}

/** „confirmed"-Ausgabewert eines Felds: der Standardwert. Bei einem Select MUSS er eine (nicht-leere)
 *  Option sein, sonst die oberste. Zentral, damit Single- und Multi-Logik denselben Default nutzen. */
export function defaultOptionValue(field: Field): string {
  const opts = field.options?.filter((o) => o !== '')
  if (opts && opts.length) return field.default != null && opts.includes(field.default) ? field.default : opts[0]
  return field.default ?? ''
}

// --- Multi-Select (optional, Feld.multiple) -------------------------------------------------------
// Rein logisch + node-getestet. values ist die DISKRETE Auswahl in der Reihenfolge, in der sie angetippt wurde
// (ab 3.0.0, Maintainer 2026-12-09: „In der Vorschau soll es natuerlich sofort richtig angezeigt werden“). Die
// Ausgabe-Reihenfolge (Liste oder wie angeklickt, „immer vorn“ zuerst) und der Trenner werden bei jeder Ausgabe aus
// values und den AKTUELLEN Einstellungen abgeleitet (fillValue/multiText): Wer die Einstellungen im laufenden Einsatz
// aendert, sieht sofort den passenden Text, und beim Wiedereinschalten kommt die Klick-Reihenfolge zurueck.
// custom.value bleibt der zuletzt gespeicherte Fliesstext: aeltere App-Versionen lesen nur ihn. Entwuerfe aus
// aelteren Versionen (values in Listenreihenfolge) bleiben gueltig: ihre Reihenfolge gilt als Klick-Reihenfolge.

/** Trenner einer Mehrfachauswahl aus der Vorlage (`multiSeparator`). Fehlt er, ist leer oder kein Text,
 *  gilt die deutsche Aufzaehlung (undefined). Zeilenumbrueche entfallen: sie wuerden beim Eintippen ueber
 *  die Bridge zur Eingabetaste. */
export function multiSeparatorOf(field: Pick<Field, 'multiSeparator'>): string | undefined {
  const s = field.multiSeparator
  if (typeof s !== 'string') return undefined
  const clean = s.replace(/[\r\n]+/g, ' ')
  return clean === '' ? undefined : clean
}

/** Gewaehlte Werte verketten. Ohne Trenner deutsche Aufzaehlung: "" | "a" | "a und b" | "a, b und c";
 *  mit Trenner (z. B. "; ") schlicht dazwischen: "a; b; c". Leere Elemente entfallen. */
export function joinFieldValues(values: readonly string[], separator?: string): string {
  const v = values.filter((s) => s.trim() !== '')
  if (v.length <= 1) return v[0] ?? ''
  if (separator !== undefined && separator !== '') return v.join(separator)
  return v.slice(0, -1).join(', ') + ' und ' + v[v.length - 1]
}

/** Mehrfachauswahl mit „Reihenfolge wie angeklickt“ (`selectionOrder: 'clicked'`, ab App 3.0.0): die Auswahl
 *  bleibt in der Reihenfolge, in der sie angetippt wurde. Nur mit `multiple` wirksam. */
export function keepsClickOrder(field: Field): boolean {
  return field.multiple === true && field.selectionOrder === 'clicked'
}

/** Mehrfachauswahl: Optionen, die „immer vorn“ stehen (`pinnedOptions`, ab App 3.0.0), in der Reihenfolge der
 *  Optionsliste. Nur echte Optionen zaehlen; ohne `multiple` keine. */
export function pinnedOptionsOf(field: Field): string[] {
  if (field.multiple !== true || !Array.isArray(field.pinnedOptions) || !field.pinnedOptions.length) return []
  const pinned = new Set(field.pinnedOptions)
  return [...new Set((field.options ?? []).filter((o) => o !== '' && pinned.has(o)))]
}

/** Auswahl ordnen. Standard: in options-Reihenfolge, Werte ausserhalb der options (Freitext) ans Ende, in Eingabe-
 *  reihenfolge - stabile, vorhersehbare Ausgabe unabhaengig von der Tipp-/Tap-Reihenfolge. Mit „Reihenfolge wie
 *  angeklickt“ bleibt die Eingabereihenfolge (nur Doppelte entfallen); die Standard-Option steht als zuerst
 *  gewaehlt vorn, weil sie die Auswahl eroeffnet (multiPicked). Optionen „immer vorn“ stehen in jedem Fall zuerst,
 *  untereinander in Listenreihenfolge. */
function orderSelection(field: Field, sel: readonly string[]): string[] {
  const ordered = keepsClickOrder(field) ? [...new Set(sel)] : orderByOptions(field, sel)
  const pinned = pinnedOptionsOf(field)
  if (!pinned.length) return ordered
  const chosen = new Set(ordered)
  const front = pinned.filter((o) => chosen.has(o))
  return [...front, ...ordered.filter((o) => !front.includes(o))]
}

function orderByOptions(field: Field, sel: readonly string[]): string[] {
  // Optionen deduplizieren (wie der Single-Select-Pfad: kein Doppel-checked/Doppel-Ausgabe bei versehentlich
  // gleichen Options-Strings) und Freitext-Werte ausserhalb der options einmalig ans Ende.
  const opts = [...new Set((field.options ?? []).filter((o) => o !== ''))]
  const set = new Set(sel)
  const extra = [...new Set(sel.filter((s) => !opts.includes(s)))]
  return [...opts.filter((o) => set.has(o)), ...extra]
}

/** Eine Option in einer Multi-Auswahl umschalten — mit Exklusiv-Logik: eine exklusive Option ("Keine/
 *  Normal") verdraengt alles andere; jede andere Auswahl verdraengt die exklusiven. `current` und das Ergebnis
 *  sind in Klick-Reihenfolge (multiPicked): eine neu gewaehlte Option kommt ans Ende, auch eine zuvor abgewaehlte.
 *  Geordnet fuer die Ausgabe wird erst in multiFill/fillValue. */
export function toggleMultiOption(current: readonly string[], option: string, field: Field): string[] {
  const exclusive = new Set(field.exclusiveOptions ?? [])
  let next: string[]
  if (current.includes(option)) next = current.filter((o) => o !== option)
  else if (exclusive.has(option)) next = [option]
  else next = [...current.filter((o) => !exclusive.has(o)), option]
  return [...new Set(next)]
}

/** Gewaehlte Optionen in Klick-Reihenfolge, wie gespeichert - die Eingabe fuer toggleMultiOption und fuer das
 *  Merken beim Wechsel auf „nicht erhoben“ (prevValues). Defensiv: custom OHNE values (alte/Single-Daten) ->
 *  [value]; confirmed -> die Standard-Option (sie eroeffnet die Auswahl und gilt als zuerst gewaehlt). */
export function multiPicked(field: Field, fill?: FieldFill): string[] {
  const f = fill ?? defaultFill(field)
  if (f.state === 'excluded' || f.state === 'function') return []
  if (f.state === 'custom') return [...new Set(f.values ?? (f.value ? [f.value] : []))]
  if (startsEmpty(field)) return [] // „startet ohne Auswahl": ✓ heisst hier keine Vorauswahl
  const d = defaultOptionValue(field)
  return d ? [d] : []
}

/** Aktuell gewaehlte Optionen in der Reihenfolge der Ausgabe (Checkbox-/Chip-Anzeige, Zusammenfassung). */
export function multiSelected(field: Field, fill?: FieldFill): string[] {
  return orderSelection(field, multiPicked(field, fill))
}

/** Ausgabetext einer Mehrfachauswahl aus der gespeicherten Auswahl und den aktuellen Einstellungen (Reihenfolge,
 *  „immer vorn“, Trenner). null, wenn das Feld keine Mehrfachauswahl ist oder der Eintrag keine Auswahl traegt
 *  (eigener Text ✎, alte Daten ohne values): dann gilt der gespeicherte Text. */
function multiText(field: Field, f: Extract<FieldFill, { state: 'custom' }>): string | null {
  if (field.multiple !== true || !Array.isArray(f.values)) return null
  const v = orderSelection(field, f.values.filter((s) => typeof s === 'string' && s.trim() !== ''))
  return v.length ? joinFieldValues(v, multiSeparatorOf(field)) : null
}

/** Nummern-Marke im Einsatz (Mehrfachauswahl mit „Reihenfolge wie angeklickt“): gewaehlte Option -> ihre Stelle im
 *  Protokolltext (1, 2, 3 …, „immer vorn“ zuerst). Dieselbe Reihenfolge wie die Ausgabe (multiSelected = fillValue).
 *  Ohne den Schalter leer: dann gilt die Listenreihenfolge, die man ohnehin sieht. */
export function selectionRanks(field: Field, fill?: FieldFill): Map<string, number> {
  const ranks = new Map<string, number>()
  if (!keepsClickOrder(field)) return ranks
  multiSelected(field, fill).forEach((o) => {
    if (!ranks.has(o)) ranks.set(o, ranks.size + 1)
  })
  return ranks
}

/** Fuellzustand aus einer Multi-Auswahl ableiten — der „Status steckt in der Auswahl": leer = excluded,
 *  exakt die Standard-Menge = confirmed (Default nie materialisiert), sonst custom (value = Fliesstext,
 *  values = diskrete Auswahl). Deckt sich mit der Single-Logik, nur auf eine Menge statt einen Wert. */
export function multiFill(field: Field, selection: readonly string[]): FieldFill {
  let sel = selection.filter((s) => s.trim() !== '')
  // Exklusiv-Regel FINAL erzwingen (nicht nur in toggleMultiOption): ist eine „Keine/Normal"-Option dabei,
  // verdraengt sie alle anderen — auch wenn sie ueber Freitext (allowCustom) mit exaktem Options-Namen kam.
  const chosenExcl = sel.filter((s) => (field.exclusiveOptions ?? []).includes(s))
  if (chosenExcl.length) sel = [chosenExcl[chosenExcl.length - 1]]
  const picked = [...new Set(sel)] // gespeichert in Klick-Reihenfolge
  const v = orderSelection(field, picked) // Ausgabe nach den aktuellen Einstellungen
  // „startet ohne Auswahl": die leere Auswahl IST der Ausgangszustand (✓), nicht „nicht erhoben".
  if (v.length === 0) return startsEmpty(field) ? { state: 'confirmed' } : { state: 'excluded' }
  const d = defaultOptionValue(field)
  if (!startsEmpty(field) && v.length === 1 && v[0] === d) return { state: 'confirmed' }
  return { state: 'custom', value: joinFieldValues(v, multiSeparatorOf(field)), values: picked }
}

/** Vorbelegung des ✎-Freitexts („individuell") eines Auswahlfelds beim Wechsel aus der Auswahl (✓).
 *  Reihenfolge: laufender eigener Text (kein Options-Wert) > ruhend gemerkter Text (`preserved`,
 *  prevValue) > der Text, den das Feld gerade ausgibt (gewaehlte Option bzw. verkettete Mehrfachauswahl,
 *  bei confirmed der Standardwert). So aendert der Wechsel auf ✎ die Ausgabe nicht - man schreibt an der
 *  Auswahl weiter, statt bei einem leeren Feld neu anzufangen. '' nur, wenn nichts gewaehlt ist. */
/** Vorbelegung, wenn ein Freitext-Feld (ohne Optionen) auf ✎ „eigener Wert“ wechselt: gemerkter Text, sonst der
 *  Standardwert zum Weiterschreiben, mit customStartEmpty leer. */
export function ownTextPrefill(field: Field, preserved = ''): string {
  if (preserved !== '') return preserved
  return field.customStartEmpty === true ? '' : (field.default ?? '')
}

export function individuellPrefill(field: Field, fill: FieldFill | undefined, preserved = ''): string {
  const f = fill ?? defaultFill(field)
  const isOwnText = f.state === 'custom' && !(f.values && f.values.length) && !(field.options ?? []).includes(f.value)
  if (isOwnText) return f.value
  if (preserved !== '') return preserved
  // Vorlage will einen ganz eigenen Text: leer starten statt mit der Auswahl.
  if (field.customStartEmpty === true) return ''
  return fillValue(field, f) ?? ''
}

/** „Erfuellt" (fuer die Pflichtfeld-Vollstaendigkeit): der Feldwert loest sich zu nicht-leerem Text auf.
 *  confirmed-mit-Standardwert zaehlt als erfuellt (der Wert IST erhoben); leeres confirmed/custom sowie
 *  excluded = nicht erfuellt. Deckt sich mit dem, was der Renderer ausgibt (fillValue). */
export function isFilled(field: Field, fill?: FieldFill): boolean {
  const v = fillValue(field, fill)
  return v != null && v.trim() !== ''
}
