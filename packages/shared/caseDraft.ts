// caseDraft.ts — reine, Vue-/Storage-freie TTL-Logik des temporaeren EINSATZ-Entwurfs (Rework).
//
// DSGVO (Art. 5/25 - Datenminimierung, Speicherbegrenzung, Privacy-by-Default): bewusst begrenzter
// Ausnahmefall. Ein LAUFENDER Einsatz darf kurzfristig LOKAL fortgesetzt werden (auch nach
// App-Neustart / Crash / leerem Akku), wird aber per Sliding-Idle-TTL nach Inaktivitaet automatisch
// geloescht. KEIN Archiv, KEIN Sync, KEINE Cloud. Es wird AUSSCHLIESSLICH der Arbeitsstand
// (protocolId + values) gespeichert.
//
// Spiegelt das bewaehrte dev-Muster (composables/temporaryCaseDraft.ts), aber mit dem Rework-Wertformat
// (Record<id, FieldFill>) und EIGENEM Key - getrennt vom dev-Draft (anderes caseState-Format).
import type { FieldFill, FunctionRow } from './model.ts'
import { clozeOwnOf } from './clozeOwn.ts'
import { FAST4D_UHRZEIT, fast4dEnumFields } from './tools/fast4dDefs.mjs'
import { perrlaEnumFields } from './tools/perrlaDefs.mjs'
import { BLUTVERDUENNUNG_OPTIONS, DIABETES_OPTIONS, isDiabetesTyp } from './functions/medZusatz.ts'

/** TTL-Grenzen (Stunden). Default 3 h, einstellbar 1-5 h (Settings: caseDraftTtlHours). */
export const CASE_DRAFT_TTL_MIN_HOURS = 1
export const CASE_DRAFT_TTL_MAX_HOURS = 5
export const CASE_DRAFT_TTL_DEFAULT_HOURS = 3

/** Neutraler Hinweis bei automatischer Loeschung (kein Patientendatum). */
export const CASE_DRAFT_DELETED_NOTICE = 'Der temporäre Einsatzentwurf wurde aus Datenschutzgründen gelöscht.'

const HOUR_MS = 60 * 60 * 1000

/** Persistierter temporaerer Entwurf. NUR Arbeitsstand + Zeitstempel. */
export interface ReworkCaseDraft {
  version: 1
  /** Vorlage, zu der der Entwurf gehoert (zum Wiederherstellen in die richtige Vorlage). */
  protocolId: string | null
  createdAt: number
  /** Letzte ECHTE Aenderung (nicht Oeffnen/Anzeigen/Resume). */
  lastTouchedAt: number
  /** Ablauf = lastTouchedAt + ttlHours; bei jeder echten Aenderung neu gesetzt. */
  expiresAt: number
  ttlHours: number
  /** Der fluechtige Arbeitsstand (Tri-State je Feld) - sonst nichts. */
  values: Record<string, FieldFill>
}

/** TTL auf den gueltigen Bereich begrenzen (ganze Stunden), sonst Default. */
export function clampTtlHours(h: unknown): number {
  const n = Number(h)
  if (!Number.isFinite(n)) return CASE_DRAFT_TTL_DEFAULT_HOURS
  return Math.max(CASE_DRAFT_TTL_MIN_HOURS, Math.min(CASE_DRAFT_TTL_MAX_HOURS, Math.round(n)))
}

export function isEmptyValues(values: Record<string, FieldFill>): boolean {
  return Object.keys(values).length === 0
}

/** Auto-Save-Timing des Entwurfs. 600 ms Trailing-Debounce (bewusst nicht enger — kein Schreib-Hammer
 *  auf Preferences beim Tippen), mit ~2 s-Deckel gegen durchgehende Eingabe. */
export const DRAFT_DEBOUNCE_MS = 600
export const DRAFT_MAX_WAIT_MS = 2000

/** Wartezeit (ms) bis zum naechsten Auto-Save: `debounceMs` nach Ruhe, ABER spaetestens `maxWaitMs`
 *  nach der ERSTEN Aenderung des Bursts (`pendingSince`). Ohne den Deckel bliebe waehrend
 *  durchgehender Eingabe nichts persistiert, weil der Timer bei jeder Aenderung neu startet. */
export function nextDraftDebounceWait(
  pendingSince: number,
  now: number,
  debounceMs: number = DRAFT_DEBOUNCE_MS,
  maxWaitMs: number = DRAFT_MAX_WAIT_MS,
): number {
  return Math.min(debounceMs, Math.max(0, pendingSince + maxWaitMs - now))
}

/** Abgelaufen, sobald die Inaktivitaets-Frist erreicht ist (now >= expiresAt). */
export function isDraftExpired(draft: ReworkCaseDraft, now: number): boolean {
  return now >= draft.expiresAt
}

/** FieldFill defensiv uebernehmen - nur bekannte Zustaende, gegen Fremddaten. */
function sanitizeValues(v: unknown): Record<string, FieldFill> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, FieldFill> = {}
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const f = raw as { state?: unknown; value?: unknown; values?: unknown; rows?: unknown; status?: unknown; text?: unknown; prevValue?: unknown; prevValues?: unknown; prevText?: unknown }
    // Ruhend gemerkter Freitext (BEWAHREN) muss den Entwurf ueberleben - sonst ginge er bei Neustart/Crash
    // (genau dem Zweck des Entwurfs) verloren. Gleiche Datenklasse wie value/text, die ohnehin persistiert
    // werden; erscheint NIE in der Ausgabe (Renderer ignoriert prevValue/prevText).
    const prevValue = typeof f.prevValue === 'string' && f.prevValue !== '' ? f.prevValue : undefined
    const prevText = typeof f.prevText === 'string' && f.prevText !== '' ? f.prevText : undefined
    // Eigener Text eines Lückentext-Abschnitts (aktiv oder ruhend) - ebenfalls Arbeitsstand des Einsatzes.
    const own = clozeOwnOf(raw as FieldFill)
    if (f?.state === 'excluded') {
      // Multi-Select: ruhend gemerkte Auswahl (prevValues) erhalten (verlustfreies Zurueckholen).
      const pv = Array.isArray(f.prevValues) ? (f.prevValues as unknown[]).filter((v): v is string => typeof v === 'string') : []
      out[k] = pv.length
        ? (prevValue ? { state: 'excluded', prevValue, prevValues: pv } : { state: 'excluded', prevValues: pv })
        : (prevValue ? { state: 'excluded', prevValue } : { state: 'excluded' })
      if (own) out[k] = { ...out[k], own } as FieldFill
    } else if (f?.state === 'confirmed') {
      out[k] = prevValue ? { state: 'confirmed', prevValue } : { state: 'confirmed' }
      if (own) out[k] = { ...out[k], own } as FieldFill
    }
    else if (f?.state === 'custom' && typeof f.value === 'string') {
      // Multi-Select: values (diskrete Auswahl) mit erhalten, sonst ginge die Mehrfachauswahl beim Speichern
      // verloren. Nur String-Arrays uebernehmen; value bleibt der verkettete Fliesstext (Ausgabe bleibt gleich).
      out[k] = Array.isArray(f.values)
        ? { state: 'custom', value: f.value, values: (f.values as unknown[]).filter((v): v is string => typeof v === 'string') }
        : { state: 'custom', value: f.value }
    }
    // Funktions-Status + Freitext (custom) mit durchreichen; confirmed = kein status-Feld (Default).
    else if (f?.state === 'function') {
      if (f.status === 'excluded') out[k] = prevText ? { state: 'function', rows: sanitizeRows(f.rows), status: 'excluded', prevText } : { state: 'function', rows: sanitizeRows(f.rows), status: 'excluded' }
      else if (f.status === 'custom') out[k] = { state: 'function', rows: sanitizeRows(f.rows), status: 'custom', text: typeof f.text === 'string' ? f.text : '' }
      else out[k] = prevText ? { state: 'function', rows: sanitizeRows(f.rows), prevText } : { state: 'function', rows: sanitizeRows(f.rows) }
      // Diabetes-Typ des Medikationsplans (Block „Zusatz“, ab 3.0.0): nur die festen Werte.
      const typ = (raw as { diabetesTyp?: unknown }).diabetesTyp
      if (isDiabetesTyp(typ)) out[k] = { ...out[k], diabetesTyp: typ } as FieldFill
    }
  }
  return out
}

/** Funktions-Zeilen strikt auf bekannte Felder reduzieren (leere raus). Deckt ALLE Zeilen-Typen ab:
 *  Medikament {name, staerke?, dosierung?, kommentar?, pzn?}, Arzt {name, rolle?, ort?, telefon?,
 *  arztnummer?, patientenverfuegung?, vollmacht?} UND Score-Zeilen (z. B. Pack-Years {cigarettesPerDay?, years?} - reine Zahlen, KEIN
 *  Namen-Feld; LAMS {lamsFace?, lamsArm?, lamsGrip?} - Punktwerte im festen Bereich; FAST4D {fast…} - Befunde
 *  neg|pos|na, Seite, Zeitart und Uhrzeit HH:MM; ZOPS {zops…} - Befunde ok|no|na; Sgarbossa {sgb…} - Kriterien pos|neg|na; EGSYS {egsys…} - Antworten yes|no). DSGVO: striktes Allowlisting - NUR diese Felder gelangen in den Entwurf, keine
 *  Scan-Rohdaten. Da der Entwurf den functionKind je Zeile nicht kennt, behalten wir die Union aller
 *  bekannten Felder (harmlos: jede Registry liest nur ihre eigenen). Behalten wird jede Zeile mit
 *  IRGENDEINER Eingabe (hasData-Semantik: auch namenlos mit Daten = Nutzerarbeit) -
 *  nur komplett leere Zeilen entfallen. */
const STRING_FIELDS = ['name', 'staerke', 'dosierung', 'kommentar', 'pzn', 'ort', 'telefon', 'arztnummer'] as const
const NUMBER_FIELDS = ['cigarettesPerDay', 'years', 'rr', 'spo2', 'systolic', 'pulse', 'temp', 'bmiWeight', 'bmiHeight'] as const
// Medikationsplan (ab 3.0.0): Zusatz an der Zeile selbst gewählt (blutverduennungGewaehlt, diabetesGewaehlt)
const BOOL_FIELDS = ['onOxygen', 'scale2', 'patientenverfuegung', 'vollmacht', 'blutverduennungGewaehlt', 'diabetesGewaehlt'] as const
/** Rollen der Funktion „Kontakte/Ärzte" (ArztRow.rolle). */
const ARZT_ROLLEN = ['Hausarzt', 'Facharzt', 'Angehöriger', 'Betreuer'] as const
/** Befund-Felder mit festem Wertebereich (LAMS-Punkte, FAST4D-Befunde/-Seite/-Zeitart, ZOPS-Befunde, Sgarbossa-Kriterien, EGSYS-Antworten): nur exakt
 *  diese Werte gelangen in den Entwurf. */
/** Sgarbossa-Kriterium: erfuellt / nicht erfuellt / nicht pruefbar (eigene Liste, nicht an FAST4D gekoppelt). */
const SGB_KRITERIUM = ['neg', 'pos', 'na'] as const
const ZOPS_BEFUND = ['ok', 'no', 'na'] as const
const JA_NEIN = ['yes', 'no'] as const
const ENUM_FIELDS: Record<string, readonly (string | number)[]> = {
  lamsFace: [0, 1],
  lamsArm: [0, 1, 2],
  lamsGrip: [0, 1, 2],
  // FAST4D: Befunde, Seiten und Zeitart aus der einen Quelle (tools/fast4dDefs.mjs)
  ...fast4dEnumFields(),
  // PERRLA: Antworten und Seiten aus der einen Quelle (tools/perrlaDefs.mjs)
  ...perrlaEnumFields(),
  zopsTime: ZOPS_BEFUND,
  zopsPlace: ZOPS_BEFUND,
  zopsPerson: ZOPS_BEFUND,
  zopsSituation: ZOPS_BEFUND,
  sgbConcordantElevation: SGB_KRITERIUM,
  sgbConcordantDepression: SGB_KRITERIUM,
  sgbDiscordantElevation: SGB_KRITERIUM,
  egsysPalpitations: JA_NEIN,
  egsysHeartDisease: JA_NEIN,
  egsysEffort: JA_NEIN,
  egsysSupine: JA_NEIN,
  egsysTriggers: JA_NEIN,
  egsysProdromes: JA_NEIN,
  // Medikationsplan, Zusatz (ab 3.0.0): Markierung der Zeile aus der PZN-Bibliothek oder im Einsatz gewählt
  blutverduennung: BLUTVERDUENNUNG_OPTIONS.map((o) => o.value),
  diabetes: DIABETES_OPTIONS.map((o) => o.value),
}
function sanitizeRows(v: unknown): FunctionRow[] {
  if (!Array.isArray(v)) return []
  const out: FunctionRow[] = []
  for (const raw of v) {
    const r = raw as Record<string, unknown>
    if (!r || typeof r !== 'object') continue
    const row: Record<string, unknown> = {}
    // String-Felder (Medikament + Arzt)
    for (const k of STRING_FIELDS) if (typeof r[k] === 'string') row[k] = r[k]
    // Alle Rollen aus ArztRow - auch die Kontakt-Rollen. Bis 1.12.0 fielen Angehöriger/Betreuer hier weg und mit
    // ihnen die Häkchen Patientenverfügung/Vollmacht: nach jedem Neustart (auch nach einem Update) stand der
    // Kontakt ohne Rolle und ohne diese Angaben im Einsatz.
    if (typeof r.rolle === 'string' && (ARZT_ROLLEN as readonly string[]).includes(r.rolle)) row.rolle = r.rolle
    // ACVPU-Enum (NEWS2-Bewusstsein)
    if (typeof r.consciousness === 'string' && ['A', 'C', 'V', 'P', 'U'].includes(r.consciousness)) row.consciousness = r.consciousness
    // Numerische Score-Felder (Pack-Years, NEWS2-Vitalwerte, BMI; endliche Zahlen)
    for (const k of NUMBER_FIELDS) if (typeof r[k] === 'number' && Number.isFinite(r[k])) row[k] = r[k]
    // Boolean-Felder (NEWS2: O2-Gabe, SpO2-Skala 2; Kontaktperson: Patientenverfügung, Vollmacht)
    for (const k of BOOL_FIELDS) if (typeof r[k] === 'boolean') row[k] = r[k]
    // Befund-Felder mit festem Wertebereich (LAMS, FAST4D, ZOPS, Sgarbossa, EGSYS)
    for (const [k, erlaubt] of Object.entries(ENUM_FIELDS)) if (erlaubt.includes(r[k] as string | number)) row[k] = r[k]
    // FAST4D-Uhrzeit: ausschliesslich HH:MM (kein Freitext im Entwurf)
    if (typeof r.fastTime === 'string' && FAST4D_UHRZEIT.test(r.fastTime)) row.fastTime = r.fastTime
    // Leer? (keine nicht-leeren Strings UND keine Zahlen) -> keine Nutzerarbeit, raus. Ein alleiniger
    // Boolean (Toggle ohne Vitalwerte) zaehlt bewusst NICHT als Erfassung.
    const hatWert = Object.values(row).some((x) => (typeof x === 'string' ? x.trim() !== '' : typeof x === 'number'))
    if (!hatWert) continue
    // row enthaelt ausschliesslich erlaubte Felder (Allowlist oben) -> sichere Verengung auf die Union.
    out.push(row as unknown as FunctionRow)
  }
  return out
}

/** Nach einer ECHTEN Aenderung: Arbeitsstand uebernehmen, Sliding-Idle-Timer verlaengern. */
export function touchDraft(
  previous: ReworkCaseDraft | null,
  values: Record<string, FieldFill>,
  protocolId: string | null,
  ttlHours: number,
  now: number,
): ReworkCaseDraft {
  const ttl = clampTtlHours(ttlHours)
  const createdAt = previous && !isDraftExpired(previous, now) ? previous.createdAt : now
  return {
    version: 1,
    protocolId,
    createdAt,
    lastTouchedAt: now,
    expiresAt: now + ttl * HOUR_MS,
    ttlHours: ttl,
    values: sanitizeValues(values),
  }
}

/** Rohdaten aus dem Storage validieren; null bei ungueltiger/fremder Struktur. */
export function parseDraft(raw: unknown): ReworkCaseDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Partial<ReworkCaseDraft>
  const createdAt = Number(o.createdAt)
  const lastTouchedAt = Number(o.lastTouchedAt)
  const expiresAt = Number(o.expiresAt)
  if (!Number.isFinite(createdAt) || !Number.isFinite(lastTouchedAt) || !Number.isFinite(expiresAt)) return null
  return {
    version: 1,
    protocolId: typeof o.protocolId === 'string' ? o.protocolId : null,
    createdAt,
    lastTouchedAt,
    expiresAt,
    ttlHours: clampTtlHours(o.ttlHours),
    values: sanitizeValues(o.values),
  }
}
