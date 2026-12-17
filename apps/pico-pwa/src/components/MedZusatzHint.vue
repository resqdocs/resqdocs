<script setup lang="ts">
/**
 * Erklärung „Blutverdünnung und Diabetes“ (Maintainer 2026-12-16): einmal, bevor die Liste eines Medikationsplans mit
 * Zusatz zum ersten Mal aufgeht (medZusatzHint.ts). Aufbau wie „Fehler melden“ (BugReportHint): Titel mit Beispiel,
 * Liste mit Bild, kurzer Überschrift und gedämpftem Text, unten die Knöpfe. Öffnet vor dem Fenster der Liste, nie darüber.
 */
import { computed } from 'vue'
import TermText from '@/components/TermText.vue'
import { answerMedZusatzHint, medZusatzCanLeave, medZusatzHintPending } from '@/composables/medZusatzHint'
import { MED_ZUSATZ_HINT_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const visible = computed(() => medZusatzHintPending.value !== null)

// Heroicons (outline, Strichstärke 1.8 wie die übrigen Symbole): tag, circle-stack, pencil-square, information-circle.
const ICON: Record<string, string> = {
  du: 'M9.568 3H5.25A2.25 2.25 0 0 0 3 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 0 0 5.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 0 0 9.568 3ZM6 6h.008v.008H6V6Z',
  bibliothek: 'M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125',
  einsatz: 'm16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10',
  diabetes: 'm11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z',
}
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" class="fixed inset-0 z-40 overflow-y-auto bg-base-200" role="dialog" aria-modal="true" :aria-label="T.title" data-med-zusatz-hint>
      <div class="mx-auto flex min-h-full w-full max-w-md flex-col pl-[max(24px,env(safe-area-inset-left))] pr-[max(24px,env(safe-area-inset-right))] pt-[max(56px,calc(env(safe-area-inset-top)+2.5rem))] sm:max-w-lg">
        <div class="flex-1 pb-2">
          <!-- Kopf: die beiden Labels, wie sie im Einsatz unter dem Plan stehen, dann Titel und Beispielzeile. -->
          <div class="flex flex-wrap justify-center gap-2" aria-hidden="true">
            <span class="inline-flex items-center gap-1.5 rounded-full border border-base-300 bg-base-100 px-3 py-1.5 text-sm font-semibold"><span class="h-2 w-2 shrink-0 rounded-full bg-error"></span>Blutverdünnung</span>
            <span class="inline-flex items-center gap-1.5 rounded-full border border-base-300 bg-base-100 px-3 py-1.5 text-sm font-semibold"><span class="h-2 w-2 shrink-0 rounded-full bg-info"></span>Diabetes</span>
          </div>
          <h1 class="mt-4 text-center text-2xl font-bold">{{ T.title }}</h1>
          <p class="mx-auto mt-1 max-w-[30ch] text-center text-[15px] text-base-content/75">{{ T.sub }}</p>
          <p class="mx-auto mt-2 w-fit rounded-lg bg-base-100 px-3 py-1.5 text-[15px] font-medium shadow-sm" data-med-zusatz-beispiel>{{ T.beispiel }}</p>

          <ul class="mt-6 divide-y divide-base-300/70 rounded-2xl bg-base-100 shadow-sm">
            <li v-for="r in T.rows" :key="r.key" class="flex items-start gap-3 p-4" :data-med-zusatz-row="r.key">
              <span class="grid size-11 shrink-0 place-items-center" aria-hidden="true">
                <span class="grid size-8 place-items-center rounded-full bg-primary/15 text-primary">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-[22px]"><path stroke-linecap="round" stroke-linejoin="round" :d="ICON[r.key]" /></svg>
                </span>
              </span>
              <div class="min-w-0 pt-0.5">
                <h2 class="text-base font-semibold leading-snug">{{ r.title }}</h2>
                <p class="mt-1 text-sm leading-relaxed text-base-content/75"><TermText :text="r.text" /></p>
              </div>
            </li>
          </ul>
          <p class="mt-4 text-center text-sm text-base-content/75">{{ T.wo }}</p>
        </div>
        <!-- Auf kleinen Handys (unter 400 px) untereinander, „Verstanden“ oben (Prüfung Build 52). -->
        <div class="sticky bottom-0 z-10 -mx-6 mt-3 grid grid-cols-1 gap-2 border-t border-base-300/70 bg-base-200 px-6 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 backdrop-blur min-[400px]:grid-cols-[auto_1fr]">
          <button v-if="medZusatzCanLeave" type="button" class="btn btn-ghost min-h-11 w-full" data-med-zusatz-hint-library @click="answerMedZusatzHint('library')">{{ T.library }}</button>
          <button type="button" class="btn btn-primary order-first min-h-11 w-full min-[400px]:order-none" data-back-close data-med-zusatz-hint-ok @click="answerMedZusatzHint('open')">{{ T.ok }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
