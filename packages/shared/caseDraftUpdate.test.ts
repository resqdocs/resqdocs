// Update-Sicherheit des Einsatzentwurfs (Maintainer 2026-11-17: „mir ist wichtig, dass auch nach einem Update,
// selbst wenn man das Update macht, während jemand ein Protokoll schreibt, das Protokoll immer sicher ist“).
//
// Ein Update beendet die App; der laufende Einsatz liegt als Entwurf in den Preferences und wird von der NEUEN
// Version gelesen. Was deren Allowlist (sanitizeValues/sanitizeRows) nicht kennt, ist danach still weg.
// Genau so gingen bis 1.12.0 Rolle und Häkchen von Kontaktpersonen (Angehöriger/Betreuer) bei jedem Neustart
// verloren.
//
// Regeln für __fixtures__/case-drafts/<version>.json:
//  - Jede Datei ist ein Entwurf, wie ihn die genannte App-Version geschrieben hat. NIE ändern, nur ergänzen:
//    jede künftige Version muss alle alten Entwürfe verlustfrei lesen.
//  - Die neueste Datei deckt jedes Feld jeder Funktionszeile und jeden Zustand ab (Test unten). Kommt ein Feld
//    dazu, schlägt der Test fehl, bis es in der Allowlist UND in einer neuen Fixture-Datei steht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { parseDraft, touchDraft } from './caseDraft.ts'
import { compareVersions } from './version.ts'

const DIR = new URL('./__fixtures__/case-drafts/', import.meta.url)
// <version>.json oder <version>-<zusatz>.json (Ergänzung innerhalb derselben, noch nicht veröffentlichten Version,
// z. B. 3.0.0-zusatz.json): Ergänzungen sortieren hinter die Grunddatei, die neueste Datei steht zuletzt.
const FIXTURE = /^(\d+\.\d+\.\d+)(-[\w-]+)?\.json$/
const files = readdirSync(DIR)
  .filter((f) => FIXTURE.test(f))
  .sort((a, b) => {
    const [, va, sa = ''] = a.match(FIXTURE)!
    const [, vb, sb = ''] = b.match(FIXTURE)!
    return compareVersions(va, vb) || (sa === sb ? 0 : sa === '' ? -1 : sb === '' ? 1 : sa.localeCompare(sb))
  })
const load = (f: string): Record<string, unknown> => JSON.parse(readFileSync(new URL(f, DIR), 'utf8'))

test('es gibt mindestens einen Entwurf einer veröffentlichten Version', () => {
  assert.ok(files.length >= 1)
})

for (const f of files) {
  test(`Entwurf aus ${f.replace('.json', '')} kommt in der aktuellen Version verlustfrei an`, () => {
    const raw = load(f)
    const draft = parseDraft(raw)
    assert.ok(draft, 'Entwurf wurde verworfen - nach dem Update wäre der Einsatz weg')
    assert.deepEqual(draft.values, raw.values, 'Werte gingen beim Lesen verloren')
    assert.equal(draft.protocolId, raw.protocolId, 'Zuordnung zur Vorlage ging verloren')
    assert.equal(draft.expiresAt, raw.expiresAt, 'Ablaufzeit hat sich verändert')
  })

  test(`Entwurf aus ${f.replace('.json', '')} übersteht auch das erste Speichern nach dem Update`, () => {
    const raw = load(f)
    const draft = parseDraft(raw)!
    const next = touchDraft(draft, draft.values, draft.protocolId, 3, Number(raw.lastTouchedAt) + 1000)
    assert.deepEqual(next.values, raw.values)
  })
}

test('neuester Entwurf deckt jedes Feld jeder Funktionszeile ab (neue Felder erzwingen Allowlist + Fixture)', () => {
  const model = readFileSync(new URL('./model.ts', import.meta.url), 'utf8')
  const rowFields = new Set<string>()
  for (const [, body] of model.matchAll(/export interface \w+Row\s*\{([\s\S]*?)\n\}/g)) {
    for (const [, field] of body.matchAll(/^\s*(\w+)\??:/gm)) rowFields.add(field)
  }
  assert.ok(rowFields.size > 20, 'Zeilen-Typen in model.ts nicht gefunden')
  const newest = load(files[files.length - 1]) as { values: Record<string, { rows?: Record<string, unknown>[] }> }
  const covered = new Set<string>()
  for (const fill of Object.values(newest.values)) for (const row of fill.rows ?? []) for (const k of Object.keys(row)) covered.add(k)
  const missing = [...rowFields].filter((f) => !covered.has(f))
  assert.deepEqual(missing, [], `Felder ohne Abdeckung im Update-Test: ${missing.join(', ')}`)
})

test('neuester Entwurf deckt jeden Zustand und jeden Wiederherstellungs-Puffer ab', () => {
  const newest = load(files[files.length - 1]) as { values: Record<string, Record<string, unknown>> }
  const fills = Object.values(newest.values)
  const has = (pred: (x: Record<string, unknown>) => boolean): boolean => fills.some(pred)
  assert.ok(has((x) => x.state === 'confirmed' && 'prevValue' in x))
  assert.ok(has((x) => x.state === 'custom' && Array.isArray(x.values)))
  assert.ok(has((x) => x.state === 'excluded' && Array.isArray(x.prevValues)))
  assert.ok(has((x) => x.state === 'function' && x.status === 'excluded' && 'prevText' in x))
  assert.ok(has((x) => x.state === 'function' && x.status === 'custom' && typeof x.text === 'string'))
  assert.ok(has((x) => x.state === 'function' && x.status === undefined && 'prevText' in x))
  // Kontakt-Rollen: der Anlass dieses Tests.
  const rollen = new Set(fills.flatMap((x) => ((x.rows as Record<string, unknown>[] | undefined) ?? []).map((r) => r.rolle)))
  for (const r of ['Hausarzt', 'Facharzt', 'Angehöriger', 'Betreuer']) assert.ok(rollen.has(r), `Rolle ${r} fehlt`)
  // Eigener Text eines Lückentexts (ab 3.0.0): an, ruhend und bei „nicht erhoben“ - mit allen Feldern.
  const own = (x: Record<string, unknown>): Record<string, unknown> | null => (x.own && typeof x.own === 'object' ? (x.own as Record<string, unknown>) : null)
  assert.ok(has((x) => x.state === 'confirmed' && own(x)?.on === true))
  assert.ok(has((x) => x.state === 'confirmed' && own(x)?.on === false))
  assert.ok(has((x) => x.state === 'excluded' && !!own(x)))
  for (const k of ['text', 'on', 'basis', 'defaults', 'open']) assert.ok(has((x) => !!own(x) && k in own(x)!), `own.${k} fehlt`)
})

test('Zusatz im Medikationsplan (ab 3.0.0): Markierungen und Diabetes-Typ überstehen das Update, Fremdwerte nicht', () => {
  // Ergänzungen sortieren hinter die Grunddatei (3.0.0-zusatzwahl.json kam nach 3.0.0-zusatz.json dazu,
  // 3.0.0-zusatzwahl-typoffen.json danach: „Typ offen“ ausdrücklich gewählt bestätigt den Diabetes-Vorschlag;
  // 3.0.0-zusatzwahl-typoffen-klickreihenfolge.json zuletzt: Mehrfachauswahl in Klick-Reihenfolge gespeichert).
  assert.deepEqual(files.slice(-6), ['3.0.0.json', '3.0.0-zusatz.json', '3.0.0-zusatzwahl.json', '3.0.0-zusatzwahl-typoffen.json', '3.0.0-zusatzwahl-typoffen-klickreihenfolge.json', '3.0.0-zusatzwahl-typoffen-klickreihenfolge-heparin.json'], 'Ergänzung sortiert hinter die Grunddatei')
  const newest = load(files[files.length - 1]) as { values: Record<string, Record<string, unknown>> }
  const fills = Object.values(newest.values)
  const typen = new Set(fills.map((x) => x.diabetesTyp).filter(Boolean))
  for (const t of ['offen', 'typ1', 'typ2', 'andere', 'gestation']) assert.ok(typen.has(t), `diabetesTyp ${t} fehlt`)
  // Die Bestätigung („Typ offen“ gewählt) übersteht Update und Neustart: nur aus einem Antidiabetikum steht der
  // Diabetes damit weiter im Protokolltext.
  assert.deepEqual(parseDraft(newest)!.values['fn-medikamente-typoffen'], newest.values['fn-medikamente-typoffen'])
  const rows = fills.flatMap((x) => (x.rows as Record<string, unknown>[] | undefined) ?? [])
  for (const v of ['noak', 'vka', 'heparin', 'thrombozytenhemmer']) assert.ok(rows.some((r) => r.blutverduennung === v), v)
  for (const v of ['insulin', 'antidiabetikum']) assert.ok(rows.some((r) => r.diabetes === v), v)
  // Unbekannte Werte fallen weg (Allowlist), der Rest der Zeile bleibt.
  const raw = { ...load('3.0.0.json'), values: { m: { state: 'function', rows: [{ name: 'X', blutverduennung: 'marcumar', diabetes: 'ja' }], diabetesTyp: 'typ3' } } }
  const d = parseDraft(raw)!
  assert.deepEqual(d.values.m, { state: 'function', rows: [{ name: 'X' }] })
})

// Maintainer 2026-12-08: „nur aktiv Gewähltes zählt“. Ob der Zusatz an einer Zeile selbst angetippt wurde, übersteht
// Neustart und Update; ältere Entwürfe ohne die Angabe bleiben gültig (Zeile gilt dann als nie berührt).
test('Zusatz selbst gewählt (ab 3.0.0): Merker übersteht das Update, nur echte Wahrheitswerte, alte Zeilen ohne Merker', () => {
  const newest = load(files[files.length - 1]) as { values: Record<string, { rows?: Record<string, unknown>[] }> }
  const rows = Object.values(newest.values).flatMap((x) => x.rows ?? [])
  assert.ok(rows.some((r) => r.blutverduennungGewaehlt === true && r.blutverduennung === undefined), 'bewusstes „nein“')
  assert.ok(rows.some((r) => r.diabetesGewaehlt === true && r.diabetes === 'antidiabetikum'))
  const raw = { ...load('3.0.0.json'), values: { m: { state: 'function', rows: [{ name: 'X', blutverduennungGewaehlt: 'ja', diabetesGewaehlt: 1 }, { name: 'Y', diabetesGewaehlt: true }] } } }
  assert.deepEqual(parseDraft(raw)!.values.m, { state: 'function', rows: [{ name: 'X' }, { name: 'Y', diabetesGewaehlt: true }] })
  // Ein Merker allein ist keine Eingabe: eine sonst leere Zeile entfällt weiter.
  const leer = { ...load('3.0.0.json'), values: { m: { state: 'function', rows: [{ name: '', blutverduennungGewaehlt: true }] } } }
  assert.deepEqual(parseDraft(leer)!.values.m, { state: 'function', rows: [] })
})
