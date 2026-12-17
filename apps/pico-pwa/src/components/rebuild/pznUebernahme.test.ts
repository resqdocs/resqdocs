// Eigene PZN-Bibliothek aus dem Medikationsplan füllen und pflegen. Entscheidungen des Maintainers:
//  - Symbol statt Pfeil, eine Erklärzeile, Haken nach dem Tipp.
//  - Neu aufnehmen nur, wenn statt des Platzhalters „PZN …“ ein Name eingetragen ist.
//  - Ein Eintrag, den die Bibliothek schon kennt, lässt sich speichern, wenn man ihn selbst geändert hat.
//  - Angeboten wird nur, wo es etwas zu tun gibt: sonst kein Knopf und keine Erklärzeile.
//  - Im Prüf-Fenster nach dem Plan-Scan und in der Karte eines Eintrags der Liste gilt dieselbe Regel
//    (libraryOffer in packages/protocol-core-ui/packageScanResult.ts, dort mit eigenen Tests).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const s = readFileSync(join(HERE, 'MedplanReviewSheet.vue'), 'utf8')
const tpl = s.slice(s.indexOf('<template>'))
const med = readFileSync(join(HERE, '../../../../../packages/protocol-core-ui/components/functions/MedplanFunction.vue'), 'utf8')

test('Prüf-Fenster: Angebot nach der gemeinsamen Regel, nur eigene Änderungen zählen', () => {
  const fn = s.slice(s.indexOf('function transferOffer(i: number)'), s.indexOf('const anyTransfer'))
  assert.match(fn, /if \(savedSig\.value\[i\] === librarySignature\(row\.name\)\) return 'done'/)
  assert.match(fn, /return libraryOffer\(\{ entry: libEntries\.value\.get\(pzn\), name: row\.name, edited: editedRows\.value\.has\(i\) \}\)/)
  // „Selbst geändert“ entsteht nur am Eingabefeld, nicht beim Nachziehen des Namens aus der Bibliothek.
  assert.match(tpl, /@input="onRowNameInput\(i, \(\$event\.target as HTMLInputElement\)\.value\)"/)
  const resolve = s.slice(s.indexOf('async function resolveFromLibrary()'), s.indexOf('async function onDecoded('))
  assert.doesNotMatch(resolve, /editedRows|onRowNameInput/)
  // Nachgeschlagen wird für JEDE Zeile mit PZN, bevor der Filter für Platzhalter-Namen greift.
  assert.ok(resolve.indexOf('libEntries.value = new Map') < resolve.indexOf("if (!/^PZN \\d/.test(name)) continue"))
})

test('Prüf-Fenster: Knopf, Haken und Erklärzeile', () => {
  const knopf = tpl.slice(tpl.indexOf('v-if="transferOffer(i)"') - 60, tpl.indexOf('data-pzn-transfer') + 400)
  assert.match(knopf, /class="btn btn-ghost btn-sm min-h-11 min-w-11 px-0"/, 'Trefferfläche mindestens 44 px')
  assert.match(knopf, /in die PZN-Bibliothek übernehmen`/)
  assert.match(knopf, /in der PZN-Bibliothek speichern`/)
  assert.match(knopf, /<svg v-if="transferOffer\(i\) === 'done'"/, 'Haken nach dem Speichern')
  assert.doesNotMatch(tpl, />→<\/button>/, 'kein unbeschrifteter Pfeil')
  assert.match(s, /const anyTransfer = computed\(\(\) => structuredRows\.value\.some\(\(_, i\) => transferOffer\(i\) === 'add' \|\| transferOffer\(i\) === 'update'\)\)/)
  const legende = tpl.indexOf('<p v-if="anyTransfer"')
  assert.ok(legende > 0 && legende < tpl.indexOf('<ul class="flex shrink-0 flex-col gap-1.5">'), 'Erklärzeile über der Liste, nur bei einem Angebot')
})

test('Prüf-Fenster: genau eine PZN je Tipp; ein vorhandener Eintrag bekommt nur den geänderten Namen', () => {
  const fn = s.slice(s.indexOf('async function transferRow(i: number)'), s.indexOf('/** Nach dem Parse:'))
  assert.match(fn, /if \(!pzn \|\| \(offer !== 'add' && offer !== 'update'\)\) return/)
  assert.match(fn, /await savePznEntry\(pznLibrary, pzn, name, offer === 'add' \? structuredRows\.value\[i\]\?\.staerke : undefined\)/)
  assert.equal((s.match(/savePznEntry\(/g) ?? []).length, 1)
  assert.doesNotMatch(s, /pznLibrary\.add/)
})

test('Liste im Medikationsplan: dieselbe Regel in der Karte, Name und Stärke zählen als eigene Änderung', () => {
  const fn = med.slice(med.indexOf('function libraryState('), med.indexOf('async function saveToLibrary('))
  assert.match(fn, /if \(libSaved\.value\.get\(key\) === librarySignature\(r\.name, r\.staerke, shownZusatz\(r\)\)\) return 'done'/)
  // Zusatz: nur der an der Zeile selbst angetippte (chosenZusatz, Maintainer 2026-12-08).
  assert.match(fn, /return libraryOffer\(\{ entry: libEntries\.value\.get\(key\), name: r\.name, staerke: r\.staerke, zusatz: chosenZusatz\(r\), edited: libEdited\.value\.has\(key\) \}\)/)
  assert.match(med, /@input="markLibraryEdit\(i\); onNameInput\(i, /)
  assert.match(med, /aria-label="Wirkstärke" @input="markLibraryEdit\(i\); setRow\(i, \{ staerke:/)
  const save = med.slice(med.indexOf('async function saveToLibrary('), med.indexOf('// --- Typeahead'))
  assert.match(save, /\(state !== 'add' && state !== 'update'\)\) return/)
  assert.match(save, /await medplanScan\.saveToLibrary\(r\.pzn, name, staerke, zusatz\)/)
  assert.match(med, /<button\s+v-if="libraryState\(r\)"[\s\S]{0,260}min-h-11 min-w-11/, 'Trefferfläche mindestens 44 px')
  assert.match(med, /speichert deine Änderung in der PZN-Bibliothek\./)
  assert.match(med, /übernimmt die PZN mit diesem Namen in deine PZN-Bibliothek\./)
  const cap = readFileSync(join(HERE, 'listCapture.ts'), 'utf8')
  assert.match(cap, /saveToLibrary: \(pzn, name, staerke, zusatz\) => savePznEntry\(usePznLibrary\(\), pzn, name, staerke, zusatz\)/)
})

// Maintainer 2026-12-08: „Nur beim Anlegen, aber ich möchte natürlich wie bei der manuellen Eingabe Änderungen in die
// Bibliothek übertragen können.“ Der Zusatz kommt nur beim Anlegen einer Zeile aus der Bibliothek (kein Nachziehen).
// Für JEDE Zeile mit PZN bietet der Knopf „In die PZN-Bibliothek übernehmen“ an, den im Einsatz gewählten Zusatz zu übertragen. Präzisiert
// (Maintainer 2026-12-08, „nur aktiv Gewähltes zählt“): nur, was an der Zeile selbst angetippt wurde (auch „nein“);
// eine nie berührte Zeile überschreibt die Bibliothek nie und löscht dort keine Markierung.
test('Zusatz in die Bibliothek: jede Zeile mit PZN, gleich woher, nur selbst angetippter Zusatz zählt', async () => {
  const { libraryOffer } = await import('../../../../../packages/protocol-core-ui/packageScanResult.ts')
  const { packageScanRow, zusatzFromLibrary } = await import('../../medications/packageScan.ts')
  const { shownName } = await import('../../medications/pznLibrarySave.ts')
  const bib = { pzn: '10000004', wirkstoff: 'Metformin', staerke: '500 mg', label: '', category: '', note: '', blutverduennung: '' as const, diabetes: '' as const }
  // Wie listCapture.libraryEntry den Eintrag zeigt.
  const view = { name: shownName(bib), staerke: bib.staerke, blutverduennung: bib.blutverduennung as string, diabetes: bib.diabetes as string }
  // Was libraryState in der Karte prüft (chosenZusatz): nur der an der Zeile angetippte Zusatz gegen den Eintrag
  // (edited = Name/Stärke getippt).
  type Row = { name: string; staerke?: string; blutverduennung?: string; diabetes?: string; blutverduennungGewaehlt?: boolean; diabetesGewaehlt?: boolean }
  const gewaehlt = (row: Row) => {
    const z: { blutverduennung?: string; diabetes?: string } = {}
    if (row.blutverduennungGewaehlt) z.blutverduennung = row.blutverduennung ?? ''
    if (row.diabetesGewaehlt) z.diabetes = row.diabetes ?? ''
    return Object.keys(z).length ? z : undefined
  }
  const angebot = (row: Row, entry: typeof view | null = view, edited = false) =>
    libraryOffer({ entry, name: row.name, staerke: row.staerke, zusatz: gewaehlt(row), edited })
  // So setzt die Karte den Zusatz (setRowZusatz): Wert und Merker.
  const tippe = (row: Row, diabetes: '' | 'insulin' | 'antidiabetikum'): Row => ({ ...row, diabetes: diabetes || undefined, diabetesGewaehlt: true })
  // Herkunft der Zeile: gescannt (packageScanRow), Plan-Scan (zusatzFromLibrary beim Übernehmen), Vorschlag, von Hand.
  const gescannt = packageScanRow(bib.pzn, bib, () => null)
  const ausPlan = { name: 'Metformin', staerke: '500 mg', pzn: bib.pzn, ...zusatzFromLibrary(bib) }
  const vorschlag = { name: 'Metformin', pzn: bib.pzn }
  const vonHand = { name: 'Metformin', staerke: '500 mg', pzn: bib.pzn }
  const vorDemUpdate = { name: 'Metformin', staerke: '500 mg', pzn: bib.pzn } // ohne Felder blutverduennung/diabetes
  for (const [wo, row] of Object.entries({ gescannt, ausPlan, vorschlag, vonHand, vorDemUpdate })) {
    assert.equal(angebot(row), null, `${wo}: wie in der Bibliothek, nichts anzubieten`)
    assert.equal(angebot(tippe(row, 'antidiabetikum')), 'update', `${wo}: Bibliothek ohne Zusatz, im Einsatz gewählt → Änderung speichern`)
    assert.equal(angebot(tippe(row, 'antidiabetikum'), null), 'add', `${wo}: PZN unbekannt → übernehmen`)
  }
  // Eintrag mit Zusatz, im Einsatz anders gewählt: ebenfalls Änderung speichern; auch ein bewusst angetipptes „nein“.
  const mitZusatz = { ...view, diabetes: 'antidiabetikum' }
  assert.equal(angebot(tippe(ausPlan, 'insulin'), mitZusatz), 'update')
  assert.equal(angebot(tippe(ausPlan, ''), mitZusatz), 'update', 'bewusstes „nein“')
  // Nie berührt: Zeile von vor dem Update bzw. vor der Markierung in der Bibliothek. Weicht ab, bietet aber nichts an
  // und löscht dort nie eine Markierung.
  assert.equal(angebot(vorDemUpdate, mitZusatz), null)
  assert.equal(angebot({ ...ausPlan, diabetes: 'insulin' }, mitZusatz), null, 'Wert ohne Merker (aus der Bibliothek von damals)')
  // Nur das angetippte Feld zählt: Blutverdünnung angetippt, Diabetes nie berührt → Diabetes wird nicht verglichen.
  assert.equal(angebot({ ...vorDemUpdate, blutverduennungGewaehlt: true }, mitZusatz), null)
  // Unbekannte PZN: übernehmen wie bisher, auch ohne angetippten Zusatz.
  assert.equal(angebot(vorDemUpdate, null), 'add')

  // In der Karte: Zusatz zählt nicht als Merker für Name/Stärke, setzt aber den Merker an der Zeile; libraryState fragt
  // libraryOffer mit dem selbst gewählten Zusatz, ohne Unterschied nach Herkunft.
  const setZusatz = med.slice(med.indexOf('function setRowZusatz('), med.indexOf('/** Farbiger Punkt an der Zeile'))
  assert.doesNotMatch(setZusatz, /markLibraryEdit/)
  assert.match(setZusatz, /next\.blutverduennungGewaehlt = true/)
  assert.match(setZusatz, /next\.diabetesGewaehlt = true/)
  const chosen = med.slice(med.indexOf('function chosenZusatz('), med.indexOf('function setRowZusatz('))
  assert.match(chosen, /if \(zeigeBv\.value && r\.blutverduennungGewaehlt\) z\.blutverduennung = r\.blutverduennung \?\? ''/)
  assert.match(chosen, /if \(zeigeDm\.value && r\.diabetesGewaehlt\) z\.diabetes = r\.diabetes \?\? ''/)
  const state = med.slice(med.indexOf('function libraryState('), med.indexOf('async function saveToLibrary('))
  assert.doesNotMatch(state, /gescannt|origin|herkunft|source/i)
  assert.match(state, /zusatz: chosenZusatz\(r\), edited: libEdited\.value\.has\(key\)/)
  // Vorschlag gewählt: anderes Medikament, der Zusatz kommt aus der Bibliothek, eine frühere Wahl gilt nicht mehr.
  const choose = med.slice(med.indexOf('function chooseSuggestion('), med.indexOf('function closeSuggest('))
  assert.match(choose, /delete next\.blutverduennungGewaehlt[\s\S]*?delete next\.diabetesGewaehlt/)
  // Nachgeschlagen wird auch, wenn sich die PZN der offenen Karte ändert (Vorschlag gewählt), nicht nur beim Öffnen.
  assert.match(med, /watch\(\(\) => \(editingIndex\.value === null \? undefined : rows\.value\[editingIndex\.value\]\?\.pzn\), \(pzn\) => void checkLibrary\(pzn\), \{ immediate: true \}\)/)
  // Gespeichert wird nur, was abweicht: ohne getippten Namen bzw. Stärke bleiben sie in der Bibliothek, wie sie sind.
  const save = med.slice(med.indexOf('async function saveToLibrary('), med.indexOf('// --- Typeahead'))
  assert.match(save, /const ownNameStaerke = !vorher \|\| libEdited\.value\.has\(key\)/)
  assert.match(save, /const name = ownNameStaerke \|\| !vorher \? r\.name\.trim\(\) : vorher\.name/)
  assert.match(save, /const staerke = ownNameStaerke \? r\.staerke : undefined/)
  // Vorhandener Eintrag: nur der selbst gewählte Zusatz wird geschrieben; neu: der angezeigte wie bisher.
  assert.match(save, /const zusatz = vorher \? chosenZusatz\(r\) : shownZusatz\(r\)/)
  // Gleiche Hinweistexte wie bei der manuellen Eingabe (Karte und Legende). Ohne Namen (Platzhalter „PZN …“) zuerst
  // der Name (Maintainer 2026-12-08); der Knopf selbst bleibt unverändert (erst mit eigenem Namen).
  const hint = med.slice(med.indexOf('function zusatzHint('), med.indexOf('function setRow('))
  assert.match(hint, /if \(entry === null\) \{\s*\/\/[^\n]*\n\s*if \(!hasOwnName\(r\.name\)\) return \{ text: 'PZN unbekannt\. Namen eintragen, dann in die PZN-Bibliothek übernehmen\.', warn: true \}\s*return \{ text: 'PZN unbekannt\. Zusatz wählen und in die PZN-Bibliothek übernehmen\.', warn: true \}/)
  assert.equal(angebot({ name: 'PZN 10000004', diabetes: 'insulin', diabetesGewaehlt: true }, null), null, 'Platzhalter: noch kein Knopf')
  assert.match(med, /'PZN unbekannt\. Zusatz wählen und in die PZN-Bibliothek übernehmen\.'/)
  assert.match(med, /state === 'update' \? 'Abweichend von der PZN-Bibliothek\. Änderung in der PZN-Bibliothek speichern\.' : 'Abweichend von der PZN-Bibliothek\.'/)
  // Der Knopf zeigt einen Kasten mit Pfeil nach unten, kein Buch: Der Hinweis nennt, was er tut, im Wortlaut seines
  // aria-label, statt das Symbol zu beschreiben (Test Version 3).
  assert.doesNotMatch(med, /Buch-Knopf|Buch-Symbol/)
  // Kein Nachziehen: Der Zusatz einer Zeile wird nur beim Anlegen (Vorschlag) und durch die eigene Wahl gesetzt.
  assert.equal([...med.matchAll(/next\.blutverduennung = /g)].length, 2, 'setRowZusatz und chooseSuggestion')
  assert.doesNotMatch(med, /watch\([^)]*libEntries/, 'keine Beobachtung der Bibliothek, die Zeilen umschreibt')
  // Prüf-Fenster nach dem Plan-Scan: dort wird kein Zusatz gewählt; er kommt beim Übernehmen aus der Bibliothek, danach
  // überträgt der Knopf in der Karte.
  const offer = s.slice(s.indexOf('function transferOffer(i: number)'), s.indexOf('const anyTransfer'))
  assert.doesNotMatch(offer, /zusatz/)
  assert.match(s, /const meds = structuredRows\.value\.filter\(\(r\) => r\.name\.trim\(\)\)\.map\(\(r\) => \(r\.pzn \? \{ \.\.\.r, \.\.\.zusatzFromLibrary\(libEntries\.value\.get\(r\.pzn\)\) \} : r\)\)/)
  assert.doesNotMatch(tpl, /ChoiceChips|blutverduennung/, 'keine Zusatz-Wahl im Prüf-Fenster')
})

test('Zusatz übertragen ohne getippten Namen: nur der Zusatz wird geschrieben, Name und Stärke bleiben', async () => {
  const { savePznEntry, shownName } = await import('../../medications/pznLibrarySave.ts')
  const entries = new Map([['10000004', { pzn: '10000004', wirkstoff: 'Metformin', staerke: '500 mg', label: 'Glucophage', category: '', note: '', blutverduennung: '' as string, diabetes: '' as string }]])
  const calls: string[] = []
  const lib = {
    entry: async (p: string) => entries.get(p) ?? null,
    addOne: async () => { calls.push('addOne'); return 'added' as const },
    setWirkstoff: async () => { calls.push('setWirkstoff') },
    setLabel: async () => { calls.push('setLabel') },
    setStaerke: async () => { calls.push('setStaerke') },
    setZusatz: async (_p: string, z: { blutverduennung?: string; diabetes?: string }) => { calls.push(`setZusatz ${JSON.stringify(z)}`) },
  }
  // So ruft die Karte ohne eigene Änderung an Name/Stärke: Name aus dem Eintrag, keine Stärke.
  const e = entries.get('10000004')!
  assert.equal(await savePznEntry(lib, '10000004', shownName(e), undefined, { blutverduennung: '', diabetes: 'antidiabetikum' }), 'updated')
  assert.deepEqual(calls, ['setZusatz {"diabetes":"antidiabetikum"}'])
})

test('Zusatz im Einsatz: Felder nur bei eingeschalteter Angabe, anklickbar; kompakte Labels statt Block (Maintainer 2026-12-08)', () => {
  // Felder in der Karte: nur, wenn die Vorlage die Angabe einschaltet; Knöpfe statt Auswahlliste
  assert.match(med, /<div v-if="zeigeBv \|\| zeigeDm" class="space-y-2 pt-1" data-zusatz-fields>/)
  assert.match(med, /<ChoiceChips v-if="zeigeBv" label="Blutverdünnung"/)
  assert.match(med, /<ChoiceChips v-if="zeigeDm" label="Diabetes"/)
  assert.match(med, /const zeigeBv = computed\(\(\) => !!props\.node\.config\?\.zusatzBlutverduennung\)/)
  assert.match(med, /const zeigeDm = computed\(\(\) => !!props\.node\.config\?\.zusatzDiabetes\)/)
  const karte = med.slice(med.indexOf('data-list-edit-card'), med.indexOf('</ListSheet>'))
  assert.doesNotMatch(karte, /<select/, 'keine Dropdowns')
  // Kein großer Block mehr („sieht optisch nicht gut aus“), keine breiten Abzeichen an den Zeilen.
  assert.doesNotMatch(med, /data-zusatz-block|data-zusatz-tag|Im Protokolltext/)
  // Labels im Fenster (oben) und in der Übersicht (unter der Zeile), nur mit Einträgen
  const labelsUse = [...med.matchAll(/<ZusatzLabels v-if="!leer" :teile="teile" :zeige-bv="zeigeBv" :zeige-dm="zeigeDm" :diabetes-typ="diabetesTyp" @update:diabetes-typ="setDiabetesTyp" \/>/g)]
  assert.equal(labelsUse.length, 2, 'Übersicht und Fenster')
  assert.ok(med.indexOf('<ZusatzLabels') < med.indexOf('<ListSheet'), 'Übersicht: Labels unter der Ergebnis-Zeile')
  assert.ok(med.indexOf('<ZusatzLabels', med.indexOf('<ListSheet')) < med.indexOf('v-for="(r, i) in rows"'), 'Fenster: Labels oben über der Liste')
  // Punkt an betroffenen Medikamenten, nur bei eingeschalteter Angabe
  assert.match(med, /if \(zeigeBv\.value && r\.blutverduennung\) out\.push\(\{ kind: 'bv'/)
  assert.match(med, /if \(zeigeDm\.value && r\.diabetes\) out\.push\(\{ kind: 'dm'/)
  assert.match(med, /class="h-2 w-2 shrink-0 rounded-full" :class="d\.kind === 'bv' \? 'bg-error' : 'bg-info'"/)
  // Übersicht ohne Zusatz-Zeile (die steht nur im Protokolltext)
  assert.match(med, /renderBody\(caseValues\.get\(props\.node\.id\), \{ \.\.\.props\.node\.config, zusatzDiabetes: false, zusatzBlutverduennung: false \}\)/)
  // Labels: ✓/– je Schalter, Typ-Auswahl und Herkunft erst beim Antippen
  const labels = readFileSync(join(HERE, '../../../../../packages/protocol-core-ui/components/functions/ZusatzLabels.vue'), 'utf8')
  assert.match(labels, /<button\s+v-if="zeigeBv"[\s\S]*?data-zusatz-label="bv"/)
  assert.match(labels, /<button\s+v-if="zeigeDm"[\s\S]*?data-zusatz-label="dm"/)
  assert.match(labels, /Blutverdünnung <span aria-hidden="true">\{\{ teile\.blutverduennung \? '✓' : '–' \}\}<\/span>/)
  // Diabetes: ✓ bestätigt (Insulin oder Typ gewählt), ? Vorschlag (nur andere Antidiabetika, noch kein Typ), – nichts
  assert.match(labels, /Diabetes <span aria-hidden="true">\{\{ dmZeichen \}\}<\/span>/)
  assert.match(labels, /const dmZeichen = computed\(\(\) => \(!props\.teile\.diabetes \? '–' : dmVorschlag\.value \? '\?' : '✓'\)\)/)
  assert.match(labels, /Antidiabetika wie SGLT2-Hemmer werden auch ohne Diabetes verordnet, z\. B\. bei Herzinsuffizienz\./)
  assert.match(labels, /class="inline-flex min-h-11 items-center"/, 'Trefferfläche 44 px trotz kleinem Label')
  assert.match(labels, /<ChoiceChips label="Typ" :options="TYP_CHOICES"/)
  assert.match(labels, /<Teleport v-if="offen" to="body">\s*<div class="modal modal-open modal-bottom/, 'Fenster an body, kein showModal')
  assert.match(labels, /data-back-close/)
  assert.doesNotMatch(labels.slice(labels.indexOf('<template>')), /showModal|<dialog/)
  // gewählt nie btn-primary
  const chips = readFileSync(join(HERE, '../../../../../packages/protocol-core-ui/components/functions/ChoiceChips.vue'), 'utf8')
  assert.match(chips, /modelValue === o\.value \? 'btn-neutral' : 'btn-outline border-base-300'/)
  assert.doesNotMatch(chips, /btn-primary"/)
  assert.match(chips, /min-h-11 min-w-11/)
})

test('PZN-Bibliothek: Zusatz als eigene Zeile und Spalte, Kategorie bleibt; Suche folgt der Einstellung', async () => {
  const { zusatzListText, zusatzTeileOf, draftOf, draftChanged, listSub, entryTitle } = await import('../settings/pzn/pznDraft.ts')
  const e = { pzn: '10000004', wirkstoff: 'Apixaban', staerke: '5 mg', label: 'Eliquis', category: 'Antikoagulans', note: '', blutverduennung: 'noak' as const, diabetes: '' as const }
  assert.equal(zusatzListText(e), 'Zusatz: Blutverdünnung (NOAK)')
  assert.equal(zusatzListText({ blutverduennung: 'thrombozytenhemmer', diabetes: 'antidiabetikum' }), 'Zusatz: Blutverdünnung (Thrombozytenhemmer), Diabetes (Antidiabetikum)')
  assert.equal(zusatzListText({}), '', 'älterer Eintrag ohne Feld: keine Zeile')
  assert.deepEqual(zusatzTeileOf({ diabetes: 'insulin' }).map((t) => t.text), ['Diabetes (Insulin)'])
  assert.equal(listSub(e), 'Eliquis · PZN 10000004')
  assert.equal(entryTitle(e), 'Apixaban 5 mg')
  const d = draftOf(e)
  assert.equal(d.category, 'Antikoagulans', 'Kategorie unverändert, Zusatz eigenes Feld')
  assert.equal(draftChanged(d, { ...d, diabetes: 'insulin' }), true)
  assert.equal(draftChanged(d, { ...d, label: 'Eliquis ' }), false)
  assert.equal(draftOf({ ...e, blutverduennung: undefined, diabetes: undefined }).blutverduennung, '')

  const page = readFileSync(join(HERE, '../settings/PznLibraryPage.vue'), 'utf8')
  assert.match(page, /const searchAtTop = computed\(\(\) => settings\.optionSearchPosition === 'top'\)/)
  assert.match(page, /<label v-if="wide \|\| searchAtTop"[^>]*data-pzn-search="top">/, 'Tablet: Suche im Kopf')
  assert.match(page, /<label v-if="!searchAtTop"[^>]*data-pzn-search="bottom">/)
  // Normale Unterseite der Einstellungen (Maintainer 2026-12-08): keine eigene Vollbild-Ebene, App-Kopf und Tab-Leiste
  // bleiben. Die Suche unten klebt im Bereich des Tabs; bei offener Tastatur ist die Tab-Leiste aus und die Suche steht
  // direkt über der Tastatur. Eintrag und Packung scannen stehen im Kopf der Karte, nicht in der Suchleiste.
  assert.doesNotMatch(page, /fixed inset-0/, 'Seite liegt nicht als Ebene über der App')
  assert.match(page, /<div v-if="!wide && !searchAtTop" class="sticky -bottom-4 [^"]*"[^>]*data-pzn-foot>\s*<label v-if="!searchAtTop"/)
  const foot = page.slice(page.indexOf('data-pzn-foot'), page.indexOf('</div>', page.indexOf('data-pzn-foot')))
  assert.doesNotMatch(foot, /data-pzn-neu-open|data-pzn-scan/, 'Knöpfe nicht in der Suchleiste')
  assert.match(page, /<th scope="col">Zusatz im Plan<\/th>/)
  assert.match(page, /\{ id: 'plan' as const, label: 'Für den Plan markiert', count: markedCount\.value \}/)
  assert.match(page, /toLocaleString\('de-DE'\)/, 'große Zahlen mit Tausenderpunkt')
  const form = readFileSync(join(HERE, '../settings/pzn/PznEntryForm.vue'), 'utf8')
  assert.match(form, /Zusatz im Medikationsplan/)
  assert.match(form, /<ChoiceChips label="Blutverdünnung"/)
  const zusatz = form.slice(form.indexOf('data-pzn-zusatz'))
  assert.doesNotMatch(zusatz, /<select/, 'Zusatz ohne Dropdown')
  const settingsUi = readFileSync(join(HERE, '../settings/AppSettingsSection.vue'), 'utf8')
  assert.match(settingsUi, /<legend class="fieldset-legend">Suche in langen Listen<\/legend>/)
  assert.match(settingsUi, /Auswahllisten im Einsatz und PZN-Bibliothek/)
})

test('PZN-Bibliothek Tablet: Verlassen mit ungespeichertem Eintrag rechts fragt wie der Wechsel des Eintrags', async () => {
  const { asideUnsaved, draftOf } = await import('../settings/pzn/pznDraft.ts')
  const e = { pzn: '10000003', wirkstoff: 'Ramipril', staerke: '', label: 'Ramipril 5 mg Tabletten', category: '', note: '' }
  const start = draftOf(e)
  assert.equal(asideUnsaved(null, start, start), false, 'nichts rechts: ohne Rückfrage')
  assert.equal(asideUnsaved({ isNew: false }, { ...start }, start), false, 'unverändert: ohne Rückfrage')
  assert.equal(asideUnsaved({ isNew: false }, { ...start, staerke: '5 mg' }, start), true, 'geändert: Rückfrage')
  assert.equal(asideUnsaved({ isNew: false }, { ...start, label: 'Ramipril 5 mg Tabletten ' }, start), false, 'nur Leerzeichen am Rand: keine Änderung')
  assert.equal(asideUnsaved({ isNew: true }, start, start), true, 'neuer Eintrag, noch nicht gespeichert: Rückfrage')

  const page = readFileSync(join(HERE, '../settings/PznLibraryPage.vue'), 'utf8')
  assert.match(page, /const asideDirty = computed\(\(\) => asideUnsaved\(aside\.value, asideDraft\.value, asideStart\.value\)\)/)
  // „‹ Einstellungen“ geht über dieselbe Prüfung; die Rückfrage ist die des Eintragswechsels (Verwerfen führt aus).
  assert.match(page, /data-pzn-back @click="requestBack"/)
  assert.doesNotMatch(page, /@click="emit\('back'\)"/, 'kein Verlassen an der Prüfung vorbei')
  assert.match(page, /function requestBack\(\): void \{\s*if \(wide\.value && asideDirty\.value\) pendingSwitch\.value = \(\) => emit\('back'\)\s*else emit\('back'\)\s*\}/)
  assert.match(page, /defineExpose\(\{ requestBack \}\)/)
  assert.match(page, /<ConfirmDialog\s+v-if="pendingSwitch"\s+title="Änderungen verwerfen\?"[\s\S]*?@confirm="confirmSwitch"\s+@cancel="pendingSwitch = null"/)
  // Die Rückfrage bietet auch „Speichern“ (Maintainer 2026-12-09): speichert wie der Knopf rechts (onAsideSave, dieselbe
  // Prüfung) und geht nur weiter, wenn das Speichern gelang; sonst bleibt der Eintrag offen.
  assert.match(page, /<ConfirmDialog\s+v-if="pendingSwitch"[^>]*alt-label="Speichern"[^>]*@alt="saveAndSwitch"/)
  assert.match(page, /async function saveAndSwitch\(\): Promise<void> \{\s*const go = pendingSwitch\.value\s*pendingSwitch\.value = null\s*error\.value = null\s*if \(await onAsideSave\(\)\) go\?\.\(\)\s*\}/)
  assert.match(page, /async function onAsideSave\(\): Promise<boolean> \{[\s\S]*?if \(!\(await saveDraft\(a\.entry, asideDraft\.value, a\.isNew\)\)\) return false/)
  assert.match(page, /data-pzn-aside-save @click="onAsideSave"/, 'derselbe Weg wie der Speichern-Knopf')
  const confirm = readFileSync(join(HERE, '../../../../../packages/protocol-core-ui/components/ConfirmDialog.vue'), 'utf8')
  assert.match(confirm, /<button v-if="altLabel" ref="altBtn" type="button" class="btn btn-primary min-h-12" :disabled="!armed" data-confirm-alt @click="emit\('alt'\)">/)
  assert.match(confirm, /class="btn btn-error min-h-12" :class="altLabel \? 'btn-outline' : ''"/, 'Verwerfen daneben umrandet, nicht zweimal gefüllt rot')
  // Zurück von Android und Wischen von iOS schließen die Unterseite über SettingsTab: dort derselbe Weg.
  const tab = readFileSync(join(HERE, '../settings/SettingsTab.vue'), 'utf8')
  assert.match(tab, /<PznLibraryPage v-if="page === 'pznLibrary'" ref="pznPage" @back="page = 'overview'" \/>/)
  assert.match(tab, /if \(page\.value === 'pznLibrary' && pznPage\.value\) pznPage\.value\.requestBack\(\)\s*else page\.value = 'overview'/)
  // Wischen: Bleibt die Seite offen (Rückfrage), gleitet sie zurück ins Bild statt weggeschoben zu bleiben.
  const back = readFileSync(join(HERE, '../../shell/back.ts'), 'utf8')
  assert.match(back, /back: \(\) => subpage\.close\(\), stays: \(\) => subpage\.isOpen\(\)/)
  const swipe = readFileSync(join(HERE, '../../shell/swipeGestures.ts'), 'utf8')
  assert.match(swipe, /found\.back\(\)\s*\n\s*\/\/[^\n]*\n\s*return found\.stays\?\.\(\) \? found\.stays : null/)
})

// Fehler im Test von Version 3: Ein Zusatz, im Einsatz über den Knopf an der Medikamenten-Karte übernommen, fehlte auf
// der schon offenen Seite PZN-Bibliothek bis zum erneuten Öffnen („Für den Plan markiert 0“). Ursache: Die Seite bleibt
// beim Tab-Wechsel gemountet (v-show) und lud nur beim Öffnen und bei Suche/Filter; das Änderungs-Signal der Bibliothek
// hörte nur die automatische Sicherung.
test('PZN-Bibliothek: Änderungen von außerhalb erscheinen sofort, ungespeicherte Änderungen rechts bleiben', async () => {
  const { asideFollowsLibrary, draftOf } = await import('../settings/pzn/pznDraft.ts')
  const e = { pzn: '10000004', wirkstoff: 'Metformin', staerke: '500 mg', label: '', category: '', note: '' }
  const start = draftOf(e)
  assert.equal(asideFollowsLibrary(null, start, start), false, 'nichts rechts')
  assert.equal(asideFollowsLibrary({ isNew: false }, { ...start }, start), true, 'unverändert: zeigt den neuen Stand')
  assert.equal(asideFollowsLibrary({ isNew: false }, { ...start, note: 'nüchtern' }, start), false, 'ungespeichert geändert: bleibt')
  assert.equal(asideFollowsLibrary({ isNew: true }, start, start), false, 'neuer Eintrag, noch nicht gespeichert: bleibt')

  // Die Seite bleibt gemountet, während man im Einsatz ist: Einstellungen per v-show, die Unterseite per v-if.
  const app = readFileSync(join(HERE, '../../App.vue'), 'utf8')
  assert.match(app, /<div v-show="activeTab === 'einstellungen'"/)
  // Die Übernahme aus der Karte schreibt über usePznLibrary; jede dabei genutzte Schreibfunktion meldet die Änderung.
  const use = readFileSync(join(HERE, '../../medications/usePznLibrary.ts'), 'utf8')
  for (const fn of ['addOne', 'setWirkstoff', 'setLabel', 'setStaerke', 'setZusatz', 'upsert', 'importJson', 'remove', 'clear']) {
    const at = use.indexOf(`async function ${fn}(`)
    assert.ok(at > 0, fn)
    const body = use.slice(at, use.indexOf('\n  }\n', at))
    assert.match(body, /\n\s*changed\(\)/, `${fn} meldet die Änderung`)
  }

  const page = readFileSync(join(HERE, '../settings/PznLibraryPage.vue'), 'utf8')
  assert.match(page, /const stopLibraryListener = lib\.onChange\(\(\) => \{/)
  assert.match(page, /onUnmounted\(\(\) => \{\s*stopLibraryListener\(\)/)
  const refresh = page.slice(page.indexOf('async function refreshInPlace('), page.indexOf('let changeTimer'))
  // So viele Einträge wie schon geladen (Position bleibt), Zähler und Filter-Kacheln mit, ohne Platzhalter.
  assert.match(refresh, /const limit = Math\.max\(PAGE, entries\.value\.length\)/)
  assert.match(refresh, /await Promise\.all\(\[fetchWindow\(0, limit\), refreshCounts\(\)\]\)/)
  assert.doesNotMatch(refresh, /loading\.value = true/, 'kein Platzhalter beim Auffrischen')
  // Suche und Filter gehen vor: Ein Neuladen dazwischen verwirft das Ergebnis.
  assert.match(refresh, /if \(gen !== loadGen\) return/)
  assert.match(page, /async function reload\(\): Promise<void> \{\s*loadGen\+\+/)
  // Rechts nur ohne ungespeicherte Änderung, auch nach dem Nachschlagen noch einmal geprüft.
  assert.equal([...refresh.matchAll(/asideFollowsLibrary\(a, asideDraft\.value, asideStart\.value\)/g)].length, 2)
})

test('Zusatz zum Plan: Bezeichnung und Stelle in der Funktionskonfiguration', () => {
  const props = readFileSync(join(HERE, '../../../../../packages/protocol-core-ui/components/ContainerProperties.vue'), 'utf8')
  const block = props.slice(props.indexOf('data-zusatz-config'), props.indexOf('</details>', props.indexOf('data-zusatz-config')))
  assert.match(block, /<span class="text-xs font-semibold text-base-content\/75">Zusatz zum Plan<\/span>/)
  assert.match(block, /<template v-if="zusatzEnabled\(node\.config\)">/, 'nur sichtbar, wenn eine Angabe an ist')
  assert.match(block, /:placeholder="ZUSATZ_LABEL_STANDARD"/)
  assert.match(block, /leer = Standard „\{\{ ZUSATZ_LABEL_STANDARD \}\}“/)
  assert.match(block, /data-emoji-free/)
  assert.match(props, /removeEmojiFrom\(el\)/, 'Emojis auch im Online-Editor entfernt')
  assert.match(block, /type="radio" class="radio radio-sm shrink-0"/)
  assert.match(props, /\{ key: 'before', label: 'Vor dem Plan' \},\s*\{ key: 'after', label: 'Nach dem Plan' \}/)
  assert.doesNotMatch(block, /btn-primary/)
  assert.match(block, /data-zusatz-vorschau/)
  // Die Bezeichnung gilt nur für den Protokolltext; im Einsatz stehen die festen Labels.
  assert.doesNotMatch(med, /zusatzTitel/)
})
