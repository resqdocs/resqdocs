<script setup lang="ts">
/**
 * „Tippen auf dem Zielgerät“ (aus den App-Einstellungen hierher verschoben, Prototyp Maintainer 2026-12-08):
 * Standard-Zielgerät (settings.defaultOs, mit „Dieses Gerät“) und Tippgeschwindigkeit. Gleiche gespeicherten Werte
 * wie bisher; der Regler zeigt Geschwindigkeit, gespeichert wird die Verzögerung (typingSpeed.ts).
 */
import { computed } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { speedFromDelay, delayFromSpeed, typingSpeedLabel, DELAY_MIN_MS, DELAY_MAX_MS, DELAY_STEP_MS } from '@/pico/typingSpeed'
import { isThisDevice } from '@/pico/targetDevice'
import BridgeTargetPicker from './BridgeTargetPicker.vue'
import { BRIDGE_PAGE_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const { settings, saveSettings } = useStorage()

const target = computed({
  get: () => settings.defaultOs,
  set: (v: string) => {
    settings.defaultOs = v
    void saveSettings()
  },
})

/**
 * Der Regler zeigt GESCHWINDIGKEIT, gespeichert wird die VERZOEGERUNG.
 * Ohne diese Umkehrung machte „nach rechts" langsamer - bei einem Feld namens „Tippgeschwindigkeit".
 * Gespeichert bleibt weiterhin typingDelayMs, weil die Bridge genau das erwartet.
 */
const typingSpeed = computed({
  get: () => speedFromDelay(settings.typingDelayMs),
  set: (v: number) => {
    settings.typingDelayMs = delayFromSpeed(v)
  },
})
</script>

<template>
  <div class="space-y-4 rounded-box bg-base-100 px-4 py-3.5 shadow" data-bridge-typing>
    <fieldset class="fieldset">
      <legend class="fieldset-legend">{{ T.target }}</legend>
      <BridgeTargetPicker v-model="target" :with-this-device="true" />
      <p v-if="isThisDevice(settings.defaultOs)" class="text-xs text-base-content/75">{{ T.targetHint }}</p>
    </fieldset>
    <fieldset class="fieldset">
      <div class="flex items-center justify-between">
        <legend class="fieldset-legend">Tippgeschwindigkeit</legend>
        <span class="text-xs text-base-content/75">{{ typingSpeedLabel(settings.typingDelayMs) }}</span>
      </div>
      <input
        v-model.number="typingSpeed"
        type="range"
        :min="DELAY_MIN_MS"
        :max="DELAY_MAX_MS"
        :step="DELAY_STEP_MS"
        class="range range-sm w-full"
        aria-label="Tippgeschwindigkeit der Bridge — weiter rechts tippt schneller"
        :aria-valuetext="typingSpeedLabel(settings.typingDelayMs)"
        @change="saveSettings()"
      />
      <div class="mt-1 flex justify-between text-xs text-base-content/75">
        <span>Langsam</span>
        <span>Schnell</span>
      </div>
    </fieldset>
  </div>
</template>
