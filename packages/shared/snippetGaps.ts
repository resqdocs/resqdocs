// Lücken in Textvorlagen: reine Logik, node-testbar.
//
// Eine Textvorlage bleibt Titel + Text. Lücken stehen im Text in doppelten geschweiften Klammern:
//   {{Grund}}           Freitext-Lücke; der Text zwischen den Klammern ist die Bezeichnung (Hinweis beim Ausfüllen)
//   {{ja|nein|unklar}}  Auswahl-Lücke; die Optionen stehen getrennt durch |
// Was nicht eindeutig eine Lücke ist, bleibt normaler Text: ein ungeschlossenes {{, ein leeres {{}}, eine Lücke über
// mehrere Zeilen. Leerzeichen innen zählen nur beim Erkennen nicht; Optionen bleiben, wie sie getippt sind
// (Leerzeichen sind Gestaltung). Ältere App-Versionen kennen keine Lücken und fügen {{…}} als Text ein.
//
// Im Einsatz fragt das Ausfüll-Fenster des Lückentexts die Lücken ab (snippetCloze baut ihm dafür einen Abschnitt).
// Eine leer gebliebene Lücke kommt als „…“ in den Text: sichtbar offen statt still weggelassen. Die Bridge tippt
// es als drei Punkte (typeable.ts).

import type { ClozePart, Container, Field, FieldFill } from './model.ts'
import { fillValue } from './fill.ts'
import { mergeParts } from './cloze.ts'
import { createContainer, createField, createSnippetField } from './creator.ts'

export type SnippetGap = { kind: 'text'; label: string } | { kind: 'choice'; options: string[] }
/** Ein Stück der Textvorlage: fester Text oder eine Lücke. */
export type SnippetPiece = string | SnippetGap

/** Platzhalter für eine Lücke, die leer bleibt. */
export const EMPTY_GAP = '…'

// Innen keine geschweiften Klammern und kein Zeilenumbruch: so gilt bei „{{a {{b}}“ nur „{{b}}“ als Lücke.
const GAP_RE = /\{\{([^{}\n]*)\}\}/g

function gapOf(inner: string): SnippetGap | null {
  if (inner.trim() === '') return null
  if (!inner.includes('|')) return { kind: 'text', label: inner.trim() }
  const options = inner.split('|').filter((o) => o.trim() !== '')
  return options.length ? { kind: 'choice', options } : null
}

/** Der Text als Folge aus festem Text und Lücken, in Lesereihenfolge. Benachbarte Textstücke sind zusammengezogen. */
export function parseSnippetGaps(text: string): SnippetPiece[] {
  const out: SnippetPiece[] = []
  const push = (t: string): void => {
    if (t === '') return
    const last = out[out.length - 1]
    if (typeof last === 'string') out[out.length - 1] = last + t
    else out.push(t)
  }
  let at = 0
  for (const m of text.matchAll(GAP_RE)) {
    const gap = gapOf(m[1])
    if (!gap) continue // bleibt Text, wird mit dem Rest übernommen
    push(text.slice(at, m.index))
    out.push(gap)
    at = m.index + m[0].length
  }
  push(text.slice(at))
  return out
}

/** Die Lücken der Textvorlage in Lesereihenfolge (jedes Vorkommen eine eigene Lücke). */
export function snippetGaps(text: string): SnippetGap[] {
  return parseSnippetGaps(text).filter((p): p is SnippetGap => typeof p !== 'string')
}

/** Anzahl der Lücken, wie das Ausfüll-Fenster sie abfragt: gleiche Lücken (gapKey) zählen einmal. */
export function countSnippetGaps(text: string): number {
  return new Set(snippetGaps(text).map(gapKey)).size
}

export function hasSnippetGaps(text: string): boolean {
  return countSnippetGaps(text) > 0
}

/** „1 Lücke“, „2 Lücken“. */
export function gapCountLabel(n: number): string {
  return `${n} ${n === 1 ? 'Lücke' : 'Lücken'}`
}

/** Gleiche Lücke? Lücken mit identischem Inhalt der Klammer sind EINE Lücke (Maintainer 2026-12-09): einmal abgefragt,
 *  an jeder Stelle eingesetzt. Freitext: derselbe Name, ohne Groß-/Kleinschreibung (wie im Lückentext-Editor);
 *  Auswahl: dieselben Optionen wie getippt (sie stehen so im Text). */
export function gapKey(gap: SnippetGap): string {
  return gap.kind === 'text' ? `t:${gap.label.toLowerCase()}` : `c:${gap.options.join('|')}`
}

/** Kurzform einer Lücke zum Anzeigen: die Bezeichnung bzw. die Optionen mit „ / “. */
export function gapCaption(gap: SnippetGap): string {
  return gap.kind === 'text' ? gap.label : gap.options.map((o) => o.trim()).join(' / ')
}

/** Die Textvorlage mit den Antworten füllen (je Lücke in Lesereihenfolge). Leer oder fehlend → „…“. */
export function fillSnippet(text: string, answers: readonly (string | null | undefined)[]): string {
  let i = 0
  return parseSnippetGaps(text)
    .map((p) => {
      if (typeof p === 'string') return p
      const a = answers[i++]
      return a == null || a.trim() === '' ? EMPTY_GAP : a
    })
    .join('')
}

// --- Lücke anlegen ---------------------------------------------------------------------------------------

/** Was in einer Lücke nicht stehen kann, ohne sie zu zerbrechen: geschweifte Klammern, Zeilenumbruch, beim Freitext
 *  auch | (machte daraus eine Auswahl). */
function clean(s: string, pipe: boolean): string {
  let t = s.replace(/[{}]/g, '').replace(/[\r\n]+/g, ' ')
  if (pipe) t = t.replace(/\|/g, '/')
  return t
}

/** Freitext-Lücke aus einer Bezeichnung; null, wenn sie leer ist. */
export function textGapToken(label: string): string | null {
  const l = clean(label, true).trim()
  return l ? `{{${l}}}` : null
}

/** Auswahl-Lücke aus Optionen (eine je Zeile, leere Zeilen entfallen); null bei weniger als zwei Optionen. Die Zeilen
 *  werden hier am Rand getrimmt: Die Handy-Tastatur hängt nach einem Wortvorschlag ein Leerzeichen an, das sonst als
 *  doppeltes Leerzeichen im Protokolltext stünde. Von Hand geschriebene Lücken liest parseSnippetGaps wie getippt. */
export function choiceGapToken(lines: string): string | null {
  const options = lines
    .split(/\r?\n/)
    .map((o) => clean(o, true).trim())
    .filter((o) => o !== '')
  return options.length >= 2 ? `{{${options.join('|')}}}` : null
}

/** Text an der Schreibmarke einsetzen (ersetzt eine Markierung). Liefert den neuen Text und die Stelle dahinter. */
export function insertAtCursor(text: string, start: number, end: number, insert: string): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start, end, text.length))
  const b = Math.max(a, Math.min(Math.max(start, end), text.length))
  return { text: text.slice(0, a) + insert + text.slice(b), caret: a + insert.length }
}

// --- Ausfüllen im Einsatz --------------------------------------------------------------------------------

const GAP_ID = '__textbaustein-luecke-'

/** Kennung der i-ten (verschiedenen) Lücke im Abschnitt, den snippetCloze baut. */
export function snippetGapId(i: number): string {
  return `${GAP_ID}${i}`
}

/**
 * Ein Abschnitt mit Lückentext, der die Textvorlage abbildet: Das Ausfüll-Fenster des Lückentexts fragt so die
 * Lücken ab, ohne einen zweiten Weg. Freitext-Lücke = Feld mit der Bezeichnung als Titel, Auswahl-Lücke = Feld mit
 * den Optionen. Gleiche Lücken (gapKey) sind ein Feld, das an jeder Stelle im Text steht: einmal abgefragt, überall
 * eingesetzt. Der Abschnitt lebt nur im Fenster, er gehört zu keiner Vorlage.
 */
export function snippetCloze(text: string, title: string): Container {
  const children: Field[] = []
  const parts: (string | { gap: string })[] = []
  const byKey = new Map<string, string>()
  for (const p of parseSnippetGaps(text)) {
    if (typeof p === 'string') {
      parts.push(p)
      continue
    }
    let id = byKey.get(gapKey(p))
    if (!id) {
      id = snippetGapId(children.length)
      byKey.set(gapKey(p), id)
      children.push(p.kind === 'text' ? { type: 'field', id, title: p.label } : { type: 'field', id, title: gapCaption(p), options: [...p.options] })
    }
    parts.push({ gap: id })
  }
  return { type: 'container', id: `${GAP_ID}abschnitt`, title: title.trim() || 'Textvorlage', children, cloze: { parts } }
}

/** Ausgangswerte: jede Lücke offen. Eine Auswahl-Lücke hätte sonst ihre erste Option schon gewählt. */
export function snippetStartValues(node: Container): Record<string, FieldFill> {
  const out: Record<string, FieldFill> = {}
  for (const c of node.children) out[c.id] = { state: 'custom', value: '' }
  return out
}

/** Die Antworten aus den Werten des Fensters, je Stelle im Text in Lesereihenfolge (wie fillSnippet sie braucht):
 *  Eine gleiche Lücke an mehreren Stellen bekommt überall dieselbe Antwort, leer überall „…“. */
export function snippetAnswers(node: Container, values: Record<string, FieldFill>): string[] {
  const byId = new Map(node.children.map((c) => [c.id, c]))
  return (node.cloze?.parts ?? []).flatMap((p) => {
    if (typeof p === 'string') return []
    const c = byId.get(p.gap)
    return [c?.type === 'field' ? (fillValue(c, values[c.id]) ?? '') : '']
  })
}

// --- In eine Vorlage einfügen ------------------------------------------------------------------------------

/**
 * Was beim Einfügen einer Textvorlage in eine Vorlage entsteht (Maintainer 2026-12-08):
 *  - ohne Lücken wie bisher ein Feld mit dem Text als Standardwert (createSnippetField),
 *  - mit Lücken ein Abschnitt mit Lückentext (dieselbe Struktur wie „Lückentext“ aus dem Einfügen-Menü): Titel =
 *    Titel der Textvorlage, fester Text wie in der Textvorlage, je Lücke ein eigenes Feld. Freitext-Lücke = Textfeld mit
 *    der Bezeichnung als Titel; gleich benannte Freitext-Lücken sind EIN Feld, das mehrfach im Text steht (wie im
 *    Lückentext-Editor: derselbe Name = dieselbe Lücke). Auswahl-Lücke = Auswahlfeld mit den Optionen, Titel
 *    „Auswahl 1“, „Auswahl 2“ …; Auswahl-Lücken mit denselben Optionen sind ebenso EIN Feld (gapKey, wie im
 *    Ausfüll-Fenster im Einsatz, Maintainer 2026-12-09).
 *  - Jede Lücke ist ein Pflichtfeld (`required`, Maintainer-Entscheidung 2026-12-08): Sie lässt sich im Einsatz
 *    nicht auf „nicht erhoben“ stellen. Eine Auswahl-Lücke startet ohne Auswahl (`defaultEmpty`, Maintainer-
 *    Entscheidung 2026-12-09): nichts ist vorausgewählt, die Lücke bleibt offen, bis eine Antwort gewählt ist. Das
 *    ersetzt die vorige Regel „erste Option als Standard“ (und davor „startet auf nicht erhoben“, defaultExcluded;
 *    `required` und `defaultExcluded` schließen sich im Modell aus, model.ts). Einzelauswahl ohne Vorauswahl gibt es
 *    ab App 3.0.0; ältere Apps wählen die erste Option vor (Versionsprüfung in ai-docs/feature-versions.json).
 *    Eine Freitext-Lücke verhält sich wie jede Freitext-Lücke im Lückentext.
 */
export function snippetTemplateNode(text: string, title: string, newId: () => string): Field | Container {
  if (!hasSnippetGaps(text)) return createSnippetField(newId(), text)
  const section = createContainer(newId())
  const fields: Field[] = []
  const byKey = new Map<string, Field>()
  let choices = 0
  const parts: ClozePart[] = parseSnippetGaps(text).map((p) => {
    if (typeof p === 'string') return p
    let f = byKey.get(gapKey(p))
    if (!f) {
      f =
        p.kind === 'text'
          ? { ...createField(newId()), title: p.label, required: true }
          : // Pflichtfeld wie die Freitext-Lücke, ohne Vorauswahl (Maintainer-Entscheidung 2026-12-09).
            { ...createField(newId()), title: `Auswahl ${++choices}`, options: [...p.options], required: true, defaultEmpty: true }
      byKey.set(gapKey(p), f)
      fields.push(f)
    }
    return { gap: f.id }
  })
  return { ...section, title: title.trim() || 'Lückentext', children: fields, cloze: { parts: mergeParts(parts) } }
}

/** Meldung nach dem Einfügen in eine Vorlage, wenn aus der Textvorlage ein Lückentext wurde; sonst null. */
export function snippetClozeNotice(node: Field | Container): string | null {
  if (node.type !== 'container') return null
  return `Aus der Textvorlage wurde der Lückentext „${node.title ?? 'Lückentext'}“ mit ${gapCountLabel(node.children.length)}. Die Lücken sind Pflichtfelder.`
}
