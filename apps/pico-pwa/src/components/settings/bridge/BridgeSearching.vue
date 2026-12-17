<script setup lang="ts">
/**
 * Such-Animation der Bridge, an allen Stellen gleich (Maintainer 2026-12-08: „einheitlich“): Koppeln, Schritt Suchen,
 * und das Verbinden-Fenster über Bluetooth (Bridge suchen, Verbinde mit Bridge …). Ein drehender Ring, darunter der
 * Stand in einem Satz und ein kurzer Hinweis. Animiert wird nur transform (animate-spin); bei „Bewegung reduzieren“
 * steht der Ring still.
 */
defineProps<{ title: string; hint?: string }>()
</script>

<template>
  <div class="space-y-3 py-2 text-center" role="status" data-bridge-searching>
    <span class="mx-auto block size-16 animate-spin rounded-full border-4 border-base-300 border-t-primary motion-reduce:animate-none" aria-hidden="true"></span>
    <p class="text-lg font-bold">{{ title }}</p>
    <p v-if="hint" class="mx-auto max-w-[300px] text-[15px] leading-snug text-base-content/75">{{ hint }}</p>
  </div>
</template>
