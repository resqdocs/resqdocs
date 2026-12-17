<script setup lang="ts">
/**
 * Gäste der eigenen Bridge (pairingAdmin.listBridgePairings / removeBridgePairing, über useBridgePairing): wer die
 * Bridge gerade für eine Schicht gekoppelt hat, je Zeile „Entfernen“ mit Rückfrage. Die App verbindet selbst; antwortet
 * die Bridge nicht, steht eine Führung statt eines Fehlers da (Maintainer 2026-12-15).
 */
import { ref } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import { untilTime } from './bridgeTime'
import { useBridgePairing } from '@/pico/useBridgePairing'
import type { BridgePairingEntry } from '@/pico/pairingAdmin'
import { GUEST_PAIRING_MS } from '@/pico/bridgePairings'
import { BRIDGE_GIVEAWAY_TEXT as G, BRIDGE_PAGE_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const emit = defineEmits<{ (e: 'count', bridgeId: string, n: number): void }>()
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const pairing = useBridgePairing()
const bridge = ref<{ bridgeId: string; name: string }>({ bridgeId: '', name: '' })
const guests = ref<BridgePairingEntry[]>([])
const loading = ref(false)
const busy = ref<string | null>(null)
/** Gast, der gerade entfernt werden soll (Rückfrage) */
const ask = ref<BridgePairingEntry | null>(null)
/** Die Bridge antwortet nicht: Führung mit „Noch einmal versuchen“ statt Fehler */
const notReached = ref(false)

async function load(): Promise<void> {
  loading.value = true
  notReached.value = false
  try {
    const r = await pairing.guestsOf(bridge.value.bridgeId)
    if (r === 'notConnected') {
      guests.value = []
      notReached.value = true
      return
    }
    guests.value = r
    emit('count', bridge.value.bridgeId, r.length)
  } catch {
    guests.value = []
    notReached.value = true
  } finally {
    loading.value = false
  }
}

async function open(b: { bridgeId: string; name: string }): Promise<void> {
  bridge.value = b
  guests.value = []
  ask.value = null
  sheet.value?.open()
  await load()
}
defineExpose({ open })

async function remove(g: BridgePairingEntry): Promise<void> {
  ask.value = null
  busy.value = g.phoneId
  try {
    const r = await pairing.removeGuest(bridge.value.bridgeId, g.phoneId)
    if (r === 'notConnected') notReached.value = true
    else await load()
  } catch {
    notReached.value = true
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="T.guestsTitle(bridge.name || 'deiner Bridge')">
    <div class="space-y-4" data-guests-sheet>
      <p class="text-[15px] leading-snug text-base-content/75">{{ T.guestsIntro }}</p>
      <!-- Rückfrage vor dem Entfernen (Review 2026-12-15, K5) -->
      <div v-if="ask" class="space-y-3 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" data-guest-confirm>
        <p class="text-base font-semibold">{{ G.guestConfirm(ask.label || T.guestPhone) }}</p>
        <p class="text-[15px] leading-snug text-base-content/75">{{ G.guestConfirmText(bridge.name || 'die Bridge') }}</p>
        <button type="button" class="btn btn-primary min-h-11 w-full rounded-xl" data-guest-confirm-yes @click="remove(ask)">{{ T.guestRemove }}</button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="ask = null">{{ G.cancel }}</button>
      </div>
      <!-- Bridge antwortet nicht: Führung, kein Fehler -->
      <div v-if="notReached" class="space-y-3" data-guests-not-reached>
        <p class="text-[15px] leading-snug">{{ G.guestsNotReached(bridge.name || 'Die Bridge') }}</p>
        <button type="button" class="btn btn-primary min-h-11 w-full rounded-xl" @click="load">{{ G.guestsRetry }}</button>
      </div>
      <div class="overflow-hidden rounded-2xl border border-base-300">
        <p v-if="loading" class="flex min-h-14 items-center justify-center gap-2 text-sm text-base-content/75" role="status">
          <span class="loading loading-spinner loading-sm"></span>
        </p>
        <template v-else>
          <div v-for="g in guests" :key="g.phoneId" class="flex items-center gap-3 border-b border-base-300 py-2.5 pl-3.5 pr-3 last:border-b-0" data-bridge-guest-row>
            <span class="grid size-[38px] shrink-0 place-items-center rounded-full bg-primary/15 text-primary" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block break-words text-base font-semibold leading-snug">{{ g.label || T.guestPhone }}</span>
              <span class="block text-sm text-base-content/75">{{ T.guestUntil(untilTime(g.createdTs * 1000 + GUEST_PAIRING_MS, Date.now())) }}</span>
            </span>
            <button type="button" class="btn btn-outline btn-error btn-sm min-h-11 rounded-xl" :disabled="busy !== null" @click="ask = g">
              <span v-if="busy === g.phoneId" class="loading loading-spinner loading-sm"></span>{{ T.guestRemove }}
            </button>
          </div>
          <p v-if="!guests.length && !notReached" class="px-3.5 py-4 text-center text-[15px] text-base-content/75">{{ T.guestsEmpty }}</p>
        </template>
      </div>
      <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
        <span>{{ T.guestsHint }}</span>
      </div>
      <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" @click="sheet?.close()">{{ T.done }}</button>
    </div>
  </BridgeSheet>
</template>
