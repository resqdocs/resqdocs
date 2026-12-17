<script setup lang="ts">
/**
 * Vorlagen-Bibliothek im Editor (Slice 3, Redesign librarybar-mobile-redesign).
 * SCHMAL-SCREEN-FIRST: vertikale Liste (eine Zeile pro Vorlage, aktive markiert) statt horizontaler
 * Chips - die Auswahl gehoert nicht hinter Horizontal-Scroll (NN/g). Pro-Vorlage-Aktionen liegen in
 * einem Kebab (⋮) -> Bottom-Sheet (kein Cut-off, grosse Touch-Ziele; Material/GOV.UK: ueberlaufende
 * Button-Zeile ins Menu kollabieren). Import/Export (TemplateIO) sitzt hinter „Daten" (Progressive
 * Disclosure: seltene Utility-Aktion). Bibliotheks-Ops/Persistenz unveraendert; Vorlagenwechsel ueber
 * die Tree-API (selectProtocol), damit selectedId (EditorView) mitgesetzt wird.
 */
import { ref, computed, nextTick, watch } from 'vue'
import { useProtocolTree } from '@resqdocs/protocol-core-ui/useProtocolTree'
import { templateLabel } from '@resqdocs/protocol-core-ui/nodeLabel'
import { useTreeEditor } from '@resqdocs/protocol-core-ui/treeEditor'
import { useStorage } from '@/storage/useStorage'
import SaveStatusBadge from './SaveStatusBadge.vue'
import TemplateIO from './TemplateIO.vue'
import { incomingOpen } from '@/composables/useIncomingOpen'
import { pendingImport } from '@/composables/useImportChoice'

// navigate (Handy): Die Liste ist die Startseite des Tabs, ein Tipp auf eine Zeile öffnet die Vorlage als eigene
// Seite (open). Dann gibt es kein Häkchen und keine Hervorhebung: Die Zeile führt weiter, sie wählt nichts aus.
// hideList: Die Gruppe „Protokollvorlagen“ im Tab Vorlagen ist zugeklappt (Maintainer 2026-12-16). Die Liste verschwindet,
// die Fenster (Empfangen, Import, Aktionen) bleiben eingehängt, damit eingehende Links und Dateien ankommen.
const props = defineProps<{ navigate?: boolean; hideList?: boolean }>()
const emit = defineEmits<{ open: [id: string]; picked: [id: string] }>()

const tree = useProtocolTree()
const editor = useTreeEditor()
const storage = useStorage()
const protocols = tree.protocols
const editorActiveId = tree.editorActiveId

const active = computed(() => protocols.value.find((p) => p.id === editorActiveId.value) ?? protocols.value[0])
const activeTitle = computed(() => (active.value ? templateLabel(active.value) : ''))
const activeIndex = computed(() => protocols.value.findIndex((p) => p.id === active.value?.id))
const isFirst = computed(() => activeIndex.value <= 0)
const isLast = computed(() => activeIndex.value >= protocols.value.length - 1)

function switchTo(id: string): void {
  if (id !== editorActiveId.value) editor.selectProtocol(id)
}
function pick(id: string): void {
  switchTo(id)
  if (props.navigate) emit('open', id)
  else emit('picked', id)
}

// --- Inline-Rename (Modus-Feedback: abweichender Hintergrund) ---
const renamingId = ref<string | null>(null)
const draftTitle = ref('')
const renameInput = ref<HTMLInputElement | null>(null)
function setRenameRef(el: unknown): void {
  if (el) renameInput.value = el as HTMLInputElement
}
function startRename(id: string): void {
  renamingId.value = id
  draftTitle.value = protocols.value.find((p) => p.id === id)?.title ?? ''
  void nextTick(() => renameInput.value?.focus())
}
function commitRename(id: string): void {
  if (renamingId.value !== id) return // nach Esc/Wechsel kein blur-Commit
  const t = draftTitle.value.trim()
  if (t) tree.rename(id, t) // leerer Titel -> verwerfen, alter Name bleibt
  renamingId.value = null
}
function cancelRename(): void {
  renamingId.value = null
}
// Vorlagenwechsel (auch extern) beendet ein offenes Rename. Sync, damit onAdd direkt danach
// startRename() setzen kann, ohne dass der Watch es wieder loescht.
watch(editorActiveId, () => {
  renamingId.value = null
}, { flush: 'sync' })

// --- CRUD ---
function onAdd(): void {
  const p = tree.addProtocol('Neue Protokollvorlage')
  editor.selectProtocol(p.id)
  startRename(p.id) // sofort umbenennbar
}
function onDuplicate(): void {
  const copy = tree.duplicate(editorActiveId.value)
  if (copy) editor.selectProtocol(copy.id)
}
const showDelete = ref(false)
function confirmDelete(): void {
  tree.removeProtocol(editorActiveId.value)
  editor.selectProtocol(editorActiveId.value) // auf die neue aktive Wurzel
  // verwaiste Standard-/Last-ids aus den Settings bereinigen (zeigen sonst auf eine geloeschte Vorlage)
  const ids = new Set(protocols.value.map((p) => p.id))
  if (storage.settings.defaultProtocolId && !ids.has(storage.settings.defaultProtocolId)) void storage.saveSettings({ defaultProtocolId: null })
  if (storage.settings.lastSelectedProtocolId && !ids.has(storage.settings.lastSelectedProtocolId)) void storage.saveSettings({ lastSelectedProtocolId: null })
  showDelete.value = false
}

// --- Aktions-Sheet (Kebab) ---
// Variante a: Kebab setzt die Vorlage aktiv -> alle Ops bleiben 1:1 auf editorActiveId.
const sheetOpen = ref(false)
function openSheet(id: string): void {
  switchTo(id)
  sheetOpen.value = true
}
function sheetRename(): void {
  sheetOpen.value = false
  startRename(editorActiveId.value)
}
function sheetDuplicate(): void {
  sheetOpen.value = false
  onDuplicate()
}
// PRO-VORLAGE (wirkt auf DIESE Vorlage): „Teilen" = verschluesselter Link/QR (sichtbares Zeilen-Icon),
// „Als Datei exportieren" = Datei/JSON (Kebab). Beide oeffnen das Daten-Blatt FOKUSSIERT auf ihren
// Abschnitt — sauber getrennt (Teilen zeigt nie Datei-Kram und umgekehrt).
async function rowShare(id: string): Promise<void> {
  switchTo(id) // die getippte Zeile aktiv setzen -> TemplateIO teilt genau diese Protokollvorlage
  dataKind.value = 'export'
  dataOpen.value = true
  await nextTick()
  dataIo.value?.openShare()
}
async function sheetExportFile(): Promise<void> {
  sheetOpen.value = false // active ist durch openSheet bereits gesetzt
  dataKind.value = 'export'
  dataOpen.value = true
  await nextTick()
  dataIo.value?.openExport()
}
// BIBLIOTHEKS-EBENE (legen eine NEUE Vorlage an -> gehoeren neben „Neue Vorlage", NICHT an eine Zeile):
async function receiveNewTemplate(): Promise<void> {
  dataKind.value = 'receive'
  dataOpen.value = true
  await nextTick()
  dataIo.value?.openReceive()
}
// „Aus Datei importieren…“ öffnet die Dateiauswahl des Systems direkt. Der Aufruf muss im selben Tipp passieren
// (WebKit blockiert ihn sonst), deshalb ohne await davor und mit einem eigenen Feld außerhalb des Blatts. Das Blatt
// öffnet zugleich: Wer die Auswahl abbricht, findet dort „Datei auswählen…“ und das Einfügen als zweiten Weg.
const fileInput = ref<HTMLInputElement | null>(null)
function importNewTemplate(): void {
  fileInput.value?.click()
  dataKind.value = 'file'
  dataOpen.value = true
  dataIo.value?.openImportFile()
}
function onPickedFile(e: Event): void {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // dieselbe Datei lässt sich danach erneut wählen
  if (file) dataIo.value?.loadFile(file)
}
function sheetMove(delta: number): void {
  sheetOpen.value = false
  tree.moveProtocol(editorActiveId.value, delta)
}
function sheetDelete(): void {
  sheetOpen.value = false
  showDelete.value = true
}

// --- Daten-Sheet (Teilen/Empfangen + Datei-Export/Import) ---
const dataOpen = ref(false)
const dataIo = ref<InstanceType<typeof TemplateIO> | null>(null) // fuer die Direkt-Spruenge openShare/openReceive
// Wofür das Blatt offen ist: bestimmt Überschrift und Erklärzeile (beim Import aus Datei kein Teilen/Export-Text).
const dataKind = ref<'export' | 'receive' | 'file'>('export')

// Schließt das Blatt, fängt das Teilen beim nächsten Mal bei null an: kein Link und keine Auswahl von vorher
// (Maintainer 2026-12-12). Empfangen und Import bleiben unberührt (Text, Reservierung eines „1× lesen“-Links).
watch(dataOpen, (open) => { if (!open) dataIo.value?.resetShare() })

// Nie zwei Blätter übereinander: Sobald „Vorlage übernehmen“ aufgeht (ImportChoiceDialog), tritt „Daten“ zurück.
// TemplateIO bleibt dabei eingehängt, also bleiben eingefügter Text und die Reservierung eines „1× lesen“-Links
// unberührt. Abbrechen (onCancel) öffnet „Daten“ wieder, nach dem Übernehmen bleibt es zu.
watch(pendingImport, (p) => {
  if (!p || !dataOpen.value) return
  dataOpen.value = false
  const cancel = p.onCancel
  p.onCancel = () => {
    cancel?.()
    dataOpen.value = true
  }
})

// Von aussen geoeffneter Link / geteilte Datei: Daten-Blatt im passenden Abschnitt aufmachen und gleich abrufen.
// Das Antippen war die Entscheidung; gefragt wird erst beim Übernehmen (ImportChoiceDialog).
watch(
  incomingOpen,
  async (item) => {
    if (!item) return
    sheetOpen.value = false
    dataKind.value = item.kind === 'transfer' ? 'receive' : 'file'
    dataOpen.value = true
    await nextTick()
    if (item.kind === 'transfer') dataIo.value?.openReceive()
    else dataIo.value?.openImportFile()
    void dataIo.value?.acceptIncoming()
  },
  { immediate: true },
)

defineExpose({ receiveNewTemplate })
</script>

<template>
  <div class="space-y-2">
    <!-- Titel, Zahl und Aufklappen trägt die Gruppe „Protokollvorlagen“ (VorlagenListe). Ab lg steht der Speicher-Status
         hier, am Handy auf der Seite der Protokollvorlage. -->
    <!-- Ab lg auch bei zugeklappter Gruppe: Sonst sähe man am Tablet nicht, wenn eine Änderung nicht gespeichert wird. -->
    <div v-if="!navigate" class="flex justify-end"><SaveStatusBadge /></div>

    <ul v-if="!hideList" class="flex flex-col gap-1">
      <li v-for="p in protocols" :key="p.id">
        <!-- Rename-Modus: input ersetzt die Zeile -->
        <form v-if="renamingId === p.id" class="join w-full" @submit.prevent="commitRename(p.id)">
          <input :ref="setRenameRef" v-model="draftTitle" class="input input-sm join-item flex-1 bg-warning/10" aria-label="Protokollvorlage umbenennen" @keyup.esc="cancelRename" @blur="commitRename(p.id)" />
          <button type="submit" class="btn btn-sm btn-primary join-item">OK</button>
        </form>
        <!-- normale Zeile: ganze Flaeche auswaehlen + Kebab. min-w-0 wie in den Baustein-/Snippet-Listen:
             sonst schrumpft die Auswahlflaeche nicht unter die Namensbreite, ein langer Name schiebt Teilen
             und ⋮ aus der Karte und die Seite verrutscht seitlich. Der Name wird mit … gekuerzt. -->
        <div v-else class="flex items-center gap-1">
          <button
            type="button"
            class="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-left text-sm"
            :class="!navigate && p.id === editorActiveId ? 'bg-primary/10 font-semibold text-primary' : 'hover:bg-base-200'"
            :aria-current="!navigate && p.id === editorActiveId ? 'true' : undefined"
            :aria-label="navigate ? `${templateLabel(p)} öffnen` : undefined"
            data-template-row
            @click="pick(p.id)"
          >
            <span v-if="!navigate && p.id === editorActiveId" class="shrink-0" aria-hidden="true">✓</span>
            <span class="min-w-0 flex-1 truncate">{{ templateLabel(p) }}</span>
            <span v-if="navigate" class="shrink-0 text-base-content/75" aria-hidden="true">›</span>
          </button>
          <!-- Teilen und Menue: 48-px-Tippflaeche, 20-px-Icon, OHNE eigenen Hintergrund und in gedaempfter Farbe -
               mit Hintergrund in jeder Zeile draengten sie sich vor den Namen. Das Menue bleibt bei den drei
               Punkten (ein Zahnrad wurde probiert und verworfen), aber als Icon in derselben Groesse wie Teilen
               statt als kleines Textzeichen. -->
          <button type="button" class="btn btn-ghost h-12 min-h-12 w-12 shrink-0 rounded-lg px-0 text-base-content/75" :aria-label="`${templateLabel(p)} teilen (Link und QR)`" title="Teilen (Link & QR)" @click="rowShare(p.id)">
            <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></svg>
          </button>
          <button type="button" class="btn btn-ghost h-12 min-h-12 w-12 shrink-0 rounded-lg px-0 text-base-content/75" :aria-label="`Aktionen für ${templateLabel(p)}`" title="Aktionen" @click="openSheet(p.id)">
            <svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="12" cy="19" r="1.9" />
            </svg>
          </button>
        </div>
      </li>
      <!-- Drei Entstehungswege einer NEUEN Vorlage (Bibliotheks-Ebene): leer · per verschluesseltem
           Link/QR empfangen · aus Datei importieren -->
      <li>
        <button type="button" class="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-primary hover:bg-base-200" @click="onAdd">＋ Neue Protokollvorlage</button>
      </li>
      <li>
        <button type="button" class="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium text-primary hover:bg-base-200" @click="importNewTemplate">
          <!-- Icon statt Zeichen „⭳": das fehlt in der Android-Schrift (leeres Kaestchen). Dasselbe Import-Icon
               wie in den Baustein-/Snippet-Listen. -->
          <svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="M8 11l4 4 4-4" /><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></svg>
          Aus Datei importieren…
        </button>
        <!-- Dateiauswahl für „Aus Datei importieren…“: unsichtbar, aber nicht display:none (iOS öffnet sie sonst nicht). -->
        <input ref="fileInput" type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" data-import-file-direct @change="onPickedFile" />
      </li>
    </ul>

    <!-- Aktions-Sheet fuer die aktive Vorlage -->
    <div class="modal modal-bottom" :class="{ 'modal-open': sheetOpen }" role="dialog" aria-modal="true">
      <div class="modal-box pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <h3 class="truncate text-sm font-semibold">{{ activeTitle }}</h3>
        <ul class="menu w-full px-0">
          <li><button type="button" class="min-h-12" @click="sheetRename">Umbenennen</button></li>
          <li><button type="button" class="min-h-12" @click="sheetDuplicate">Duplizieren</button></li>
          <li><button type="button" class="min-h-12" @click="sheetExportFile">Als Datei exportieren…</button></li>
          <li><button type="button" class="min-h-12" :disabled="isFirst" @click="sheetMove(-1)">Nach oben</button></li>
          <li><button type="button" class="min-h-12" :disabled="isLast" @click="sheetMove(1)">Nach unten</button></li>
          <li><button type="button" class="min-h-12 text-error" :disabled="protocols.length <= 1" @click="sheetDelete">Löschen</button></li>
        </ul>
        <button type="button" class="btn btn-ghost btn-block" @click="sheetOpen = false">Schließen</button>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" @click="sheetOpen = false"></button>
    </div>

    <!-- Daten-Sheet: Export/Import (seltene Utility-Aktion, 1 Tap entfernt) -->
    <div class="modal modal-bottom" :class="{ 'modal-open': dataOpen }" role="dialog" aria-modal="true">
      <div class="modal-box pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <h3 class="text-sm font-semibold">{{ dataKind === 'file' ? 'Aus Datei importieren' : dataKind === 'receive' ? 'Empfangen' : 'Daten' }}</h3>
        <p v-if="dataKind === 'export'" class="pb-2 text-xs text-base-content/75"><b>Teilen</b> = verschlüsselter Link/QR. <b>Exportieren</b> = Datei.</p>
        <TemplateIO ref="dataIo" @imported="dataOpen = false" />
        <button type="button" class="kb-actions btn btn-ghost btn-block mt-2" @click="dataOpen = false">Schließen</button>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" @click="dataOpen = false"></button>
    </div>

    <!-- Loesch-Bestaetigung (einzige Aktion mit ernsten Folgen) -->
    <div class="modal" :class="{ 'modal-open': showDelete }" role="dialog" aria-modal="true">
      <div class="modal-box">
        <h3 class="text-base font-semibold">Protokollvorlage löschen?</h3>
        <p class="py-3 text-sm">Die Protokollvorlage <strong>{{ activeTitle }}</strong> wird gelöscht. Das lässt sich nicht rückgängig machen.</p>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost btn-sm" @click="showDelete = false">Abbrechen</button>
          <button type="button" class="btn btn-error btn-sm" @click="confirmDelete">Protokollvorlage löschen</button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Abbrechen" @click="showDelete = false"></button>
    </div>
  </div>
</template>
