<script setup lang="ts">
/**
 * Firmware der Bridge: Version auf der Bridge und in der App, Update über die App (useFirmwareUpdate, signiert,
 * wie bisher) mit Fortschritt. Ältere Firmware ohne Update über die App: Hinweis auf die .uf2-Datei.
 * Build 43: Meldet sich die Bridge nach dem Neustart länger nicht (Handy hat ihr WLAN verloren), „Mit Bridge-WLAN
 * verbinden“ wie im Ablauf „Bridge einrichten“ (Android ohne bekannte Bridge-Adresse gleich zu Beginn); das Update fragt
 * weiter und meldet sich, sobald sie antwortet. Meldet sie sich gar nicht, liest das Fenster die Version nach dem
 * Verbinden. Das Ergebnis kommt aus dem gemeinsamen Update-Zustand, auch wenn das Fenster erst währenddessen öffnet.
 * Vom Hinweis oben (künftige Updates bei eingerichteter Bridge): open({ autoStart: true }) startet das Update gleich.
 */
import { computed, ref, watch } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import { usePicoDevice } from '@/pico/usePicoDevice'
import { useFirmwareUpdate } from '@/pico/useFirmwareUpdate'
import { useFirmwareNotice } from '@/pico/useFirmwareNotice'
import TermText from '@/components/TermText.vue'
import { BRIDGE_PAGE_TEXT as T, BRIDGE_SETUP_TEXT as S } from '@resqdocs/protocol-core-ui/terms'

const emit = defineEmits<{ (e: 'updated'): void }>()
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const { status, busy, error, fetchStatus } = usePicoDevice()
const fw = useFirmwareUpdate()
// Version vor dem Öffnen (z. B. während eines laufenden Updates, wenn die Bridge gerade nicht antwortet).
const notice = useFirmwareNotice()
const msg = ref<{ ok: boolean; text: string } | null>(null)
const rejoining = ref(false)
/** Während des Neustarts dem Bridge-WLAN wieder beitreten (wartet ein automatisches Wiederverbinden ab). */
async function rejoin(): Promise<void> {
  if (rejoining.value) return
  rejoining.value = true
  try {
    await fw.rejoin()
  } finally {
    rejoining.value = false
  }
}
/** Nach „nicht wieder erreichbar“: verbinden und die Version lesen. */
async function verify(): Promise<void> {
  if (rejoining.value) return
  rejoining.value = true
  try {
    const r = await fw.verify()
    msg.value = r.ok ? { ok: true, text: T.fwDone(r.version ?? '') } : { ok: false, text: r.version ? T.fwFailed(r.error ?? '') : r.error ?? S.connectFailed }
    await fetchStatus()
    if (r.ok) emit('updated')
  } finally {
    rejoining.value = false
  }
}
// Ergebnis des gemeinsamen Updates, auch wenn es vor dem Öffnen dieses Fensters begann.
watch(() => fw.phase.value, async (p) => {
  if (!sheet.value?.isOpen()) return
  if (p === 'done') {
    msg.value = { ok: true, text: T.fwDone(fw.manifest?.version ?? '') }
    await fetchStatus()
    emit('updated')
  } else if (p === 'error' && !fw.lost.value) {
    msg.value = { ok: false, text: T.fwFailed(fw.error.value ?? '') }
  }
})

const state = computed(() => fw.updateFor(status.value))
const phaseText = computed(() => {
  switch (fw.phase.value) {
    case 'uploading': return T.fwUploading(Math.round(fw.progress.value * 100))
    case 'verifying': return T.fwVerifying
    case 'rebooting': return T.fwRebooting
    default: return ''
  }
})

async function open(o: { autoStart?: boolean } = {}): Promise<void> {
  msg.value = null
  if (!fw.running.value) fw.reset()
  sheet.value?.open()
  if (fw.running.value) return
  await fetchStatus()
  if (o.autoStart && state.value === 'available') void update()
}
defineExpose({ open })

/** Update starten; Fertig und Fehler setzt der Wächter auf fw.phase. */
async function update(): Promise<void> {
  msg.value = null
  const r = await fw.start()
  if (!r.ok && !r.lost && !msg.value) msg.value = { ok: false, text: T.fwFailed(r.error ?? '') }
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="T.fwTitle">
    <div class="space-y-4" data-bridge-firmware>
      <div class="grid grid-cols-2 gap-2.5">
        <div class="space-y-1 rounded-2xl border border-base-300 px-3.5 py-3">
          <span class="block text-[13px] text-base-content/75">{{ T.fwOnBridge }}</span>
          <span class="block text-xl font-bold">{{ status?.fwVersion || notice.bridgeVersion.value || T.fwUnknown }}</span>
        </div>
        <div class="space-y-1 rounded-2xl px-3.5 py-3" :class="state === 'available' ? 'border-2 border-base-content bg-base-200' : 'border border-base-300'">
          <span class="block text-[13px] text-base-content/75">{{ T.fwInApp }}</span>
          <span class="block text-xl font-bold">{{ fw.manifest?.version || T.fwUnknown }}</span>
        </div>
      </div>

      <template v-if="fw.running.value">
        <div class="space-y-2.5" role="status" data-bridge-fw-progress>
          <span class="block text-base font-semibold">{{ phaseText }}</span>
          <progress class="progress progress-secondary h-2.5 w-full" :value="fw.progress.value" max="1" />
          <span v-if="fw.phase.value !== 'rebooting'" class="block text-sm text-base-content/75">{{ T.fwRunningNote }}</span>
        </div>
        <template v-if="fw.phase.value === 'rebooting' && (fw.needsTap.value || fw.waiting.value)">
          <p class="text-[15px] leading-snug" data-bridge-fw-waiting>{{ fw.needsTap.value ? S.fwRejoinTap : S.fwWaiting }}</p>
          <button type="button" class="btn btn-outline min-h-12 w-full rounded-xl" :disabled="rejoining" data-bridge-fw-rejoin @click="rejoin">
            <span v-if="rejoining" class="loading loading-spinner loading-sm"></span>{{ T.connectWlan }}
          </button>
        </template>
      </template>
      <!-- Die Bridge hat sich nach dem Neustart nicht gemeldet: verbinden, dann liest das Fenster die Version. -->
      <template v-else-if="fw.lost.value">
        <p class="text-[15px] leading-snug" role="status" data-bridge-fw-lost>{{ S.fwLost }}</p>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="rejoining" data-bridge-fw-verify @click="verify">
          <span v-if="rejoining" class="loading loading-spinner loading-sm"></span>{{ T.connectWlan }}
        </button>
      </template>
      <template v-else>
        <p v-if="busy" class="flex min-h-11 items-center gap-2 text-sm text-base-content/75" role="status"><span class="loading loading-spinner loading-sm"></span></p>
        <p v-else-if="state === 'no-bundle'" class="text-[15px]">{{ T.fwNoBundle }}</p>
        <p v-else-if="state === 'no-status'" class="text-[15px]">{{ T.fwNoStatus }}</p>
        <p v-else-if="state === 'unsupported'" class="text-[15px]">{{ T.fwUnsupported(status?.fwVersion ?? '') }}</p>
        <p v-else-if="state === 'up-to-date'" class="text-[15px] text-success">{{ T.fwUpToDate }}</p>
        <p v-if="error && !busy" class="text-sm text-error"><TermText :text="error" /></p>
        <template v-if="state === 'available'">
          <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
            <span>{{ T.fwKeepPlugged }}</span>
          </div>
          <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="busy" data-bridge-fw-start @click="update">{{ T.fwStart }}</button>
        </template>
        <button v-else-if="state === 'no-status'" type="button" class="btn btn-outline min-h-12 w-full rounded-xl" :disabled="busy" @click="fetchStatus">{{ T.fwRecheck }}</button>
      </template>
      <p v-if="msg" class="text-sm" :class="msg.ok ? 'text-success' : 'text-error'" role="status">{{ msg.text }}</p>
    </div>
  </BridgeSheet>
</template>
