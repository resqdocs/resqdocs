<script setup lang="ts">
/**
 * Unterfenster der Seite Bridge (Gäste, Name, Firmware, Testtext, Koppeln): Blatt von unten wie das Verbinden-Fenster,
 * Titel links, Schließen rechts (44 px), Tipp daneben oder Zurück schließt. Kein ⓘ darin: Seine Erklärung hängt am
 * body und läge unter dem Fenster.
 */
import { ref } from 'vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const dialog = ref<HTMLDialogElement | null>(null)

function open(): void {
  if (!dialog.value?.open) dialog.value?.showModal()
}
function close(): void {
  dialog.value?.close()
}
defineExpose({ open, close, isOpen: () => !!dialog.value?.open })
</script>

<template>
  <dialog ref="dialog" class="modal modal-bottom sm:modal-middle" :aria-label="title" data-bridge-sheet @close="emit('close')">
    <div class="modal-box relative max-h-[92vh] space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-lg font-bold leading-tight">{{ title }}</h3>
        <button type="button" class="btn btn-ghost btn-circle -mr-2 min-h-11 min-w-11 shrink-0 p-0" aria-label="Schließen" @click="close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-6" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      <slot />
    </div>
    <form method="dialog" class="modal-backdrop"><button aria-label="Schließen">Schließen</button></form>
  </dialog>
</template>
