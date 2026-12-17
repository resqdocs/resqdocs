// Laeuft mit:  node --test --experimental-strip-types
//
// Mehrfachauswahl „startet ohne Auswahl" (Feld.defaultEmpty). Anlass: Einsatzcodes - eine Vorauswahl
// der obersten Option wuerde einen falschen Code dokumentieren. Bewusste Entscheidung: OPTIONAL; in der Regel
// bleibt die oberste Option der Standard (Bestand), deshalb pruefen die ersten Tests den Bestand mit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Field, Container } from './model.ts'
import { multiSelected, multiFill, fillValue, isFilled, isDefaultFill, startsEmpty } from './fill.ts'
import { render } from './render.ts'
import { countDeviations } from './deviations.ts'
import { isRequiredOpen, countOpenRequired } from './required.ts'
import { gapState } from './clozeFill.ts'
import { hiddenByDependency, syncDependencies } from './dependencies.ts'
import { parseDraft, touchDraft } from './caseDraft.ts'

const CODES = ['010: Bewusstlosigkeit', '011: ICB / SAB', '012: Kopfschmerzen']
const feld = (extra: Partial<Field> = {}): Field => ({ type: 'field', id: 'alarm', title: 'Alarmierung', options: CODES, multiple: true, ...extra })
const baum = (f: Field): Container => ({ type: 'container', id: 'root', children: [f] })

test('Bestand: ohne defaultEmpty ist die oberste Option vorausgewaehlt und leer = nicht erhoben', () => {
  const f = feld()
  assert.equal(startsEmpty(f), false)
  assert.deepEqual(multiSelected(f), ['010: Bewusstlosigkeit'])
  assert.equal(fillValue(f), '010: Bewusstlosigkeit')
  assert.deepEqual(multiFill(f, []), { state: 'excluded' })
  assert.deepEqual(multiFill(f, ['010: Bewusstlosigkeit']), { state: 'confirmed' })
})

test('defaultEmpty: nichts vorausgewaehlt, nichts in der Ausgabe', () => {
  const f = feld({ defaultEmpty: true })
  assert.deepEqual(multiSelected(f), [])
  assert.equal(fillValue(f), null)
  assert.equal(render(baum(f), {}), '')
  // auch mit eingeschaltetem Feldtitel keine leere „Alarmierung: "-Zeile
  assert.equal(render(baum(feld({ defaultEmpty: true, showTitle: true })), {}), '')
})

test('defaultEmpty: gewaehlte Codes erscheinen, die oberste ist dabei nichts Besonderes', () => {
  const f = feld({ defaultEmpty: true })
  const nurErster = multiFill(f, ['010: Bewusstlosigkeit'])
  assert.equal(nurErster.state, 'custom', 'auch die oberste Option ist eine bewusste Auswahl')
  const zwei = multiFill(f, ['012: Kopfschmerzen', '010: Bewusstlosigkeit'])
  assert.equal(render(baum(f), { alarm: zwei }), '010: Bewusstlosigkeit und 012: Kopfschmerzen')
})

test('defaultEmpty: alles wieder abgewaehlt = Ausgangszustand (✓), nicht „nicht erhoben"', () => {
  const f = feld({ defaultEmpty: true })
  const leer = multiFill(f, [])
  assert.deepEqual(leer, { state: 'confirmed' })
  assert.equal(isDefaultFill(f, leer), true)
  assert.equal(countDeviations(baum(f), { alarm: leer }), 0, 'kein „abweichend" ohne Auswahl')
  assert.equal(countDeviations(baum(f), { alarm: multiFill(f, ['011: ICB / SAB']) }), 1)
})

test('defaultEmpty + Pflichtfeld: bleibt „noch offen", bis gewaehlt wurde', () => {
  const f = feld({ defaultEmpty: true, required: true })
  assert.equal(isFilled(f), false)
  assert.equal(isRequiredOpen(f, undefined), true)
  assert.equal(isRequiredOpen(f, multiFill(f, ['011: ICB / SAB'])), false)
})

test('defaultEmpty + UNO Reverse: startet nicht erhoben, ✓ beginnt leer', () => {
  const f = feld({ defaultEmpty: true, defaultExcluded: true })
  assert.equal(fillValue(f), null)
  assert.deepEqual(multiSelected(f, { state: 'confirmed' }), [], '✓ ohne Vorauswahl')
})

// --- Einzelauswahl (ab 3.0.0, Maintainer 2026-12-09: „Bauen wir ein“). Früher wirkte defaultEmpty nur bei
// Mehrfachauswahl; eine Einzelauswahl wählte trotzdem die oberste Option vor. ------------------------------------
const einzel = (extra: Partial<Field> = {}): Field => feld({ multiple: undefined, defaultEmpty: true, ...extra })

test('Bestand: Einzelauswahl ohne defaultEmpty wählt die oberste Option vor, ein Textfeld bleibt beim Standardwert', () => {
  assert.equal(fillValue(einzel({ defaultEmpty: undefined })), '010: Bewusstlosigkeit')
  const text: Field = { type: 'field', id: 't', default: 'wach', defaultEmpty: true }
  assert.equal(startsEmpty(text), false, 'ohne Optionen wirkt defaultEmpty nicht')
  assert.equal(fillValue(text), 'wach')
})

test('Einzelauswahl mit defaultEmpty: nichts vorausgewählt, nichts in der Ausgabe, auch nicht mit Feldtitel', () => {
  const f = einzel()
  assert.equal(startsEmpty(f), true)
  assert.equal(fillValue(f), null)
  assert.equal(fillValue(f, { state: 'confirmed' }), null, '✓ heißt hier: nichts gewählt')
  assert.equal(render(baum(f), {}), '')
  assert.equal(render(baum(einzel({ showTitle: true })), {}), '')
  assert.equal(countDeviations(baum(f), {}), 0, 'der Ausgangszustand ist keine Abweichung')
})

test('Einzelauswahl mit defaultEmpty: auch die oberste Option ist eine bewusste Wahl und steht in der Ausgabe', () => {
  const f = einzel()
  const erste = { state: 'custom', value: '010: Bewusstlosigkeit' } as const
  assert.equal(render(baum(f), { alarm: erste }), '010: Bewusstlosigkeit')
  assert.equal(countDeviations(baum(f), { alarm: erste }), 1)
})

test('Einzelauswahl mit defaultEmpty + Pflichtfeld: offen und gezählt, bis eine Option gewählt ist; kein „nicht erhoben“', () => {
  const f = einzel({ required: true })
  assert.equal(isRequiredOpen(f, undefined), true)
  assert.equal(isRequiredOpen(f, { state: 'confirmed' }), true)
  assert.equal(countOpenRequired(baum(f), {}), 1)
  assert.equal(countOpenRequired(baum(f), { alarm: { state: 'custom', value: '011: ICB / SAB' } }), 0)
  assert.equal(isRequiredOpen(f, { state: 'custom', value: '011: ICB / SAB' }), false)
})

test('Einzelauswahl mit defaultEmpty als Lücke im Lückentext: offen, keine Vorauswahl „Standard“', () => {
  const f = einzel({ required: true })
  assert.equal(gapState(f, undefined), 'open')
  assert.equal(gapState(f, { state: 'custom', value: '012: Kopfschmerzen' }), 'answered')
  const luecke: Container = { type: 'container', id: 'root', children: [f], cloze: { parts: ['Alarm: ', { gap: 'alarm' }, '.'] } }
  assert.equal(render(luecke, {}), 'Alarm:.')
  assert.equal(render(luecke, { alarm: { state: 'custom', value: '012: Kopfschmerzen' } }), 'Alarm: 012: Kopfschmerzen.')
})

test('Bedingung auf eine Einzelauswahl ohne Auswahl trifft nicht zu, auch „ist nicht“ nicht (wie nicht erhoben)', () => {
  const quelle = einzel({ id: 'rea', options: ['ja', 'nein'] })
  const ziel = (cond: Record<string, unknown>): Field => ({ type: 'field', id: 'z', default: 'x', defaultExcluded: true, dependsOn: { conditions: [{ fieldId: 'rea', ...cond }] } } as Field)
  for (const cond of [{ options: ['ja'] }, { options: ['nein'] }, { options: [], notOptions: ['ja'] }]) {
    const r: Container = { type: 'container', id: 'root', children: [quelle, ziel(cond)] }
    assert.equal(syncDependencies(r, {}).z, undefined, `unbeantwortet: ${JSON.stringify(cond)}`)
    assert.ok(hiddenByDependency(r, {}).has('z'))
  }
  const r: Container = { type: 'container', id: 'root', children: [quelle, ziel({ options: [], notOptions: ['ja'] })] }
  assert.ok(!hiddenByDependency(r, { rea: { state: 'custom', value: 'nein' } }).has('z'), '„ist nicht ja“ greift, sobald „nein“ gewählt ist')
  assert.ok(hiddenByDependency(r, { rea: { state: 'custom', value: 'ja' } }).has('z'))
})

test('Einsatz-Entwurf: Werte einer Einzelauswahl ohne Vorauswahl überstehen Neustart und Update unverändert', () => {
  const f = einzel({ required: true })
  const raw = {
    version: 1, protocolId: 'beispiel', createdAt: 1, lastTouchedAt: 2, expiresAt: Date.now() + 3_600_000, ttlHours: 3,
    values: { alarm: { state: 'custom', value: '011: ICB / SAB' }, leer: { state: 'confirmed' } },
  }
  const draft = parseDraft(JSON.parse(JSON.stringify(raw)))!
  assert.deepEqual(draft.values, raw.values)
  assert.deepEqual(touchDraft(draft, draft.values, draft.protocolId, 3, 10).values, raw.values)
  assert.equal(render(baum(f), draft.values), '011: ICB / SAB')
  // Ein Entwurf ohne Eintrag (nichts gewählt) bleibt nach dem Neustart offen, statt plötzlich die oberste Option zu zeigen.
  assert.equal(isRequiredOpen(f, parseDraft({ ...raw, values: {} })?.values.alarm), true)
})
