<script setup lang="ts">
/**
 * Hinweis „Fehler melden“ (Maintainer 2026-12-15): einmal mit 3.0 für alle, neutral formuliert. Erklärt den Käfer, den Punkt
 * daran (Fehlerprotokoll läuft) und dass es ausschließlich um Fehler geht. Optik und Reihenfolge wie „Neu in 3.0: Bridge
 * koppeln“ (BridgeSetupHint): nach Haftungshinweis, Einführung und dem Bridge-Hinweis, nie zwei Vollbilder übereinander.
 */
import { computed, ref, watch } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { useDisclaimer } from '@/composables/useDisclaimer'
import { setupHintShown, useBridgeSetup } from '@/composables/useBridgeSetup'
import { BUG_HINT_ID, BUG_PATH, bugHintDue, bugHintShown } from '@/composables/bugReportHint'
import { TAB_GUIDE_HINT_ID, guideRequested, testNoticeClosed } from './tabGuideHints'
import { TEST_PHASE } from '@/testPhase'
import TermText from '@/components/TermText.vue'
import BugHintIcon from '@/components/BugHintIcon.vue'
import { BUG_REPORT_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const storage = useStorage()
const disclaimer = useDisclaimer()
const setup = useBridgeSetup()

const tourClosed = computed(() =>
  !guideRequested.value && (TEST_PHASE ? testNoticeClosed.value : storage.settings.dismissedHints.includes(TAB_GUIDE_HINT_ID)),
)
// Kam in dieser Sitzung schon der Bridge-Hinweis, folgt „Fehler melden“ erst beim nächsten Start: „Jetzt einrichten“ und
// „Weg zeigen“ führen weiter in die Bridge, darüber oder dahinter darf kein zweites Vollbild liegen (Review Build 52).
const setupHintSeen = ref(false)
watch(setupHintShown, (v) => { if (v) setupHintSeen.value = true }, { immediate: true })
const visible = computed(() =>
  storage.settingsLoaded.value && setup.ready.value && disclaimer.ready.value && !disclaimer.needsAck.value && tourClosed.value &&
  !setup.hintPending.value && !setupHintShown.value && !setupHintSeen.value && bugHintDue(storage.settings.dismissedHints),
)
watch(visible, (v) => { bugHintShown.value = v }, { immediate: true })

const extendedOn = computed(() => storage.settings.diagLog && storage.settings.diagLogExtended)

function ok(): void {
  if (storage.settings.dismissedHints.includes(BUG_HINT_ID)) return
  storage.settings.dismissedHints = [...storage.settings.dismissedHints, BUG_HINT_ID]
  void storage.saveSettings()
}
/** Empfehlung annehmen: Fehlerprotokoll und die erweiterte Stufe einschalten, wie die Schalter unter Einstellungen >
 *  Fehlerberichte (DiagnosticsSection), dann den Hinweis schließen. Bewusste Handlung der Person, nichts von selbst. */
function enableExtended(): void {
  const hints = storage.settings.dismissedHints
  void storage.saveSettings({ diagLog: true, diagLogExtended: true, dismissedHints: hints.includes(BUG_HINT_ID) ? hints : [...hints, BUG_HINT_ID] })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="fixed inset-0 z-40 overflow-y-auto bg-base-200" role="dialog" aria-modal="true" :aria-label="T.hintTitle" data-bug-report-hint>
      <div class="mx-auto flex min-h-full w-full max-w-md flex-col pl-[max(24px,env(safe-area-inset-left))] pr-[max(24px,env(safe-area-inset-right))] pt-[max(56px,calc(env(safe-area-inset-top)+2.5rem))] sm:max-w-lg">
        <div class="flex-1 pb-2">
          <!-- Kopf: großer Käfer, Titel, eine Zeile Unterzeile (wie „Neu in 3.0: Bridge koppeln“). -->
          <span class="mx-auto block w-fit rounded-full bg-primary/10 p-4 text-primary" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" class="size-10"><path stroke-linecap="round" stroke-linejoin="round" :d="BUG_PATH" /></svg>
          </span>
          <h1 class="mt-4 text-center text-2xl font-bold">{{ T.hintTitle }}</h1>
          <p class="mx-auto mt-1 max-w-[30ch] text-center text-[15px] text-base-content/75">{{ T.hintSub }}</p>

          <!-- Drei Zeilen als Liste auf einer Fläche: Bild links, kurze Überschrift, ein bis zwei Sätze gedämpft
               (Maintainer 2026-12-16: angenehm lesbar, klare Rangordnung). -->
          <ul class="mt-6 divide-y divide-base-300/70 rounded-2xl bg-base-100 shadow-sm">
            <li class="flex items-start gap-3 p-4">
              <BugHintIcon data-bug-hint-icon />
              <div class="min-w-0 pt-0.5"><h2 class="text-base font-semibold leading-snug">{{ T.hintKaeferTitle }}</h2><p class="mt-1 text-sm leading-relaxed text-base-content/75">{{ T.hintKaefer }}</p></div>
            </li>
            <li class="flex items-start gap-3 p-4">
              <BugHintIcon dot data-bug-hint-icon-dot />
              <div class="min-w-0 pt-0.5"><h2 class="text-base font-semibold leading-snug">{{ T.hintPunktTitle }}</h2><p class="mt-1 text-sm leading-relaxed text-base-content/75">{{ T.hintPunkt }}</p></div>
            </li>
            <li class="flex items-start gap-3 p-4">
              <!-- Vertrauen: Schild mit Haken (Heroicons shield-check), gleicher Kreis wie der Käfer, grün wie „erledigt“. -->
              <span class="grid size-11 shrink-0 place-items-center" aria-hidden="true" data-bug-hint-trust>
                <span class="grid size-8 place-items-center rounded-full bg-success/15 text-success"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-[22px]"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" /></svg></span>
              </span>
              <div class="min-w-0 pt-0.5"><h2 class="text-base font-semibold leading-snug">{{ T.hintNurFehlerTitle }}</h2><p class="mt-1 text-sm leading-relaxed text-base-content/75">{{ T.hintNurFehler }}</p></div>
            </li>
          </ul>

          <!-- Empfehlung abgesetzt, damit sie als Handlungsaufforderung lesbar ist; der Knopf dazu steht unten. -->
          <div class="alert alert-info mt-4 block text-left" role="note" data-bug-hint-extended>
            <p v-if="extendedOn" class="text-[15px] font-semibold">{{ T.hintErweitertIsOn }}</p>
            <template v-else>
              <p class="text-base font-semibold leading-snug">{{ T.hintErweitertTitle }}</p>
              <p class="mt-1 text-sm leading-relaxed">{{ T.hintErweitert }}</p>
            </template>
          </div>
          <p class="mt-4 text-center text-sm text-base-content/75"><TermText :text="T.hintWo" /></p>
        </div>
        <!-- Untereinander: Die lange Beschriftung passt auf kleinen Handys (320 px) nicht neben „Nicht jetzt“ (Prüfung Build 52). -->
        <div class="sticky bottom-0 z-10 -mx-6 mt-3 grid grid-cols-1 gap-2 border-t border-base-300/70 bg-base-200 px-6 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <template v-if="extendedOn">
            <button type="button" class="btn btn-primary min-h-11 w-full" data-back-close data-bug-report-hint-ok @click="ok">{{ T.hintOk }}</button>
          </template>
          <template v-else>
            <button type="button" class="btn btn-primary h-auto min-h-12 w-full py-2 leading-snug" data-bug-report-hint-extended @click="enableExtended">{{ T.hintErweitertOn }}</button>
            <button type="button" class="btn btn-ghost min-h-11 w-full" data-back-close data-bug-report-hint-later @click="ok">{{ T.hintLater }}</button>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
