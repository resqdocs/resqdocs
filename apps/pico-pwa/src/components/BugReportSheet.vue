<script setup lang="ts">
/**
 * Blatt „Fehler melden“ (Käfer in der Kopfzeile, Einstellungen > Fehlerberichte). Für Abstürze und Funktionen, die nicht
 * tun (Maintainer 2026-12-11). Gesendet wird nur auf „Bericht senden“; Abbrechen, Schließen oder Zurück schicken nichts.
 * Läuft das Senden schon, bricht „Abbrechen“ (und Schließen) es ab; nach SEND_TIMEOUT_MS gibt die App von selbst auf.
 * Was das System selbst festhält, liest die App erst für die Vorschau („Was wird gesendet?“) bzw. beim Senden.
 * Stil: Blatt wie die Unterfenster der Seite Bridge (BridgeSheet, BridgeTestTextSheet), Auswahl wie die Kacheln von
 * BridgeLeaveSheet/BridgeTargetPicker (gewählt: Rand in Textfarbe, helle Fläche), Hinweis-Kasten wie data-leave-how.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import BridgeSheet from '@/components/settings/bridge/BridgeSheet.vue'
import TermText from '@/components/TermText.vue'
import { useStorage } from '@/storage/useStorage'
import { useAppVersion } from '@/composables/useAppVersion'
import { copyToClipboard } from '@/utils/fileTransfer'
import { diag, diagCount, diagLog, diagRecording } from '@/diagnostics/diag'
import { collectNative, type NativeCollectResult } from '@/diagnostics/nativeDiagnostics'
import { buildReport, DESCRIPTION_MAX, REPORT_KINDS, ReportSendError, sendReport, type ReportKind } from '@/diagnostics/report'
import { bugReportRequest } from '@/diagnostics/useBugReport'
import { BUG_REPORT_TEXT as T, type BugReportPlatform } from '@resqdocs/protocol-core-ui/terms'

const storage = useStorage()
const appVersion = useAppVersion()
const platform = Capacitor.getPlatform() as BugReportPlatform
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)

const kind = ref<ReportKind | null>(null)
const description = ref('')
const previewOpen = ref(false)
const native = ref<NativeCollectResult | null>(null) // erst für Vorschau oder Senden gelesen
const busy = ref(false)
const error = ref<string | null>(null)
const sentId = ref<string | null>(null)
const copied = ref(false)
const enabledNow = ref(false)
let sending: AbortController | null = null

watch(bugReportRequest, () => {
  sentId.value = null
  error.value = null
  copied.value = false
  enabledNow.value = false
  native.value = null // bei jedem Öffnen neu lesen
  previewOpen.value = false // klappt die Vorschau zu (:open)
  sheet.value?.open()
  // Wieder von oben beginnen (das Blatt merkt sich sonst die Position vom letzten Mal).
  void nextTick(() => document.querySelector('[data-bug-report]')?.closest('.modal-box')?.scrollTo({ top: 0 }))
})

const recordingState = computed<'aus' | 'normal' | 'erweitert'>(() =>
  !diagRecording.value ? 'aus' : storage.settings.diagLogExtended ? 'erweitert' : 'normal',
)

async function readNative(): Promise<NativeCollectResult> {
  if (!native.value) native.value = await collectNative(storage.settings.diagLog && storage.settings.diagLogExtended, storage.settings.diagRetentionDays)
  return native.value
}

function report(n: NativeCollectResult) {
  return buildReport({
    app: { version: appVersion.version.value, build: appVersion.build.value, platform },
    native: n,
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
    settings: storage.settings as unknown as Record<string, unknown>,
    kind: kind.value,
    description: description.value,
    log: diag.entries(),
    recording: recordingState.value,
    retentionDays: storage.settings.diagRetentionDays,
    now: Date.now(),
  })
}

const previewText = computed(() => {
  if (!previewOpen.value || !native.value) return ''
  void diagCount.value // neu, wenn Einträge dazukommen
  return JSON.stringify(report(native.value), null, 2)
})

async function onPreviewToggle(e: Event): Promise<void> {
  previewOpen.value = (e.target as HTMLDetailsElement).open
  if (previewOpen.value) await readNative()
}

function pickKind(k: ReportKind): void {
  kind.value = kind.value === k ? null : k // nochmal tippen hebt die Wahl auf (optional)
}

async function enableForFuture(): Promise<void> {
  await storage.saveSettings({ diagLog: true })
  enabledNow.value = true
}

async function send(): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = null
  const ctrl = new AbortController()
  sending = ctrl
  try {
    await diag.flush()
    const r = report(await readNative())
    const id = await sendReport(r, { baseUrl: import.meta.env.VITE_TRANSFER_URL as string | undefined, signal: ctrl.signal })
    sentId.value = id
    diagLog('app', 'reportSent', { ok: true })
    kind.value = null
    description.value = ''
  } catch (e) {
    const code = e instanceof ReportSendError ? e.message : 'other'
    diagLog('app', 'reportSent', { ok: false, code })
    error.value = T.errors[code] ?? T.errors.other
  } finally {
    if (sending === ctrl) sending = null
    busy.value = false
  }
}

/** Laufendes Senden abbrechen (Knopf „Abbrechen“ während des Sendens, Blatt geschlossen). */
function abortSend(): void {
  sending?.abort()
}

function cancel(): void {
  if (busy.value) abortSend()
  else sheet.value?.close()
}

async function copyId(): Promise<void> {
  if (sentId.value && (await copyToClipboard(sentId.value))) copied.value = true
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="T.title" @close="abortSend">
    <div class="space-y-4" data-bug-report>
      <template v-if="sentId">
        <div class="space-y-2" role="status" aria-live="polite" data-bug-report-done>
          <p class="text-[15px] font-semibold text-success">{{ T.thanks }}</p>
          <p class="select-all font-mono text-2xl font-semibold" data-bug-report-id>{{ sentId }}</p>
          <p class="text-[13px] text-base-content/75">{{ T.thanksHint }}</p>
        </div>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-bug-report-copy @click="copyId">{{ copied ? T.copied : T.copy }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" @click="sheet?.close()">{{ T.close }}</button>
      </template>

      <template v-else>
        <p class="text-[15px] leading-snug" data-bug-report-scope>{{ T.scope }}</p>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug" data-bug-report-privacy>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ T.privacy }}</span>
        </div>

        <div class="space-y-2" role="radiogroup" :aria-label="T.kindQuestion">
          <span class="block text-[15px] font-semibold">{{ T.kindQuestion }} <span class="font-normal text-base-content/75">{{ T.optional }}</span></span>
          <div class="grid gap-1.5">
            <button
              v-for="k in REPORT_KINDS"
              :key="k"
              type="button"
              role="radio"
              class="min-h-11 rounded-[10px] px-3 text-left text-sm font-semibold"
              :class="kind === k ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"
              :aria-checked="kind === k"
              :disabled="busy"
              :data-bug-report-kind="k"
              @click="pickKind(k)"
            >{{ T.kinds[k] }}</button>
          </div>
        </div>

        <label class="block space-y-2">
          <span class="block text-[15px] font-semibold">{{ T.commentLabel }} <span class="font-normal text-base-content/75">{{ T.optional }}</span></span>
          <textarea v-model="description" rows="3" :maxlength="DESCRIPTION_MAX" :disabled="busy" class="textarea textarea-bordered min-h-[110px] w-full rounded-xl text-[15px]" data-bug-report-comment></textarea>
          <span class="flex justify-between gap-2 text-[13px] text-base-content/75">
            <span>{{ T.commentHint }}</span>
            <span aria-hidden="true">{{ description.length }}/{{ DESCRIPTION_MAX }}</span>
          </span>
        </label>

        <!-- Aufzeichnung: sichtbar, ob und was mitgeht; ohne Aufzeichnung der Weg zum Einschalten. -->
        <div class="space-y-2 rounded-2xl bg-base-200 p-3 text-sm leading-snug" data-bug-report-recording>
          <p v-if="diagRecording">{{ T.recordingOn(diagCount, storage.settings.diagRetentionDays, storage.settings.diagLogExtended) }}</p>
          <template v-else>
            <p>{{ T.recordingOff }}</p>
            <p v-if="enabledNow" class="font-semibold" role="status">{{ T.enabledForFuture }}</p>
            <button v-else type="button" class="btn btn-outline btn-sm min-h-11 w-full rounded-xl" data-bug-report-enable @click="enableForFuture">{{ T.enableForFuture }}</button>
          </template>
          <p v-if="platform !== 'web'" class="text-[13px] text-base-content/75" data-bug-report-system>{{ T.systemNote(platform) }}</p>
          <p class="text-[13px] text-base-content/75"><TermText :text="T.changeInSettings" /></p>
        </div>

        <details class="rounded-lg bg-base-200" :open="previewOpen" data-bug-report-preview @toggle="onPreviewToggle">
          <summary class="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">{{ T.preview }}</summary>
          <div class="space-y-2 px-3 pb-3">
            <p class="text-[13px] text-base-content/75">{{ T.previewHint }}</p>
            <pre class="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-base-100 p-2 text-[11px] leading-snug" data-bug-report-json>{{ previewText }}</pre>
          </div>
        </details>

        <p v-if="error" class="text-[15px] text-error" role="alert" data-bug-report-error>{{ error }}</p>
        <div class="space-y-2.5">
          <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="busy" data-bug-report-send @click="send">
            <span v-if="busy" class="loading loading-spinner loading-sm"></span>{{ busy ? T.sending : T.send }}
          </button>
          <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-bug-report-cancel @click="cancel">{{ busy ? T.cancelSending : T.cancel }}</button>
        </div>
      </template>
    </div>
  </BridgeSheet>
</template>
