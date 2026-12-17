<script setup lang="ts">
/**
 * Wiederverwendbare Rückfrage vor destruktiven Aktionen im Einsatz — bewährtes Muster wie die
 * Lösch-Bestätigung im Editor (ContainerTreeNode): Abbrechen (ghost, leading) + roter Destruktiv-Button
 * (trailing) mit spezifischem Verb statt OK/Ja; Backdrop + ESC = Abbrechen. Sichtbarkeit steuert die
 * Aufrufstelle per v-if (wie MoveToPicker).
 *
 * Härtungen (quellenbasiert: NN/g confirmation-dialog + ok-cancel, Apple HIG alerts, M3 dialogs):
 * - Initialfokus auf „Abbrechen" (sicherer Default, nie der Destruktiv-Button); Fokus-Rückgabe beim
 *   Schließen; minimaler Fokus-Trap zwischen den zwei Buttons (Backdrop ist tabindex=-1).
 * - ESC auf Fenster-Ebene (greift auch, wenn der Fokus den Dialog verlassen hat).
 * - Scharfschalt-Sperre: Bestätigen ist die ersten 350 ms sichtbar disabled — der zweite Tap eines
 *   Doppel-Taps darf die irreversible Aktion nicht ungelesen auslösen (Einsatzkontext: Stress/Handschuhe).
 * - min-h-12 = 48 px Touchfläche (Material/Android-Ziel; daisyUI-5-btn ist real nur 40 px hoch).
 *
 * Optional ein dritter Knopf `altLabel` (Ereignis `alt`) zwischen den beiden, z. B. „Speichern“ in der Rückfrage
 * „Änderungen verwerfen?“ der PZN-Bibliothek (Maintainer 2026-12-09): Stil wie der Speichern-Knopf daneben
 * (btn-primary), dieselbe Scharfschalt-Sperre, im Fokus-Trap. Der Destruktiv-Knopf ist dann umrandet (btn-error
 * btn-outline wie „Verwerfen“ in OptionsDialog), sonst sähen Speichern und Verwerfen fast gleich aus.
 *
 * Teleport an body: der Einsatz-Shell hat backdrop-blur-Vorfahren, die fixed/Modal sonst auf den
 * Inhaltsbereich einsperren (gleiches Muster wie Scan-Sheet/PackageScanOverlay).
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ title: string; message?: string; confirmLabel: string; altLabel?: string }>()
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void; (e: 'alt'): void }>()

const cancelBtn = ref<HTMLButtonElement | null>(null)
const altBtn = ref<HTMLButtonElement | null>(null)
const confirmBtn = ref<HTMLButtonElement | null>(null)
const armed = ref(false)
let armTimer: ReturnType<typeof setTimeout> | null = null
let restoreFocus: HTMLElement | null = null

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    emit('cancel')
  } else if (e.key === 'Tab') {
    // Minimaler Fokus-Trap: Tab zykliert zwischen Abbrechen, (dem dritten Knopf) und Bestätigen.
    const first = cancelBtn.value
    const last = confirmBtn.value
    if (!first || !last) return
    const inside = document.activeElement === first || document.activeElement === last || (!!altBtn.value && document.activeElement === altBtn.value)
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    } else if (!inside) {
      e.preventDefault()
      first.focus()
    }
  }
}
onMounted(() => {
  restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  cancelBtn.value?.focus()
  window.addEventListener('keydown', onKeydown)
  armTimer = setTimeout(() => (armed.value = true), 350)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  if (armTimer) clearTimeout(armTimer)
  restoreFocus?.focus() // Trigger weg (Zeile gelöscht) -> No-op, unkritisch
})
</script>

<template>
  <Teleport to="body">
    <div class="modal modal-open" role="dialog" aria-modal="true" :aria-label="title">
      <div class="modal-box">
        <h3 class="text-base font-semibold">{{ title }}</h3>
        <p v-if="message" class="pt-2 text-sm text-base-content/75">{{ message }}</p>
        <div class="modal-action">
          <button ref="cancelBtn" type="button" class="btn btn-ghost min-h-12" @click="emit('cancel')">Abbrechen</button>
          <button v-if="altLabel" ref="altBtn" type="button" class="btn btn-primary min-h-12" :disabled="!armed" data-confirm-alt @click="emit('alt')">{{ altLabel }}</button>
          <button ref="confirmBtn" type="button" class="btn btn-error min-h-12" :class="altLabel ? 'btn-outline' : ''" :disabled="!armed" @click="emit('confirm')">{{ confirmLabel }}</button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Abbrechen" tabindex="-1" @click="emit('cancel')"></button>
    </div>
  </Teleport>
</template>
