<script setup lang="ts">
/**
 * Einsatz-Komponente der Funktion „Medikationsplan". Eigener Zustand (Medikamentenzeilen) im selben
 * Werte-Store (useCaseValues.getRows/setRows) -> erbt Entwurf-Persistenz + DSGVO-Reset gratis.
 *
 * Mode-in-place (quellenbasiert NN/g/Baymard): fertige Medikamente erscheinen kompakt als Summary-Zeile,
 * Antippen oeffnet die Edit-Karte. GENAU EINE Karte offen (bewusste Entscheidung) -> bei vielen Medikamenten
 * bleibt die Liste als Inhaltsverzeichnis lesbar. „fertig/raustippen": Fertig-Button ODER Fokus verlaesst
 * die Karte (focusout). v1 manuelle Erfassung; Packung-/BMP-Scan folgt.
 */
import { computed, inject, nextTick, ref, watch } from 'vue'
import type { FunctionNode, MedikamenteRow, ArztRow } from '@resqdocs/protocol-core/model'
import { useCaseValues } from '@resqdocs/protocol-core-ui/useCaseValues'
import { useProtocolTree } from '@resqdocs/protocol-core-ui/useProtocolTree'
import { collectFunctionNodes } from '@resqdocs/protocol-core/creator'
import { FUNCTION_REGISTRY, formatMedikament, medikamentRowHasData, arztRowHasData, staerkeOhneDuplikat } from '@resqdocs/protocol-core/functions/registry'
import { meaningfulLength } from '@resqdocs/protocol-core/textSearch'
import { listCaptureKey, type MedicationSuggestion } from '@resqdocs/protocol-core-ui/injection'
import ConfirmDialog from '@resqdocs/protocol-core-ui/components/ConfirmDialog.vue'
import FunctionFillToggle from '@resqdocs/protocol-core-ui/components/functions/FunctionFillToggle.vue'
import RequiredMark from '@resqdocs/protocol-core-ui/components/RequiredMark.vue'
import { isRequiredOpen } from '@resqdocs/protocol-core/required'
import ListSheet from '@resqdocs/protocol-core-ui/components/functions/ListSheet.vue'
import { hasOwnName, libraryOffer, librarySignature, packageScanMessage, planPackageScan, pznKey, zusatzDiffers, type LibraryEntryView, type PackageScanMessage, type ZusatzView } from '@resqdocs/protocol-core-ui/packageScanResult'
import { BLUTVERDUENNUNG_OPTIONS, DIABETES_OPTIONS, isBlutverduennung, isDiabetesMittel, isDiabetesTyp, zusatzTeile } from '@resqdocs/protocol-core/functions/medZusatz'
import ChoiceChips from '@resqdocs/protocol-core-ui/components/functions/ChoiceChips.vue'
import ZusatzLabels from '@resqdocs/protocol-core-ui/components/functions/ZusatzLabels.vue'

import { vFitKeyboard } from '../../keyboardInset.ts'
import { focusWhenAttached } from '@resqdocs/protocol-core-ui/focusAttached'
// inDialog: im Fenster eines Lückentexts (ClozeFillDialog). Von dort führt die Erklärung nicht in die PZN-Bibliothek,
// das Fenster bliebe sonst über ihr offen (Review Build 52).
const props = defineProps<{ node: FunctionNode; inDialog?: boolean }>()
const caseValues = useCaseValues()
// Wurzel der aktiven Einsatz-Vorlage (Singleton) -> Cross-Funktion-Suche (Arzt an eine Aerzte-Funktion).
const { einsatzRoot } = useProtocolTree()
// dev-Scan-/Lookup-Logik 1:1 wiederverwendet (erprobt). PZN-Lookup: eigene Bibliothek zuerst
// (entry(): Wirkstoff vor Bezeichnung + Wirkstärke), sonst Community-Woerterbuch (resolve, per
// Default aus -> Platzhalter „PZN <nr>").
// Scan, PZN-Vorschläge und Prüf-Sheet steckt die App ein (listCaptureKey); ohne Provider (Browser) entfallen
// Scan-Knopf und Vorschläge, die Erfassung von Hand bleibt vollständig.
const capture = inject(listCaptureKey, null)
const medplanScan = capture?.medplanScan ?? null

const rows = computed<MedikamenteRow[]>(() => caseValues.getRows(props.node.id) as MedikamenteRow[])
const filledCount = computed(() => rows.value.filter((r) => r.name.trim()).length) // leere Zeile zaehlt nicht
const label = computed(() => (props.node.title && props.node.title.trim()) || 'Medikationsplan')
// Pflicht-Funktion „noch offen": keine Zeilen/kein Freitext/kein Standardtext -> reiner visueller Hinweis.
const isOpen = computed(() => // Funktionen fuehren ihren Status eigenstaendig (state:'function' mit status), nicht ueber den
// Feld-Tri-State. UNO Reverse ist fuer sie deshalb NICHT entschieden - bewusst kein Knoten hier.
isRequiredOpen(props.node, caseValues.get(props.node.id)))
// BEWAHREN: ruhend gemerkter Funktions-Freitext (prevText) -> antippbarer „zurueckholen"-Hinweis. Nie in der Ausgabe.
const preservedText = computed(() => caseValues.getFunctionPrevText(props.node.id))
function restorePreserved(): void {
  caseValues.setFunctionText(props.node.id, caseValues.getFunctionPrevText(props.node.id) || (props.node.default ?? ''))
}
const excluded = computed(() => caseValues.getFunctionStatus(props.node.id, props.node) === 'excluded') // Tri-State (Slice 2): nicht erhoben
// Tri-State (Slice 3): ✎ Freitext - ein eigener Text ersetzt in der Ausgabe die Zeilen (Zeilen bleiben erhalten).
const custom = computed(() => caseValues.getFunctionStatus(props.node.id, props.node) === 'custom')
const customText = computed(() => caseValues.getFunctionText(props.node.id))
function setCustomText(v: string): void {
  caseValues.setFunctionText(props.node.id, v)
}

const editingIndex = ref<number | null>(null)
// Zustand der Zeile beim OEFFNEN der Karte: Wer eine BEFUELLTE Zeile beim
// Bearbeiten leert (iOS-Backspace loescht gern das ganze markierte Wort), darf sie nicht ploetzlich
// als "leere Zeile" rueckfragefrei loeschen koennen. Still loeschen nur, wenn die Zeile leer
// GEOEFFNET wurde und leer ist (frische ＋-Zeile). editingLabel = Dialog-Text, falls leergeraeumt.
const editingHadData = ref(false)
const editingLabel = ref('')
// Autofokus robust ohne nextTick-Race: Flag setzen, der Funktions-Ref fokussiert das Name-Input der
// frisch gemounteten Edit-Karte (egal in welcher Reihenfolge alte/neue Karte mounten/unmounten).
let focusNext = false
function setEditName(el: unknown): void {
  if (el && focusNext) {
    focusNext = false
    focusWhenAttached(el as HTMLInputElement)
    // Die neue Karte ganz ins Bild holen: Die Knöpfe stehen fest unten (ListSheet, Slot „actions“), sonst lägen
    // Stärke/Hinweis bzw. Telefon unter ihnen.
    requestAnimationFrame(() => (el as HTMLElement).closest?.('[data-list-edit-card]')?.scrollIntoView({ block: 'nearest' }))
  }
}

const summary = (r: MedikamenteRow): string => formatMedikament(r) || 'Leeres Medikament'

// --- Zusatz im Medikationsplan (Blutverdünnung, Diabetes) ------------------------------------------------------
// Nur wenn die Vorlage die Angabe einschaltet (Funktionskonfiguration „Zusatz zum Plan“). Die Markierung je Zeile
// kommt aus der PZN-Bibliothek (beim Scan, Plan-Scan und Vorschlag übernommen); bei unbekannter PZN oder ohne PZN
// wählt man sie in der Karte. Der Diabetes-Typ ist die einzige Wahl, über das Label „Diabetes“ (ZusatzLabels.vue); „insulinpflichtig“ folgt aus
// Insulin im Plan (functions/medZusatz.ts).
const zeigeBv = computed(() => !!props.node.config?.zusatzBlutverduennung)
const zeigeDm = computed(() => !!props.node.config?.zusatzDiabetes)
const BV_CHOICES = [{ value: '', label: 'nein' }, ...BLUTVERDUENNUNG_OPTIONS]
const DM_CHOICES = [{ value: '', label: 'nein' }, ...DIABETES_OPTIONS]
const diabetesTyp = computed(() => caseValues.getDiabetesTyp(props.node.id))
const teile = computed(() => zusatzTeile(rows.value, diabetesTyp.value, props.node.config))
function setDiabetesTyp(v: string): void {
  caseValues.setDiabetesTyp(props.node.id, isDiabetesTyp(v) ? v : '')
}
/** Der angezeigte Zusatz einer Zeile ('' = nein); nur eingeschaltete Angaben, sonst undefined. */
function shownZusatz(r: MedikamenteRow): ZusatzView | undefined {
  if (!zeigeBv.value && !zeigeDm.value) return undefined
  const z: ZusatzView = {}
  if (zeigeBv.value) z.blutverduennung = r.blutverduennung ?? ''
  if (zeigeDm.value) z.diabetes = r.diabetes ?? ''
  return z
}
/** Der an dieser Zeile selbst angetippte Zusatz (Maintainer 2026-12-08: „nur aktiv Gewähltes zählt“), nur
 *  eingeschaltete Angaben. Nur er wird mit der Bibliothek verglichen und dorthin übertragen: Eine nie berührte Zeile
 *  (vor dem Update oder vor der Markierung in der Bibliothek angelegt) überschreibt und löscht dort nichts. */
function chosenZusatz(r: MedikamenteRow): ZusatzView | undefined {
  const z: ZusatzView = {}
  if (zeigeBv.value && r.blutverduennungGewaehlt) z.blutverduennung = r.blutverduennung ?? ''
  if (zeigeDm.value && r.diabetesGewaehlt) z.diabetes = r.diabetes ?? ''
  return Object.keys(z).length ? z : undefined
}
/** Zusatz der Zeile setzen; „nein“ entfernt das Feld (fehlt = nein). Merkt an der Zeile, dass er selbst gewählt
 *  wurde (übersteht Neustart und Update); dann bietet der Knopf „In die PZN-Bibliothek übernehmen“ an, ihn zu übertragen, wenn er abweicht. */
function setRowZusatz(i: number, key: 'blutverduennung' | 'diabetes', value: string): void {
  const r = rows.value[i]
  if (!r) return
  const next: MedikamenteRow = { ...r }
  if (key === 'blutverduennung') {
    if (isBlutverduennung(value)) next.blutverduennung = value
    else delete next.blutverduennung
    next.blutverduennungGewaehlt = true
  } else {
    if (isDiabetesMittel(value)) next.diabetes = value
    else delete next.diabetes
    next.diabetesGewaehlt = true
  }
  caseValues.setRows(props.node.id, rows.value.map((x, j) => (j === i ? next : x)))
}
/** Farbiger Punkt an der Zeile (nur eingeschaltete Angaben); der Text ist für Bildschirmleser. */
function zusatzPunkte(r: MedikamenteRow): { kind: 'bv' | 'dm'; text: string }[] {
  const out: { kind: 'bv' | 'dm'; text: string }[] = []
  if (zeigeBv.value && r.blutverduennung) out.push({ kind: 'bv', text: `Blutverdünnung: ${BLUTVERDUENNUNG_OPTIONS.find((o) => o.value === r.blutverduennung)?.label ?? ''}` })
  if (zeigeDm.value && r.diabetes) out.push({ kind: 'dm', text: `Diabetes: ${r.diabetes === 'insulin' ? 'Insulin' : 'anderes Antidiabetikum'}` })
  return out
}
/** Hinweis unter den Zusatz-Feldern der Karte: woher der Zusatz kommt und was zu tun ist. Der Knopf hat keinen
 *  sichtbaren Text (Kasten mit Pfeil nach unten); der Hinweis nennt deshalb, was er tut, im Wortlaut seines aria-label
 *  („… in die PZN-Bibliothek übernehmen“, „Änderung … in der PZN-Bibliothek speichern“), und beschreibt nicht das
 *  Symbol. Die Erklärzeile unter dem Namen zeigt das Symbol dazu. */
function zusatzHint(r: MedikamenteRow): { text: string; warn: boolean } | null {
  if (!shownZusatz(r)) return null
  const key = pznKey(r.pzn)
  if (!key) return { text: 'Ohne PZN: gilt nur für diesen Einsatz.', warn: false }
  if (!medplanScan?.libraryEntry) return null
  const entry = libEntries.value.get(key)
  if (entry === undefined) return null
  const state = libraryState(r)
  if (state === 'done') return null // „In der PZN-Bibliothek gespeichert.“ steht schon da
  if (entry === null) {
    // Ohne eigenen Namen (Platzhalter „PZN …“) gibt es den Knopf noch nicht: erst den Namen (Maintainer 2026-12-08).
    if (!hasOwnName(r.name)) return { text: 'PZN unbekannt. Namen eintragen, dann in die PZN-Bibliothek übernehmen.', warn: true }
    return { text: 'PZN unbekannt. Zusatz wählen und in die PZN-Bibliothek übernehmen.', warn: true }
  }
  if (zusatzDiffers(entry, shownZusatz(r))) {
    return { text: state === 'update' ? 'Abweichend von der PZN-Bibliothek. Änderung in der PZN-Bibliothek speichern.' : 'Abweichend von der PZN-Bibliothek.', warn: true }
  }
  // Eintrag ohne Zusatz: nicht „nichts zu wählen“ (Rückmeldung 2026-12-16, Apixaban stand ohne NOAK in der Bibliothek),
  // sondern sagen, dass dort nichts eingetragen ist und wie man es nachholt.
  const ohne = [zeigeBv.value && !entry.blutverduennung ? 'Blutverdünnung' : '', zeigeDm.value && !entry.diabetes ? 'Diabetes' : ''].filter(Boolean)
  if (ohne.length === (zeigeBv.value ? 1 : 0) + (zeigeDm.value ? 1 : 0)) {
    return { text: `In der PZN-Bibliothek ohne ${ohne.join(' und ')}. Trifft etwas zu, hier wählen und in die PZN-Bibliothek übernehmen.`, warn: false }
  }
  return { text: 'Aus der PZN-Bibliothek. Nichts zu wählen.', warn: false }
}

function setRow(i: number, patch: Partial<MedikamenteRow>): void {
  caseValues.setRows(
    props.node.id,
    rows.value.map((r, j) => (j === i ? { ...r, ...patch } : r)),
  )
}
function removeRow(i: number): void {
  caseValues.setRows(
    props.node.id,
    rows.value.filter((_, j) => j !== i),
  )
  if (editingIndex.value === i) editingIndex.value = null
  else if (editingIndex.value !== null && i < editingIndex.value) editingIndex.value--
}
// Lösch-Schutz: Rückfrage vor Datenverlust — Einzelzeile ODER „alle zurücksetzen" (Buttons
// oben+unten an der Liste). Ohne Rückfrage nur die frisch angelegte, nie befüllte Zeile (siehe
// editingHadData; Rückfragen nur bei destruktiven Aktionen, sonst stumpfen sie ab — NN/g
// confirmation-dialog). Gemerkt wird das ZEILEN-OBJEKT, nicht der Index: async Pfade (Packung-Scan)
// können rows während der offenen Rückfrage neu schreiben — beim Bestätigen löst indexOf die
// aktuelle Position auf; weg = No-op (fail-safe).
const pendingRemove = ref<MedikamenteRow | 'all' | null>(null)
function requestRemove(i: number): void {
  const r = rows.value[i]
  if (!r) return
  // Still loeschen NUR bei einer Zeile, die leer geoeffnet wurde UND leer ist (frisch angelegt,
  // nichts erfasst). Alles andere - auch eine gerade leergeraeumte Bestandszeile - fragt nach.
  const freshEmpty = editingIndex.value === i && !editingHadData.value && !medikamentRowHasData(r)
  if (freshEmpty) removeRow(i)
  else pendingRemove.value = r
}
function clearAll(): void {
  caseValues.setRows(props.node.id, [])
  editingIndex.value = null
}
function requestRemoveAll(): void {
  // Nur Leerzeilen? Nichts zu verlieren -> ohne Rückfrage leeren (konsistent zum Einzel-✕).
  if (rows.value.some(medikamentRowHasData)) pendingRemove.value = 'all'
  else clearAll()
}
const confirmTitle = computed(() => {
  const p = pendingRemove.value
  if (p === 'all') return 'Alle Medikamente zurücksetzen?'
  // Gerade leergeraeumte Bestandszeile: den Stand beim Oeffnen der Karte zeigen.
  const current = p ? formatMedikament(p) : ''
  return `„${current || editingLabel.value || 'Medikament'}“ löschen?`
})
const confirmMessage = computed(() => {
  if (pendingRemove.value !== 'all') return 'Das lässt sich nicht rückgängig machen.'
  const n = rows.value.filter(medikamentRowHasData).length
  return `${n === 1 ? 'Der erfasste Eintrag wird' : `Alle ${n} erfassten Einträge werden`} gelöscht. Das lässt sich nicht rückgängig machen.`
})
function confirmPendingRemove(): void {
  const p = pendingRemove.value
  pendingRemove.value = null
  if (p === 'all') clearAll()
  else if (p) {
    const i = rows.value.indexOf(p)
    if (i >= 0) removeRow(i)
  }
}
function openEdit(i: number): void {
  editingIndex.value = i
  const r = rows.value[i]
  editingHadData.value = r ? medikamentRowHasData(r) : false
  editingLabel.value = r ? formatMedikament(r) : ''
}
function closeEdit(): void {
  editingIndex.value = null
  closeSuggest()
  pendingStaerke.value = null
}
// Die Liste liegt in einem Fenster (ListSheet); im Einsatz steht nur die Ergebnis-Zeile, wie bei den Rechnern.
// Im Fenster schließt eine Karte nicht mehr beim Verlassen des Fokus: Das verschob beim Tipp auf „＋ Medikament“
// den Knopf unter dem Finger, der Tipp ging verloren. Sie schließt über „＋ Medikament“, eine andere Zeile oder
// „Fertig“. Rückfragen, Vorschläge und der Scan öffnen über dem Fenster.
const sheetOpen = ref(false)
const opener = ref<HTMLButtonElement | null>(null)
/** Text der Zeile: die Einträge so, wie sie im Protokolltext stehen (dieselbe Quelle wie der Renderer). */
// Ohne Zusatz-Zeile: die steht nur im Protokolltext; hier darunter als Label-Zeile (Maintainer 2026-12-08).
const ergebnis = computed(() => FUNCTION_REGISTRY[props.node.functionKind]?.renderBody(caseValues.get(props.node.id), { ...props.node.config, zusatzDiabetes: false, zusatzBlutverduennung: false }) ?? '')
const standardText = computed(() => (props.node.default ?? '').trim())
/** Öffnet das Fenster; false, wenn die Person aus der Erklärung in die PZN-Bibliothek gegangen ist. */
async function openSheet(): Promise<boolean> {
  // Mit Zusatz zum Plan: beim ersten Mal vorher die Erklärung (App), nie über dem offenen Fenster.
  if ((zeigeBv.value || zeigeDm.value) && medplanScan?.zusatzIntro && (await medplanScan.zusatzIntro({ canLeave: !props.inDialog })) === 'library') return false
  sheetOpen.value = true
  return true
}
function closeSheet(): void {
  closeEdit()
  // Leer gebliebene Zeilen aufräumen (wie „＋ Medikament“ es tut); Zeilen mit Inhalt bleiben immer.
  if (rows.value.some((r) => !medikamentRowHasData(r))) caseValues.setRows(props.node.id, rows.value.filter(medikamentRowHasData))
  scanPickerOpen.value = false
  sheetOpen.value = false
  void nextTick(() => opener.value?.focus({ preventScroll: true })) // Fokus zurück auf die Zeile, von der man kam
}
// Leere Liste: die Knöpfe stehen direkt unter der Zeile (Maintainer 2026-11-30: „mindestens einen Klick mehr“,
// „zwei Buttons untereinander“). „＋ Medikament“ öffnet das Fenster gleich mit einem neuen Eintrag, „Scannen“ die
// Auswahl Packung/Plan ohne Umweg. Mit dem ersten Eintrag verschwinden sie, dann öffnet die Zeile das Fenster.
const leer = computed(() => !rows.value.some(medikamentRowHasData))
async function startAdd(): Promise<void> {
  if (await openSheet()) addRow()
}
function addRow(): void {
  const cleaned = rows.value.filter(medikamentRowHasData) // nur WIRKLICH leere Zeilen aufraeumen (Eingaben nie stumm verwerfen)
  focusNext = true // der Funktions-Ref der neuen Karte fokussiert beim Mount
  closeSuggest() // frische Karte startet ohne Vorschlagsreste der vorigen Zeile
  pendingStaerke.value = null
  caseValues.setRows(props.node.id, [...cleaned, { name: '' }])
  editingIndex.value = cleaned.length
  editingHadData.value = false // frisch angelegt = leer geboren -> ✕ darf ohne Rueckfrage aufraeumen
  editingLabel.value = ''
}

// --- Packung-Scan: EINE Zeile, direkt anhaengen (bewusst kompakt, kein Auto-Open) ---
const pkgScanOpen = ref(false)
// Jeder Tipp auf den Scan-Knopf ist ein neuer Scan (neuer Schlüssel = Overlay neu eingehängt), auch wenn das vorige
// Overlay noch offen steht, weil der Scanner nie geantwortet hat.
const pkgScanKey = ref(0)
const pkgScanMsg = ref<PackageScanMessage | null>(null)
/** PZN, die schon in der Liste stehen (achtstellig): Mit dem Schalter „Mehrere Packungen“ im Kamerabild bleibt die
 *  Kamera offen und meldet sie als schon vorhanden. */
const knownPzn = computed(() => rows.value.map((r) => pznKey(r.pzn)).filter((k): k is string => k !== null))
function startPackageScan(): void {
  pkgScanMsg.value = null
  pkgScanKey.value++
  pkgScanOpen.value = true
}
/** Eine oder mehrere gelesene Packungen in die Liste übernehmen. Jede PZN steht höchstens einmal dort: Was schon
 *  in der Liste steht oder im selben Durchgang doppelt kam, wird nicht noch einmal aufgenommen (Meldung darunter). */
async function onPackagesDecoded(results: unknown[]): Promise<void> {
  pkgScanOpen.value = false // die Kamera ist fertig -> schließen; das Listen-Fenster bleibt offen
  sheetOpen.value = true // vom Einsatz aus gescannt (leere Liste): das Fenster zeigt Ergebnis und Meldung
  if (!medplanScan) return
  const scan = medplanScan
  const plan = planPackageScan(results.map((p) => scan.pznFromPackage(p)), rows.value.map((r) => r.pzn))
  // Strukturiert aus der EIGENEN Bibliothek: Wirkstoff (wichtiger als Bezeichnung, konsistent zu
  // resolveFromLibrary der Review-Sheets) + Wirkstärke als eigenes Feld, außer der Name trägt sie schon.
  const neu: MedikamenteRow[] = []
  for (const pzn of plan.add) neu.push(await scan.rowForPzn(pzn))
  if (neu.length) caseValues.setRows(props.node.id, [...rows.value.filter(medikamentRowHasData), ...neu]) // anhängen, kompakt
  pkgScanMsg.value = packageScanMessage(plan)
}
function onPackageDecoded(p: unknown): Promise<void> {
  return onPackagesDecoded([p])
}

// --- Eigene PZN-Bibliothek: einen Eintrag der Liste aufnehmen oder ändern -------------------------------------
// Nach einem Packungs-Scan mit unbekannter PZN steht in der Zeile nur „PZN …“. Trägt man in der Karte den Namen
// ein, bietet sie an, die PZN mit diesem Namen in die eigene Bibliothek zu übernehmen (dasselbe Symbol wie im
// Prüf-Fenster nach dem Plan-Scan). Kennt die Bibliothek die PZN schon, bietet sie das Speichern an, wenn man Name
// oder Stärke selbst geändert hat oder der an der Zeile selbst angetippte Zusatz vom Eintrag abweicht (Maintainer
// 2026-12-08: für jede Zeile mit PZN, gescannt, aus dem Plan-Scan, aus einem Vorschlag oder von Hand; nur aktiv
// Gewähltes zählt, chosenZusatz). Gespeichert wird nur, was abweicht: ohne eigene Änderung an Name oder Stärke nur der
// gewählte Zusatz; ein nie berührter Zusatz bleibt in der Bibliothek, wie er ist. Die PZN bleibt im Hintergrund an der
// Zeile. Genau eine PZN je Tipp.
const libEntries = ref<Map<string, LibraryEntryView | null>>(new Map()) // nachgeschlagen: Eintrag oder null (unbekannt)
const libEdited = ref<Set<string>>(new Set()) // Name oder Stärke in dieser Sitzung selbst geändert
const libSaved = ref<Map<string, string>>(new Map()) // zuletzt gespeicherter Stand je PZN (für den Haken)
async function checkLibrary(pzn: string | undefined): Promise<void> {
  const key = pznKey(pzn)
  if (!pzn || !key || !medplanScan?.libraryEntry || libEntries.value.has(key)) return
  const e = await medplanScan.libraryEntry(pzn)
  libEntries.value = new Map(libEntries.value).set(key, e)
}
// Nachschlagen, sobald eine Karte offen ist, und erneut, wenn sich ihre PZN ändert (Vorschlag gewählt).
watch(() => (editingIndex.value === null ? undefined : rows.value[editingIndex.value]?.pzn), (pzn) => void checkLibrary(pzn), { immediate: true })
function markLibraryEdit(i: number): void {
  const key = pznKey(rows.value[i]?.pzn)
  if (key && !libEdited.value.has(key)) libEdited.value = new Set([...libEdited.value, key])
}
/** 'add' = neu aufnehmen, 'update' = Änderung speichern, 'done' = eben gespeichert (Haken), null = nichts. */
function libraryState(r: MedikamenteRow): 'add' | 'update' | 'done' | null {
  const key = pznKey(r.pzn)
  if (!key || !medplanScan?.saveToLibrary) return null
  if (libSaved.value.get(key) === librarySignature(r.name, r.staerke, shownZusatz(r))) return 'done'
  return libraryOffer({ entry: libEntries.value.get(key), name: r.name, staerke: r.staerke, zusatz: chosenZusatz(r), edited: libEdited.value.has(key) })
}
async function saveToLibrary(i: number): Promise<void> {
  const r = rows.value[i]
  const key = pznKey(r?.pzn)
  const state = r ? libraryState(r) : null
  if (!r?.pzn || !key || !medplanScan?.saveToLibrary || (state !== 'add' && state !== 'update')) return
  const vorher = libEntries.value.get(key)
  // Neu: Name und Stärke der Zeile. Vorhanden: Name und Stärke nur, wenn selbst geändert; sonst bleibt der Eintrag dort,
  // wie er ist, und nur der abweichende Zusatz wird übertragen.
  const ownNameStaerke = !vorher || libEdited.value.has(key)
  const name = ownNameStaerke || !vorher ? r.name.trim() : vorher.name
  const staerke = ownNameStaerke ? r.staerke : undefined
  // Neu: der angezeigte Zusatz (wie bisher). Vorhanden: nur der selbst gewählte; Nicht-Berührtes bleibt dort, wie es ist.
  const zusatz = vorher ? chosenZusatz(r) : shownZusatz(r)
  const result = await medplanScan.saveToLibrary(r.pzn, name, staerke, zusatz)
  if (result === 'invalid') return
  // Stand der Bibliothek nachführen: Der Haken gilt für genau diesen Stand, eine weitere Änderung bietet wieder an.
  libEntries.value = new Map(libEntries.value).set(key, { ...vorher, ...zusatz, name, staerke: (staerke ?? '').trim() || vorher?.staerke || '' })
  libSaved.value = new Map(libSaved.value).set(key, librarySignature(r.name, r.staerke, shownZusatz(r)))
}

// --- Typeahead: das manuelle Namensfeld sucht in der PZN-Bibliothek --------------------------------
// Ab 3 Zeichen, entprellt. Auswahl fuellt Name/Staerke/PZN mit DERSELBEN Abbildung wie der Packung-Scan
// (Wirkstoff vor Bezeichnung, Staerke ohne Namens-Dublette). Leere oder nicht lesbare Bibliothek ->
// keine Vorschlaege, das Feld bleibt schlichtes Freitext-Input. Nur EINE Karte
// ist offen -> eine gemeinsame Vorschlagsliste, an editingIndex gebunden.
const suggestions = ref<MedicationSuggestion[]>([])
const suggestForRow = ref<number | null>(null)
let suggestTimer: ReturnType<typeof setTimeout> | null = null
// Grosszuegig, damit das gesuchte Medikament nicht unter der Kappung verschwindet; die Liste ist
// scrollbar und bei genau SUGGEST_LIMIT Treffern weist ein Hinweis auf „weiter eingrenzen".
const SUGGEST_LIMIT = 30
const suggestCapped = computed(() => suggestions.value.length >= SUGGEST_LIMIT)

// Nach der Auswahl gefragte Wirkstoffstaerke: der Name ist sicher zu
// uebernehmen, die Bibliotheks-Staerke passt aber nicht zwingend zur konkreten Verordnung (dasselbe
// Praeparat gibt es in mehreren Staerken). Darum wird sie NICHT automatisch gesetzt, sondern kurz
// abgefragt. Gilt genau fuer die zuletzt gewaehlte Zeile.
const pendingStaerke = ref<{ row: number; value: string } | null>(null)
const staerkeConfirmBtn = ref<HTMLButtonElement | null>(null)
// Beim Oeffnen den Bestaetigen-Knopf fokussieren (Tastatur/ESC, Fokusanker). Positive Frage ->
// Default-Fokus DARF hier auf „Uebernehmen" liegen (anders als ConfirmDialog vor Loeschungen).
watch(pendingStaerke, (v) => {
  if (v) void nextTick(() => staerkeConfirmBtn.value?.focus())
})
function applyStaerke(): void {
  if (pendingStaerke.value) setRow(pendingStaerke.value.row, { staerke: pendingStaerke.value.value })
  pendingStaerke.value = null
}
function dismissStaerke(): void {
  pendingStaerke.value = null
}

function onNameInput(i: number, value: string): void {
  setRow(i, { name: value })
  pendingStaerke.value = null // neue Eingabe verwirft eine offene Staerke-Rueckfrage
  if (suggestTimer) clearTimeout(suggestTimer)
  if (meaningfulLength(value) < 3) {
    suggestions.value = []
    suggestForRow.value = null
    return
  }
  const suggest = capture?.suggestMedication
  if (!suggest) return // ohne Bibliothek (Browser): schlichtes Freitext-Feld
  suggestTimer = setTimeout(() => {
    void suggest(value, SUGGEST_LIMIT)
      .then((hits) => {
        if (editingIndex.value !== i) return // Zeile gewechselt -> veraltetes Ergebnis verwerfen
        suggestions.value = hits
        suggestForRow.value = hits.length ? i : null
      })
      .catch(() => {
        suggestions.value = [] // nicht lesbare Bibliothek: still auf Freitext zurueckfallen
        suggestForRow.value = null
      })
  }, 180)
}

function chooseSuggestion(i: number, e: MedicationSuggestion): void {
  const name = e.wirkstoff || e.label
  // Name + PZN sofort; die Staerke nur auf Rueckfrage (und nur, wenn sie nicht ohnehin im Namen steckt). Der Zusatz
  // (Blutverdünnung/Diabetes) kommt wie beim Scan aus der Bibliothek; ohne Angabe dort fällt eine alte Wahl weg.
  const r = rows.value[i]
  if (r) {
    const next: MedikamenteRow = { ...r, name, pzn: e.pzn }
    delete next.blutverduennung
    delete next.diabetes
    delete next.blutverduennungGewaehlt // anderes Medikament: eine frühere eigene Wahl gilt nicht mehr
    delete next.diabetesGewaehlt
    if (isBlutverduennung(e.blutverduennung)) next.blutverduennung = e.blutverduennung
    if (isDiabetesMittel(e.diabetes)) next.diabetes = e.diabetes
    caseValues.setRows(props.node.id, rows.value.map((x, j) => (j === i ? next : x)))
  }
  closeSuggest()
  const staerke = staerkeOhneDuplikat(name, e.staerke)
  pendingStaerke.value = staerke ? { row: i, value: staerke } : null
}

function closeSuggest(): void {
  if (suggestTimer) {
    clearTimeout(suggestTimer)
    suggestTimer = null
  }
  suggestions.value = []
  suggestForRow.value = null
}

// --- BMP-Plan-Scan: Review-Sheet (mehrere Zeilen) -> nach Pruefung anhaengen ---
const bmpOpen = ref(false)
function onBmpApply(scanned: MedikamenteRow[], doctor?: ArztRow): void {
  const cleaned = rows.value.filter(medikamentRowHasData)
  caseValues.setRows(props.node.id, [...cleaned, ...scanned]) // gepruefte Zeilen anhaengen
  // Cross-Uebernahme: gewaehlten Aussteller an die erste Aerzte-Funktion anhaengen (falls vorhanden).
  if (doctor) {
    const aerzteNodes = collectFunctionNodes(einsatzRoot.value, 'aerzte')
    if (aerzteNodes.length) {
      const id = aerzteNodes[0].id
      // id ist eine aerzte-Funktion -> ihre rows sind ArztRow (Invariante: nur AerzteFunction schreibt sie).
      const existing = caseValues.getRows(id) as ArztRow[]
      caseValues.setRows(id, [...existing.filter(arztRowHasData), doctor])
      // Cross-Scan bringt echte Daten -> NUR „nicht erhoben" aufheben. Einen ✎-Freitext NICHT antasten:
      // setFunctionStatus('confirmed') wuerde dessen text stumm verwerfen (Slice 3). rows sind via setRows schon erhalten.
      if (caseValues.getFunctionStatus(id, aerzteNodes[0]) === 'excluded') caseValues.setFunctionStatus(id, 'confirmed')
    }
  }
  editingIndex.value = null // BMP -> alles kompakt, Liste bleibt lesbar
  bmpOpen.value = false
  // Ein ganzer Plan ist übernommen: Das Listen-Fenster schließt gleich mit, man steht wieder im Einsatz und sieht
  // die Einträge in der Zeile. Nach einer einzelnen Packung bleibt es offen (onPackageDecoded), dort folgt meist
  // die nächste Packung.
  closeSheet()
}

// Scan-Art-Auswahl: EIN „Scannen"-Knopf -> kleines Sheet (Packung/Plan) statt zwei Direktbuttons.
const scanPickerOpen = ref(false)
function pickScan(kind: 'package' | 'plan'): void {
  scanPickerOpen.value = false
  if (kind === 'package') { startPackageScan(); return }
  bmpOpen.value = true // Plan: das Prüf-Fenster öffnet die Kamera gleich
}
</script>

<template>
  <div class="flex flex-col space-y-2" :data-required-open="node.required && isOpen ? '' : undefined">
    <!-- flex-wrap: Auf kleinen Handys (320/360 px) rutscht „Zurücksetzen“ in die nächste Zeile, statt aus der Karte zu ragen
         und den Einsatz seitlich verschiebbar zu machen (Prüfung kleine Bildschirme, Build 53). -->
    <div class="flex flex-wrap items-center gap-x-2">
      <!-- Tri-State (Slice 2): ✓ erhoben / − nicht erhoben; bei − entfaellt die Funktion in der Ausgabe. -->
      <FunctionFillToggle :node="node" />
      <span class="min-w-0 text-sm font-semibold">{{ label }}<RequiredMark v-if="node.required" :open="isOpen" /></span>
      <span v-if="!excluded && !custom && filledCount" class="badge badge-neutral badge-sm">{{ filledCount }}</span>
      <!-- „Alle zurücksetzen" oben+unten. Sekundär-destruktiv (ghost+error, nie Primary) + Rückfrage. -->
      <button v-if="!excluded && !custom && rows.length" type="button" class="btn btn-ghost btn-sm ml-auto min-h-11 text-error" :aria-label="`Alle zurücksetzen: ${label}`" @click="requestRemoveAll">Alle zurücksetzen</button>
    </div>

    <p v-if="node.required && isOpen" class="pl-9 text-sm text-warning">Pflichtfeld – noch offen</p>


    <!-- nicht erhoben: Zeilen-Verwaltung aus, nur Hinweis. Daten bleiben erhalten und kommen beim Zurueckschalten wieder. -->
    <p v-if="excluded" class="text-right text-xs italic text-base-content/75">nicht erhoben</p>

    <div v-else-if="custom" class="flex flex-col space-y-1">
      <!-- Freitext ersetzt in der Ausgabe die Zeilen; vorbelegt mit dem Standardtext, Zeilen bleiben erhalten. -->
      <textarea
        class="textarea textarea-bordered textarea-sm w-full"
        rows="3"
        :value="customText"
        :aria-label="`${label}: Freitext`"
        :placeholder="node.default || 'z. B. Medikation siehe beiliegender Plan'"
        @input="setCustomText(($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <p class="text-xs italic text-base-content/75">Freitext — ersetzt im Protokolltext die Einträge. Erfasste Einträge bleiben erhalten.</p>
    </div>

    <template v-else>
    <!-- Ergebnis-Zeile wie bei den Rechnern: zeigt die Einträge wie im Protokolltext; Antippen öffnet das Fenster. -->
    <button
      ref="opener"
      type="button"
      class="flex min-h-11 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
      :aria-label="`${label}: ${ergebnis || standardText || 'noch nichts erfasst'} — eingeben`"
      aria-haspopup="dialog"
      data-list-open
      @click="openSheet"
    >
      <span v-if="ergebnis || standardText" class="min-w-0 flex-1 whitespace-pre-line break-words text-sm">{{ ergebnis || standardText }}</span>
      <span v-else class="min-w-0 flex-1 truncate text-sm italic text-base-content/75">Noch nichts erfasst — antippen zum Eingeben</span>
      <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
    </button>
    <!-- Unter der Liste: Zusatz als kompakte Label-Zeile, nur mit Einträgen und eingeschalteter Angabe. -->
    <ZusatzLabels v-if="!leer" :teile="teile" :zeige-bv="zeigeBv" :zeige-dm="zeigeDm" :diabetes-typ="diabetesTyp" @update:diabetes-typ="setDiabetesTyp" />
    <!-- Leere Liste: Knöpfe untereinander direkt unter der Zeile (auch auf kleinen Handys und bei großer Schrift). -->
    <div v-if="leer" class="flex flex-col space-y-2" data-list-empty-actions>
      <button type="button" class="btn btn-sm h-auto min-h-11 w-full gap-2 whitespace-normal py-2 leading-tight btn-primary" data-list-empty-add @click="startAdd"><span aria-hidden="true">＋</span> Medikament</button>
      <button v-if="medplanScan" type="button" class="btn btn-sm h-auto min-h-11 w-full gap-2 whitespace-normal py-2 leading-tight btn-outline" aria-haspopup="dialog" :aria-expanded="scanPickerOpen" data-list-empty-scan @click="scanPickerOpen = true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-5 w-5 shrink-0" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.822 1.316Z" /><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" /></svg>
        Scannen
      </button>
    </div>

    <ListSheet v-if="sheetOpen" :title="label" @close="closeSheet">
    <!-- Zusatz als kompakte Label-Zeile oben im Fenster (Maintainer 2026-12-08: kein großer Block, wenig Raum). Oben
         statt unter der Liste: bei langen Listen bleibt sie ohne Scrollen sichtbar, die Liste darunter beginnt gleich. -->
    <ZusatzLabels v-if="!leer" :teile="teile" :zeige-bv="zeigeBv" :zeige-dm="zeigeDm" :diabetes-typ="diabetesTyp" @update:diabetes-typ="setDiabetesTyp" />
    <template v-for="(r, i) in rows" :key="i">
      <!-- READ: kompakte Summary-Zeile (Antippen -> bearbeiten) -->
      <button
        v-if="editingIndex !== i"
        type="button"
        class="flex min-h-11 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
        :aria-expanded="false"
        :aria-label="`Medikament ${i + 1}: ${summary(r)} — bearbeiten`"
        @click="openEdit(i)"
      >
        <!-- Betroffene Medikamente nur mit farbigem Punkt (rot Blutverdünnung, blau Diabetes); die Art steht in der Karte. -->
        <span v-for="d in zusatzPunkte(r)" :key="d.kind" class="h-2 w-2 shrink-0 rounded-full" :class="d.kind === 'bv' ? 'bg-error' : 'bg-info'" :data-zusatz-punkt="d.kind"><span class="sr-only">{{ d.text }}</span></span>
        <span class="min-w-0 flex-1 truncate text-sm">{{ summary(r) }}</span>
        <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
      </button>

      <!-- EDIT: Karte (Ring + Inputs + Fertig) -->
      <div
        v-else
        class="flex flex-col space-y-2 rounded-xl border border-primary/40 bg-base-200 p-3 ring-1 ring-primary/20"
        data-list-edit-card
        @keydown.esc.stop="closeEdit"
      >
        <div class="flex items-center gap-2">
          <input
            :ref="setEditName"
            class="input input-sm flex-1 font-medium"
            :value="r.name"
            placeholder="Medikament"
            :role="capture?.suggestMedication ? 'combobox' : undefined"
            :aria-expanded="capture?.suggestMedication ? suggestForRow === i && suggestions.length > 0 : undefined"
            :aria-autocomplete="capture?.suggestMedication ? 'list' : undefined"
            :aria-label="`Medikament ${i + 1}`"
            @input="markLibraryEdit(i); onNameInput(i, ($event.target as HTMLInputElement).value)"
            @keydown.esc.stop="closeSuggest"
          />
          <!-- In die eigene PZN-Bibliothek: neu aufnehmen (erst mit eigenem Namen) oder eine eigene Änderung speichern.
               Dasselbe Symbol wie im Prüf-Fenster; nach dem Tipp ein Haken, bis wieder etwas geändert wird. -->
          <button
            v-if="libraryState(r)"
            type="button"
            class="btn btn-ghost btn-sm min-h-11 min-w-11 px-0"
            :class="libraryState(r) === 'done' ? 'text-success' : ''"
            :aria-label="libraryState(r) === 'done' ? `PZN ${r.pzn} ist in der PZN-Bibliothek gespeichert` : libraryState(r) === 'update' ? `Änderung zu PZN ${r.pzn} in der PZN-Bibliothek speichern` : `PZN ${r.pzn} in die PZN-Bibliothek übernehmen`"
            :aria-disabled="libraryState(r) === 'done' || undefined"
            data-pzn-transfer
            @click="saveToLibrary(i)"
          >
            <svg v-if="libraryState(r) === 'done'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="h-6 w-6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" class="h-6 w-6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5m8.25 3v6.75m0 0-3-3m3 3 3-3M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" /></svg>
          </button>
          <button type="button" class="btn btn-ghost btn-sm btn-circle min-h-11 min-w-11 text-error" :aria-label="`${r.name || 'Medikament ' + (i + 1)} löschen`" @click="requestRemove(i)">✕</button>
        </div>
        <p v-if="libraryState(r) === 'add' || libraryState(r) === 'update'" class="flex items-center gap-2 text-xs text-base-content/75" data-pzn-legend>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" class="h-5 w-5 shrink-0" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5m8.25 3v6.75m0 0-3-3m3 3 3-3M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z" /></svg>
          <span v-if="libraryState(r) === 'update'">speichert deine Änderung in der PZN-Bibliothek. Beim nächsten Scan steht das Medikament so in der Liste.</span>
          <span v-else>übernimmt die PZN mit diesem Namen in deine PZN-Bibliothek. Die App erkennt das Medikament dann beim nächsten Scan und schlägt es beim Tippen vor.</span>
        </p>
        <p v-else-if="libraryState(r) === 'done'" class="pl-1 text-xs text-success">In der PZN-Bibliothek gespeichert.</p>
        <!-- Vorschläge aus der PZN-Bibliothek, direkt unter dem Namen. Die Auswahl füllt die Zeile. -->
        <div
          v-if="suggestForRow === i && suggestions.length"
          v-fit-keyboard
          class="max-h-72 overflow-y-auto overscroll-contain rounded-box border border-base-300 bg-base-100"
        >
          <ul class="menu menu-sm w-full p-1" role="listbox" :aria-label="`Vorschläge für Medikament ${i + 1}`">
            <li v-for="s in suggestions" :key="s.pzn">
              <button type="button" role="option" class="flex flex-col items-start space-y-0 py-1 text-left" @click="chooseSuggestion(i, s)">
                <span class="font-medium">{{ s.wirkstoff || s.label }}</span>
                <span class="text-xs text-base-content/75">
                  <template v-if="s.staerke">{{ s.staerke }} · </template>PZN {{ s.pzn }}<template v-if="s.wirkstoff && s.label && s.label !== s.wirkstoff"> · {{ s.label }}</template>
                </span>
              </button>
            </li>
          </ul>
          <p v-if="suggestCapped" class="px-3 pb-2 pt-0 text-xs italic text-base-content/75">Viele Treffer — weiter tippen zum Eingrenzen.</p>
        </div>
        <div class="flex gap-2">
          <input class="input input-sm min-w-0 flex-1" :value="r.staerke ?? ''" placeholder="Stärke (z. B. 400 mg)" aria-label="Wirkstärke" @input="markLibraryEdit(i); setRow(i, { staerke: ($event.target as HTMLInputElement).value })" />
          <input class="input input-sm w-28 shrink-0 text-center font-mono" :value="r.dosierung ?? ''" placeholder="1-0-1-0" aria-label="Dosierung" @input="setRow(i, { dosierung: ($event.target as HTMLInputElement).value })" />
        </div>
        <input class="input input-sm w-full" :value="r.kommentar ?? ''" placeholder="Hinweis (z. B. nüchtern)" aria-label="Hinweis" @input="setRow(i, { kommentar: ($event.target as HTMLInputElement).value })" />
        <!-- Zusatz im Medikationsplan: nur eingeschaltete Angaben, anklickbar (keine Auswahlliste). -->
        <div v-if="zeigeBv || zeigeDm" class="space-y-2 pt-1" data-zusatz-fields>
          <ChoiceChips v-if="zeigeBv" label="Blutverdünnung" :options="BV_CHOICES" :model-value="r.blutverduennung ?? ''" @update:model-value="setRowZusatz(i, 'blutverduennung', $event)" />
          <ChoiceChips v-if="zeigeDm" label="Diabetes" :options="DM_CHOICES" :model-value="r.diabetes ?? ''" @update:model-value="setRowZusatz(i, 'diabetes', $event)" />
          <p v-if="zusatzHint(r)" class="text-xs" :class="zusatzHint(r)!.warn ? 'text-warning' : 'text-base-content/75'" data-zusatz-hint>{{ zusatzHint(r)!.text }}</p>
        </div>
      </div>
    </template>

    <!-- Unterer Zurücksetzen-Button (Scan-Fluss/Daumenzone); mb-1 setzt den destruktiven Button von der
         Aktionsleiste ab (Proximity, Apple ≥12pt). Rückfrage macht ihn NN/g-konform (Reset-Ausnahme:
         Formular wird je Einsatz neu gefüllt). -->
    <button v-if="rows.length" type="button" class="btn btn-ghost btn-sm mb-1 min-h-11 self-end text-error" :aria-label="`Alle zurücksetzen: ${label}`" @click="requestRemoveAll">Alle zurücksetzen</button>
    <p v-if="!rows.length" class="text-xs italic text-base-content/75">Noch keine Medikamente erfasst.</p>

    <template #actions>
      <!-- Aktionsleiste: 1 Primaer (manuell) + 1 Sekundaer (Scannen, Kamera-Symbol) -> Auswahl-Sheet.
           Umbrechen statt ueberlaufen (wie bei Kontakte/Aerzte), sonst wird die Seite bei grosser Schrift zu breit. -->
      <div class="flex flex-wrap gap-2" data-aktionsleiste>
        <button type="button" class="btn btn-primary btn-sm h-auto min-h-11 min-w-0 shrink grow gap-1 whitespace-normal py-2 leading-tight" @click="addRow"><span aria-hidden="true">＋</span> Medikament</button>
        <button v-if="medplanScan" type="button" class="btn btn-outline btn-sm h-auto min-h-11 min-w-0 shrink grow gap-2 whitespace-normal py-2 leading-tight" aria-haspopup="dialog" :aria-expanded="scanPickerOpen" @click="scanPickerOpen = true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-5 w-5 shrink-0" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.822 1.316Z" /><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" /></svg>
          Scannen
        </button>
      </div>
      <p v-if="pkgScanMsg" class="text-xs" :class="pkgScanMsg.kind === 'ok' ? 'text-success' : 'text-warning'" role="status" data-package-scan-msg>{{ pkgScanMsg.text }}</p>
    </template>
    </ListSheet>
    </template>

    <!-- BEWAHREN: getippter Freitext ruht (Status ✓/−) -> antippbar zum verlustfreien Zurueckholen. UNTER der Eingabe (Maintainer), wie beim Feld. -->
    <button v-if="preservedText" type="button" class="flex min-h-11 items-center gap-1.5 pl-9 text-left text-sm text-info hover:underline" :title="preservedText" @click="restorePreserved">
      <span aria-hidden="true">✎</span>
      <span>Getippter Text gemerkt — zurückholen</span>
    </button>

    <!-- Scan-Art waehlen: komfortable Tiles (bewusste Wahl, sourced scan-sheet-beauty). daisyUI .modal
         modal-bottom wie MoveToPicker; 56px-Zeilen mit gefasstem Icon-Chip (Theme-Akzent). Teleport, weil ein
         backdrop-blur-Vorfahr des Einsatz-Shells fixed/Modal sonst einsperrt; schliesst VOR der Kamera -> kein z-Konflikt. -->
    <Teleport v-if="scanPickerOpen" to="body">
      <div class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true">
        <div class="modal-box flex flex-col space-y-2 pb-[env(safe-area-inset-bottom)]">
          <h3 class="text-base font-semibold">Scannen</h3>
          <button type="button" class="flex min-h-14 w-full items-center gap-4 rounded-xl bg-base-200 px-3 text-base font-normal transition-colors active:bg-base-300" @click="pickScan('package')">
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" class="h-6 w-6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.822-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.822 1.316Z" /><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" /></svg>
            </span>
            <span class="flex flex-col text-left">
              <span>Packung scannen</span>
              <span class="text-xs text-base-content/75">Eine oder mehrere Packungen nacheinander</span>
            </span>
          </button>
          <button type="button" class="flex min-h-14 w-full items-center gap-4 rounded-xl bg-base-200 px-3 text-base font-normal transition-colors active:bg-base-300" @click="pickScan('plan')">
            <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" class="h-6 w-6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" /></svg>
            </span>
            <span class="flex flex-col text-left">
              <span>Medikationsplan scannen</span>
              <span class="text-xs text-base-content/75">Ganzer Plan mit der Kamera</span>
            </span>
          </button>
          <div class="mt-1 flex justify-end">
            <button type="button" class="btn btn-ghost" @click="scanPickerOpen = false">Abbrechen</button>
          </div>
        </div>
        <button type="button" class="modal-backdrop" aria-label="Abbrechen" @click="scanPickerOpen = false"></button>
      </div>
    </Teleport>

    <!-- Teleport an body: das Vollbild-Overlay (fixed inset-0) wuerde sonst von einem transformierten/
         backdrop-blur-Vorfahren des Einsatz-Shells auf den Inhaltsbereich eingesperrt. -->
    <Teleport v-if="pkgScanOpen && medplanScan" to="body">
      <component :is="medplanScan.packageScanner" :key="pkgScanKey" :known="knownPzn" @decoded="onPackageDecoded" @decoded-many="onPackagesDecoded" @cancel="pkgScanOpen = false" />
    </Teleport>

    <!-- BMP-Plan-Scan + Review (teleportet sich selbst) -->
    <component :is="medplanScan.planSheet" v-if="bmpOpen && medplanScan" @apply="onBmpApply" @close="bmpOpen = false" />

    <!-- Lösch-Rückfrage: Einzelzeile mit Daten oder „alle zurücksetzen" (teleportet sich selbst) -->
    <ConfirmDialog
      v-if="pendingRemove !== null"
      :title="confirmTitle"
      :message="confirmMessage"
      :confirm-label="pendingRemove === 'all' ? 'Alle zurücksetzen' : 'Löschen'"
      @confirm="confirmPendingRemove"
      @cancel="pendingRemove = null"
    />

    <!-- Rückfrage Wirkstoffstärke: kleines BENIGNES Modal (primär „Übernehmen", kein Destruktiv-
         Stil, keine Scharfschalt-Sperre). ESC/Backdrop/„Nein" = nicht übernehmen. -->
    <Teleport v-if="pendingStaerke" to="body">
      <div
        class="modal modal-open"
        role="dialog"
        aria-modal="true"
        aria-label="Wirkstoffstärke übernehmen"
        @keydown.esc="dismissStaerke"
      >
        <div class="modal-box">
          <h3 class="text-base font-semibold">Wirkstoffstärke übernehmen?</h3>
          <p class="pt-2 text-sm text-base-content/75">
            Stärke <span class="font-medium">{{ pendingStaerke.value }}</span> in die Zeile übernehmen?
          </p>
          <div class="modal-action">
            <button type="button" class="btn btn-ghost min-h-12" @click="dismissStaerke">Nein</button>
            <button ref="staerkeConfirmBtn" type="button" class="btn btn-primary min-h-12" @click="applyStaerke">Übernehmen</button>
          </div>
        </div>
        <button type="button" class="modal-backdrop" aria-label="Nein" tabindex="-1" @click="dismissStaerke"></button>
      </div>
    </Teleport>
  </div>
</template>
