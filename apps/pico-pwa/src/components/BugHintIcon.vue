<script setup lang="ts">
/** Der Käfer, wie er oben in der Kopfzeile steht (App.vue, data-header-bug), für den Hinweis „Fehler melden“ als Bild.
 *  Pfad und Maße gleich wie oben (Wächter bugReportHint.test.ts), mit Punkt wie während der Aufzeichnung. */
import { BUG_PATH } from '@/composables/bugReportHint'

defineProps<{ dot?: boolean }>()
</script>

<template>
  <span class="relative grid size-11 shrink-0 place-items-center" aria-hidden="true">
    <span class="grid size-8 place-items-center rounded-full bg-primary/15 text-primary">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-[22px]">
        <path stroke-linecap="round" stroke-linejoin="round" :d="BUG_PATH" />
      </svg>
    </span>
    <span v-if="dot" class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary"></span>
  </span>
</template>
