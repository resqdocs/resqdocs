import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { useCaseValues } from './useCaseValues.ts'

// BEWAHREN: versehentliches Verlassen von ✎ (custom) darf getippten Freitext nicht loeschen.
// Der Text ruht als prevValue/prevText und kommt beim Zurueckschalten auf ✎ verbatim zurueck;
// er erscheint NIE in der Ausgabe (excluded bleibt excluded, confirmed nutzt den Standardwert).

test('Feld: getippter Freitext wird beim custom->excluded bewahrt (Ausgabe bleibt nicht erhoben)', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setCustom('a', 'Anamnese-Text')
  cv.set('a', { state: 'excluded' }) // versehentlicher Toggle-Tap
  assert.equal(cv.getPrevValue('a'), 'Anamnese-Text')
  assert.equal(cv.get('a').state, 'excluded') // Zustand/Ausgabe unveraendert
})

test('Feld: getippter Freitext wird beim custom->confirmed bewahrt (Pflichtfeld-Fall)', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setCustom('a', 'Text')
  cv.set('a', { state: 'confirmed' }) // required-Feld ueberspringt −, verwirft sonst hier
  assert.equal(cv.getPrevValue('a'), 'Text')
})

test('Feld: gemerkter Text ueberlebt excluded<->confirmed und wird bei ✎ wieder Live-Wert', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setCustom('a', 'Text')
  cv.set('a', { state: 'excluded' })
  cv.set('a', { state: 'confirmed' }) // weiter zykeln - darf prevValue NICHT verlieren
  assert.equal(cv.getPrevValue('a'), 'Text')
  cv.set('a', { state: 'custom', value: 'Text' }) // zurueckholen
  assert.equal(cv.get('a').state, 'custom')
  assert.equal(cv.getPrevValue('a'), '') // im Live-Zustand kein Ruhe-Puffer
})

test('Feld: leerer/whitespace custom-Text wird nicht gemerkt', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setCustom('a', '   ')
  cv.set('a', { state: 'excluded' })
  assert.equal(cv.getPrevValue('a'), '')
})

test('Funktion: getippter Freitext wird beim custom->excluded/confirmed bewahrt, Zeilen bleiben', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setRows('mp', [{ name: 'ASS' }])
  cv.setFunctionText('mp', 'freitext') // ✎
  cv.setFunctionStatus('mp', 'excluded') // versehentlicher Toggle-Tap
  assert.equal(cv.getFunctionPrevText('mp'), 'freitext')
  assert.deepEqual(cv.getRows('mp'), [{ name: 'ASS' }]) // Zeilen ueberleben ohnehin
  assert.equal(cv.getFunctionStatus('mp', null), 'excluded')
})

test('Funktion: gemerkter Freitext ueberlebt excluded->confirmed', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setFunctionText('mp', 'freitext')
  cv.setFunctionStatus('mp', 'excluded')
  cv.setFunctionStatus('mp', 'confirmed')
  assert.equal(cv.getFunctionPrevText('mp'), 'freitext')
})

// --- UNO Reverse: knotenabhaengiger Ausgangszustand -----------------------------------------------

test('get: ohne Eintrag liefert den Ausgangszustand DES KNOTENS', () => {
  const cv = useCaseValues()
  cv.values.value = {}
  assert.equal(cv.get('x').state, 'confirmed', 'ohne Knoten der bisherige Standard')
  assert.equal(cv.get('x', { defaultExcluded: true }).state, 'excluded')
  assert.equal(cv.get('x', { defaultExcluded: false }).state, 'confirmed')
})

test('toggleExcluded: ein UNO-Reverse-Container braucht EINEN Tipp zum Einschalten, nicht zwei', () => {
  // Ohne Knoten-Kenntnis verglich der Umschalter gegen einen fehlenden Eintrag und schrieb beim
  // ersten Tipp „nicht erhoben" - also genau den Zustand, in dem der Abschnitt schon war. Sichtbar
  // waere gar nichts passiert.
  const cv = useCaseValues()
  const node = { defaultExcluded: true }
  cv.values.value = {}
  cv.toggleExcluded('neuro', node)
  assert.equal(cv.get('neuro', node).state, 'confirmed', 'erster Tipp schaltet EIN')
  cv.toggleExcluded('neuro', node)
  assert.equal(cv.get('neuro', node).state, 'excluded', 'zweiter Tipp wieder aus')
})

test('toggleExcluded: normaler Container unveraendert (ein Tipp blendet aus)', () => {
  const cv = useCaseValues()
  cv.values.value = {}
  cv.toggleExcluded('normal')
  assert.equal(cv.get('normal').state, 'excluded')
  cv.toggleExcluded('normal')
  assert.equal(cv.get('normal').state, 'confirmed')
})

test('cycle: startet beim Ausgangszustand des Knotens', () => {
  const cv = useCaseValues()
  const node = { defaultExcluded: true }
  cv.values.value = {}
  cv.cycle('f', 'Standard', node) // excluded -> confirmed (einschalten)
  assert.equal(cv.get('f', node).state, 'confirmed')
})

test('getFunctionStatus: ohne Eintrag gilt der Ausgangszustand der Funktion', () => {
  const cv = useCaseValues()
  cv.reset()
  assert.equal(cv.getFunctionStatus('fn', null), 'confirmed', 'ohne Knoten der bisherige Standard')
  assert.equal(cv.getFunctionStatus('fn', { defaultExcluded: true }), 'excluded')
  assert.deepEqual(cv.values.value, {}, 'der Ausgangszustand wird nie in den Store geschrieben')
})

test('Funktion mit UNO Reverse: EIN Schalter-Tipp oder erfasste Zeilen schalten sie ein', () => {
  const node = { defaultExcluded: true }
  const cv = useCaseValues()
  cv.reset()
  cv.setFunctionStatus('fn', 'confirmed') // der Tipp auf − im Einsatz
  assert.equal(cv.getFunctionStatus('fn', node), 'confirmed')
  cv.setFunctionStatus('fn', 'excluded')
  assert.equal(cv.getFunctionStatus('fn', node), 'excluded')
  cv.reset()
  cv.setRows('fn', [{ name: 'ASS' }]) // z. B. ein Scan
  assert.equal(cv.getFunctionStatus('fn', node), 'confirmed')
})

test('toggleExcluded: eigener Text eines Lückentexts ruht mit und kommt unverändert zurück (an und ruhend)', () => {
  const cv = useCaseValues()
  for (const on of [true, false]) {
    cv.reset()
    const own = { text: 'Eigener Befund', on, basis: 'Airway: frei.', defaults: 1, open: 0 }
    cv.setClozeOwn('c', null, own)
    cv.toggleExcluded('c', null) // nicht erhoben
    assert.deepEqual(cv.get('c'), { state: 'excluded', own })
    cv.toggleExcluded('c', null) // wieder erhoben
    assert.deepEqual(cv.get('c'), { state: 'confirmed', own })
  }
})

test('setClozeOwn: behält „nicht erhoben“ und schreibt eine Eingabe des Anwenders (ohne auto)', () => {
  const cv = useCaseValues()
  cv.reset()
  cv.setFill('c', { state: 'confirmed', auto: true })
  cv.setClozeOwn('c', null, { text: 'x', on: true, basis: '', defaults: 0, open: 0 })
  assert.equal((cv.get('c') as { auto?: true }).auto, undefined)
  cv.toggleExcluded('c', null)
  cv.setClozeOwn('c', null, { text: 'y', on: true, basis: '', defaults: 0, open: 0 })
  assert.equal(cv.get('c').state, 'excluded')
})

test('Medikationsplan: Diabetes-Typ (Block „Zusatz“) übersteht Zeilen-, Status- und Freitext-Änderungen', () => {
  const cv = useCaseValues()
  cv.reset()
  assert.equal(cv.getDiabetesTyp('m'), '', 'ohne Wahl: noch kein Typ')
  cv.setRows('m', [{ name: 'Insulin', diabetes: 'insulin' }])
  cv.setDiabetesTyp('m', 'typ1')
  cv.setRows('m', [{ name: 'Insulin', diabetes: 'insulin' }, { name: 'ASS' }])
  assert.equal(cv.getDiabetesTyp('m'), 'typ1')
  cv.setFunctionStatus('m', 'excluded')
  assert.equal(cv.getDiabetesTyp('m'), 'typ1')
  cv.setFunctionText('m', 'Text')
  assert.equal(cv.getDiabetesTyp('m'), 'typ1')
  cv.setFunctionStatus('m', 'confirmed')
  assert.equal(cv.getDiabetesTyp('m'), 'typ1')
  assert.equal(cv.getRows('m').length, 2)
  cv.setDiabetesTyp('m', '')
  assert.equal('diabetesTyp' in cv.get('m'), false, 'ohne Wahl steht nichts im Wert')
  assert.equal(cv.getRows('m').length, 2, 'Zeilen bleiben')
  // „Typ offen“ ausdrücklich gewählt bestätigt den Diabetes-Vorschlag und bleibt wie jeder Typ stehen
  cv.setDiabetesTyp('m', 'offen')
  cv.setRows('m', [{ name: 'Metformin', diabetes: 'antidiabetikum' }])
  assert.equal(cv.getDiabetesTyp('m'), 'offen')
})

test('Medikationsplan: erneutes Antippen des gewählten Diabetes-Typs nimmt die Wahl zurück (Label „Diabetes“)', () => {
  const labels = readFileSync(new URL('./components/functions/ZusatzLabels.vue', import.meta.url), 'utf8')
  assert.match(labels, /<ChoiceChips label="Typ"[^>]*@update:model-value="waehleTyp"/)
  assert.match(labels, /emit\('update:diabetesTyp', diabetesTypNachAntippen\(props\.diabetesTyp, typ\)\)/)
  const cv = useCaseValues()
  cv.reset()
  cv.setRows('m', [{ name: 'Metformin', diabetes: 'antidiabetikum' }])
  cv.setDiabetesTyp('m', 'typ2')
  cv.setDiabetesTyp('m', '') // was MedplanFunction bei zurückgenommener Wahl setzt
  assert.equal(cv.getDiabetesTyp('m'), '')
  assert.equal('diabetesTyp' in cv.get('m'), false, 'Zustand wie vor der Wahl')
})
