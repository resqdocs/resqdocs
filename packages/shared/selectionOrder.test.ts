// Laeuft mit:  node --test --experimental-strip-types
//
// Mehrfachauswahl „Reihenfolge wie angeklickt“ (Feld.selectionOrder = 'clicked') und „immer vorn“ (Feld.pinnedOptions),
// beide ab App 3.0.0. Maintainer 2026-12-09:
// „Wenn ich z. B. Sinusrhythmus als erstes klicke und danach Bradykardie, soll im Protokoll Sinusrhythmus und
// Bradykardie in dieser Reihenfolge stehen.“ Standard bleibt die Reihenfolge der Optionsliste. Mit der Option gilt
// ein vorausgewaehlter Standardwert als zuerst gewaehlt; abgewaehlt und wieder angeklickt kommt er ans Ende.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Container, Field, FieldFill } from './model.ts'
import { readFileSync } from 'node:fs'
import { keepsClickOrder, multiFill, multiPicked, multiSelected, pinnedOptionsOf, selectionRanks, toggleMultiOption, fillValue } from './fill.ts'
import { draftFromField, planOptionEdit, removeRows, setClickOrder, setPinned, setRowText } from './optionDraft.ts'
import { gapText, render } from './render.ts'
import { hiddenByDependency } from './dependencies.ts'
import { parseDraft, touchDraft } from './caseDraft.ts'

const EKG = ['Sinusrhythmus', 'Tachykardie', 'Bradykardie', 'Vorhofflimmern', 'kein Befund']
const feld = (extra: Partial<Field> = {}): Field => ({ type: 'field', id: 'ekg', title: 'EKG', options: EKG, multiple: true, defaultEmpty: true, selectionOrder: 'clicked', ...extra })
const baum = (...children: Field[]): Container => ({ type: 'container', id: 'root', children })

/** Optionen nacheinander antippen, wie die App es tut (Auswahl in Klick-Reihenfolge lesen, umschalten, speichern). */
function tippe(f: Field, ...optionen: string[]): FieldFill {
  return weiter(f, undefined, ...optionen)
}
/** Im laufenden Einsatz weiter antippen, ausgehend vom gespeicherten Stand. */
function weiter(f: Field, fill: FieldFill | undefined, ...optionen: string[]): FieldFill {
  for (const o of optionen) fill = multiFill(f, toggleMultiOption(multiPicked(f, fill), o, f))
  return fill!
}
/** Nummern-Marken als einfaches Objekt (Option -> Stelle). */
const marken = (f: Field, fill?: FieldFill): Record<string, number> => Object.fromEntries(selectionRanks(f, fill))

test('Reihenfolge wie angeklickt: zuerst Angetipptes steht vorn, auch gegen die Listenreihenfolge', () => {
  const f = feld()
  assert.equal(keepsClickOrder(f), true)
  const fill = tippe(f, 'Bradykardie', 'Sinusrhythmus')
  assert.deepEqual(fill, { state: 'custom', value: 'Bradykardie und Sinusrhythmus', values: ['Bradykardie', 'Sinusrhythmus'] })
  assert.deepEqual(multiSelected(f, fill), ['Bradykardie', 'Sinusrhythmus'])
  assert.equal(render(baum(f), { ekg: fill }), 'Bradykardie und Sinusrhythmus')
  assert.equal(fillValue(f, tippe(f, 'Sinusrhythmus', 'Bradykardie')), 'Sinusrhythmus und Bradykardie', 'Beispiel des Maintainers')
})

test('ohne die Option unverändert: Reihenfolge der Optionsliste', () => {
  const f = feld({ selectionOrder: undefined })
  assert.equal(keepsClickOrder(f), false)
  const fill = tippe(f, 'Bradykardie', 'Sinusrhythmus')
  // Text nach der Liste; gespeichert wird die Auswahl in Klick-Reihenfolge, damit sie beim Einschalten zurueckkommt.
  assert.deepEqual(fill, { state: 'custom', value: 'Sinusrhythmus und Bradykardie', values: ['Bradykardie', 'Sinusrhythmus'] })
  // Ein Entwurf mit Klick-Reihenfolge wird ohne die Option wie bisher nach der Liste gelesen (z. B. Option abgeschaltet).
  assert.deepEqual(multiSelected(f, { state: 'custom', value: 'x', values: ['Bradykardie', 'Sinusrhythmus'] }), ['Sinusrhythmus', 'Bradykardie'])
})

test('nur bei Mehrfachauswahl wirksam', () => {
  assert.equal(keepsClickOrder(feld({ multiple: undefined })), false)
  assert.equal(keepsClickOrder(feld({ selectionOrder: 'irgendwas' as 'clicked' })), false)
})

test('Standardwert gilt als zuerst gewählt und steht vorn', () => {
  const f = feld({ defaultEmpty: undefined, default: 'Vorhofflimmern' })
  assert.deepEqual(multiSelected(f), ['Vorhofflimmern'])
  const fill = tippe(f, 'Sinusrhythmus', 'Bradykardie')
  assert.deepEqual(multiSelected(f, fill), ['Vorhofflimmern', 'Sinusrhythmus', 'Bradykardie'])
  assert.equal(fillValue(f, fill), 'Vorhofflimmern, Sinusrhythmus und Bradykardie')
  // ohne die Option stuende alles in Listenreihenfolge
  assert.equal(fillValue(feld({ defaultEmpty: undefined, default: 'Vorhofflimmern', selectionOrder: undefined }), tippe(feld({ defaultEmpty: undefined, default: 'Vorhofflimmern', selectionOrder: undefined }), 'Sinusrhythmus', 'Bradykardie')), 'Sinusrhythmus, Bradykardie und Vorhofflimmern')
})

test('abgewählt und wieder angeklickt: kommt ans Ende (auch der Standardwert)', () => {
  const f = feld({ defaultEmpty: undefined, default: 'Vorhofflimmern' })
  const fill = tippe(f, 'Sinusrhythmus', 'Vorhofflimmern', 'Bradykardie', 'Vorhofflimmern')
  assert.deepEqual(multiSelected(f, fill), ['Sinusrhythmus', 'Bradykardie', 'Vorhofflimmern'])
  const g = feld()
  assert.deepEqual(multiSelected(g, tippe(g, 'Tachykardie', 'Sinusrhythmus', 'Tachykardie', 'Bradykardie', 'Tachykardie')), ['Sinusrhythmus', 'Bradykardie', 'Tachykardie'])
})

test('nur der Standardwert übrig: wieder Ausgangszustand (✓), wie ohne die Option', () => {
  const f = feld({ defaultEmpty: undefined, default: 'Vorhofflimmern' })
  assert.deepEqual(tippe(f, 'Sinusrhythmus', 'Sinusrhythmus'), { state: 'confirmed' })
  assert.deepEqual(tippe(f, 'Vorhofflimmern'), { state: 'excluded' }, 'Standard abgewählt: nicht erhoben wie bisher')
})

test('„allein“ (exclusiveOptions) verdrängt weiter alles andere, danach zählt die Klick-Reihenfolge neu', () => {
  const f = feld({ exclusiveOptions: ['kein Befund'] })
  assert.deepEqual(multiSelected(f, tippe(f, 'Bradykardie', 'Sinusrhythmus', 'kein Befund')), ['kein Befund'])
  assert.deepEqual(multiSelected(f, tippe(f, 'kein Befund', 'Vorhofflimmern', 'Bradykardie')), ['Vorhofflimmern', 'Bradykardie'])
  // Auch ueber multiFill direkt (z. B. Freitext mit exaktem Options-Namen): die exklusive Option bleibt allein.
  assert.deepEqual(multiFill(f, ['Bradykardie', 'kein Befund']).state === 'custom' && (multiFill(f, ['Bradykardie', 'kein Befund']) as { values: string[] }).values, ['kein Befund'])
})

test('Trenner aus der Vorlage folgt der Klick-Reihenfolge', () => {
  const f = feld({ multiSeparator: '; ' })
  assert.equal(fillValue(f, tippe(f, 'Vorhofflimmern', 'Tachykardie', 'Sinusrhythmus')), 'Vorhofflimmern; Tachykardie; Sinusrhythmus')
})

test('doppelte Werte entfallen, Reihenfolge des ersten Auftretens bleibt', () => {
  const f = feld()
  assert.deepEqual(multiSelected(f, { state: 'custom', value: 'x', values: ['Bradykardie', 'Sinusrhythmus', 'Bradykardie'] }), ['Bradykardie', 'Sinusrhythmus'])
})

test('Bedingungen: die Reihenfolge spielt keine Rolle', () => {
  const f = feld()
  const ziel: Field = { type: 'field', id: 'z', title: 'Brady', defaultExcluded: true, dependsOn: { conditions: [{ fieldId: 'ekg', options: ['Bradykardie'] }] } }
  const root = baum(f, ziel)
  assert.equal(hiddenByDependency(root, { ekg: tippe(f, 'Bradykardie', 'Sinusrhythmus') }).has('z'), false)
  assert.equal(hiddenByDependency(root, { ekg: tippe(f, 'Sinusrhythmus', 'Bradykardie') }).has('z'), false)
  assert.equal(hiddenByDependency(root, { ekg: tippe(f, 'Sinusrhythmus') }).has('z'), true)
})

test('Einsatzentwurf: Klick-Reihenfolge übersteht Neustart und Update', () => {
  const f = feld()
  const fill = tippe(f, 'Vorhofflimmern', 'Sinusrhythmus')
  const ruhend = { state: 'excluded', prevValues: ['Bradykardie', 'Sinusrhythmus'] }
  const raw = { version: 1, protocolId: 'p', createdAt: 1, lastTouchedAt: 1, expiresAt: 999999999999, ttlHours: 3, values: { ekg: fill, alt: ruhend } }
  const draft = parseDraft(JSON.parse(JSON.stringify(raw)))!
  assert.ok(draft)
  assert.deepEqual(draft.values.ekg, fill)
  assert.deepEqual(draft.values.alt, ruhend)
  assert.deepEqual(multiSelected(f, draft.values.ekg), ['Vorhofflimmern', 'Sinusrhythmus'])
  assert.deepEqual(touchDraft(draft, draft.values, 'p', 3, 2).values, draft.values)
  // ✓ aus „nicht erhoben“ holt die gemerkte Auswahl in ihrer Reihenfolge zurück (wie EinsatzField/TryNode).
  assert.equal(fillValue(f, multiFill(f, ruhend.prevValues)), 'Bradykardie und Sinusrhythmus')
})

// --- „immer vorn“ (pinnedOptions). Maintainer 2026-12-09: markierte Optionen stehen im Protokolltext immer zuerst,
// untereinander in der Reihenfolge der Optionsliste; danach die uebrigen, je nach Schalter in Listen- oder Klick-Reihenfolge.

test('immer vorn: steht zuerst, auch wenn sie zuletzt angeklickt wurde', () => {
  const f = feld({ pinnedOptions: ['Vorhofflimmern'] })
  assert.deepEqual(pinnedOptionsOf(f), ['Vorhofflimmern'])
  assert.equal(fillValue(f, tippe(f, 'Bradykardie', 'Sinusrhythmus', 'Vorhofflimmern')), 'Vorhofflimmern, Bradykardie und Sinusrhythmus')
  // ohne Klick-Reihenfolge: vorn, dann die uebrigen in Listenreihenfolge
  const g = feld({ selectionOrder: undefined, pinnedOptions: ['Vorhofflimmern'] })
  assert.equal(fillValue(g, tippe(g, 'Bradykardie', 'Vorhofflimmern', 'Sinusrhythmus')), 'Vorhofflimmern, Sinusrhythmus und Bradykardie')
})

test('immer vorn: mehrere untereinander in Listenreihenfolge, egal in welcher Reihenfolge angeklickt oder gespeichert', () => {
  const f = feld({ pinnedOptions: ['Vorhofflimmern', 'Tachykardie'] })
  assert.deepEqual(pinnedOptionsOf(f), ['Tachykardie', 'Vorhofflimmern'])
  assert.deepEqual(multiSelected(f, tippe(f, 'Sinusrhythmus', 'Vorhofflimmern', 'Bradykardie', 'Tachykardie')), ['Tachykardie', 'Vorhofflimmern', 'Sinusrhythmus', 'Bradykardie'])
  // nicht gewaehlte „immer vorn“-Optionen erscheinen nicht
  assert.equal(fillValue(f, tippe(f, 'Bradykardie')), 'Bradykardie')
})

test('immer vorn: vor dem Standardwert, der danach als zuerst gewählt folgt', () => {
  const f = feld({ defaultEmpty: undefined, default: 'Sinusrhythmus', pinnedOptions: ['Vorhofflimmern'] })
  assert.deepEqual(multiSelected(f, tippe(f, 'Bradykardie', 'Vorhofflimmern')), ['Vorhofflimmern', 'Sinusrhythmus', 'Bradykardie'])
  // ist der Standardwert selbst „immer vorn“, bleibt nur er: Ausgangszustand
  const g = feld({ defaultEmpty: undefined, default: 'Sinusrhythmus', pinnedOptions: ['Sinusrhythmus'] })
  assert.deepEqual(multiSelected(g), ['Sinusrhythmus'])
  assert.deepEqual(multiSelected(g, tippe(g, 'Bradykardie')), ['Sinusrhythmus', 'Bradykardie'])
})

test('immer vorn mit „allein“: die exklusive Option bleibt allein, auch wenn eine andere vorn steht', () => {
  const f = feld({ exclusiveOptions: ['kein Befund'], pinnedOptions: ['Vorhofflimmern', 'kein Befund'] })
  assert.deepEqual(multiSelected(f, tippe(f, 'Vorhofflimmern', 'Bradykardie', 'kein Befund')), ['kein Befund'])
  assert.deepEqual(multiSelected(f, tippe(f, 'kein Befund', 'Bradykardie', 'Vorhofflimmern')), ['Vorhofflimmern', 'Bradykardie'])
})

test('immer vorn: nur bei Mehrfachauswahl, nur echte Optionen', () => {
  assert.deepEqual(pinnedOptionsOf(feld({ multiple: undefined, pinnedOptions: ['Bradykardie'] })), [])
  assert.deepEqual(pinnedOptionsOf(feld({ pinnedOptions: ['gibt es nicht', 'Bradykardie'] })), ['Bradykardie'])
  assert.deepEqual(pinnedOptionsOf(feld({ pinnedOptions: 'Bradykardie' as unknown as string[] })), [])
  // Freitext-Wert ausserhalb der Liste (allowCustom) kann nicht vorn stehen, er bleibt hinten
  const f = feld({ selectionOrder: undefined, pinnedOptions: ['Bradykardie'] })
  assert.deepEqual(multiSelected(f, { state: 'custom', value: 'x', values: ['eigener Text', 'Sinusrhythmus', 'Bradykardie'] }), ['Bradykardie', 'Sinusrhythmus', 'eigener Text'])
})

test('Optionen bearbeiten: „immer vorn“ und Klick-Reihenfolge wandern beim Umbenennen mit, Löschen nimmt sie weg', () => {
  const f = feld({ pinnedOptions: ['Vorhofflimmern', 'Tachykardie'] })
  let n = 0
  const d0 = draftFromField(f, () => `k${n++}`)
  assert.equal(d0.clickOrder, true)
  const key = (t: string): string => d0.rows.find((r) => r.text === t)!.key
  assert.deepEqual(d0.pinned.sort(), [key('Tachykardie'), key('Vorhofflimmern')].sort())
  let d = setRowText(d0, key('Vorhofflimmern'), 'VHF')
  d = removeRows(d, [key('Tachykardie')])
  d = setPinned(d, key('Bradykardie'), true)
  const plan = planOptionEdit(baum(f), 'ekg', d)
  assert.deepEqual(plan.fieldPatch.pinnedOptions, ['Bradykardie', 'VHF'])
  assert.equal(plan.fieldPatch.selectionOrder, 'clicked')
  // Ausschalten räumt die Eigenschaften
  const aus = planOptionEdit(baum(f), 'ekg', setClickOrder(setPinned(setPinned(d0, key('Vorhofflimmern'), false), key('Tachykardie'), false), false))
  assert.equal(aus.fieldPatch.pinnedOptions, undefined)
  assert.equal(aus.fieldPatch.selectionOrder, undefined)
  // Ohne Optionen wird das Feld ein Textfeld: beides fällt weg
  const leer = planOptionEdit(baum(f), 'ekg', removeRows(d0, d0.rows.map((r) => r.key)))
  assert.ok('pinnedOptions' in leer.fieldPatch && leer.fieldPatch.pinnedOptions === undefined)
  assert.ok('selectionOrder' in leer.fieldPatch && leer.fieldPatch.selectionOrder === undefined)
})

// --- Einstellungen im laufenden Einsatz aendern. Maintainer 2026-12-09: „In der Vorschau soll es natuerlich sofort
// richtig angezeigt werden … das muss schon direkt sortieren.“ Gespeichert wird die Auswahl in Klick-Reihenfolge; Text
// und Marken folgen sofort den aktuellen Einstellungen, ohne erneutes Antippen.

test('Umschalten an/aus/an im laufenden Einsatz: Text folgt sofort, die Klick-Reihenfolge kommt zurück', () => {
  const an = feld()
  const aus = feld({ selectionOrder: undefined })
  const fill = tippe(an, 'Vorhofflimmern', 'Sinusrhythmus')
  assert.equal(render(baum(an), { ekg: fill }), 'Vorhofflimmern und Sinusrhythmus')
  // ausgeschaltet: sofort Listenreihenfolge, ohne erneutes Antippen
  assert.equal(render(baum(aus), { ekg: fill }), 'Sinusrhythmus und Vorhofflimmern')
  assert.deepEqual(multiSelected(aus, fill), ['Sinusrhythmus', 'Vorhofflimmern'])
  // im ausgeschalteten Zustand weiter antippen: die Klick-Reihenfolge bleibt gespeichert
  const mehr = weiter(aus, fill, 'Bradykardie')
  assert.deepEqual(mehr, { state: 'custom', value: 'Sinusrhythmus, Bradykardie und Vorhofflimmern', values: ['Vorhofflimmern', 'Sinusrhythmus', 'Bradykardie'] })
  // wieder eingeschaltet: die Klick-Reihenfolge ist zurück
  assert.equal(render(baum(an), { ekg: mehr }), 'Vorhofflimmern, Sinusrhythmus und Bradykardie')
})

test('„immer vorn“ nachträglich gesetzt oder entfernt: Text folgt sofort', () => {
  const ohne = feld()
  const fill = tippe(ohne, 'Bradykardie', 'Sinusrhythmus', 'Vorhofflimmern')
  assert.equal(fillValue(ohne, fill), 'Bradykardie, Sinusrhythmus und Vorhofflimmern')
  const mit = feld({ pinnedOptions: ['Vorhofflimmern'] })
  assert.equal(fillValue(mit, fill), 'Vorhofflimmern, Bradykardie und Sinusrhythmus')
  // auch ohne Klick-Reihenfolge: vorn, dann die Liste
  assert.equal(fillValue(feld({ selectionOrder: undefined, pinnedOptions: ['Vorhofflimmern'] }), fill), 'Vorhofflimmern, Sinusrhythmus und Bradykardie')
  // wieder entfernt: die angeklickte Stelle ist nicht verloren
  assert.equal(fillValue(ohne, weiter(mit, fill, 'Tachykardie')), 'Bradykardie, Sinusrhythmus, Vorhofflimmern und Tachykardie')
})

test('Trenner nachträglich geändert: Text folgt sofort', () => {
  const fill = tippe(feld(), 'Bradykardie', 'Sinusrhythmus')
  assert.equal(fillValue(feld({ multiSeparator: '; ' }), fill), 'Bradykardie; Sinusrhythmus')
})

test('eigener Text (✎) und Einzelauswahl bleiben beim gespeicherten Text', () => {
  const eigen: FieldFill = { state: 'custom', value: 'Sinusrhythmus, vereinzelt VES' }
  assert.equal(fillValue(feld(), eigen), 'Sinusrhythmus, vereinzelt VES')
  assert.equal(fillValue(feld({ pinnedOptions: ['Vorhofflimmern'] }), eigen), 'Sinusrhythmus, vereinzelt VES')
  // Mehrfachauswahl nachträglich ausgeschaltet: der gespeicherte Text gilt wie bisher
  assert.equal(fillValue(feld({ multiple: undefined }), tippe(feld(), 'Bradykardie', 'Sinusrhythmus')), 'Bradykardie und Sinusrhythmus')
})

test('Lückentext und Bridge-Text lesen dieselbe Ausgabe', () => {
  const an = feld()
  const fill = tippe(an, 'Vorhofflimmern', 'Sinusrhythmus')
  assert.equal(gapText(an, fill), 'Vorhofflimmern und Sinusrhythmus')
  assert.equal(gapText(feld({ selectionOrder: undefined }), fill), 'Sinusrhythmus und Vorhofflimmern')
})

test('Entwurf aus 3.0.0 (Klick-Reihenfolge) und ältere Entwürfe: Ausgabe nach den aktuellen Einstellungen, nichts geht verloren', () => {
  const raw = JSON.parse(readFileSync(new URL('./__fixtures__/case-drafts/3.0.0-zusatzwahl-typoffen-klickreihenfolge.json', import.meta.url), 'utf8'))
  const draft = parseDraft(raw)!
  assert.deepEqual(draft.values, raw.values)
  const an = feld()
  const aus = feld({ selectionOrder: undefined })
  const v = draft.values
  assert.equal(fillValue(aus, v['ekg-liste']), 'Sinusrhythmus und Bradykardie')
  assert.equal(fillValue(an, v['ekg-liste']), 'Bradykardie und Sinusrhythmus')
  assert.equal(fillValue(an, v['ekg-angeklickt']), 'Bradykardie und Sinusrhythmus')
  // alter Entwurf (Auswahl in Listenreihenfolge): Ausgabe unverändert, in beiden Stellungen
  assert.equal(fillValue(aus, v['ekg-alt-liste']), raw.values['ekg-alt-liste'].value)
  assert.equal(fillValue(an, v['ekg-alt-liste']), raw.values['ekg-alt-liste'].value)
  // ruhende Auswahl kommt in Klick-Reihenfolge zurück
  assert.equal(fillValue(an, multiFill(an, (v['ekg-ruhend'] as { prevValues: string[] }).prevValues)), 'Vorhofflimmern und Sinusrhythmus')
  assert.equal(fillValue(an, v['ekg-eigener-text']), 'Sinusrhythmus, vereinzelt VES')
  // ältere App-Versionen lesen nur value: dort steht der Text, wie er beim Speichern galt
  assert.equal((v['ekg-liste'] as { value: string }).value, 'Sinusrhythmus und Bradykardie')
})

// --- Nummern-Marke im Einsatz. Maintainer 2026-12-09 nach Klick-Prototyp: mit „Reihenfolge wie angeklickt“ zeigt jede
// gewählte Option ihre Stelle im Protokolltext; ohne den Schalter keine Marke.

test('Marke: Stelle im Protokolltext, nur gewählte Optionen', () => {
  const f = feld()
  const fill = tippe(f, 'Bradykardie', 'Sinusrhythmus', 'Tachykardie')
  assert.deepEqual(marken(f, fill), { Bradykardie: 1, Sinusrhythmus: 2, Tachykardie: 3 })
  assert.equal(marken(f, fill).Vorhofflimmern, undefined)
  // abgewählt und wieder angeklickt: ans Ende, die anderen rücken auf
  assert.deepEqual(marken(f, weiter(f, fill, 'Bradykardie', 'Bradykardie')), { Sinusrhythmus: 1, Tachykardie: 2, Bradykardie: 3 })
  // nichts gewählt (startet ohne Auswahl): keine Marke
  assert.deepEqual(marken(f), {})
})

test('Marke: „immer vorn“ zählt vorn mit', () => {
  const f = feld({ pinnedOptions: ['Vorhofflimmern'] })
  const fill = tippe(f, 'Bradykardie', 'Vorhofflimmern', 'Sinusrhythmus')
  assert.deepEqual(marken(f, fill), { Vorhofflimmern: 1, Bradykardie: 2, Sinusrhythmus: 3 })
})

test('Marke: der vorausgewählte Standard trägt die 1', () => {
  const f = feld({ defaultEmpty: undefined, default: 'Vorhofflimmern' })
  assert.deepEqual(marken(f), { Vorhofflimmern: 1 })
  assert.deepEqual(marken(f, tippe(f, 'Sinusrhythmus')), { Vorhofflimmern: 1, Sinusrhythmus: 2 })
})

test('Marke: ohne den Schalter keine, auch ohne Mehrfachauswahl keine', () => {
  const fill = tippe(feld(), 'Bradykardie', 'Sinusrhythmus')
  assert.deepEqual(marken(feld({ selectionOrder: undefined }), fill), {})
  assert.deepEqual(marken(feld({ selectionOrder: undefined, pinnedOptions: ['Sinusrhythmus'] }), fill), {})
  assert.deepEqual(marken(feld({ multiple: undefined }), fill), {})
})

test('Marke passt immer zum Protokolltext, auch nach Umschalten im laufenden Einsatz', () => {
  const fill = tippe(feld({ selectionOrder: undefined }), 'Vorhofflimmern', 'Bradykardie', 'Sinusrhythmus')
  for (const f of [feld(), feld({ pinnedOptions: ['Sinusrhythmus'] }), feld({ pinnedOptions: ['Bradykardie', 'Vorhofflimmern'], multiSeparator: '; ' })]) {
    const nachStelle = Object.entries(marken(f, fill)).sort((a, b) => a[1] - b[1]).map(([o]) => o)
    assert.equal(fillValue(f, fill), nachStelle.join(f.multiSeparator ? '; ' : ', ').replace(/, ([^,]*)$/, f.multiSeparator ? ', $1' : ' und $1'))
  }
})
