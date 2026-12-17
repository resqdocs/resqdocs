<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import CodeScanOverlay from '@/components/CodeScanOverlay.vue'
import { PACKAGE_PROFILE } from '@/medplan/scanProfiles'
import { usePznLibrary } from '@/medications/usePznLibrary'
import { extractPznFromPackageCode, type PackageBarcodeFormat } from '@/medications/packageScan'
import { entryName, type PznEntry } from '@/medications/pznLibrary'
import { PZN_CATEGORIES } from '@/medications/pznCategories'
import { useStorage } from '@/storage/useStorage'
// Generische Loesch-Rueckfrage; liegt bei den Rebuild-Komponenten, ist aber bewusst
// wiederverwendbar (Teleport-Modal, Abbrechen-Fokus, Doppel-Tap-Sperre).
import ConfirmDialog from '@resqdocs/protocol-core-ui/components/ConfirmDialog.vue'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { INFO } from '@resqdocs/protocol-core-ui/terms'
import PznEntryForm from './pzn/PznEntryForm.vue'
import PznEntrySheet from './pzn/PznEntrySheet.vue'
import PznNachtragen from './pzn/PznNachtragen.vue'
import PznNeuDialog from './pzn/PznNeuDialog.vue'
import PznSichernDialog from './pzn/PznSichernDialog.vue'
import { asideFollowsLibrary, asideUnsaved, draftOf, entryTitle, listSub, zusatzListText, zusatzTeileOf, type PznDraft } from './pzn/pznDraft'

/**
 * PZN-Bibliothek als normale Unterseite der Einstellungen (Maintainer 2026-12-08: „das Design passt überhaupt nicht in
 * die vorhandene App“). App-Kopf und Tab-Leiste bleiben; Aufbau wie die Seite Bridge (‹ Einstellungen, Überschrift)
 * und der Tab Vorlagen (weiße Karten auf grauem Grund, Kopfzeile mit Anzahl-Abzeichen, Symbol-Knopf und ＋,
 * umrandete Listeneinträge mit ✎, „Sichern und übernehmen“ wie die Karte „Empfangen“). Keine eigenen Farben.
 *
 * Am Handy eine Liste, Antippen öffnet den Eintrag im Vollbild; ab 640 px (Tablet, Browser) eine Tabelle mit dem
 * Eintrag rechts daneben. Das Suchfeld folgt der Einstellung „Suche in langen Listen“ (settings.optionSearchPosition):
 * oben bleibt es unter dem App-Kopf stehen, unten über der Tab-Leiste und bei offener Tastatur direkt über ihr (die
 * Tab-Leiste ist dann ausgeblendet, keyboard.css). Auf dem Tablet bleibt die Suche oben. Daten unverändert in
 * derselben Datenbank (nativ SQLite, Web Preferences); Liste und Suche laufen seitenweise aus dem Backend, nie die ganze
 * Menge im DOM. Beim Öffnen ruhige Platzhalter, Anzahlen erst, wenn sie bekannt sind (kein „0 Einträge“).
 *
 * Je Eintrag: Wirkstoff, Wirkstärke, Bezeichnung, Kategorie, Bemerkung und der Zusatz im Medikationsplan
 * (Blutverdünnung, Diabetes) als EIGENE Felder, nicht in der Kategorie. Filter „Ohne Wirkstärke“ (Nachtragen der Reihe
 * nach), „Für den Plan markiert“ und Kategorie. Export/Übernehmen im Fenster „Sichern und übernehmen“.
 *
 * IFA/DSGVO: KEINE automatische PZN→Name-Auflösung, kein voreingestelltes Ziel. Netzzugriff nur auf ausdrücklichen
 * Tipp (Übernehmen von einer selbst eingegebenen Adresse, pznUrlImport.ts). Patientenentkoppelte Menge; Sicherung nur
 * lokal. Datenverantwortung: DISCLAIMER.md.
 */
const emit = defineEmits<{ back: [] }>()
const lib = usePznLibrary()
const { settings } = useStorage()
const searchAtTop = computed(() => settings.optionSearchPosition === 'top')

// Ab 640 px Tabelle mit Eintrag daneben (Tablet, Browser).
const wideQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 640px)') : null
const wide = ref(!!wideQuery?.matches)
const onWide = (e: MediaQueryListEvent): void => {
  wide.value = e.matches
}
onMounted(() => wideQuery?.addEventListener('change', onWide))
onUnmounted(() => wideQuery?.removeEventListener('change', onWide))

const PAGE = 100
const entries = ref<PznEntry[]>([])
// null = noch nicht gezählt: dann Platzhalter statt „0“.
const total = ref<number | null>(null)
const missingCount = ref<number | null>(null)
const markedCount = ref<number | null>(null)
const hasMore = ref(false)
const loading = ref(true)
// Lesefehler des Backends: ohne Fehlerzustand wirkte die Bibliothek LEER („Noch keine Einträge.“),
// obwohl die Daten unversehrt auf dem Gerät liegen - wer dann neu importiert oder aufgibt, verliert Arbeit.
const loadError = ref(false)

/** Zahlen mit Tausenderpunkt (206.663). */
const fmt = (n: number): string => n.toLocaleString('de-DE')
const einträge = (n: number): string => `${fmt(n)} ${n === 1 ? 'Eintrag' : 'Einträge'}`

// Suche (gedrosselt), Filter und Reihenfolge laufen SQL-seitig.
const queryInput = ref('')
const query = ref('')
const SEARCH_DEBOUNCE_MS = 160
let queryTimer: ReturnType<typeof setTimeout> | undefined
watch(queryInput, (v) => {
  if (queryTimer) clearTimeout(queryTimer)
  queryTimer = setTimeout(() => (query.value = v), SEARCH_DEBOUNCE_MS)
})
type Filter = 'alle' | 'ohne' | 'plan' | 'kat'
const filter = ref<Filter>('alle')
const category = ref('')
const sort = ref<'name' | 'pzn'>('name')
const filterOpts = computed(() => ({
  missingStaerke: filter.value === 'ohne' || undefined,
  marked: filter.value === 'plan' || undefined,
  category: filter.value === 'kat' && category.value ? category.value : undefined,
}))

async function fetchWindow(offset: number, limit = PAGE): Promise<PznEntry[]> {
  const q = query.value.trim()
  return q
    ? lib.search(q, { offset, limit, sort: sort.value, ...filterOpts.value })
    : lib.page({ offset, limit, sort: sort.value, ...filterOpts.value })
}
async function refreshCounts(): Promise<void> {
  const [n, missing, marked] = await Promise.all([lib.count(), lib.countMissingStaerke(), lib.countMarked()])
  total.value = n
  missingCount.value = missing
  markedCount.value = marked
}
// Zählt jedes Neuladen; ein Auffrischen, das danach fertig wird, verwirft sein Ergebnis (Suche/Filter gehen vor).
let loadGen = 0
async function reload(): Promise<void> {
  loadGen++
  loading.value = true
  try {
    const [first] = await Promise.all([fetchWindow(0), refreshCounts()])
    entries.value = first
    hasMore.value = first.length === PAGE
    loadError.value = false
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}
async function loadMore(): Promise<void> {
  let next: PznEntry[]
  try {
    next = await fetchWindow(entries.value.length)
  } catch {
    loadError.value = true
    return
  }
  const known = new Set(entries.value.map((x) => x.pzn))
  entries.value = [...entries.value, ...next.filter((x) => !known.has(x.pzn))]
  hasMore.value = next.length === PAGE
}
onMounted(reload)
watch([query, filter, category, sort], () => void reload())

// Suchen zeigt die Treffer: Die Karte „Einträge“ rückt an den oberen Rand des Tabs (bei der Suche oben unter das
// stehende Suchfeld). Sonst stünden mit der Suche unten und offener Tastatur nur Überschrift und „Sichern und
// übernehmen“ im Bild, die Treffer darunter. Gerechnet statt scrollIntoView: scroll-margin beachtete WebKit hier nicht.
const entriesCard = ref<HTMLElement | null>(null)
const topSearchBar = ref<HTMLElement | null>(null)
function showListTop(): void {
  const card = entriesCard.value
  const scroller = card?.closest<HTMLElement>('[data-tab-scroll]')
  if (!card || !scroller) return
  const above = (topSearchBar.value?.offsetHeight ?? 0) + 8
  scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - above
}
watch(query, (q, before) => {
  if (q.trim() || before.trim()) showListTop()
})

function pickFilter(f: Filter): void {
  if (f === 'kat') {
    categoryPickerOpen.value = true
    return
  }
  filter.value = f
}
const categoryPickerOpen = ref(false)
function pickCategory(c: string): void {
  categoryPickerOpen.value = false
  category.value = c
  filter.value = c ? 'kat' : 'alle'
}
// Filter als Kacheln wie die Weg-Kacheln der Seite Bridge (gewählt: Rahmen in Textfarbe, nie btn-primary).
const filters = computed(() => [
  { id: 'alle' as const, label: 'Alle', count: total.value },
  { id: 'ohne' as const, label: 'Ohne Wirkstärke', count: missingCount.value },
  { id: 'plan' as const, label: 'Für den Plan markiert', count: markedCount.value },
  { id: 'kat' as const, label: 'Kategorie', sub: filter.value === 'kat' && category.value ? category.value : 'alle' },
])
const tileClass = (on: boolean): string =>
  `flex min-h-14 w-full min-w-0 flex-col items-start justify-center rounded-xl px-3 py-2 text-left ${on ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'}`
const resultText = computed(() => {
  if (loading.value && !entries.value.length) return ''
  if (!query.value.trim() && filter.value === 'alle') return 'Alle Einträge'
  if (!entries.value.length) return 'Keine Treffer'
  return hasMore.value ? `Mehr als ${fmt(entries.value.length)} Treffer` : `${fmt(entries.value.length)} Treffer`
})
// Hinweis „ohne Wirkstärke“ nur, solange es überschaubar ist; sonst über den Filter (dort steht „der Reihe nach“).
const NACHTRAGEN_HINWEIS_MAX = 50
const showNachtragenHint = computed(() => filter.value !== 'ohne' && !!missingCount.value && missingCount.value <= NACHTRAGEN_HINWEIS_MAX)

// Kurze Rückmeldung (gespeichert, gelöscht …), verschwindet von selbst.
const status = ref<string | null>(null)
const error = ref<string | null>(null)
let statusTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string): void {
  status.value = text
  if (statusTimer) clearTimeout(statusTimer)
  statusTimer = setTimeout(() => (status.value = null), 3000)
}
onUnmounted(() => {
  if (queryTimer) clearTimeout(queryTimer)
  if (statusTimer) clearTimeout(statusTimer)
})

// --- Eintrag öffnen: Handy Vollbild, Tablet rechts neben der Tabelle -------------------------------------------
const sheet = ref<{ entry: PznEntry; isNew: boolean } | null>(null) // Handy
const aside = ref<{ entry: PznEntry; isNew: boolean } | null>(null) // Tablet
const asideStart = ref<PznDraft>(draftOf(null))
const asideDraft = ref<PznDraft>(draftOf(null))
const asideDirty = computed(() => asideUnsaved(aside.value, asideDraft.value, asideStart.value))
// Rückfrage „Änderungen verwerfen?“: beim Wechsel des Eintrags und beim Verlassen der Seite; Verwerfen führt aus,
// „Speichern“ speichert wie der Knopf rechts und führt dann aus (Maintainer 2026-12-09).
const pendingSwitch = ref<(() => void) | null>(null)
/** Seite verlassen („‹ Einstellungen“, Zurück von Android, Wischen von iOS über SettingsTab): Ist rechts etwas
 *  ungespeichert, erst dieselbe Rückfrage wie beim Wechsel des Eintrags, sonst ginge es ohne Hinweis verloren. */
function requestBack(): void {
  if (wide.value && asideDirty.value) pendingSwitch.value = () => emit('back')
  else emit('back')
}
defineExpose({ requestBack })
function showInAside(entry: PznEntry, isNew: boolean): void {
  const go = (): void => {
    aside.value = { entry, isNew }
    asideStart.value = draftOf(entry)
    asideDraft.value = draftOf(entry)
  }
  if (asideDirty.value && aside.value?.entry.pzn !== entry.pzn) pendingSwitch.value = go
  else go()
}
function openEntry(e: PznEntry, isNew = false): void {
  error.value = null
  if (wide.value) showInAside(e, isNew)
  else sheet.value = { entry: e, isNew }
}
// Tablet: der erste Eintrag steht rechts, solange nichts gewählt ist (wie im Entwurf).
watch(entries, (list) => {
  if (wide.value && !aside.value && list[0]) showInAside(list[0], false)
})
watch(wide, (w) => {
  if (w && sheet.value) {
    showInAside(sheet.value.entry, sheet.value.isNew)
    sheet.value = null
  }
})

const emptyEntry = (pzn: string): PznEntry => ({ pzn, wirkstoff: '', staerke: '', label: '', category: '', note: '', blutverduennung: '', diabetes: '' })
/** Packung gescannt oder PZN eingetippt: vorhandenen Eintrag öffnen, sonst einen neuen. */
async function openByPzn(pzn: string): Promise<void> {
  neuOpen.value = false
  const e = await lib.entry(pzn)
  if (e) say(`PZN ${pzn} ist schon in deiner Bibliothek.`)
  openEntry(e ?? emptyEntry(pzn), !e)
}

async function saveDraft(entry: PznEntry, draft: PznDraft, isNew: boolean): Promise<boolean> {
  try {
    const res = await lib.upsert(entry.pzn, draft)
    if (res === 'invalid') {
      error.value = 'Ungültige PZN.'
      return false
    }
  } catch (err) {
    error.value = `Speichern fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
    return false
  }
  const saved = (await lib.entry(entry.pzn)) ?? { ...entry, ...draft }
  if (isNew) await reload()
  else {
    entries.value = entries.value.map((x) => (x.pzn === saved.pzn ? saved : x))
    void refreshCounts()
  }
  say(isNew ? `PZN ${entry.pzn} gespeichert.` : `${entryTitle(saved)} gespeichert.`)
  return true
}
async function onSheetSave(draft: PznDraft): Promise<void> {
  const s = sheet.value
  if (s && (await saveDraft(s.entry, draft, s.isNew))) sheet.value = null
}
async function onAsideSave(): Promise<boolean> {
  const a = aside.value
  if (!a) return false
  if (!(await saveDraft(a.entry, asideDraft.value, a.isNew))) return false
  const saved = (await lib.entry(a.entry.pzn)) ?? a.entry
  aside.value = { entry: saved, isNew: false }
  asideStart.value = draftOf(saved)
  asideDraft.value = draftOf(saved)
  return true
}
function confirmSwitch(): void {
  const go = pendingSwitch.value
  pendingSwitch.value = null
  go?.()
}
/** „Speichern“ in der Rückfrage: wie der Speichern-Knopf rechts (gleiche Prüfung); scheitert sie, bleibt der Eintrag
 *  offen und die Meldung steht unter der Suche, sonst geht es weiter wie gewünscht. */
async function saveAndSwitch(): Promise<void> {
  const go = pendingSwitch.value
  pendingSwitch.value = null
  error.value = null
  if (await onAsideSave()) go?.()
}
function onAsideDiscard(): void {
  if (!aside.value) return
  if (aside.value.isNew) aside.value = null
  else asideDraft.value = { ...asideStart.value }
}

// --- Änderungen von außerhalb der Seite ------------------------------------------------------------------------
// Die Seite bleibt beim Wechsel des Tabs gemountet (v-show in App.vue) und lud sonst nur beim Öffnen und bei Suche,
// Filter oder Reihenfolge. Ein Zusatz, den man im Einsatz über den Knopf an der Medikamenten-Karte in die Bibliothek
// übernimmt, fehlte deshalb bis zum erneuten Öffnen („Für den Plan markiert 0“). Jetzt hört sie auf das
// Änderungs-Signal der Bibliothek und frischt Liste, Zähler und den Eintrag rechts auf: ohne Platzhalter, mit so vielen
// Einträgen wie schon geladen (die Position bleibt), und ohne ungespeicherte Änderungen rechts zu überschreiben.
async function refreshInPlace(): Promise<void> {
  const gen = loadGen
  const limit = Math.max(PAGE, entries.value.length)
  try {
    const [list] = await Promise.all([fetchWindow(0, limit), refreshCounts()])
    if (gen !== loadGen) return
    entries.value = list
    hasMore.value = list.length === limit
    loadError.value = false
  } catch {
    if (gen === loadGen) loadError.value = true
    return
  }
  const a = aside.value
  if (!a || !asideFollowsLibrary(a, asideDraft.value, asideStart.value)) return
  const fresh = await lib.entry(a.entry.pzn)
  // Inzwischen anderer Eintrag gewählt oder rechts etwas geändert: so lassen.
  if (!fresh || aside.value !== a || !asideFollowsLibrary(a, asideDraft.value, asideStart.value)) return
  aside.value = { entry: fresh, isNew: false }
  asideStart.value = draftOf(fresh)
  asideDraft.value = draftOf(fresh)
}
let changeTimer: ReturnType<typeof setTimeout> | undefined
const stopLibraryListener = lib.onChange(() => {
  // Mehrere Schreibvorgänge kurz hintereinander (Übernahme, Nachtragen) ergeben ein Auffrischen.
  if (changeTimer) clearTimeout(changeTimer)
  changeTimer = setTimeout(() => void refreshInPlace(), 50)
})
onUnmounted(() => {
  stopLibraryListener()
  if (changeTimer) clearTimeout(changeTimer)
})

// --- Löschen mit Rückfrage (kuratierte Einträge sind Arbeit) ---------------------------------------------------
const pendingDelete = ref<PznEntry | null>(null)
function requestDeleteOpen(): void {
  pendingDelete.value = sheet.value?.entry ?? aside.value?.entry ?? null
}
async function confirmDelete(): Promise<void> {
  const e = pendingDelete.value
  pendingDelete.value = null
  if (!e) return
  try {
    await lib.remove(e.pzn) // erst die DB - Buchfuehrung nur im Erfolgsfall
  } catch (err) {
    error.value = `Löschen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
    return
  }
  if (sheet.value?.entry.pzn === e.pzn) sheet.value = null
  if (aside.value?.entry.pzn === e.pzn) aside.value = null
  entries.value = entries.value.filter((x) => x.pzn !== e.pzn)
  void refreshCounts()
  say(`PZN ${e.pzn} gelöscht.`)
}

// --- Neu, Scannen, Nachtragen, Sichern ------------------------------------------------------------------------
const neuOpen = ref(false)
const scanning = ref(false)
// Jeder Tipp auf den Scan-Knopf ist ein neuer Scan (neuer Schlüssel = Overlay neu eingehängt), auch wenn das vorige
// Overlay noch offen steht, weil der Scanner nie geantwortet hat.
const scanKey = ref(0)
function startScan(): void {
  neuOpen.value = false
  scanKey.value++
  scanning.value = true
}
async function onScanDecoded(p: { text: string; format: PackageBarcodeFormat }): Promise<void> {
  scanning.value = false
  const pzn = extractPznFromPackageCode(p.text, p.format)
  if (!pzn) {
    error.value = 'Keine PZN im Packungscode gefunden.'
    return
  }
  await openByPzn(pzn)
}
const nachtragenOpen = ref(false)
function closeNachtragen(changed: boolean): void {
  nachtragenOpen.value = false
  if (changed) void reload()
}
const sichernOpen = ref(false)

// Gesamte Bibliothek löschen — nur mit Tipp-Bestätigung „LÖSCHEN" (irreversibel).
const deleteOpen = ref(false)
const deleteConfirm = ref('')
const canDelete = computed(() => deleteConfirm.value.trim() === 'LÖSCHEN')
function openDeleteAll(): void {
  sichernOpen.value = false
  deleteConfirm.value = ''
  deleteOpen.value = true
}
async function deleteAll(): Promise<void> {
  if (!canDelete.value) return
  await lib.clear()
  deleteOpen.value = false
  deleteConfirm.value = ''
  sheet.value = null
  aside.value = null
  say('Gesamte Bibliothek gelöscht.')
  await reload()
}
</script>

<template>
  <!-- Ab 640 px nutzt die Seite die ganze Breite des Tabs (Tabelle und Eintrag nebeneinander), sonst die Spalte
       der Einstellungen. Der Abstand zum Rand bleibt der des Tabs; 1rem Luft für eine Bildlaufleiste. -->
  <div class="space-y-4 sm:mx-[calc((100%-min(100vw-3rem,80rem))/2)] md:mx-[calc((100%-min(100vw-4rem,80rem))/2)]" data-pzn-page>
    <div class="space-y-3">
      <button type="button" class="btn btn-ghost btn-sm -ml-2 min-h-11 gap-1 px-2" data-pzn-back @click="requestBack">
        <span aria-hidden="true">‹</span> Einstellungen
      </button>
      <div class="space-y-1">
        <h2 class="text-[22px] font-bold leading-tight">PZN-Bibliothek</h2>
        <!-- Anzahl erst, wenn gezählt; bis dahin ein Platzhalter in derselben Höhe (kein Springen, kein „0“). -->
        <p class="flex min-h-5 items-center text-sm text-base-content/75" data-pzn-count>
          <template v-if="total !== null">{{ einträge(total) }} · lokal, eigene Bezeichnungen</template>
          <span v-else class="skeleton h-3.5 w-44" aria-hidden="true"></span>
        </p>
      </div>
    </div>

    <div v-if="loadError" role="alert" class="alert alert-warning text-sm" data-pzn-load-error>
      <span class="min-w-0 flex-1">Die Bibliothek ist gerade nicht lesbar. Deine Einträge sind nicht gelöscht.</span>
      <button class="btn btn-sm min-h-11" type="button" :disabled="loading" @click="reload">Erneut versuchen</button>
    </div>

    <!-- Hinweis wie die Navi-Zeilen der Einstellungen: nur bei überschaubarer Zahl. -->
    <button
      v-if="showNachtragenHint && missingCount"
      type="button"
      class="card w-full bg-base-100 text-left shadow transition hover:bg-base-200"
      data-pzn-nachtragen-open
      @click="nachtragenOpen = true"
    >
      <div class="card-body flex-row items-center gap-3 p-4">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-6 shrink-0 text-base-content/75" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
        <div class="min-w-0 flex-1 space-y-0.5">
          <span class="block font-medium">{{ einträge(missingCount) }} ohne Wirkstärke</span>
          <span class="block text-xs text-base-content/75">Der Reihe nach nachtragen</span>
        </div>
        <span class="text-base-content/75" aria-hidden="true">›</span>
      </div>
    </button>

    <!-- Sichern und übernehmen: Karte wie „Empfangen“ im Tab Vorlagen. -->
    <div class="card border border-base-300 bg-base-100" data-pzn-sichern-card>
      <div class="card-body gap-0 space-y-2 p-4">
        <h3 class="font-semibold">Sichern und übernehmen</h3>
        <p class="text-xs text-base-content/75">Als Datei exportieren, aus Datei oder von Adresse übernehmen.</p>
        <button type="button" class="btn btn-outline btn-sm min-h-11 w-full gap-2" data-pzn-sichern-open @click="sichernOpen = true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-5 shrink-0" aria-hidden="true"><path d="M12 3v12" /><path d="M8 11l4 4 4-4" /><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></svg>
          Sichern und übernehmen
        </button>
      </div>
    </div>

    <!-- Suche oben (Einstellung, Tablet immer): bleibt unter dem App-Kopf stehen. -->
    <div v-if="wide || searchAtTop" ref="topSearchBar" class="sticky top-0 z-[2] -mx-4 bg-base-200 px-4 py-2 md:-mx-6 md:px-6">
      <label v-if="wide || searchAtTop" class="input flex w-full items-center gap-2" data-pzn-search="top">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5 shrink-0 text-base-content/75" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></svg>
        <input v-model="queryInput" type="search" class="min-w-0 flex-1 text-base" placeholder="Wirkstoff, Name oder PZN" aria-label="PZN-Bibliothek durchsuchen" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" />
      </label>
    </div>

    <div class="flex items-start gap-4">
      <!-- Einträge: Karte wie „Textvorlagen“ (Kopf mit Anzahl, Packung scannen, ＋). -->
      <section ref="entriesCard" class="card min-w-0 flex-1 bg-base-100 shadow" aria-labelledby="pzn-eintraege-titel" data-pzn-entries>
        <div class="card-body gap-0 space-y-3 p-4">
          <div class="flex items-center gap-2">
            <h3 id="pzn-eintraege-titel" class="font-semibold">Einträge</h3>
            <InfoTip :info="INFO.pznLibrary" />
            <span v-if="total" class="badge badge-neutral badge-sm" data-pzn-badge>{{ fmt(total) }}</span>
            <button class="btn btn-ghost btn-sm ml-auto min-h-11 min-w-11 px-1.5" type="button" aria-label="Packung scannen" title="Packung scannen" data-pzn-scan @click="startScan">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-5" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 8.25V6A2.25 2.25 0 0 1 6 3.75h2.25M15.75 3.75H18A2.25 2.25 0 0 1 20.25 6v2.25M20.25 15.75V18A2.25 2.25 0 0 1 18 20.25h-2.25M8.25 20.25H6A2.25 2.25 0 0 1 3.75 18v-2.25" />
                <path stroke-linecap="round" d="M7.5 12h9" />
              </svg>
            </button>
            <button class="btn btn-primary btn-sm min-h-11 min-w-11 px-1.5" type="button" aria-label="Neuer Eintrag" title="Neuer Eintrag" data-pzn-neu-open @click="neuOpen = true"><span class="text-lg leading-none" aria-hidden="true">＋</span></button>
          </div>

          <p v-if="status" class="text-xs text-success" role="status" data-pzn-status>{{ status }}</p>
          <p v-if="error" class="text-xs text-error" role="alert">{{ error }}</p>

          <div class="grid grid-cols-2 gap-2 lg:grid-cols-4" role="group" aria-label="Filter" data-pzn-filter>
            <button
              v-for="f in filters"
              :key="f.id"
              type="button"
              :class="tileClass(filter === f.id)"
              :aria-pressed="filter === f.id"
              :data-pzn-chip="f.id"
              @click="pickFilter(f.id)"
            >
              <span class="block w-full text-sm font-semibold leading-tight">{{ f.label }}</span>
              <span v-if="f.id === 'kat'" class="flex w-full items-center gap-1 text-xs text-base-content/75"><span class="min-w-0 truncate">{{ f.sub }}</span><span aria-hidden="true">▾</span></span>
              <span v-else-if="f.count !== null" class="block text-xs text-base-content/75">{{ fmt(f.count ?? 0) }}</span>
              <span v-else class="skeleton mt-1 h-3 w-12" aria-hidden="true"></span>
            </button>
          </div>

          <div class="flex min-h-11 items-center justify-between gap-2 text-xs text-base-content/75">
            <span role="status">{{ resultText }}</span>
            <button v-if="!wide" type="button" class="btn btn-ghost btn-sm -mr-2 min-h-11 px-2 text-xs! font-normal" data-pzn-sort @click="sort = sort === 'name' ? 'pzn' : 'name'">Sortiert: {{ sort === 'name' ? 'Wirkstoff' : 'PZN' }} ⇅</button>
          </div>

          <!-- Gefiltert „Ohne Wirkstärke“: hier geht es der Reihe nach weiter, egal wie viele es sind. -->
          <button v-if="filter === 'ohne' && missingCount" type="button" class="btn btn-outline btn-sm min-h-11 w-full gap-2" data-pzn-nachtragen-open @click="nachtragenOpen = true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-5 shrink-0" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
            Der Reihe nach nachtragen
          </button>

          <!-- Beim ersten Laden: Platzhalter-Zeilen in der Form der Einträge. -->
          <div v-if="loading && !entries.length && !loadError" class="space-y-2" aria-hidden="true" data-pzn-skeleton>
            <div v-for="i in 6" :key="i" class="flex min-h-14 items-center rounded-xl border border-base-300 px-3 py-2 shadow-sm">
              <div class="w-full space-y-2">
                <div class="skeleton h-3.5" :class="i % 2 ? 'w-3/4' : 'w-1/2'"></div>
                <div class="skeleton h-3 w-1/3"></div>
              </div>
            </div>
          </div>

          <!-- Handy: Einträge wie die Textvorlagen, Antippen öffnet den Eintrag im Vollbild -->
          <ul v-else-if="!wide && entries.length" class="space-y-2" data-pzn-list>
            <li v-for="e in entries" :key="e.pzn">
              <button
                type="button"
                class="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-base-300 bg-base-100 px-3 py-2 text-left shadow-sm active:bg-base-200"
                :aria-label="`${entryTitle(e)} bearbeiten`"
                @click="openEntry(e)"
              >
                <span class="min-w-0 flex-1 space-y-0.5">
                  <span class="block truncate text-sm">
                    <span class="font-medium">{{ entryName(e) || `PZN ${e.pzn}` }}</span>
                    <span v-if="e.staerke" class="ml-1 text-base-content/75">{{ e.staerke }}</span>
                    <span v-else class="ml-1 text-xs text-warning" data-pzn-staerke-fehlt>· Stärke fehlt</span>
                  </span>
                  <span class="flex min-w-0 items-center gap-1.5">
                    <span class="min-w-0 truncate text-xs text-base-content/75">{{ listSub(e) }}</span>
                    <span v-if="e.category" class="badge badge-ghost badge-sm min-w-0 max-w-40 shrink justify-start" data-pzn-category><span class="truncate">{{ e.category }}</span></span>
                  </span>
                  <span v-if="zusatzListText(e)" class="flex min-w-0 items-center gap-1.5 text-xs" data-pzn-zusatz-line>
                    <span v-for="t in zusatzTeileOf(e)" :key="t.kind" class="size-2 shrink-0 rounded-full" :class="t.kind === 'bv' ? 'bg-error' : 'bg-info'" aria-hidden="true"></span>
                    <span class="min-w-0 truncate">{{ zusatzListText(e) }}</span>
                  </span>
                </span>
                <span class="shrink-0 text-base-content/75" aria-hidden="true">✎</span>
              </button>
            </li>
          </ul>

          <!-- Ab 640 px: Tabelle; Antippen zeigt den Eintrag rechts -->
          <div v-else-if="wide && entries.length" class="overflow-x-auto rounded-xl border border-base-300">
            <table class="table table-sm text-sm" data-pzn-table>
              <thead>
                <tr>
                  <th scope="col"><button type="button" class="min-h-11 font-semibold" :aria-pressed="sort === 'pzn'" @click="sort = 'pzn'">PZN{{ sort === 'pzn' ? ' ▲' : '' }}</button></th>
                  <th scope="col"><button type="button" class="min-h-11 font-semibold" :aria-pressed="sort === 'name'" @click="sort = 'name'">Wirkstoff{{ sort === 'name' ? ' ▲' : '' }}</button></th>
                  <th scope="col">Stärke</th>
                  <th scope="col">Bezeichnung</th>
                  <th scope="col">Kategorie</th>
                  <th scope="col">Zusatz im Plan</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="e in entries"
                  :key="e.pzn"
                  tabindex="0"
                  class="cursor-pointer hover:bg-base-200"
                  :class="aside?.entry.pzn === e.pzn ? 'bg-base-200' : ''"
                  :aria-selected="aside?.entry.pzn === e.pzn"
                  @click="openEntry(e)"
                  @keydown.enter="openEntry(e)"
                >
                  <td class="font-mono whitespace-nowrap">{{ e.pzn }}</td>
                  <!-- Lange Namen höchstens zwei Zeilen; ganz steht der Eintrag rechts. -->
                  <td class="font-medium"><span class="line-clamp-2 min-w-32">{{ entryName(e) }}</span></td>
                  <td class="whitespace-nowrap"><span v-if="e.staerke">{{ e.staerke }}</span><span v-else class="text-xs text-warning">fehlt</span></td>
                  <td><span class="line-clamp-2 min-w-32">{{ e.label }}</span></td>
                  <td>{{ e.category }}</td>
                  <td data-pzn-zusatz-cell>{{ zusatzTeileOf(e).map((t) => t.text).join(', ') || '–' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-else-if="!loadError && (query.trim() || filter !== 'alle')" class="px-1 py-1 text-sm text-base-content/75">Nichts gefunden.</p>
          <p v-else-if="!loadError" class="px-1 py-1 text-sm text-base-content/75">Noch keine Einträge. Lege einen an oder scanne eine Packung.</p>

          <button v-if="hasMore" type="button" class="btn btn-outline btn-sm min-h-11 w-full" @click="loadMore">Weitere {{ PAGE }} laden</button>
        </div>
      </section>

      <!-- Tablet: Eintrag rechts neben der Tabelle, bleibt beim Scrollen unter der Suche stehen -->
      <aside v-if="wide" class="card sticky top-[4.5rem] max-h-[calc(100dvh-13rem)] w-[min(22rem,40%)] shrink-0 overflow-hidden bg-base-100 shadow" aria-label="Eintrag" data-pzn-aside>
        <template v-if="aside">
          <div class="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
            <h3 class="text-lg font-bold leading-tight">{{ aside.isNew ? 'Neuer Eintrag' : entryTitle({ pzn: aside.entry.pzn, ...asideDraft }) }}</h3>
            <PznEntryForm v-model="asideDraft" :pzn="aside.entry.pzn" />
            <button v-if="!aside.isNew" type="button" class="btn btn-ghost btn-sm min-h-11 px-1 text-error" @click="pendingDelete = aside.entry">Eintrag löschen</button>
          </div>
          <div class="kb-sticky flex shrink-0 gap-2 border-t border-base-300 p-3">
            <button type="button" class="btn btn-ghost min-h-11 flex-1" :disabled="!asideDirty" @click="onAsideDiscard">Verwerfen</button>
            <button type="button" class="btn btn-primary min-h-11 flex-1" :disabled="!asideDirty" data-pzn-aside-save @click="onAsideSave">Speichern</button>
          </div>
        </template>
        <p v-else class="p-4 text-sm text-base-content/75">Eintrag in der Tabelle antippen.</p>
      </aside>
    </div>

    <!-- Handy, Suche unten (Standard): bleibt über der Tab-Leiste stehen, bei offener Tastatur direkt über ihr. -->
    <!-- -bottom-4: der Tab-Bereich hat unten 1rem Innenabstand; ohne liefen Einträge unter der Suche durch. -->
    <div v-if="!wide && !searchAtTop" class="sticky -bottom-4 z-[2] -mx-4 -mb-4 border-t border-base-300 bg-base-200 px-4 py-2" data-pzn-foot>
      <label v-if="!searchAtTop" class="input flex w-full items-center gap-2" data-pzn-search="bottom">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5 shrink-0 text-base-content/75" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></svg>
        <input v-model="queryInput" type="search" class="min-w-0 flex-1 text-base" placeholder="Wirkstoff, Name oder PZN" aria-label="PZN-Bibliothek durchsuchen" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" @focus="showListTop" />
      </label>
    </div>
  </div>

  <Teleport to="body">
    <PznEntrySheet v-if="sheet" :key="sheet.entry.pzn" :entry="sheet.entry" :is-new="sheet.isNew" @save="onSheetSave" @close="sheet = null" @delete="requestDeleteOpen" />
    <PznNachtragen v-if="nachtragenOpen" @close="closeNachtragen" />
    <PznNeuDialog v-if="neuOpen" @scan="startScan" @pzn="openByPzn" @close="neuOpen = false" />
    <PznSichernDialog v-if="sichernOpen" :total="total ?? 0" @close="sichernOpen = false" @imported="reload" @delete-all="openDeleteAll" />
    <CodeScanOverlay v-if="scanning" :key="scanKey" :profile="PACKAGE_PROFILE" @decoded="onScanDecoded" @cancel="scanning = false" />

    <!-- Kategorie wählen (Filter): Fenster von unten wie die Fenster der Seite Bridge -->
    <div v-if="categoryPickerOpen" class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" aria-label="Kategorie" data-pzn-category-picker>
      <div class="modal-box relative max-h-[92vh] space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-lg font-bold leading-tight">Kategorie</h3>
          <button type="button" class="btn btn-ghost btn-circle -mr-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Schließen" data-back-close @click="categoryPickerOpen = false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div class="overflow-hidden rounded-box border border-base-300">
          <button type="button" class="flex min-h-12 w-full items-center gap-3 border-b border-base-300 px-4 text-left" :aria-pressed="filter !== 'kat'" @click="pickCategory('')">
            <span class="flex-1">Alle Kategorien</span><span v-if="filter !== 'kat'" class="text-base-content" aria-hidden="true">✓</span>
          </button>
          <button v-for="(c, i) in PZN_CATEGORIES" :key="c" type="button" class="flex min-h-12 w-full items-center gap-3 px-4 text-left" :class="i < PZN_CATEGORIES.length - 1 ? 'border-b border-base-300' : ''" :aria-pressed="filter === 'kat' && category === c" @click="pickCategory(c)">
            <span class="flex-1">{{ c }}</span><span v-if="filter === 'kat' && category === c" aria-hidden="true">✓</span>
          </button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" tabindex="-1" @click="categoryPickerOpen = false"></button>
    </div>

    <!-- Gesamte Bibliothek löschen: irreversibel, nur mit Tipp-Bestätigung „LÖSCHEN“ -->
    <div v-if="deleteOpen" class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" aria-label="Gesamte Bibliothek löschen" data-pzn-delete-all>
      <div class="modal-box space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <h3 class="text-lg font-bold leading-tight">Gesamte Bibliothek löschen?</h3>
        <p class="text-sm">Löscht <strong>alle {{ einträge(total ?? 0) }}</strong> unwiderruflich. Zum Bestätigen <strong>LÖSCHEN</strong> eintippen.</p>
        <input v-model="deleteConfirm" type="text" placeholder="LÖSCHEN" class="input w-full" aria-label="Zum Bestätigen LÖSCHEN eintippen" autocomplete="off" @keyup.enter="deleteAll" />
        <div class="modal-action">
          <button class="btn btn-ghost min-h-12" type="button" data-back-close @click="deleteOpen = false; deleteConfirm = ''">Abbrechen</button>
          <button class="btn btn-error min-h-12" type="button" :disabled="!canDelete" data-haptic="confirmDelete" @click="deleteAll">Endgültig löschen</button>
        </div>
      </div>
    </div>

    <!-- Einzelnen Eintrag löschen -->
    <ConfirmDialog
      v-if="pendingDelete"
      :title="`PZN ${pendingDelete.pzn} löschen?`"
      :message="[entryName(pendingDelete), 'Das lässt sich nicht rückgängig machen.'].filter(Boolean).join(' – ')"
      confirm-label="Löschen"
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
    <!-- Tablet: anderen Eintrag wählen oder die Seite verlassen, obwohl rechts noch etwas geändert ist -->
    <ConfirmDialog
      v-if="pendingSwitch"
      title="Änderungen verwerfen?"
      message="Die Änderungen am Eintrag rechts sind noch nicht gespeichert."
      confirm-label="Verwerfen"
      alt-label="Speichern"
      @confirm="confirmSwitch"
      @cancel="pendingSwitch = null"
      @alt="saveAndSwitch"
    />
  </Teleport>
</template>
