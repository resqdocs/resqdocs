<script setup lang="ts">
/**
 * Karte „Neu in 3.0“ oben auf der Seite Bridge (Build 43, Prototyp „Bridge-Einrichtung 3.0“; Wortlaut Maintainer
 * sinngemäß): beim ersten Öffnen nach dem Update, bis „Verstanden“ oder bis der Ablauf fertig ist (dismissedHints
 * bridge-page-3.0, pico/bridgeSetup.ts cardDue). Drei Schritte mit Stand (erledigt grün abgehakt), ein Knopf führt in den
 * offenen Schritt des Ablaufs „Bridge einrichten“. Optik wie der Schritt „Für diese Schicht koppeln“ im Verbinden-Fenster.
 */
import { computed } from 'vue'
import type { FirmwareState, SetupStep } from '@/pico/bridgeSetup'
import { BRIDGE_PAGE_TEXT as T, BRIDGE_SETUP_TEXT as S } from '@resqdocs/protocol-core-ui/terms'

const props = defineProps<{ connected: boolean; firmware: FirmwareState; version: string | null; paired: boolean; bleOk: boolean }>()
const emit = defineEmits<{ (e: 'step', at: SetupStep): void; (e: 'ok'): void }>()

// Gekoppelt geht nur mit 0.6.0: dann sind alle drei Schritte erledigt.
const s1 = computed(() => props.connected || props.paired)
const s2 = computed(() => props.paired || props.firmware === 'ok')
const s3 = computed(() => props.paired)
const all = computed(() => s1.value && s2.value && s3.value)
const rows = computed(() => [
  { n: 1, ok: s1.value, title: S.cardStepConnect, sub: '' },
  { n: 2, ok: s2.value, title: S.cardStepFirmware, sub: s2.value ? '' : props.firmware === 'old' && props.version ? S.cardFirmwareOn(props.version) : S.cardFirmwareUnknown },
  { n: 3, ok: s3.value, title: S.cardStepPair, sub: '' },
])
/** Knopf in den offenen Schritt. */
const next = computed<{ at: SetupStep; label: string } | null>(() => {
  if (!s1.value) return { at: 'connect', label: T.connectWlan }
  if (!s2.value) return { at: 'firmware', label: S.cardCheckFirmware }
  if (!s3.value) return { at: 'pair', label: T.pair }
  return null
})
</script>

<template>
  <section class="space-y-3 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" :aria-label="S.newIn" data-bridge-setup-card>
    <div class="space-y-1">
      <p class="text-[13px] font-bold uppercase tracking-wider text-primary">{{ S.newIn }}</p>
      <h3 class="text-lg font-bold leading-tight">{{ all ? S.cardTitleDone : S.cardTitleOpen }}</h3>
      <p class="text-[15px] leading-snug">{{ S.cardIntro }}</p>
    </div>
    <ol class="space-y-2.5">
      <li v-for="r in rows" :key="r.n" class="flex items-start gap-3" :data-setup-card-step="r.n" :data-done="r.ok ? '' : undefined">
        <span v-if="r.ok" class="badge badge-success badge-lg shrink-0" :aria-label="S.done">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </span>
        <span v-else class="badge badge-primary badge-lg shrink-0">{{ r.n }}</span>
        <span class="min-w-0 text-[15px] leading-snug">
          <strong class="block">{{ r.title }}</strong>
          <span v-if="r.sub" class="block text-[13px] text-base-content/75">{{ r.sub }}</span>
        </span>
      </li>
    </ol>
    <p class="text-sm text-base-content/75">{{ bleOk ? S.cardBle : S.noBle }}</p>
    <button v-if="next" type="button" class="btn btn-primary min-h-12 w-full rounded-xl" data-setup-card-next @click="emit('step', next.at)">{{ next.label }}</button>
    <button type="button" class="btn min-h-12 w-full rounded-xl" :class="next ? 'btn-ghost' : 'btn-outline'" data-setup-card-ok @click="emit('ok')">{{ S.understood }}</button>
  </section>
</template>
