<script setup lang="ts">
/**
 * Starthinweis „Neu in 3.0: Bridge koppeln“ (Prototyp „Bridge-Einrichtung 3.0“, Maintainer 2026-12-09): einmal nach
 * dem Update, nur für bisherige Nutzer (pico/bridgeSetup.ts hintDue, Kennung bridge-setup-3.0 in dismissedHints).
 * Erscheint nach dem Haftungshinweis und nach der Tour (so liegen nie zwei Vollbilder übereinander), in der Optik der
 * Tour (TabGuide): Fläche base-200, nummerierte Karten, untere Leiste. Deutlich: Ohne Firmware-Update 0.6.0 bringen
 * Kopplung und Bluetooth nichts, per WLAN läuft alles wie bisher. „Jetzt einrichten“ öffnet den Ablauf auf der Seite
 * Bridge (Vorauswahl „Eigene Bridge“), „Später“ lässt die Erinnerung stehen. Schon gekoppelt: die kurze Fassung.
 */
import { computed, watch } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { useDisclaimer } from '@/composables/useDisclaimer'
import { openBridgeSetup, setupHintShown, useBridgeSetup } from '@/composables/useBridgeSetup'
import { openBridgePage } from '@/composables/useBridgePage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { TAB_GUIDE_HINT_ID, guideRequested, testNoticeClosed } from './tabGuideHints'
import { TEST_PHASE } from '@/testPhase'
import { BRIDGE_SETUP_TEXT as S } from '@resqdocs/protocol-core-ui/terms'

const storage = useStorage()
const disclaimer = useDisclaimer()
const setup = useBridgeSetup()
const pairing = useBridgePairing()

// Erst nach der Tour (bzw. in einer Testversion nach dem Testhinweis), nie über ihr.
const tourClosed = computed(() =>
  !guideRequested.value && (TEST_PHASE ? testNoticeClosed.value : storage.settings.dismissedHints.includes(TAB_GUIDE_HINT_ID)),
)
const visible = computed(() => setup.hintPending.value && disclaimer.ready.value && !disclaimer.needsAck.value && tourClosed.value)
watch(visible, (v) => { setupHintShown.value = v }, { immediate: true })
const done = computed(() => setup.paired.value)

function later(): void {
  setup.dismissHint()
}
function now(): void {
  setup.dismissHint()
  openBridgeSetup({ kind: 'own' })
}
function showTransport(): void {
  setup.dismissHint()
  openBridgePage()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="fixed inset-0 z-40 overflow-y-auto bg-base-200" role="dialog" aria-modal="true" :aria-label="S.hintTitle" data-bridge-setup-hint>
      <div class="mx-auto flex min-h-full w-full max-w-md flex-col pl-[max(24px,env(safe-area-inset-left))] pr-[max(24px,env(safe-area-inset-right))] pt-[max(56px,calc(env(safe-area-inset-top)+2.5rem))] sm:max-w-lg">
        <div class="flex-1 space-y-4 pb-2">
          <span class="mx-auto block w-fit rounded-full bg-primary/10 p-4 text-primary" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-10"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>
          </span>
          <h1 class="text-center text-xl font-bold">{{ S.hintTitle }}</h1>
          <p class="text-center text-sm text-base-content/75">{{ done ? S.hintDone : S.hintIntro }}</p>
          <ol class="space-y-3">
            <li v-for="(s, i) in S.hintSteps" :key="i" class="card bg-base-100 shadow-sm">
              <div class="card-body flex-row items-center gap-3 p-4">
                <span v-if="done" class="badge badge-success badge-lg shrink-0" :aria-label="S.done">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </span>
                <span v-else class="badge badge-primary badge-lg shrink-0">{{ i + 1 }}</span>
                <p class="text-sm"><strong>{{ s.strong }}</strong>{{ s.rest }}</p>
              </div>
            </li>
          </ol>
          <div v-if="!done" class="alert alert-info text-sm" role="note" data-bridge-setup-hint-firmware>
            <span><strong>{{ S.hintFirmwareStrong }}</strong> {{ S.hintFirmwareRest }}</span>
          </div>
          <p class="text-center text-sm text-base-content/75">{{ pairing.bleOk.value ? S.hintBle : S.noBle }}</p>
        </div>
        <!-- Untere Leiste wie in der Tour: klebt unten, der Inhalt scrollt dahinter. -->
        <div class="sticky bottom-0 z-10 -mx-6 mt-3 flex items-center gap-2 border-t border-base-300/70 bg-base-200/90 px-6 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <template v-if="done">
            <button type="button" class="btn btn-ghost min-h-11" data-back-close data-bridge-setup-hint-ok @click="later">{{ S.understood }}</button>
            <button v-if="pairing.bleOk.value" type="button" class="btn btn-primary min-h-11 flex-1" data-bridge-setup-hint-transport @click="showTransport">{{ S.showTransport }}</button>
          </template>
          <template v-else>
            <button type="button" class="btn btn-ghost min-h-11" data-back-close data-bridge-setup-hint-later @click="later">{{ S.later }}</button>
            <button type="button" class="btn btn-primary min-h-11 flex-1" data-bridge-setup-hint-now @click="now">{{ S.setupNow }}</button>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
