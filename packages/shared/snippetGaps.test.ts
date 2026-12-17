// Laeuft mit:  node --test --experimental-strip-types
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_GAP,
  choiceGapToken,
  countSnippetGaps,
  fillSnippet,
  gapCountLabel,
  gapKey,
  hasSnippetGaps,
  insertAtCursor,
  parseSnippetGaps,
  snippetAnswers,
  snippetCloze,
  snippetGapId,
  snippetGaps,
  snippetStartValues,
  snippetClozeNotice,
  snippetTemplateNode,
  textGapToken,
} from './snippetGaps.ts'
import { exportSnippet, parseSnippet, SNIPPET_VERSION } from './snippetIO.ts'
import { clozeGaps, clozeOf } from './cloze.ts'
import { render } from './render.ts'
import { countOpenRequired } from './required.ts'
import { normalizeForTyping } from './typeable.ts'
import type { Container, FieldFill, Node } from './model.ts'

test('Freitext-Lücke: Bezeichnung zwischen den Klammern, innen getrimmt', () => {
  assert.deepEqual(parseSnippetGaps('Aufgeklärt über {{ Grund }}.'), ['Aufgeklärt über ', { kind: 'text', label: 'Grund' }, '.'])
})

test('Auswahl-Lücke: Optionen mit |, wie getippt, leere Optionen entfallen', () => {
  assert.deepEqual(parseSnippetGaps('Einwilligung: {{ja|nein||unklar}}'), ['Einwilligung: ', { kind: 'choice', options: ['ja', 'nein', 'unklar'] }])
  assert.deepEqual(parseSnippetGaps('{{ ja | nein }}'), [{ kind: 'choice', options: [' ja ', ' nein '] }])
})

test('Kaputte und leere Klammern bleiben Text', () => {
  for (const t of ['Offen {{Grund', 'Nur }} zu', '{{}}', '{{   }}', '{{|}}', '{{ | }}', '{einfach}', '[[Grund]]', 'Über\n{{zwei\nZeilen}}']) {
    assert.deepEqual(parseSnippetGaps(t), [t], t)
    assert.equal(hasSnippetGaps(t), false, t)
  }
})

test('Verschachtelt: nur die innere Klammer ist eine Lücke', () => {
  assert.deepEqual(parseSnippetGaps('{{a {{b}}'), ['{{a ', { kind: 'text', label: 'b' }])
  assert.deepEqual(parseSnippetGaps('{{{x}}}'), ['{', { kind: 'text', label: 'x' }, '}'])
})

test('Mehrere Lücken; gleich benannte zählen einmal (Maintainer 2026-12-09), gefüllt wird je Stelle; Text daneben unverändert', () => {
  const t = 'Über {{Eingriff}} und {{Risiken}} aufgeklärt. {{Eingriff}}: {{ja|nein}}.'
  assert.equal(countSnippetGaps(t), 3, 'so viele, wie das Ausfüll-Fenster abfragt')
  assert.equal(snippetGaps(t).length, 4, 'jedes Vorkommen')
  assert.equal(fillSnippet(t, ['PVK', 'Infektion', 'PVK', 'ja']), 'Über PVK und Infektion aufgeklärt. PVK: ja.')
})

test('Ohne Lücken: der Text bleibt, wie er ist, auch mit Leerzeichen und Zeilen', () => {
  const t = '  Patient   wach.\n\n  Orientiert. '
  assert.deepEqual(parseSnippetGaps(t), [t])
  assert.equal(fillSnippet(t, []), t)
})

test('Leere Lücke wird zum Platzhalter „…“, die Bridge tippt drei Punkte', () => {
  assert.equal(fillSnippet('Grund: {{Grund}}, Einwilligung {{ja|nein}}.', ['', undefined]), `Grund: ${EMPTY_GAP}, Einwilligung ${EMPTY_GAP}.`)
  assert.equal(fillSnippet('{{Grund}}', ['   ']), EMPTY_GAP)
  assert.equal(normalizeForTyping(EMPTY_GAP), '...')
})

test('Antworten bleiben, wie getippt (keine Glättung)', () => {
  assert.equal(fillSnippet('[{{x}}]', ['  zwei  Leer ']), '[  zwei  Leer ]')
})

test('Zähler: 1 Lücke, 2 Lücken', () => {
  assert.equal(gapCountLabel(1), '1 Lücke')
  assert.equal(gapCountLabel(2), '2 Lücken')
})

test('Lücke anlegen: Freitext und Auswahl, Zeichen, die die Lücke zerbrechen würden, entfallen', () => {
  assert.equal(textGapToken(' Grund '), '{{Grund}}')
  assert.equal(textGapToken('a|b {c}'), '{{a/b c}}')
  assert.equal(textGapToken('  '), null)
  assert.equal(choiceGapToken('ja \n\n nein\nunklar'), '{{ja|nein|unklar}}')
  assert.equal(choiceGapToken('nur eine'), null)
  assert.equal(choiceGapToken('a|b\nc}}'), '{{a/b|c}}')
  // Was angelegt wird, erkennt der Parser wieder.
  assert.deepEqual(parseSnippetGaps(choiceGapToken('ja\nnein')!), [{ kind: 'choice', options: ['ja', 'nein'] }])
  assert.deepEqual(parseSnippetGaps(textGapToken('Grund')!), [{ kind: 'text', label: 'Grund' }])
})

test('An der Schreibmarke einsetzen, auch über eine Markierung und am Rand', () => {
  assert.deepEqual(insertAtCursor('Über  aufgeklärt', 5, 5, '{{Grund}}'), { text: 'Über {{Grund}} aufgeklärt', caret: 14 })
  assert.deepEqual(insertAtCursor('abcdef', 4, 2, 'X'), { text: 'abXef', caret: 3 })
  assert.deepEqual(insertAtCursor('abc', 99, 99, 'X'), { text: 'abcX', caret: 4 })
  assert.deepEqual(insertAtCursor('', 0, 0, 'X'), { text: 'X', caret: 1 })
})

test('Abschnitt fürs Ausfüll-Fenster: Lücken als Felder, Auswahl startet ohne Wahl', () => {
  const node = snippetCloze('Über {{Grund}} aufgeklärt, Einwilligung {{ja|nein}}.', 'Aufklärung')
  assert.equal(node.title, 'Aufklärung')
  const gaps = clozeGaps(node, node)
  assert.deepEqual(gaps.map((g) => g.id), [snippetGapId(0), snippetGapId(1)])
  assert.equal(gaps[0].node.title, 'Grund')
  assert.deepEqual((gaps[1].node as { options?: string[] }).options, ['ja', 'nein'])
  const start = snippetStartValues(node)
  assert.deepEqual(snippetAnswers(node, start), ['', ''])
  const filled: Record<string, FieldFill> = { ...start, [snippetGapId(0)]: { state: 'custom', value: 'PVK' }, [snippetGapId(1)]: { state: 'custom', value: 'ja' } }
  assert.equal(fillSnippet('Über {{Grund}} aufgeklärt, Einwilligung {{ja|nein}}.', snippetAnswers(node, filled)), 'Über PVK aufgeklärt, Einwilligung ja.')
  assert.equal(snippetCloze('x', '  ').title, 'Textvorlage')
})

test('Ausfüll-Fenster: gleiche Lücken einmal abgefragt, an jeder Stelle eingesetzt; leer überall „…“', () => {
  // Maintainer-Entscheidung 2026-12-09: gleicher Freitext-Name bzw. gleiche Auswahl-Optionen = eine Lücke.
  const t = '{{Name}} ist wach. {{Name}} klagt über {{Ort}}. Schmerz {{ja|nein}}, Übelkeit {{ja|nein}}, Fieber {{ja|nein|unklar}}. {{name}}'
  const node = snippetCloze(t, 'Befund')
  const gaps = clozeGaps(node, node)
  assert.deepEqual(gaps.map((g) => g.node.title), ['Name', 'Ort', 'ja / nein', 'ja / nein / unklar'], 'je Lücke nur einmal gefragt')
  assert.deepEqual(gaps.map((g) => g.id), [snippetGapId(0), snippetGapId(1), snippetGapId(2), snippetGapId(3)])
  const start = snippetStartValues(node)
  assert.deepEqual(snippetAnswers(node, start), ['', '', '', '', '', '', ''], 'eine Antwort je Stelle im Text')
  assert.equal(fillSnippet(t, snippetAnswers(node, start)), `${EMPTY_GAP} ist wach. ${EMPTY_GAP} klagt über ${EMPTY_GAP}. Schmerz ${EMPTY_GAP}, Übelkeit ${EMPTY_GAP}, Fieber ${EMPTY_GAP}. ${EMPTY_GAP}`)
  const filled: Record<string, FieldFill> = {
    ...start,
    [snippetGapId(0)]: { state: 'custom', value: 'Pat.' },
    [snippetGapId(2)]: { state: 'custom', value: 'nein' },
    [snippetGapId(3)]: { state: 'custom', value: 'unklar' },
  }
  assert.equal(fillSnippet(t, snippetAnswers(node, filled)), `Pat. ist wach. Pat. klagt über ${EMPTY_GAP}. Schmerz nein, Übelkeit nein, Fieber unklar. Pat.`)
  // Gleiche Optionen nur, wenn sie wie getippt übereinstimmen (Groß-/Kleinschreibung und Leerzeichen kommen in den Text)
  assert.equal(clozeGaps(snippetCloze('{{ja|nein}} {{Ja|Nein}} {{ja | nein}}', ''), snippetCloze('{{ja|nein}} {{Ja|Nein}} {{ja | nein}}', '')).length, 3)
  assert.equal(gapKey({ kind: 'text', label: 'Name' }), gapKey({ kind: 'text', label: 'name' }))
})

// --- In eine Vorlage einfügen: Lückentext-Abschnitt ---
const counter = (): (() => string) => {
  let n = 0
  return () => `n${++n}`
}
const root = (child: Node): Container => ({ type: 'container', id: 'root', children: [child] })

test('Vorlage: ohne Lücken bleibt es ein Feld mit dem Text als Standardwert', () => {
  const node = snippetTemplateNode('Patient wach.', 'Titel', counter())
  assert.deepEqual(node, { type: 'field', id: 'n1', default: 'Patient wach.', showTitle: false })
  assert.equal(snippetClozeNotice(node), null)
})

test('Vorlage: Freitext und Auswahl werden ein Lückentext mit eigenen Feldern, Text davor und danach bleibt', () => {
  const node = snippetTemplateNode('Über {{Grund}} aufgeklärt. Einwilligung: {{ja|nein|unklar}}.', 'Aufklärung', counter()) as Container
  assert.equal(node.type, 'container')
  assert.equal(node.title, 'Aufklärung')
  assert.deepEqual(clozeOf(node)!.parts, ['Über ', { gap: 'n2' }, ' aufgeklärt. Einwilligung: ', { gap: 'n3' }, '.'])
  // Jede Lücke ist ein Pflichtfeld (Maintainer-Entscheidung 2026-12-08), Freitext wie Auswahl. Die Auswahl-Lücke startet
  // ohne Auswahl (Maintainer-Entscheidung 2026-12-09, ersetzt „erste Option als Standard“); „startet auf nicht erhoben“
  // (defaultExcluded) bleibt ausgeschlossen, required und defaultExcluded schließen sich aus.
  assert.deepEqual(node.children, [
    { type: 'field', id: 'n2', title: 'Grund', required: true },
    { type: 'field', id: 'n3', title: 'Auswahl 1', options: ['ja', 'nein', 'unklar'], required: true, defaultEmpty: true },
  ])
  assert.ok(node.children.every((c) => c.type === 'field' && c.defaultExcluded === undefined), 'kein „startet auf nicht erhoben“')
  assert.equal(snippetClozeNotice(node), 'Aus der Textvorlage wurde der Lückentext „Aufklärung“ mit 2 Lücken. Die Lücken sind Pflichtfelder.')
  // Ausgangszustand: nichts vorausgewählt, beide Lücken leer und offen; der Text räumt um die leeren Lücken auf.
  assert.equal(render(root(node), {}), 'Über aufgeklärt. Einwilligung:.')
  assert.equal(countOpenRequired(root(node), {}), 2, 'Freitext- und Auswahl-Lücke sind offen')
  assert.equal(countOpenRequired(root(node), { n2: { state: 'custom', value: 'PVK' } }), 1, 'die Auswahl bleibt offen, bis gewählt ist')
  assert.equal(countOpenRequired(root(node), { n2: { state: 'custom', value: 'PVK' }, n3: { state: 'custom', value: 'ja' } }), 0, 'auch die oberste Antwort ist eine Wahl')
  assert.equal(render(root(node), { n2: { state: 'custom', value: 'PVK' }, n3: { state: 'custom', value: 'nein' } }), 'Über PVK aufgeklärt. Einwilligung: nein.')
})

test('Vorlage: mehrere Lücken; gleiche Lücken (Freitext-Name, Auswahl-Optionen) sind ein Feld, andere je eigene', () => {
  // Maintainer-Entscheidung 2026-12-09: gleicher Inhalt der Klammer = eine Lücke, wie im Ausfüll-Fenster im Einsatz.
  const node = snippetTemplateNode('{{Name}} und {{name}}: {{a|b}} {{a|b}} {{a|c}} {{Ort}}', '', counter()) as Container
  assert.equal(node.title, 'Lückentext')
  assert.deepEqual(node.children.map((c) => c.title), ['Name', 'Auswahl 1', 'Auswahl 2', 'Ort'])
  assert.deepEqual(clozeOf(node)!.parts, [{ gap: 'n2' }, ' und ', { gap: 'n2' }, ': ', { gap: 'n3' }, ' ', { gap: 'n3' }, ' ', { gap: 'n4' }, ' ', { gap: 'n5' }])
  assert.ok(node.children.every((c) => c.type === 'field' && c.required === true), 'alle Lücken sind Pflichtfelder')
  assert.ok(node.children.filter((c) => c.type === 'field' && c.options).every((c) => c.type === 'field' && c.defaultEmpty === true), 'Auswahl-Lücken ohne Vorauswahl')
  // Auswahl-Lücken ohne Eingabe bleiben leer (nichts vorausgewählt); die gleiche Auswahl steht an beiden Stellen
  assert.equal(render(root(node), { n2: { state: 'custom', value: 'Max' }, n5: { state: 'custom', value: 'Mainz' } }).replace(/\s+/g, ' '), 'Max und Max: Mainz')
  assert.equal(render(root(node), { n2: { state: 'custom', value: 'Max' }, n3: { state: 'custom', value: 'a' }, n4: { state: 'custom', value: 'c' }, n5: { state: 'custom', value: 'Mainz' } }), 'Max und Max: a a c Mainz')
  assert.equal(snippetClozeNotice(node), 'Aus der Textvorlage wurde der Lückentext „Lückentext“ mit 4 Lücken. Die Lücken sind Pflichtfelder.')
})

test('Import/Export: Bausteine mit Lücken gehen unverändert durch, Version bleibt 1 (ältere Apps lesen sie)', () => {
  assert.equal(SNIPPET_VERSION, 1)
  const text = 'Über {{Grund}} aufgeklärt: {{ja|nein|unklar}}'
  const r = parseSnippet(exportSnippet({ title: 'Aufklärung', text }))
  assert.ok(r.ok)
  if (r.ok) assert.equal(r.snippet.text, text)
  // Alte Datei ohne Lücken (Version 1): unverändert lesbar, keine Lücke erkannt.
  const old = parseSnippet(JSON.stringify({ schema: 'resqdocs-snippet', version: 1, snippet: { title: 'Alt', text: 'Patient [wach] und {orientiert}.' } }))
  assert.ok(old.ok)
  if (old.ok) assert.equal(hasSnippetGaps(old.snippet.text), false)
})
