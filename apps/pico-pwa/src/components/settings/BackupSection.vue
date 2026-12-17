<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ShareConfirmBox from './ShareConfirmBox.vue'
import { useBackup } from '@/backup/useBackup'
import { rotationFor, clampMaxAge, MAX_AGE_MIN, MAX_AGE_MAX } from '@/backup/backupSettings'
import type { BackupRate, RetentionPreset } from '@/backup/backupSettings'

/**
 * Sicherung & Wiederherstellung — lokaler, zyklischer Backup-Verlauf des Vorlagen-Materials.
 * Nur Vorlagen/Bausteine/Mustertexte/PZN, KEINE Patientendaten. Rein lokal auf dem Gerät.
 */
const backup = useBackup()
const busy = ref(false)
const confirmDeleteAll = ref(false)
const openSnapshot = ref<string | null>(null) // Name des aufgeklappten Snapshots
const confirmReplace = ref<string | null>(null) // Name des Snapshots, für den „Exakt herstellen" bestätigt wird
const shareConfirm = ref<{ kind: 'current' } | { kind: 'snapshot'; name: string } | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

onMounted(() => void backup.init())

const richestTotal = computed(() => backup.history.value.reduce((m, s) => Math.max(m, s.total), 0))

// Übersetzt die gewählte Aufbewahrung in eine für den Nutzer greifbare Konsequenz: wie viele Stände maximal
// aufgehoben werden und wie weit zurück man springen kann.
const retention = computed(() => {
  const c = rotationFor(backup.settings.value)
  const cap = c.recent + c.dailyDays + c.weeklyWeeks
  const months = Math.max(1, Math.round((c.dailyDays + c.weeklyWeeks * 7) / 30))
  return { cap, months }
})

function relTime(ms: number): string {
  const diff = Date.now() - ms
  const min = Math.round(diff / 60000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `vor ${h} Std.`
  const d = Math.round(h / 24)
  return `vor ${d} Tag${d === 1 ? '' : 'en'}`
}
function absTime(ms: number): string {
  return new Date(ms).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
}
function originLabel(o?: string): string {
  return o === 'manual' ? 'Manuell' : o === 'pre-restore' ? 'Vor Wiederherstellung' : 'Automatisch'
}

// Lange Listen bleiben überschaubar: zuerst nur die neuesten Stände, der Rest hinter „Ältere anzeigen".
const VISIBLE = 3
const showAllLocal = ref(false)
const showAllCloud = ref(false)
const openCloud = ref<string | null>(null) // id des aufgeklappten Cloud-Stands
const localShown = computed(() => (showAllLocal.value ? backup.history.value : backup.history.value.slice(0, VISIBLE)))
const cloudShown = computed(() => (showAllCloud.value ? backup.cloudFiles.value : backup.cloudFiles.value.slice(0, VISIBLE)))
function toggleCloud(id: string): void {
  openCloud.value = openCloud.value === id ? null : id
  confirmCloudReplace.value = null
  confirmCloudDelete.value = null
}
async function setMaxAgeEnabled(on: boolean): Promise<void> {
  await backup.updateSettings({ ...backup.settings.value, maxAgeEnabled: on })
}
// Freie Eingabe; beim Verlassen des Felds auf den erlaubten Rahmen gebracht und das Feld darauf zurückgesetzt.
// Leer oder keine Zahl -> bisheriger Wert bleibt (nie stillschweigend eine kürzere Frist).
async function setMaxAgeDays(input: HTMLInputElement): Promise<void> {
  const raw = input.value.trim()
  if (raw === '' || !Number.isFinite(Number(raw))) {
    input.value = String(backup.settings.value.maxAgeDays)
    return
  }
  const days = clampMaxAge(raw)
  input.value = String(days)
  await backup.updateSettings({ ...backup.settings.value, maxAgeDays: days })
}

const lastAt = computed(() => backup.history.value[0]?.createdAt ?? null)

async function saveNow(): Promise<void> {
  busy.value = true
  try {
    await backup.backupNow() // lokal + (wenn Cloud aktiv) Cloud
  } finally {
    busy.value = false
  }
}

// Lokal<->Cloud-Abgleich NUR über den Content-Hash (beweisbar identischer Inhalt), nie über Name/Zeit.
function inCloud(hash: string): boolean {
  return backup.cloudHashes.value.has(hash.slice(0, 12))
}
const cloudCount = computed(() => backup.cloudHashes.value.size)
const bothCount = computed(() => backup.history.value.filter((s) => inCloud(s.hash)).length)
const cloudStatus = computed<{ kind: 'off' | 'ok' | 'pending' | 'unknown'; text: string }>(() => {
  if (!backup.cloudEnabled.value) return { kind: 'off', text: 'Cloud aus' }
  const newest = backup.history.value[0]
  if (backup.cloudHashes.value.size === 0 && backup.lastCloudSync.value == null)
    return { kind: 'unknown', text: 'unbekannt — jetzt synchronisieren' }
  if (newest && inCloud(newest.hash)) return { kind: 'ok', text: 'aktuell — lokaler Stand ist in der Cloud' }
  return { kind: 'pending', text: 'lokaler Stand noch nicht in der Cloud' }
})

async function setRate(rate: BackupRate): Promise<void> {
  await backup.updateSettings({ ...backup.settings.value, rate })
}
async function setPreset(preset: RetentionPreset): Promise<void> {
  await backup.updateSettings({ ...backup.settings.value, preset })
}
async function setCustom(field: 'recent' | 'dailyDays' | 'weeklyWeeks', value: number): Promise<void> {
  const custom = { ...backup.settings.value.custom, [field]: Math.max(0, Math.round(value)) }
  await backup.updateSettings({ ...backup.settings.value, preset: 'eigene', custom })
}

async function doRestore(name: string, mode: 'merge' | 'replace'): Promise<void> {
  busy.value = true
  try {
    await backup.restore(name, mode)
    openSnapshot.value = null
    confirmReplace.value = null
  } finally {
    busy.value = false
  }
}

async function doDeleteAll(): Promise<void> {
  busy.value = true
  try {
    await backup.deleteAll()
  } finally {
    busy.value = false
    confirmDeleteAll.value = false
  }
}

// Die Rückfrage steht direkt beim auslösenden Knopf (ShareConfirmBox) und rückt beim Öffnen ins Bild.
// Vorher stand sie nur oben im Bereich; „Exportieren“ an einer Sicherung im Verlauf wirkte dadurch ohne
// Funktion (Rückmeldung Android-Tester 2026-11-18).
const shareError = ref('')
function askShareCurrent(): void {
  shareError.value = ''
  shareConfirm.value = { kind: 'current' }
}
function askShareSnapshot(name: string): void {
  shareError.value = ''
  shareConfirm.value = { kind: 'snapshot', name }
}
async function doShare(): Promise<void> {
  const req = shareConfirm.value
  if (!req) return
  busy.value = true
  try {
    backup.lastMessage.value = ''
    const ok = req.kind === 'current' ? await backup.exportCurrent() : await backup.exportSnapshot(req.name)
    // Kein stilles Scheitern: liefert der Export nichts, bleibt der Kasten offen und nennt den Grund.
    if (ok) shareConfirm.value = null
    else shareError.value = backup.lastMessage.value || 'Exportieren ist nur in der App auf dem Handy möglich.'
  } catch (e) {
    // Abbrechen im Teilen-Fenster ist kein Fehler; alles andere im Kasten melden statt still zu verschlucken.
    const msg = e instanceof Error ? e.message : String(e)
    if (/cancel/i.test(msg)) shareConfirm.value = null
    else shareError.value = `Teilen hat nicht geklappt: ${msg}`
  } finally {
    busy.value = false
  }
}
function pickImport(): void {
  fileInput.value?.click()
}
async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // erlaubt, dieselbe Datei erneut zu wählen
  if (!file) return
  busy.value = true
  try {
    await backup.importFromFile(file, 'merge')
  } finally {
    busy.value = false
  }
}

const cloudBusy = ref(false)
const cloudConsent = ref(false) // Einwilligungs-Dialog vor dem ERSTEN Aktivieren
const cloudToggle = ref<HTMLInputElement | null>(null)
const confirmCloudReplace = ref<string | null>(null) // Cloud-Stand-id, für den „Exakt herstellen" bestätigt wird
const confirmCloudDelete = ref<string | null>(null) // Cloud-Stand-id, für den Löschen bestätigt wird

// Die DOM-Checkbox autoritativ auf den echten Zustand zurücksetzen (nach Abbruch/fehlgeschlagenem Login), sonst
// bliebe der Toggle optisch AN, obwohl Cloud AUS ist (:checked patcht bei unverändertem Wert nicht zurück).
function syncToggle(): void {
  if (cloudToggle.value) cloudToggle.value.checked = backup.cloudEnabled.value
}

// Das Häkchen ist bewusstes Opt-in: Einschalten zeigt zuerst die Einwilligung, erst deren Bestätigung meldet an.
function onCloudToggle(checked: boolean): void {
  if (checked) cloudConsent.value = true
  else void setCloud(false).then(syncToggle)
}
function cancelCloudConsent(): void {
  cloudConsent.value = false
  syncToggle() // Toggle zurück auf AUS (es fand kein Login statt)
}
async function confirmCloudOn(): Promise<void> {
  cloudConsent.value = false
  await setCloud(true)
  syncToggle() // bei fehlgeschlagenem Login zurück auf AUS
}
async function setCloud(on: boolean): Promise<void> {
  cloudBusy.value = true
  try {
    if (on) await backup.enableCloud()
    else await backup.disableCloud()
  } finally {
    cloudBusy.value = false
  }
}
async function cloudSync(): Promise<void> {
  cloudBusy.value = true
  try {
    await backup.cloudSyncNow()
  } finally {
    cloudBusy.value = false
  }
}
async function cloudRestore(id: string): Promise<void> {
  cloudBusy.value = true
  try {
    await backup.restoreFromCloud(id, 'merge')
  } finally {
    cloudBusy.value = false
  }
}
async function cloudRestoreReplace(id: string): Promise<void> {
  cloudBusy.value = true
  try {
    await backup.restoreFromCloud(id, 'replace')
    confirmCloudReplace.value = null
  } finally {
    cloudBusy.value = false
  }
}
async function cloudDelete(id: string): Promise<void> {
  cloudBusy.value = true
  try {
    await backup.deleteFromCloud(id)
    confirmCloudDelete.value = null
  } finally {
    cloudBusy.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <h3 class="font-medium">Sicherung &amp; Wiederherstellung</h3>

    <!-- Datenschutz-Banner: dauerhaft, ehrlich, ohne Hedging -->
    <div class="rounded-lg border border-info/30 bg-info/5 p-3 text-xs text-base-content/80">
      <strong>Lokal auf diesem Gerät.</strong> Sichert nur <strong>Protokollvorlagen, Protokollbausteine, Textvorlagen und die
      PZN-Bibliothek</strong> — <strong>keine Patientendaten</strong>, keinen laufenden Einsatz. Wenn du eine
      Sicherung <strong>teilst oder in eine Cloud legst, verlässt sie dein Gerät — das entscheidest und
      verantwortest du selbst.</strong>
    </div>

    <!-- Status-Header + Jetzt sichern -->
    <div class="rounded-lg bg-base-200/60 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-col">
          <span class="text-sm font-medium">
            {{ backup.history.value.length }}
            {{ backup.history.value.length === 1 ? 'Sicherung' : 'Sicherungen' }}
          </span>
          <span class="text-xs text-base-content/75">
            {{ lastAt ? `zuletzt ${relTime(lastAt)}` : 'noch keine Sicherung' }}
          </span>
        </div>
        <button class="btn btn-primary btn-sm min-h-11" type="button" :disabled="busy" @click="saveNow">
          {{ busy ? 'Sichert …' : 'Jetzt sichern' }}
        </button>
      </div>
      <p v-if="backup.lastMessage.value" role="status" aria-live="polite" class="mt-1 text-xs text-base-content/75">
        {{ backup.lastMessage.value }}
      </p>

      <!-- Fortschritt bei langen Vorgängen (große PZN-Bibliothek): Packen/Schreiben. Nur bei großen Ops sichtbar. -->
      <div v-if="backup.progress.value" class="mt-2">
        <p class="mb-1 text-xs text-base-content/75">
          {{ backup.progress.value.label }}
          <span v-if="backup.progress.value.total > 0" class="tabular-nums">
            · {{ Math.round((100 * backup.progress.value.done) / backup.progress.value.total) }} %
          </span>
        </p>
        <progress
          class="progress progress-primary w-full"
          :value="backup.progress.value.total > 0 ? backup.progress.value.done : undefined"
          :max="backup.progress.value.total > 0 ? backup.progress.value.total : undefined"
        ></progress>
      </div>

      <div class="mt-2 flex flex-wrap gap-2">
        <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="busy" @click="askShareCurrent">
          Aktuellen Stand exportieren
        </button>
        <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="busy" @click="pickImport">
          Sicherung importieren
        </button>
        <input ref="fileInput" type="file" accept=".json,.gz,application/json,application/gzip" class="hidden" @change="onImportFile" />
      </div>
    </div>

    <!-- Rückfrage vor dem Teilen des aktuellen Stands (das Share-Sheet kennt das Ziel vorher nicht). -->
    <ShareConfirmBox v-if="shareConfirm?.kind === 'current'" :busy="busy" :error="shareError" @share="doShare" @cancel="shareConfirm = null" />

    <!-- Frequenz -->
    <div class="rounded-lg bg-base-200/60 p-3">
      <p class="text-sm font-medium">Automatisch sichern</p>
      <p class="mt-1 text-xs text-base-content/75">Zusätzlich zum Speichern beim Verlassen der App.</p>
      <!-- Drei gleich breite Teile über die volle Breite; lange Wörter brechen im Knopf um (320 px, Build 53). -->
      <div class="join mt-2 grid w-full grid-cols-3">
        <button
          v-for="opt in [
            { v: 'daily', l: 'Täglich' },
            { v: 'weekly', l: 'Wöchentlich' },
            { v: 'manual', l: 'Nur manuell' },
          ]"
          :key="opt.v"
          class="btn join-item btn-sm h-auto min-h-11 px-0.5! py-1.5 leading-tight whitespace-normal max-[359px]:text-[12px]!"
          :class="backup.settings.value.rate === opt.v ? 'btn-primary' : 'btn-outline'"
          type="button"
          @click="setRate(opt.v as BackupRate)"
        >
          {{ opt.l }}
        </button>
      </div>
    </div>

    <!-- Aufbewahrung -->
    <div class="rounded-lg bg-base-200/60 p-3">
      <label class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-sm font-medium">Aufbewahrung</span>
        <select
          class="select select-bordered select-sm min-h-11"
          :value="backup.settings.value.preset"
          aria-label="Wie viele Sicherungen aufbewahrt werden"
          @change="setPreset(($event.target as HTMLSelectElement).value as RetentionPreset)"
        >
          <option value="sparsam">Sparsam</option>
          <option value="standard">Standard (empfohlen)</option>
          <option value="ausfuehrlich">Ausführlich</option>
          <option value="eigene">Eigene</option>
        </select>
      </label>
      <p class="mt-1 text-xs text-base-content/75">
        Hebt bis zu <strong>{{ retention.cap }} Sicherungen</strong> auf und reicht rund
        <strong>{{ retention.months }} {{ retention.months === 1 ? 'Monat' : 'Monate' }}</strong> zurück.
        Ältere werden nach und nach ausgedünnt (nie alles auf einmal) — die neuesten bleiben dicht, dann je eine
        pro Tag bzw. Woche, damit du weit zurückspringen kannst, ohne den Speicher zu fluten.
        <br />
        <span class="text-base-content/75">Sparsam = weniger Stände/kürzer · Ausführlich = mehr Stände/länger.</span>
        Deine <strong>größte</strong> Sicherung (Etikett »bleibt erhalten«) wird <strong>nie</strong> automatisch
        gelöscht — als Schutz, falls versehentlich alles leer wird.
      </p>
      <div v-if="backup.settings.value.preset === 'eigene'" class="mt-2 grid grid-cols-3 gap-2">
        <label class="text-xs">Neueste
          <input type="number" min="1" class="input input-bordered input-sm w-full" :value="backup.settings.value.custom.recent"
            @change="setCustom('recent', Number(($event.target as HTMLInputElement).value))" />
        </label>
        <label class="text-xs">Tage
          <input type="number" min="0" class="input input-bordered input-sm w-full" :value="backup.settings.value.custom.dailyDays"
            @change="setCustom('dailyDays', Number(($event.target as HTMLInputElement).value))" />
        </label>
        <label class="text-xs">Wochen
          <input type="number" min="0" class="input input-bordered input-sm w-full" :value="backup.settings.value.custom.weeklyWeeks"
            @change="setCustom('weeklyWeeks', Number(($event.target as HTMLInputElement).value))" />
        </label>
      </div>

      <!-- Optionale Altersgrenze: Standard aus. Frist frei wählbar (MAX_AGE_MIN..MAX_AGE_MAX Tage).
           Löscht unwiderruflich, deshalb ausdrücklich einzuschalten. -->
      <label class="mt-3 flex min-h-11 items-center gap-3 border-t border-base-300 pt-3">
        <input
          type="checkbox"
          class="toggle toggle-primary"
          :checked="backup.settings.value.maxAgeEnabled"
          @change="setMaxAgeEnabled(($event.target as HTMLInputElement).checked)"
        />
        <span class="text-sm font-medium">Alte Sicherungen automatisch löschen</span>
      </label>
      <label v-if="backup.settings.value.maxAgeEnabled" class="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span>Löschen nach</span>
        <input
          type="number"
          inputmode="numeric"
          :min="MAX_AGE_MIN"
          :max="MAX_AGE_MAX"
          step="1"
          class="input input-bordered input-sm min-h-11 w-24 tabular-nums"
          :value="backup.settings.value.maxAgeDays"
          aria-label="Frist in Tagen"
          @change="setMaxAgeDays($event.target as HTMLInputElement)"
        />
        <span>Tagen</span>
        <span class="text-xs text-base-content/75">({{ MAX_AGE_MIN }} bis {{ MAX_AGE_MAX }} Tage)</span>
      </label>
      <p class="mt-1 text-xs text-base-content/75">
        <template v-if="backup.settings.value.maxAgeEnabled">
          Sicherungen, die älter als <strong>{{ backup.settings.value.maxAgeDays }} Tage</strong> sind, werden beim
          nächsten Sichern <strong>endgültig gelöscht</strong>, lokal und die Cloud-Sicherungen dieses Geräts. Die
          neueste und die größte Sicherung bleiben immer erhalten.
        </template>
        <template v-else>Aus: Sicherungen werden nur über die Aufbewahrung oben ausgedünnt.</template>
      </p>
    </div>

    <!-- Verlauf -->
    <div class="rounded-lg bg-base-200/60 p-3">
      <p class="text-sm font-medium">Verlauf</p>
      <p v-if="backup.history.value.length === 0" class="mt-1 text-xs text-base-content/75">Noch keine Sicherungen.</p>
      <ul v-else class="mt-2 flex flex-col gap-2">
        <li v-for="s in localShown" :key="s.name" class="rounded-md bg-base-100 p-2">
          <button
            type="button"
            class="flex w-full flex-col gap-1 text-left"
            @click="openSnapshot = openSnapshot === s.name ? null : s.name"
          >
            <span class="text-sm">{{ absTime(s.createdAt) }}</span>
            <span class="text-xs text-base-content/75">
              <template v-if="s.counts">{{ s.counts.protocols }} Protokollvorlagen · {{ s.counts.blocks }} Protokollbausteine ·
                {{ s.counts.snippets }} Textvorlagen · {{ s.counts.pzn }} PZN</template>
              <template v-else>{{ s.total }} Einträge</template>
              · {{ relTime(s.createdAt) }}
            </span>
            <span class="mt-0.5 flex flex-wrap items-center gap-1">
              <span
                v-if="s.total === richestTotal && richestTotal > 0"
                class="badge badge-success badge-sm whitespace-nowrap"
                title="Größte Sicherung — wird nie automatisch gelöscht"
              >bleibt erhalten</span>
              <span
                v-if="backup.cloudEnabled.value"
                class="badge badge-sm whitespace-nowrap"
                :class="inCloud(s.hash) ? 'badge-success' : 'badge-ghost'"
              >{{ inCloud(s.hash) ? 'auch in Cloud' : 'nur lokal' }}</span>
              <span class="badge badge-ghost badge-sm whitespace-nowrap">{{ originLabel(s.origin) }}</span>
            </span>
          </button>

          <div v-if="openSnapshot === s.name" class="mt-2 flex flex-col gap-2 border-t border-base-300 pt-2">
            <p class="text-xs text-base-content/75">
              Wiederherstellen ändert nur deine aktuellen Daten. <strong>Neuere Sicherungen bleiben erhalten</strong> —
              vorher wird automatisch dein aktueller Stand gesichert, du kannst jederzeit zurückspringen.
            </p>
            <div v-if="confirmReplace !== s.name" class="flex flex-wrap gap-2">
              <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="busy" @click="doRestore(s.name, 'merge')">
                Zusammenführen (nichts löschen)
              </button>
              <button class="btn btn-outline btn-warning btn-sm min-h-11" type="button" :disabled="busy" @click="confirmReplace = s.name">
                Exakt herstellen …
              </button>
              <button class="btn btn-ghost btn-sm min-h-11" type="button" :disabled="busy" @click="askShareSnapshot(s.name)">
                Exportieren
              </button>
            </div>
            <ShareConfirmBox
              v-if="shareConfirm?.kind === 'snapshot' && shareConfirm.name === s.name"
              :busy="busy"
              :error="shareError"
              @share="doShare"
              @cancel="shareConfirm = null"
            />
            <div v-else class="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
              <p>„Exakt herstellen" <strong>ersetzt deine aktuellen Daten</strong> durch diesen Stand
                (später Hinzugefügtes verschwindet). Dein jetziger Stand wurde gerade gesichert — du kannst
                zurückspringen. Fortfahren?</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <button class="btn btn-warning btn-sm min-h-11" type="button" :disabled="busy" @click="doRestore(s.name, 'replace')">
                  {{ busy ? 'Stellt her …' : 'Ersetzen' }}
                </button>
                <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="busy" @click="confirmReplace = null">Abbrechen</button>
              </div>
            </div>
          </div>
        </li>
      </ul>
      <button
        v-if="backup.history.value.length > VISIBLE"
        type="button"
        class="btn btn-ghost btn-sm mt-2 min-h-11 w-full"
        :aria-expanded="showAllLocal"
        @click="showAllLocal = !showAllLocal"
      >
        {{ showAllLocal ? 'Weniger anzeigen' : `Ältere anzeigen (${backup.history.value.length - VISIBLE})` }}
      </button>
    </div>

    <!-- Cloud: eigenes Konto, eigene Geräte -->
    <div class="rounded-lg bg-base-200/60 p-3">
      <p class="text-sm font-medium">In deinem Konto sichern (Cloud)</p>
      <p class="mt-1 text-xs text-base-content/75">
        Synchronisiert deine Sicherungen über deine <strong>eigenen Geräte</strong> — <strong>iPhone/iPad über
        iCloud</strong> (Ordner „ResQDocs“ in iCloud Drive), Android über dein Google-Konto (ausgeblendeter,
        app-eigener Ordner in Drive). Gesichert werden <strong>Protokollvorlagen, Protokollbausteine, Textvorlagen und deine
        PZN-Bibliothek — keine Einsatzeingaben</strong>. Es liegt in deinem Konto; das entscheidest und
        verantwortest du selbst.
      </p>

      <template v-if="backup.cloudSupported">
      <!-- Status: lokal vs. Cloud (aus dem Content-Hash-Abgleich berechnet, kein gespeichertes „synced"-Flag). -->
      <div class="mt-2 text-xs text-base-content/75">
        {{ backup.history.value.length }} lokal · {{ cloudCount }} in Cloud · {{ bothCount }} in beidem
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-2">
        <span
          class="badge badge-sm"
          :class="{
            'badge-ghost': cloudStatus.kind === 'off',
            'badge-success': cloudStatus.kind === 'ok',
            'badge-warning': cloudStatus.kind === 'pending' || cloudStatus.kind === 'unknown',
          }"
        >
          {{ cloudBusy ? 'Synchronisiert …' : cloudStatus.text }}
        </span>
        <span v-if="backup.lastCloudSync.value" class="text-xs text-base-content/75">zuletzt {{ relTime(backup.lastCloudSync.value) }}</span>
      </div>

      <label class="mt-2 flex items-center gap-3">
        <input
          ref="cloudToggle"
          type="checkbox"
          class="toggle toggle-primary"
          :checked="backup.cloudEnabled.value"
          :disabled="cloudBusy"
          aria-label="Cloud-Sicherung aktivieren"
          @change="onCloudToggle(($event.target as HTMLInputElement).checked)"
        />
        <span class="text-sm">Cloud-Sicherung aktivieren {{ cloudBusy ? '…' : '' }}</span>
      </label>

      <!-- Status/Ursache direkt am Toggle (nicht nur in der oberen „Jetzt sichern"-Karte), damit ein
           fehlgeschlagenes Aktivieren hier sichtbar begründet wird statt stumm zurückzuspringen. -->
      <p v-if="backup.lastMessage.value" role="status" aria-live="polite" class="mt-2 text-xs text-base-content/75">
        {{ backup.lastMessage.value }}
      </p>

      <!-- Einwilligung vor der ERSTEN Aktivierung (Login + Daten in dein Konto). -->
      <div v-if="cloudConsent" class="mt-2 rounded-lg border border-info/40 bg-info/10 p-3 text-sm">
        <p><strong>Cloud-Sicherung aktivieren?</strong> Deine Sicherungen werden in dein <strong>eigenes Konto</strong>
          hochgeladen und zwischen deinen Geräten abgeglichen. Enthalten sind <strong>Protokollvorlagen, Protokollbausteine,
          Textvorlagen und deine PZN-Bibliothek — keine Einsatzeingaben.</strong> Wir erhalten keinen Zugriff.</p>
        <p class="mt-2 text-base-content/75">
          ResQDocs verschlüsselt die Sicherungen nicht zusätzlich; der Anbieter (Google bzw. Apple) kann sie
          auch in den USA verarbeiten. Du kannst die Cloud-Sicherung jederzeit ausschalten — vorhandene
          Sicherungen bleiben dabei im Konto, du löschst sie einzeln in der Liste oder in deinem Konto.
          Details: <a draggable="false" class="link" href="https://resqdocs.app/datenschutz/" target="_blank" rel="noopener">Datenschutzerklärung</a>.
        </p>
        <p v-if="backup.cloudKind === 'google'" class="mt-2 text-base-content/75">
          Beim Anmelden übermittelt Google dein <strong>Basis-Profil</strong> (Name, E-Mail, Bild) an die App — das
          verlangt Google beim Login, <strong>ResQDocs wertet davon nichts aus</strong>. Die App erhält nur Zugriff auf
          einen <strong>ausgeblendeten, app-eigenen Ordner</strong> in deinem Drive; deine übrigen Dateien bleiben
          unzugänglich.
        </p>
        <p v-else-if="backup.cloudKind === 'icloud'" class="mt-2 text-base-content/75">
          Auf iPhone/iPad läuft das über <strong>iCloud</strong> — es nutzt dein bereits angemeldetes iCloud-Konto,
          <strong>ohne extra Login und ohne Profil-Freigabe</strong>. Gespeichert wird im Ordner <strong>„ResQDocs“
          in iCloud Drive</strong>; du siehst ihn in der Dateien-App.
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button class="btn btn-primary btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="confirmCloudOn">Aktivieren</button>
          <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="cancelCloudConsent">Abbrechen</button>
        </div>
      </div>

      <div v-if="backup.cloudEnabled.value" class="mt-2">
        <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="cloudSync">
          Jetzt synchronisieren
        </button>
      </div>
      <ul v-if="backup.cloudEnabled.value && backup.cloudFiles.value.length" class="mt-2 flex flex-col gap-2">
        <li v-for="c in cloudShown" :key="c.id" class="rounded-md bg-base-100 p-2">
          <!-- Kompakte Zeile wie im lokalen Verlauf; die Aktionen erscheinen erst nach dem Antippen. -->
          <button
            type="button"
            class="flex min-h-11 w-full items-center justify-between gap-2 text-left"
            :aria-expanded="openCloud === c.id"
            @click="toggleCloud(c.id)"
          >
            <span class="flex flex-col">
              <span class="text-sm">{{ absTime(c.createdAt) }}</span>
              <span class="text-xs text-base-content/75">{{ c.total }} Einträge · Gerät {{ c.deviceId }}</span>
            </span>
            <span class="text-base-content/75" aria-hidden="true">{{ openCloud === c.id ? '▾' : '▸' }}</span>
          </button>
          <div v-if="openCloud === c.id && confirmCloudReplace !== c.id && confirmCloudDelete !== c.id" class="mt-2 flex flex-wrap gap-2 border-t border-base-300 pt-2">
            <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="cloudRestore(c.id)">Hinzufügen</button>
            <button class="btn btn-outline btn-warning btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="confirmCloudReplace = c.id; confirmCloudDelete = null">Exakt herstellen …</button>
            <button class="btn btn-ghost btn-sm min-h-11 text-error" type="button" :disabled="cloudBusy" @click="confirmCloudDelete = c.id; confirmCloudReplace = null">Löschen …</button>
          </div>
          <div v-if="confirmCloudReplace === c.id" class="mt-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
            <p>„Exakt herstellen" <strong>ersetzt deine aktuellen Daten</strong> durch diesen Cloud-Stand
              (später Hinzugefügtes verschwindet). Dein jetziger Stand wird vorher gesichert. Fortfahren?</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button class="btn btn-warning btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="cloudRestoreReplace(c.id)">
                {{ cloudBusy ? 'Stellt her …' : 'Ersetzen' }}
              </button>
              <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="confirmCloudReplace = null">Abbrechen</button>
            </div>
          </div>
          <div v-if="confirmCloudDelete === c.id" class="mt-2 rounded-lg border border-error/50 bg-error/10 p-3 text-sm">
            <p>Diese <strong>Cloud-Sicherung löschen</strong>? Nur der Cloud-Stand wird entfernt; dein lokaler
              Verlauf bleibt. Lässt sich nicht rückgängig machen.</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button class="btn btn-error btn-sm min-h-11" type="button" :disabled="cloudBusy" data-haptic="confirmDelete" @click="cloudDelete(c.id)">
                {{ cloudBusy ? 'Löscht …' : 'Löschen' }}
              </button>
              <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="cloudBusy" @click="confirmCloudDelete = null">Abbrechen</button>
            </div>
          </div>
        </li>
      </ul>
      <button
        v-if="backup.cloudEnabled.value && backup.cloudFiles.value.length > VISIBLE"
        type="button"
        class="btn btn-ghost btn-sm mt-2 min-h-11 w-full"
        :aria-expanded="showAllCloud"
        @click="showAllCloud = !showAllCloud"
      >
        {{ showAllCloud ? 'Weniger anzeigen' : `Ältere anzeigen (${backup.cloudFiles.value.length - VISIBLE})` }}
      </button>
      <p v-if="backup.cloudEnabled.value && !backup.cloudFiles.value.length" class="mt-2 text-xs text-base-content/75">Noch keine Cloud-Sicherungen.</p>
      </template>
      <p v-else class="mt-2 text-xs text-base-content/75">
        Cloud-Sicherung ist nur in der App (iPhone/iPad oder Android) verfügbar. Der lokale Verlauf sowie
        Exportieren/Importieren funktionieren überall.
      </p>
    </div>

    <!-- Alle löschen -->
    <div class="rounded-lg border border-error/30 p-3">
      <p class="text-sm font-medium">Alle Sicherungen löschen</p>
      <p class="mt-1 text-xs text-base-content/75">Löscht alle lokalen Sicherungen. Deine aktuellen Daten bleiben unberührt.</p>
      <button v-if="!confirmDeleteAll" class="btn btn-outline btn-error btn-sm mt-2 min-h-11" type="button" :disabled="busy" @click="confirmDeleteAll = true">
        Alle löschen
      </button>
      <div v-else class="mt-2 rounded-lg border border-error/50 bg-error/10 p-3 text-sm">
        <p>Wirklich <strong>alle Sicherungen</strong> löschen? Das lässt sich nicht rückgängig machen.</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button class="btn btn-error btn-sm min-h-11" type="button" :disabled="busy" data-haptic="confirmDelete" @click="doDeleteAll">
            {{ busy ? 'Löscht …' : 'Alle löschen' }}
          </button>
          <button class="btn btn-outline btn-sm min-h-11" type="button" :disabled="busy" @click="confirmDeleteAll = false">Abbrechen</button>
        </div>
      </div>
    </div>
  </div>
</template>
