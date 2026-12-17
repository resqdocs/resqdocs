// typingKeepAlive.ts — wie lange die Bluetooth-Verbindung während des Tippens gehalten wird (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08: Die Verbindung wird 120 s nach dem Ende des Tippens frei, berechnet als
// kalkulierte Tippzeit + 120 s ab dem Moment, in dem die Bridge den Auftrag angenommen hat. Eine Pause verlängert um
// ihre Dauer. Bis dahin bleiben Fortschritt, Pause und Abbrechen ohne neues Verbinden möglich; danach ist die Bridge
// für ein anderes Handy frei. Die App kennt Zeichenzahl und Tempo (estimateMsPerChar, eher zu lang als zu kurz).
// Meldet die Bridge das Ende früher (fertig oder abgebrochen), gilt 120 s ab diesem Moment.
// Getrennt wird nie mitten in einem Auftrag (ble/idleRelease.ts); das Tippen selbst läuft auf der Bridge immer
// weiter, eine Trennung bricht es nie ab (Firmware BleLink.h setzt nur die Verbindung zurück).
import { estimateMsPerChar } from './typingProgress.ts'
import { BLE_IDLE_RELEASE_MS } from './ble/idleRelease.ts'

/** So lange hält die Bridge einen angehaltenen Auftrag, dann bricht sie ihn ab (Firmware TypeJob.h). */
export const TYPE_PAUSE_TIMEOUT_MS = 5 * 60 * 1000

/** Kalkulierte Tippzeit (ms) für so viele Zeichen beim eingestellten Tempo. */
export function typingDurationMs(total: number, delayMs: number): number {
  return Math.max(0, Math.floor(total)) * estimateMsPerChar(delayMs)
}

export function createTypingKeepAlive(set: (until: number | null) => void) {
  let typingEnd: number | null = null // erwartetes Ende des Tippens (ohne die 120 s)
  let pausedAt: number | null = null
  return {
    /** Die Bridge hat den Auftrag angenommen (acceptedAt). */
    start(acceptedAt: number, total: number, delayMs: number): void {
      typingEnd = acceptedAt + typingDurationMs(total, delayMs)
      pausedAt = null
      set(typingEnd + BLE_IDLE_RELEASE_MS)
    },
    /** Angehalten: halten, solange die Bridge den Auftrag aufbewahrt, plus Rest und 120 s. */
    pause(now: number): void {
      if (typingEnd === null || pausedAt !== null) return
      pausedAt = now
      set(now + TYPE_PAUSE_TIMEOUT_MS + Math.max(0, typingEnd - now) + BLE_IDLE_RELEASE_MS)
    },
    /** Fortgesetzt: die ursprüngliche Frist, verlängert um die Dauer der Pause. */
    resume(now: number): void {
      if (typingEnd === null || pausedAt === null) return
      typingEnd += Math.max(0, now - pausedAt)
      pausedAt = null
      set(typingEnd + BLE_IDLE_RELEASE_MS)
    },
    /** Fertig oder abgebrochen: noch 120 s ab jetzt. */
    end(now: number): void {
      if (typingEnd === null) return
      typingEnd = null
      pausedAt = null
      set(now + BLE_IDLE_RELEASE_MS)
    },
  }
}
