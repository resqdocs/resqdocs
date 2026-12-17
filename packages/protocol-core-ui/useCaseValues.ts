// Einsatz-WERTE (getrennt von der Definition). Record<id, FieldFill> als Singleton, von der
// Einsatz-Ausfuellung geschrieben und von der Text-Vorschau gelesen. Der Default lebt in der
// Definition (Field.default) und wird erst im Renderer aufgeloest - hier stehen nur Abweichungen.
// (quellenbelegt: SurveyJS survey.data keyed by name, JSONForms data getrennt von der UI.)

import { hasInjectionContext, inject, provide, ref, type InjectionKey, type Ref } from 'vue'
import type { ClozeOwn, FieldFill, FunctionRow } from '@resqdocs/protocol-core/model'
import { defaultFill, cycleFill, functionStatus } from '@resqdocs/protocol-core/fill'
import { clozeOwnOf } from '@resqdocs/protocol-core/clozeOwn'

const caseStore = ref<Record<string, FieldFill>>({})
// Zählt hoch, sobald die Werte als Ganzes ersetzt werden (neuer Einsatz, wiederhergestellter Entwurf). Wer Werte
// kurz zurückhält (Rückgängig nach dem Löschen eines Felds), gibt sie nur in denselben Einsatz zurück.
const caseEpoch = ref(0)

/** Eigener Werte-Speicher für einen Teilbaum der Oberfläche. Das Ausfüll-Fenster einer Textvorlage nutzt so die
 *  Bauteile des Lückentexts, ohne dass seine Lücken in die Werte des Einsatzes geraten (Einsatzentwurf, Protokolltext). */
const localValuesKey: InjectionKey<{ values: Ref<Record<string, FieldFill>>; epoch: Ref<number> }> = Symbol('lokale Werte')
export function provideLocalCaseValues(values: Ref<Record<string, FieldFill>>): void {
  provide(localValuesKey, { values, epoch: ref(0) })
}

type FunctionFill = Extract<FieldFill, { state: 'function' }>
/** Diabetes-Typ des Medikationsplans (Block „Zusatz“) bleibt beim Ändern von Zeilen, Status und Freitext stehen. */
function keepTyp(fill: FunctionFill, prev: FieldFill | undefined): FunctionFill {
  return prev?.state === 'function' && prev.diabetesTyp ? { ...fill, diabetesTyp: prev.diabetesTyp } : fill
}

export function useCaseValues() {
  // Ohne eigenen Speicher darüber (der Normalfall) gelten die Werte des Einsatzes.
  const local = hasInjectionContext() ? inject(localValuesKey, null) : null
  const values = local?.values ?? caseStore
  const epoch = local?.epoch ?? caseEpoch
  return {
    values,
    epoch,
    /** Fuellzustand eines Knotens. `node` mitgeben, damit der AUSGANGSZUSTAND knotenabhaengig
     *  aufgeloest wird (UNO Reverse: defaultExcluded startet auf „nicht erhoben"). Ohne node bleibt
     *  es beim bisherigen Standard „bestaetigt" - so brechen Altaufrufer nicht. */
    get(id: string, node?: { defaultExcluded?: boolean } | null): FieldFill {
      return values.value[id] ?? defaultFill(node)
    },
    /** Tri-State weiterschalten: confirmed -> custom(default) -> excluded -> confirmed. */
    cycle(id: string, def: string, node?: { defaultExcluded?: boolean } | null): void {
      values.value = { ...values.value, [id]: cycleFill(values.value[id] ?? defaultFill(node), def) }
    },
    /** Fuellzustand direkt setzen (z. B. aus dem TriStateToggle, der den naechsten Zustand liefert).
     *  BEWAHREN: verlaesst man 'custom' mit nicht-leerem Freitext Richtung confirmed/excluded, wird der
     *  getippte Text als ruhendes prevValue mitgefuehrt (Wiederherstellung beim Zurueckschalten auf ✎).
     *  prevValue ist nie in der Ausgabe. */
    set(id: string, fill: FieldFill): void {
      const prev = values.value[id]
      // Gemerkten Freitext bestimmen: beim Verlassen von 'custom' der getippte Wert; zwischen den
      // Nicht-custom-Zustaenden (confirmed<->excluded) der bereits gemerkte prevValue -> er ueberlebt
      // auch ein Weiter-Zykeln, bis der Nutzer wieder auf ✎ schaltet (dann ist er der Live-Wert).
      const carried =
        prev?.state === 'custom'
          ? prev.value.trim() !== ''
            ? prev.value
            : undefined
          : prev?.state === 'confirmed' || prev?.state === 'excluded'
            ? prev.prevValue
            : undefined
      let next = fill
      if (carried && (fill.state === 'confirmed' || fill.state === 'excluded') && !fill.prevValue) {
        next = { ...fill, prevValue: carried }
      }
      values.value = { ...values.value, [id]: next }
    },
    /** Ruhend gemerkter Freitext eines Felds (prevValue), sonst ''. Fuer den „Text gemerkt"-Hinweis
     *  + die Wiederherstellung beim Zurueckschalten auf ✎. */
    getPrevValue(id: string): string {
      const f = values.value[id]
      return (f?.state === 'confirmed' || f?.state === 'excluded') ? (f.prevValue ?? '') : ''
    },
    /** Eigenen Wert setzen (Re-Edit innerhalb von custom - behaelt den Tipptext). */
    setCustom(id: string, value: string): void {
      values.value = { ...values.value, [id]: { state: 'custom', value } }
    },
    /** Fuellzustand direkt setzen (Multi-Select: der aus der Auswahl abgeleitete confirmed/excluded/
     *  custom+values). Ohne die Single-Freitext-prevValue-Bewahrung von set(). */
    setFill(id: string, fill: FieldFill): void {
      values.value = { ...values.value, [id]: fill }
    },
    /** 2-stufig (Container): bestaetigt <-> nicht erhoben.
     *  Der Vergleich MUSS gegen den Ausgangszustand des Knotens laufen, nicht gegen einen fehlenden
     *  Eintrag: bei einem UNO-Reverse-Container ist „nicht erhoben" der Ausgangszustand, ein Tipp
     *  haette sonst nur denselben Zustand materialisiert und sichtbar gar nichts getan - man haette
     *  ZWEIMAL tippen muessen, um ihn einzuschalten. */
    toggleExcluded(id: string, node?: { defaultExcluded?: boolean } | null): void {
      const current = values.value[id] ?? defaultFill(node)
      const next: FieldFill = current.state === 'excluded' ? { state: 'confirmed' } : { state: 'excluded' }
      // Eigener Text eines Lückentexts ruht mit und kommt beim Wiedereinschalten unverändert zurück.
      const own = clozeOwnOf(current)
      values.value = { ...values.value, [id]: own ? { ...next, own } : next }
    },
    /** Eigenen Text eines Lückentext-Abschnitts setzen (clozeOwn.ts): Ein-/Ausschalten, Tippen, neu Übernehmen.
     *  Der Zustand erhoben/nicht erhoben bleibt; der Eintrag gilt danach als Eingabe des Anwenders (ohne auto). */
    setClozeOwn(id: string, node: { defaultExcluded?: boolean } | null, own: ClozeOwn): void {
      const current = values.value[id] ?? defaultFill(node)
      values.value = { ...values.value, [id]: { state: current.state === 'excluded' ? 'excluded' : 'confirmed', own } }
    },
    /** id umbenannt -> Wert mit-migrieren (alter Key -> neuer Key), sonst verwaist er. */
    rename(oldId: string, newId: string): void {
      if (oldId === newId) return
      const v = values.value[oldId]
      if (v === undefined) return
      const next = { ...values.value, [newId]: v }
      delete next[oldId]
      values.value = next
    },
    reset(): void {
      values.value = {}
      epoch.value++
    },
    /** Alle Werte ersetzen (z. B. Wiederherstellen eines temporaeren Einsatzentwurfs). */
    setAll(next: Record<string, FieldFill>): void {
      values.value = { ...next }
      epoch.value++
    },
    /** Funktions-Daten lesen (Medikamenten- oder Aerzte-Zeilen); kein Funktions-Wert -> leere Liste.
     *  Aufrufer kastelliert je functionKind (z. B. `as MedikamenteRow[]` / `as ArztRow[]`). */
    getRows(id: string): FunctionRow[] {
      const f = values.value[id]
      return f?.state === 'function' ? f.rows : []
    },
    /** Funktions-Daten setzen; ein gesetzter Funktions-Status (custom/excluded) + Freitext bleiben ERHALTEN
     *  (sonst wuerde jeder Zeilen-Edit/Scan sie still auf confirmed zuruecksetzen). */
    setRows(id: string, rows: FunctionRow[]): void {
      const p = values.value[id]
      let fill: FunctionFill
      if (p?.state === 'function' && p.status === 'custom') fill = { state: 'function', rows, status: 'custom', text: p.text ?? '' }
      else if (p?.state === 'function' && p.status === 'excluded') fill = { state: 'function', rows, status: 'excluded' }
      else fill = { state: 'function', rows }
      values.value = { ...values.value, [id]: keepTyp(fill, p) }
    },
    /** Diabetes-Typ des Medikationsplans (Label „Diabetes“), '' = noch keiner gewählt ('offen' = „Typ offen“ gewählt). */
    getDiabetesTyp(id: string): NonNullable<FunctionFill['diabetesTyp']> | '' {
      const f = values.value[id]
      return f?.state === 'function' ? (f.diabetesTyp ?? '') : ''
    },
    /** Diabetes-Typ setzen ('' = keiner gewählt), Zeilen, Status und Freitext bleiben. */
    setDiabetesTyp(id: string, typ: NonNullable<FunctionFill['diabetesTyp']> | ''): void {
      const f = values.value[id]
      const base: FunctionFill = f?.state === 'function' ? { ...f } : { state: 'function', rows: [] }
      delete base.diabetesTyp
      values.value = { ...values.value, [id]: typ ? { ...base, diabetesTyp: typ } : base }
    },
    /** Funktions-Status lesen (confirmed/custom/excluded). Ohne Eintrag gilt der Ausgangszustand des
     *  Knotens (UNO Reverse: defaultExcluded startet auf „nicht erhoben"). Der Knoten ist Pflicht, damit
     *  kein Aufrufer den Ausgangszustand versehentlich uebergeht; null nur, wenn es wirklich keinen gibt. */
    getFunctionStatus(id: string, node: { defaultExcluded?: boolean } | null): 'confirmed' | 'custom' | 'excluded' {
      return functionStatus(node, values.value[id])
    },
    /** Freitext (nur bei status='custom') lesen; sonst ''. */
    getFunctionText(id: string): string {
      const f = values.value[id]
      return f?.state === 'function' && f.status === 'custom' ? (f.text ?? '') : ''
    },
    /** Ruhend gemerkter Funktions-Freitext (prevText), sonst ''. Analog getPrevValue fuer Funktionen. */
    getFunctionPrevText(id: string): string {
      const f = values.value[id]
      return f?.state === 'function' && (f.status ?? 'confirmed') !== 'custom' ? (f.prevText ?? '') : ''
    },
    /** Funktions-Status setzen, ROWS erhaltend. confirmed = kein status-Feld; custom behaelt den Freitext.
     *  BEWAHREN: verlaesst man status='custom' mit nicht-leerem Freitext, wird er als ruhendes prevText
     *  mitgefuehrt (Wiederherstellung beim Zurueckschalten auf ✎); prevText ist nie in der Ausgabe. */
    setFunctionStatus(id: string, status: 'confirmed' | 'custom' | 'excluded'): void {
      const f = values.value[id]
      const rows = f?.state === 'function' ? f.rows : []
      let fill: FunctionFill
      if (status === 'confirmed') fill = { state: 'function', rows }
      else if (status === 'excluded') fill = { state: 'function', rows, status: 'excluded' }
      else fill = { state: 'function', rows, status: 'custom', text: f?.state === 'function' ? (f.text ?? '') : '' }
      // Gemerkten Funktions-Freitext mitfuehren (analog set): aus 'custom' der getippte Text, sonst der
      // bereits gemerkte prevText -> ueberlebt confirmed<->excluded, bis wieder auf ✎ geschaltet wird.
      const carried =
        f?.state === 'function'
          ? (f.status ?? 'confirmed') === 'custom'
            ? (f.text ?? '').trim() !== ''
              ? f.text
              : undefined
            : f.prevText
          : undefined
      if (carried && status !== 'custom' && fill.state === 'function') {
        fill = { ...fill, prevText: carried }
      }
      values.value = { ...values.value, [id]: keepTyp(fill, f) }
    },
    /** Freitext setzen -> status=custom, ROWS erhaltend. */
    setFunctionText(id: string, text: string): void {
      const f = values.value[id]
      const rows = f?.state === 'function' ? f.rows : []
      values.value = { ...values.value, [id]: keepTyp({ state: 'function', rows, status: 'custom', text }, f) }
    },
    /** Werte mehrerer ids entfernen (Knoten/Teilbaum aus der Vorlage geloescht -> verwaiste Werte raus). */
    drop(ids: string[]): void {
      if (!ids.length) return
      const next = { ...values.value }
      for (const id of ids) delete next[id]
      values.value = next
    },
  }
}
