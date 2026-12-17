<script setup lang="ts">
/**
 * „Für Fortgeschrittene“ (eingeklappt): Stand der Bridge (GET /status), Adresse der Bridge, Verbindung prüfen,
 * Status abrufen, technischer Hinweis. Was vorher in DeviceSection für Fachleute stand, bleibt hier erreichbar.
 */
import { ref } from 'vue'
import { usePicoDevice } from '@/pico/usePicoDevice'
import { normalizeBridgeUrl } from '@/pico/bridgeUrl'
import TermText from '@/components/TermText.vue'
import { BRIDGE_PAGE_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const { reachable, status, busy, error, baseUrl, setBaseUrl, checkHealth, fetchStatus } = usePicoDevice()
const open = ref(false)
const draftUrl = ref<string>(baseUrl.value)
const urlError = ref<string | null>(null)

// Feld und gespeicherter Wert stimmen nach dem Verlassen immer ueberein: ohne Schema wird http:// ergaenzt,
// leer springt auf die gespeicherte Adresse zurueck, ein fremdes Schema wird benannt statt still verworfen.
function commitUrl(): void {
  const r = normalizeBridgeUrl(draftUrl.value)
  if (r && !r.ok) {
    urlError.value = r.error
    return
  }
  urlError.value = null
  if (r) setBaseUrl(r.url)
  draftUrl.value = r ? r.url : baseUrl.value
}
</script>

<template>
  <section class="overflow-hidden rounded-box bg-base-100 shadow" :aria-label="T.advanced" data-bridge-advanced>
    <button type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" :aria-expanded="open" @click="open = !open">
      <span class="flex-1 text-base">{{ T.advanced }}</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5 text-base-content/75 transition-transform" :class="{ 'rotate-180': open }" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    <div v-if="open" class="space-y-3 px-4 pb-4">
      <dl v-if="status" class="grid grid-cols-[110px_minmax(0,1fr)] gap-y-1.5 text-sm">
        <dt class="text-base-content/75">{{ T.rowName }}</dt><dd>{{ status.name }}</dd>
        <dt class="text-base-content/75">{{ T.advFirmware }}</dt><dd>{{ status.fwVersion }}</dd>
        <dt class="text-base-content/75">{{ T.advApi }}</dt><dd>{{ status.apiVersion }}</dd>
        <dt class="text-base-content/75">{{ T.advReady }}</dt><dd>{{ status.ready ? 'ja' : 'nein' }}</dd>
        <dt class="text-base-content/75">{{ T.advTarget }}</dt><dd>{{ status.defaultOs }}</dd>
      </dl>
      <label class="form-control block">
        <span class="label-text mb-1 block">Adresse der Bridge</span>
        <input
          v-model="draftUrl"
          class="input input-bordered input-sm min-h-11 w-full"
          placeholder="http://10.10.10.1"
          aria-label="Adresse der Bridge"
          :aria-invalid="urlError ? 'true' : undefined"
          aria-describedby="bridge-url-error"
          @change="commitUrl"
        />
        <span v-if="urlError" id="bridge-url-error" class="mt-1 block text-xs text-error" role="alert">{{ urlError }}</span>
      </label>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-outline btn-sm min-h-11 rounded-xl" :disabled="busy" data-bridge-check @click="checkHealth">{{ T.advCheck }}</button>
        <button type="button" class="btn btn-outline btn-sm min-h-11 rounded-xl" :disabled="busy" data-bridge-status @click="fetchStatus">{{ T.advStatus }}</button>
      </div>
      <p v-if="reachable !== null && !error" class="text-sm" role="status">{{ reachable ? T.advReachable : T.advUnreachable }}</p>
      <p v-if="error" class="text-sm text-error"><TermText :text="error" /></p>
      <p class="text-xs text-base-content/75">{{ T.advNote }}</p>
    </div>
  </section>
</template>
