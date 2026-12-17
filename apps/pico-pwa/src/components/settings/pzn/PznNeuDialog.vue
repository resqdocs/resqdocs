<script setup lang="ts">
/**
 * „Neuer Eintrag“: Packung scannen oder PZN eintippen, dann „Weiter“ in den Eintrag. Gibt es die PZN schon, öffnet
 * die Seite den vorhandenen Eintrag. Fenster von unten (daisyUI modal-bottom), Zurück über ✕ (data-back-close).
 */
import { nextTick, ref, watch } from 'vue'
import { normalizePzn } from '@/medications/pznLibrary'

const props = defineProps<{ start?: 'scan' | 'manual' }>()
const emit = defineEmits<{ scan: []; pzn: [pzn: string]; close: [] }>()

const mode = ref<'scan' | 'manual'>(props.start ?? 'manual')
const pznInput = ref('')
const error = ref<string | null>(null)
const field = ref<HTMLInputElement | null>(null)
watch(field, (el) => {
  if (el) void nextTick(() => el.focus({ preventScroll: true }))
})

function weiter(): void {
  if (mode.value === 'scan') {
    emit('scan')
    return
  }
  const norm = normalizePzn(pznInput.value)
  if (!norm) {
    error.value = 'Ungültige PZN (4 bis 8 Ziffern erwartet).'
    return
  }
  emit('pzn', norm)
}
const tile = (on: boolean): string =>
  `flex w-full items-start gap-3 rounded-2xl p-3.5 text-left ${on ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'}`
</script>

<template>
  <Teleport to="body">
    <div class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" aria-label="Neuer Eintrag" data-pzn-neu>
      <!-- Aufbau wie die Fenster der Seite Bridge (BridgeSheet): Titel links, Schließen rechts. -->
      <div class="modal-box relative max-h-[92vh] space-y-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-lg font-bold leading-tight">Neuer Eintrag</h2>
          <button type="button" class="btn btn-ghost btn-circle -mr-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Schließen" data-back-close @click="emit('close')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <button type="button" :class="tile(mode === 'scan')" :aria-pressed="mode === 'scan'" data-pzn-neu-scan @click="mode = 'scan'; error = null">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true"><path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 12h8" /></svg>
          <span class="min-w-0 space-y-0.5">
            <span class="block font-semibold">Packung scannen</span>
            <span class="block text-sm text-base-content/75">Strichcode auf der Packung. Die PZN wird gelesen, den Rest trägst du ein.</span>
          </span>
        </button>
        <button type="button" :class="tile(mode === 'manual')" :aria-pressed="mode === 'manual'" data-pzn-neu-manuell @click="mode = 'manual'">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" /></svg>
          <span class="min-w-0 space-y-0.5">
            <span class="block font-semibold">PZN eintippen</span>
            <span class="block text-sm text-base-content/75">8 Ziffern, steht auf der Packung unter dem Strichcode.</span>
          </span>
        </button>
        <label v-if="mode === 'manual'" class="block space-y-1">
          <span class="block text-sm font-semibold">PZN</span>
          <input ref="field" v-model="pznInput" class="input w-full font-mono" inputmode="numeric" placeholder="z. B. 12345678" autocomplete="off" enterkeyhint="go" data-pzn-neu-input @keydown.enter.prevent="weiter" @input="error = null" />
        </label>
        <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-pzn-neu-weiter @click="weiter">Weiter</button>
        <p class="text-xs text-base-content/75">Gibt es die PZN schon, öffnet sich der vorhandene Eintrag.</p>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Schließen" tabindex="-1" @click="emit('close')"></button>
    </div>
  </Teleport>
</template>
