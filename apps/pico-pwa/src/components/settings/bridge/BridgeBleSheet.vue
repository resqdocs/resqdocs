<script setup lang="ts">
/**
 * „Bluetooth einrichten“ (Build 43, Prototyp „Bridge-Einrichtung 3.0“): Die Bluetooth-Kachel stellt bei alter oder
 * unbekannter Firmware ohne Kopplung nicht mehr still um (die App fände die Bridge dort nie, und das Update geht nur
 * über WLAN). Stattdessen dieses Fenster: was fehlt (Firmware 0.6.0, Kopplung), der Weg bleibt WLAN, „Jetzt einrichten“
 * startet den Ablauf beim offenen Schritt und wählt am Ende Bluetooth vor (BridgePage).
 */
import { computed, ref } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import type { FirmwareState } from '@/pico/bridgeSetup'
import { BRIDGE_PAGE_TEXT as T, BRIDGE_SETUP_TEXT as S } from '@resqdocs/protocol-core-ui/terms'

const props = defineProps<{ firmware: FirmwareState; version: string | null; paired: boolean }>()
const emit = defineEmits<{ (e: 'setup'): void; (e: 'bleFirst'): void }>()
/** Firmware unbekannt und nicht gekoppelt: zuerst über Bluetooth suchen statt WLAN zu verlangen (Entwurf „Bluetooth einrichten
 *  3.0“, Maintainer 2026-12-15). Ist die Firmware als alt bekannt, bleibt es beim Ablauf über WLAN. */
const bleFirst = computed(() => props.firmware === 'unknown' && !props.paired)
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)

function open(): void {
  sheet.value?.open()
}
defineExpose({ open })

function firmwareSub(): string {
  if (props.firmware === 'unknown' || !props.version) return S.bleFirmwareUnknown
  return props.firmware === 'old' ? S.bleFirmwareOld(props.version) : S.bleFirmwareOk(props.version)
}
function setupNow(): void {
  sheet.value?.close()
  emit('setup')
}
function searchBle(): void {
  sheet.value?.close()
  emit('bleFirst')
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="S.bleTitle">
    <div v-if="bleFirst" class="space-y-4" data-bridge-ble-first>
      <p class="text-base leading-snug">{{ S.bleFirstIntro }}</p>
      <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
        <span>{{ S.bleFirstHow }}</span>
      </div>
      <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-bridge-ble-first-search @click="searchBle">{{ S.bleFirstSearch }}</button>
      <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" @click="sheet?.close()">{{ T.cancel }}</button>
    </div>
    <div v-else class="space-y-4" data-bridge-ble-setup>
      <p class="text-[15px] leading-snug">{{ S.bleIntro }}</p>
      <ul class="divide-y divide-base-300">
        <li v-for="r in [{ ok: firmware === 'ok', title: S.bleFirmware, sub: firmwareSub() }, { ok: paired, title: S.blePair, sub: paired ? S.blePairDone : S.blePairOpen }]" :key="r.title" class="flex items-start gap-3 py-2.5">
          <span v-if="r.ok" class="badge badge-success badge-lg shrink-0" :aria-label="S.done">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <span v-else class="badge badge-primary badge-lg shrink-0" :aria-label="S.open">!</span>
          <span class="min-w-0">
            <strong class="block text-base">{{ r.title }}</strong>
            <span class="block text-[13px] leading-snug text-base-content/75">{{ r.sub }}</span>
          </span>
        </li>
      </ul>
      <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
        <span>{{ S.bleStaysWlan }}</span>
      </div>
      <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-bridge-ble-setup-now @click="setupNow">{{ S.setupNow }}</button>
      <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" @click="sheet?.close()">{{ T.cancel }}</button>
    </div>
  </BridgeSheet>
</template>
