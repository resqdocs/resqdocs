// medZusatz.ts — „Zusatz zum Plan“ des Medikationsplans (rein, Vue-frei, node-testbar).
//
// Zwei eigene Angaben je Präparat, unabhängig von der Kategorie der PZN-Bibliothek (Maintainer 2026-12-08):
// Blutverdünnung (NOAK / Vitamin-K-Antagonist / Heparin / Thrombozytenhemmer) und Diabetes (Insulin / anderes
// Antidiabetikum). Die App ordnet Wirkstoffe NICHT selbst zu: Die Angabe pflegt die dokumentierende Person in
// ihrer PZN-Bibliothek, im Einsatz wird sie an die Zeile übernommen (oder bei unbekannter PZN dort gewählt).
//
// Aus den Zeilen entsteht EINE Zeile vor oder nach dem Plan (config.zusatzPosition), Bezeichnung frei (config.zusatzLabel), z. B.
//   „Zusatz: Diabetes Typ 2, insulinpflichtig; Blutverdünnung: NOAK (Apixaban), Thrombozytenhemmer (ASS)“.
// Nicht erhoben = weglassen: Trifft nichts zu oder ist die Angabe in der Vorlage aus, entsteht keine Zeile.
// Der Diabetes-Typ ist die einzige Wahl im Einsatz (Typ offen / Typ 1 / Typ 2 / andere Form /
// Gestationsdiabetes, Einteilung nach DDG-Praxisempfehlung, docs/medical-sources.md); „insulinpflichtig“ folgt
// allein daraus, dass ein als Insulin markiertes Präparat im Plan steht.
// Ohne Insulin ist „Diabetes“ nur ein Vorschlag (Maintainer 2026-12-08): Antidiabetika wie SGLT2-Hemmer werden auch
// ohne Diabetes verordnet, z. B. bei Herzinsuffizienz (ESC-Leitlinie Herzinsuffizienz 2021, docs/medical-sources.md).
// Erst die Wahl eines Typs im Einsatz (auch „Typ offen“) bestätigt ihn; bis dahin steht er nicht im Protokoll.
import type { FieldFill, FunctionConfig, MedikamenteRow } from '../model.ts'

export type Blutverduennung = NonNullable<MedikamenteRow['blutverduennung']>
export type DiabetesMittel = NonNullable<MedikamenteRow['diabetes']>
/** Diabetes-Typ im Einsatz. Fehlt = noch nicht gewählt (Text „Typ offen“; ohne Insulin noch nicht bestätigt),
 *  'offen' = „Typ offen“ ausdrücklich gewählt. */
export type DiabetesTyp = NonNullable<Extract<FieldFill, { state: 'function' }>['diabetesTyp']>

export interface ZusatzOption<T extends string> {
  value: T
  label: string
}

/** Reihenfolge = Reihenfolge in Auswahl und Ausgabe: erst die Antikoagulanzien, dann die Thrombozytenhemmer.
 *  „Heparin“ (Maintainer 2026-12-15, noch in 3.0.0): niedermolekulare Heparine, Fondaparinux, Danaparoid, seit
 *  2026-12-16 auch unfraktioniertes Heparin;
 *  vorher fehlte für sie ein Wert, als NOAK einsortiert stünde „NOAK (Enoxaparin)“ falsch im Protokoll. */
export const BLUTVERDUENNUNG_OPTIONS: readonly ZusatzOption<Blutverduennung>[] = [
  { value: 'noak', label: 'NOAK' },
  { value: 'vka', label: 'Vitamin-K-Antagonist' },
  { value: 'heparin', label: 'Heparin' },
  { value: 'thrombozytenhemmer', label: 'Thrombozytenhemmer' },
]
export const DIABETES_OPTIONS: readonly ZusatzOption<DiabetesMittel>[] = [
  { value: 'insulin', label: 'Insulin' },
  { value: 'antidiabetikum', label: 'anderes Antidiabetikum' },
]
/** Diabetes-Typ: Beschriftung im Einsatz und Text in der Ausgabe. Der erste Eintrag gilt auch, solange nichts
 *  gewählt ist. */
export const DIABETES_TYPEN: readonly { value: DiabetesTyp; label: string; out: string }[] = [
  { value: 'offen', label: 'Typ offen', out: 'Diabetes' },
  { value: 'typ1', label: 'Typ 1', out: 'Diabetes Typ 1' },
  { value: 'typ2', label: 'Typ 2', out: 'Diabetes Typ 2' },
  { value: 'andere', label: 'andere Form', out: 'Diabetes, andere Form' },
  { value: 'gestation', label: 'Gestationsdiabetes', out: 'Gestationsdiabetes' },
]

export function isBlutverduennung(v: unknown): v is Blutverduennung {
  return BLUTVERDUENNUNG_OPTIONS.some((o) => o.value === v)
}
export function isDiabetesMittel(v: unknown): v is DiabetesMittel {
  return DIABETES_OPTIONS.some((o) => o.value === v)
}
export function isDiabetesTyp(v: unknown): v is DiabetesTyp {
  return DIABETES_TYPEN.some((o) => o.value === v)
}
/** Typ nach dem Antippen im Einsatz: Erneutes Antippen des gewählten Typs nimmt die Wahl zurück (Maintainer
 *  2026-12-09), '' = keiner gewählt (wie vor der Wahl: ohne Insulin wieder nur der Vorschlag „Diabetes ?“). */
export function diabetesTypNachAntippen(gewaehlt: unknown, angetippt: unknown): DiabetesTyp | '' {
  if (!isDiabetesTyp(angetippt)) return ''
  return angetippt === gewaehlt ? '' : angetippt
}

/** Kurzbezeichnung einer Angabe (Liste, Abzeichen), '' wenn keine. */
export function blutverduennungLabel(v: unknown): string {
  return BLUTVERDUENNUNG_OPTIONS.find((o) => o.value === v)?.label ?? ''
}
export function diabetesLabel(v: unknown): string {
  return DIABETES_OPTIONS.find((o) => o.value === v)?.label ?? ''
}

/** Ist mindestens eine der beiden Angaben in der Vorlage eingeschaltet? */
export function zusatzEnabled(config?: FunctionConfig): boolean {
  return !!(config?.zusatzDiabetes || config?.zusatzBlutverduennung)
}

/** Ein Teil des Zusatzes (für den Block im Einsatz): fertiger Text und die Präparate, aus denen er folgt. */
export interface ZusatzTeil {
  text: string
  /** „Apixaban 5 mg“, „ASS 100 mg“ - Name und Stärke der Zeilen, in Plan-Reihenfolge. */
  wegen: string[]
}
export interface ZusatzTeile {
  /** `bestaetigt`: steht im Protokoll. Mit Insulin immer; nur aus anderen Antidiabetika erst, wenn im Einsatz ein
   *  Typ gewählt ist (auch „Typ offen“). Sonst ist es ein Vorschlag (Label „Diabetes ?“), `text` der Wortlaut nach
   *  der Bestätigung. */
  diabetes?: ZusatzTeil & { insulinpflichtig: boolean; bestaetigt: boolean }
  blutverduennung?: ZusatzTeil
}

const named = (rows: readonly MedikamenteRow[]): MedikamenteRow[] => rows.filter((r) => r.name?.trim())
const mitStaerke = (r: MedikamenteRow): string => [r.name.trim(), r.staerke?.trim()].filter(Boolean).join(' ')
const unique = (xs: string[]): string[] => [...new Set(xs)]

/** Die Teile des Zusatzes, je nach Schaltern der Vorlage. Zählen nur Zeilen mit Namen (wie die Ausgabe). */
export function zusatzTeile(rows: readonly MedikamenteRow[], diabetesTyp: unknown, config?: FunctionConfig): ZusatzTeile {
  const out: ZusatzTeile = {}
  const rs = named(rows)
  if (config?.zusatzDiabetes) {
    const dm = rs.filter((r) => isDiabetesMittel(r.diabetes))
    if (dm.length) {
      const typ = DIABETES_TYPEN.find((t) => t.value === diabetesTyp) ?? DIABETES_TYPEN[0]
      const insulinpflichtig = dm.some((r) => r.diabetes === 'insulin')
      const bestaetigt = insulinpflichtig || isDiabetesTyp(diabetesTyp)
      out.diabetes = { text: typ.out + (insulinpflichtig ? ', insulinpflichtig' : ''), wegen: unique(dm.map(mitStaerke)), insulinpflichtig, bestaetigt }
    }
  }
  if (config?.zusatzBlutverduennung) {
    const bv = rs.filter((r) => isBlutverduennung(r.blutverduennung))
    if (bv.length) {
      const gruppen = BLUTVERDUENNUNG_OPTIONS.flatMap((o) => {
        const namen = unique(bv.filter((r) => r.blutverduennung === o.value).map((r) => r.name.trim()))
        return namen.length ? [`${o.label} (${namen.join(', ')})`] : []
      })
      out.blutverduennung = { text: `Blutverdünnung: ${gruppen.join(', ')}`, wegen: unique(bv.map(mitStaerke)) }
    }
  }
  return out
}

/** Bezeichnung der Zeile ohne eigene Angabe in der Vorlage. */
export const ZUSATZ_LABEL_STANDARD = 'Zusatz'

/** Bezeichnung der Zeile (Vorlage, config.zusatzLabel; Maintainer 2026-12-08: z. B. „CAVE“). Einzeilig, ein
 *  Doppelpunkt am Ende entfällt (er kommt in der Ausgabe ohnehin), leer -> „Zusatz“. Auch die Überschrift des Blocks im
 *  Einsatz, damit Einsatz und Protokolltext gleich heißen. */
export function zusatzLabel(config?: FunctionConfig): string {
  const own = (config?.zusatzLabel ?? '').replace(/[\r\n\t]+/g, ' ').trim().replace(/\s*:+$/, '').trim()
  return own || ZUSATZ_LABEL_STANDARD
}

/** Steht die Zeile nach dem Plan (config.zusatzPosition = 'after')? Standard: davor. */
export function zusatzNachDemPlan(config?: FunctionConfig): boolean {
  return config?.zusatzPosition === 'after'
}

/** Die Zeile zum Plan, z. B. „Zusatz: …“ oder „CAVE: …“; '' wenn nichts zutrifft oder beide Angaben aus sind. */
export function zusatzZeile(rows: readonly MedikamenteRow[], diabetesTyp: unknown, config?: FunctionConfig): string {
  if (!zusatzEnabled(config)) return ''
  const t = zusatzTeile(rows, diabetesTyp, config)
  const parts = [t.diabetes?.bestaetigt ? t.diabetes.text : '', t.blutverduennung?.text].filter((x): x is string => !!x)
  return parts.length ? `${zusatzLabel(config)}: ${parts.join('; ')}` : ''
}

/** Plan und Zusatz-Zeile zusammensetzen: eigene Zeile vor oder nach dem Plan, ohne Präfix/Suffix je Zeile. */
export function mitZusatz(body: string, zusatz: string, config?: FunctionConfig): string {
  if (!zusatz || !body) return body
  return zusatzNachDemPlan(config) ? `${body}\n${zusatz}` : `${zusatz}\n${body}`
}
