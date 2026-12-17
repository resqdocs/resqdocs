// Eigener Text eines Lückentexts und „individuell“ als Zustand einer Bedingung (Maintainer 2026-12-05).
// Geprüft wird, was für die Dokumentation zählt: Ausgabe, ruhende Stände, Pflicht, Abweichung, Abhängigkeiten,
// Entwurf nach einem Update und das Verhalten älterer App-Versionen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ClozeOwn, Condition, Container, Field, FieldFill, Node } from './model.ts'
import { render, renderClozeSentence } from './render.ts'
import { countOpenRequired } from './required.ts'
import { countDeviations } from './deviations.ts'
import { hiddenByDependency, resolveDefaults, syncDependencies } from './dependencies.ts'
import { clozeOwnOf, isRestingGap, ownTextOn, ownTextRequiredOpen, startOwn } from './clozeOwn.ts'
import { parseDraft, touchDraft } from './caseDraft.ts'

type Values = Record<string, FieldFill>
const field = (id: string, extra: Partial<Field> = {}): Field => ({ type: 'field', id, title: id, ...extra })
const box = (id: string, children: Node[], extra: Partial<Container> = {}): Container => ({ type: 'container', id, children, ...extra })
const head = { heading: { prefix: '', suffix: ': ', fill: '', width: 40, fillMode: 'inclusive' as const }, showTitle: true, titleInline: true }

const aw = field('aw', { options: ['Atemwege frei', 'Atemwege verlegt'], default: 'Atemwege frei' })
const af = field('af', { required: true })
const bw = field('bw', { options: ['wach', 'somnolent'], default: 'wach' })
const note = field('note', { default: 'Notiz unten', ...head, title: 'Notiz' })
const abcd = box('c', [aw, af, bw, note], {
  title: 'ABCD',
  ...head,
  excludable: true,
  cloze: { parts: ['Airway: ', { gap: 'aw' }, '. AF ', { gap: 'af' }, '/min. ', { gap: 'bw' }, '.'] },
})
const gcs = field('gcs', { title: 'GCS', default: 'GCS 15', ...head, defaultExcluded: true, dependsOn: { conditions: [{ fieldId: 'bw', options: ['somnolent'] }] } })
const root = box('root', [abcd, gcs])

const own = (text: string, on = true, basis = 'x'): ClozeOwn => ({ text, on, basis, defaults: 0, open: 0 })
const withOwn = (values: Values, o: ClozeOwn, state: 'confirmed' | 'excluded' = 'confirmed'): Values => ({ ...values, c: { state, own: o } })
const sync = (v: Values): Values => syncDependencies(root, v)

test('Übernahme = Satz wie im Protokoll: offene und nicht erhobene Lücken fehlen, nichts kommt hinzu', () => {
  const v: Values = { bw: { state: 'excluded' } }
  const sentence = renderClozeSentence(abcd, v, root)
  assert.match(sentence, /^Airway: Atemwege frei\./)
  assert.doesNotMatch(sentence, /wach|somnolent|Atemfrequenz|undefined/)
  assert.ok(render(root, v).startsWith(`ABCD: ${sentence}`), 'Satz deckt sich mit der Ausgabe')
  const o = startOwn(sentence, 1, 1)
  assert.deepEqual(o, { text: sentence, on: true, basis: sentence, defaults: 1, open: 1 })
  // Mit übernommenem, unverändertem Text ist die Ausgabe identisch.
  assert.equal(render(root, withOwn(v, o)), render(root, v))
})

test('eigener Text ersetzt nur den Satz; Überschrift und Elemente darunter bleiben; leer = kein Satz', () => {
  const out = render(root, withOwn({}, own('Polytrauma, abgesaugt.')))
  assert.equal(out, 'ABCD: Polytrauma, abgesaugt.\nNotiz: Notiz unten')
  assert.equal(render(root, withOwn({}, own('   '))), 'ABCD: Notiz: Notiz unten')
  assert.doesNotMatch(render(root, withOwn({}, own(''))), /Airway/)
})

test('ruhender eigener Text steht nie in der Ausgabe; die Antworten bleiben unberührt', () => {
  const v: Values = { af: { state: 'custom', value: '16' } }
  const resting = withOwn(v, own('Mein Text', false))
  assert.match(render(root, resting), /Airway: Atemwege frei\. AF 16\/min\. wach\./)
  assert.doesNotMatch(render(root, resting), /Mein Text/)
  assert.deepEqual(resting.af, v.af)
})

test('„nicht erhoben“ am Abschnitt: nichts in der Ausgabe, eigener Text und Antworten bleiben gespeichert', () => {
  const v = withOwn({ af: { state: 'custom', value: '16' } }, own('Mein Text'), 'excluded')
  assert.doesNotMatch(render(root, v), /ABCD|Mein Text|Airway/)
  assert.equal(clozeOwnOf(v.c)?.text, 'Mein Text')
  assert.equal((v.af as { value: string }).value, '16')
  assert.equal(countOpenRequired(abcd, v), 0)
})

test('wiederholte Wechsel verlieren nichts', () => {
  let v: Values = { af: { state: 'custom', value: '16' } }
  let o = startOwn(renderClozeSentence(abcd, v, root), 2, 0)
  o = { ...o, text: `${o.text} Pupillen isokor.` }
  for (let i = 0; i < 5; i++) {
    v = withOwn(v, { ...o, on: false })
    assert.match(render(root, v), /AF 16/)
    v = withOwn(v, { ...o, on: true })
    assert.match(render(root, v), /Pupillen isokor\./)
  }
  assert.equal(clozeOwnOf(v.c)?.text, o.text)
  assert.deepEqual(v.af, { state: 'custom', value: '16' })
})

test('Pflicht: Lücken ruhen; nur ein leerer eigener Text gilt als offen, und nur bei Pflicht-Lücken', () => {
  assert.equal(countOpenRequired(abcd, {}), 1, 'Lückentext: Atemfrequenz offen')
  assert.equal(countOpenRequired(abcd, withOwn({}, own('Text'))), 0)
  assert.equal(countOpenRequired(abcd, withOwn({}, own('  '))), 1)
  assert.equal(ownTextRequiredOpen(abcd, withOwn({}, own(''))), true)
  const ohnePflicht = box('c', [aw, field('af'), bw], { ...abcd, children: [aw, field('af'), bw] })
  assert.equal(ownTextRequiredOpen(ohnePflicht, withOwn({}, own(''))), false)
  assert.equal(ownTextRequiredOpen(abcd, withOwn({}, own('', false))), false, 'ruhend zählt nicht')
})

test('Abweichung: eigener Text zählt als eine, ruhende Lücken nicht', () => {
  const v: Values = { aw: { state: 'custom', value: 'Atemwege verlegt' }, bw: { state: 'custom', value: 'somnolent' } }
  assert.equal(countDeviations(abcd, v), 2)
  assert.equal(countDeviations(abcd, withOwn(v, own('Text'))), 1)
})

test('Abhängigkeit: ruhende Antworten lösen nichts aus; zurück im Lückentext gilt die Regel wieder', () => {
  const v = sync({ bw: { state: 'custom', value: 'somnolent' } })
  assert.match(render(root, v), /GCS: GCS 15/)
  const ownOn = sync(withOwn(v, own('wach, orientiert')))
  assert.doesNotMatch(render(root, ownOn), /GCS/)
  assert.ok(hiddenByDependency(root, ownOn).has('gcs'))
  assert.equal(isRestingGap(abcd, 'bw', ownOn), true)
  const back = sync(withOwn(ownOn, own('wach, orientiert', false)))
  assert.match(render(root, back), /GCS: GCS 15/)
})

test('Abhängigkeit: ein abhängiges Feld mit eigener Eingabe bleibt (von Hand geht vor)', () => {
  const v = sync({ bw: { state: 'custom', value: 'somnolent' }, gcs: { state: 'custom', value: 'GCS 12' } })
  const ownOn = sync(withOwn(v, own('Text')))
  assert.match(render(root, ownOn), /GCS: GCS 12/)
})

test('Abhängigkeit: ein abhängiger Abschnitt mit erfassten Inhalten verschwindet nicht still (auch ohne eigenen Text)', () => {
  const lage = field('lage', { options: ['ruhig', 'kritisch'], default: 'ruhig' })
  const befund = field('befund', { title: 'Befund', ...head })
  const notfall = box('notfall', [befund], { title: 'Notfall', ...head, excludable: true, defaultExcluded: true, dependsOn: { conditions: [{ fieldId: 'lage', options: ['kritisch'] }] } })
  const t = box('root', [lage, notfall])
  let v = syncDependencies(t, { lage: { state: 'custom', value: 'kritisch' } })
  assert.match(render(t, v), /Notfall: /)
  // Leerer Abschnitt: blendet sich wie bisher wieder aus.
  assert.doesNotMatch(render(t, syncDependencies(t, { ...v, lage: { state: 'confirmed' } })), /Notfall/)
  // Mit erfasstem Befund bleibt er stehen, wenn die Antwort zurückgeht.
  v = syncDependencies(t, { ...v, befund: { state: 'custom', value: 'Blutung Unterschenkel' } })
  const zurueck = syncDependencies(t, { ...v, lage: { state: 'confirmed' } })
  assert.match(render(t, zurueck), /Befund: Blutung Unterschenkel/)
  assert.equal(hiddenByDependency(t, zurueck).has('notfall'), false)
  // Von Hand ausgeschaltet bleibt er aus.
  assert.doesNotMatch(render(t, syncDependencies(t, { ...zurueck, notfall: { state: 'excluded' } })), /Notfall/)
})

test('Lücken, die ihren Wert von anderer Stelle übernehmen, ruhen nicht mit', () => {
  const quelle = field('q', { title: 'Quelle', default: 'aus Anamnese', ...head })
  const lt = box('lt', [field('x', { default: 'x' })], { title: 'LT', ...head, cloze: { parts: ['Bezug: ', { gap: 'q' }, ' ', { gap: 'x' }] } })
  const t = box('root', [quelle, lt])
  const v: Values = { lt: { state: 'confirmed', own: own('Frei') } }
  assert.equal(isRestingGap(lt, 'q', v), false)
  assert.match(render(t, v), /Quelle: aus Anamnese/)
  // Umgekehrt: eine ruhende Lücke erscheint auch nicht in einem anderen Lückentext, der sie übernimmt.
  const other = box('o', [], { title: 'O', ...head, cloze: { parts: ['Bewusstsein: ', { gap: 'bw' }] } })
  const t2 = box('root', [abcd, other])
  assert.match(render(t2, { bw: { state: 'custom', value: 'somnolent' } }), /O: Bewusstsein: somnolent/)
  assert.doesNotMatch(render(t2, withOwn({ bw: { state: 'custom', value: 'somnolent' } }, own('Eigen'))), /somnolent/)
})

test('Entwurf: eigener Text (an und ruhend, auch bei „nicht erhoben“) übersteht Neustart und Speichern', () => {
  const values: Values = {
    c: { state: 'confirmed', own: { text: 'Eigen', on: true, basis: 'Airway: Atemwege frei.', defaults: 2, open: 1 } },
    d: { state: 'excluded', own: { text: 'Ruhend', on: false, basis: 'B', defaults: 0, open: 0 } },
    af: { state: 'custom', value: '16' },
  }
  const raw = { version: 1, protocolId: 'p', createdAt: 500, values, lastTouchedAt: 1000, expiresAt: 999999999999, ttlHours: 3 }
  const draft = parseDraft(raw)
  assert.ok(draft)
  assert.deepEqual(draft.values, values)
  assert.deepEqual(touchDraft(draft, draft.values, 'p', 3, 2000).values, values)
  // Kaputte Angaben werden aufgeräumt, nicht übernommen.
  assert.equal(clozeOwnOf({ state: 'confirmed', own: { text: 5 } } as unknown as FieldFill), null)
  assert.equal(clozeOwnOf({ state: 'custom', value: 'x', own: own('y') } as unknown as FieldFill), null)
})

test('ältere App-Versionen: ohne `own` gilt der Lückentext; die Vorlage bleibt unverändert', () => {
  const v = withOwn({}, own('Eigen'))
  const plain = { ...(v.c as { state: 'confirmed'; own?: ClozeOwn }) }
  delete plain.own
  assert.equal(render(root, { ...v, c: plain }), render(root, {}))
  assert.equal(ownTextOn(abcd, { c: plain }), false)
  assert.equal(JSON.stringify(abcd).includes('own'), false)
})

// --- „individuell“ als Zustand einer Bedingung ---

const atem = field('atem', { options: ['frei', 'verlegt'], default: 'frei', allowCustom: true })
const multi = field('multi', { options: ['A', 'B'], multiple: true, allowCustom: true })
const cond = (fieldId: string, options: string[], custom?: true): Condition => (custom ? { fieldId, options, custom } : { fieldId, options })
const dependent = (c: Condition): Field => field('abs', { title: 'Absaugung', default: 'abgesaugt', ...head, defaultExcluded: true, dependsOn: { conditions: [c] } })
const shown = (c: Condition, v: Values, src: Field = atem): boolean => {
  const t = box('root', [src, dependent(c)])
  return /Absaugung/.test(render(t, syncDependencies(t, v)))
}

test('Bedingung „individuell“: eigener Text trifft zu, auch aus einer Option weitergeschrieben', () => {
  const c = cond('atem', ['verlegt'], true)
  assert.equal(shown(c, {}), false, 'Standard „frei“')
  assert.equal(shown(c, { atem: { state: 'custom', value: 'verlegt' } }), true)
  assert.equal(shown(c, { atem: { state: 'custom', value: 'frei, leicht geschwollen' } }), true)
  assert.equal(shown(c, { atem: { state: 'custom', value: 'frei' } }), false, 'genau eine Option ist kein eigener Text')
  assert.equal(shown(c, { atem: { state: 'custom', value: '   ' } }), false, 'leer zählt nicht')
  // Ohne custom: der eigene Text blendet nichts ein (bisheriges Verhalten).
  assert.equal(shown(cond('atem', ['verlegt']), { atem: { state: 'custom', value: 'frei, leicht geschwollen' } }), false)
})

test('Bedingung „individuell“ allein (ohne Option) und bei Mehrfachauswahl', () => {
  assert.equal(shown(cond('atem', [], true), { atem: { state: 'custom', value: 'Fremdkörper' } }), true)
  assert.equal(shown(cond('atem', [], true), { atem: { state: 'custom', value: 'verlegt' } }), false)
  const m = cond('multi', [], true)
  assert.equal(shown(m, { multi: { state: 'custom', value: 'A und B', values: ['A', 'B'] } }, multi), false)
  assert.equal(shown(m, { multi: { state: 'custom', value: 'A und Sonstiges', values: ['A', 'Sonstiges'] } }, multi), true)
})

test('ältere App-Versionen werten nur options: „individuell“ allein ist dort wirkungslos, das Element bleibt aus', () => {
  // So liest eine ältere Version die Bedingung: ohne custom, options leer -> ungültig -> Ausgangszustand (aus).
  const legacy = cond('atem', [])
  assert.equal(shown(legacy, { atem: { state: 'custom', value: 'Fremdkörper' } }), false)
  assert.equal(shown(legacy, {}), false)
})

test('abhängiger Standardwert (defaultWhen) versteht „individuell“ ebenso', () => {
  const t = box('root', [atem, field('m', { title: 'Maßnahme', default: 'keine', ...head, defaultWhen: [{ fieldId: 'atem', options: [], custom: true, value: 'Absaugen' }] })])
  const out = (v: Values): string => render(resolveDefaults(t, v), v)
  assert.match(out({}), /Maßnahme: keine/)
  assert.match(out({ atem: { state: 'custom', value: 'verlegt' } }), /Maßnahme: keine/)
  assert.match(out({ atem: { state: 'custom', value: 'Fremdkörper' } }), /Maßnahme: Absaugen/)
})
