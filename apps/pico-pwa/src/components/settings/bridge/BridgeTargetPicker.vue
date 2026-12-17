<script setup lang="ts">
/**
 * Zielgerät als Knopfgruppe (Prototyp Einstellungen > Bridge): gewählt mit Rand und heller Fläche, nie btn-primary.
 * withThisDevice: dazu „Dieses Gerät“ (Dokumentation auf dem Handy, pico/targetDevice.ts); dann zwei Spalten.
 */
import { computed } from 'vue'
import { THIS_DEVICE } from '@/pico/targetDevice'
import { BRIDGE_PAGE_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const props = defineProps<{ withThisDevice: boolean }>()
const model = defineModel<string>({ required: true })
const options = computed(() => {
  const base: { value: string; label: string }[] = [
    { value: 'win_de', label: T.targets.win_de },
    { value: 'mac_de', label: T.targets.mac_de },
    { value: 'ios', label: T.targets.ios },
  ]
  return props.withThisDevice ? [...base, { value: THIS_DEVICE, label: T.targets.this_device }] : base
})
</script>

<template>
  <div role="group" :aria-label="T.target" class="grid gap-1.5" :class="withThisDevice ? 'grid-cols-2' : 'grid-cols-3'" data-bridge-target>
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      class="min-h-11 rounded-[10px] px-2 text-sm font-semibold"
      :class="model === o.value ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"
      :aria-pressed="model === o.value"
      :data-target-option="o.value"
      @click="model = o.value"
    >{{ o.label }}</button>
  </div>
</template>
