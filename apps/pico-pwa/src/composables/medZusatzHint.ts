// medZusatzHint.ts — Einmalige Erklärung „Blutverdünnung und Diabetes“ (Maintainer 2026-12-16): erscheint, bevor die
// Liste eines Medikationsplans mit Zusatz zum ersten Mal aufgeht, nicht beim Start (dort stehen schon Einführung,
// Bridge-Hinweis und „Fehler melden“). Gemerkt in settings.dismissedHints, keine neue Einstellung.
import { ref } from 'vue'
import { useStorage } from '@/storage/useStorage'

import { MED_ZUSATZ_HINT_ID, medZusatzHintDue } from './medZusatzHintDue'

export { MED_ZUSATZ_HINT_ID, medZusatzHintDue }
export type MedZusatzChoice = 'open' | 'library'

/** Wartende Anfrage: MedZusatzHint.vue zeigt sich, solange sie steht, und beantwortet sie. */
export const medZusatzHintPending = ref<((c: MedZusatzChoice) => void) | null>(null)
/** Darf die Erklärung in die PZN-Bibliothek führen? (nicht aus einem Fenster heraus, das offen bliebe) */
export const medZusatzCanLeave = ref(true)
let pendingPromise: Promise<MedZusatzChoice> | null = null
/** „Zur PZN-Bibliothek“: SettingsTab öffnet die Seite, App.vue wechselt in den Tab Einstellungen. */
export const pznLibraryRequest = ref(0)

/** Für listCapture.medplanScan.zusatzIntro: schon gesehen = sofort öffnen, sonst auf die Antwort warten. Ein zweiter
 *  Aufruf, solange die Erklärung steht (doppelter Tipp), wartet auf dieselbe Antwort. */
export function medZusatzIntro(o?: { canLeave?: boolean }): Promise<MedZusatzChoice> {
  const storage = useStorage()
  if (!medZusatzHintDue(storage.settings.dismissedHints)) return Promise.resolve('open')
  if (pendingPromise) return pendingPromise
  medZusatzCanLeave.value = o?.canLeave !== false
  pendingPromise = new Promise((resolve) => {
    medZusatzHintPending.value = resolve
  })
  return pendingPromise
}

export function answerMedZusatzHint(choice: MedZusatzChoice): void {
  const storage = useStorage()
  const hints = storage.settings.dismissedHints
  if (!hints.includes(MED_ZUSATZ_HINT_ID)) void storage.saveSettings({ dismissedHints: [...hints, MED_ZUSATZ_HINT_ID] })
  const resolve = medZusatzHintPending.value
  medZusatzHintPending.value = null
  pendingPromise = null
  if (choice === 'library') pznLibraryRequest.value++
  resolve?.(choice)
}
