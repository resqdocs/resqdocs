<script setup lang="ts">
/**
 * Bridge abgeben und als Gast abmelden als geführte Abläufe (Maintainer 2026-12-15, Entwurf „Bridge abgeben 3.0“, wie die
 * Einrichtung): keine Fehlermeldungen, an jeder Stelle eine Führung.
 *   Eigene Bridge: Was passiert → Verbinden → Freigeben (Gäste, Text auf dem Knopf mit Knopf halten, neuer zufälliger Name,
 *   dieses Handy; useBridgePairing.giveAwayFully) → Fertig (Bridge aus der Karte, Bridge-WLAN verlassen).
 *   Antwortet die Bridge nicht: Prüfliste, „Noch einmal suchen“ oder „Ohne Verbindung freigeben“ mit zwei Wegen:
 *   „In der Hand“ (Knopf 10 s, Zähler, dann loslassen; danach hier entfernen) oder „Weg oder kaputt“ (nur hier entfernen).
 *   Gast: Was passiert → Abmelden (auf der Bridge, wenn sie antwortet; sonst endet die Kopplung dort von selbst) → Fertig.
 * Abbrechen ist ehrlich: Es stoppt den Ablauf, solange dieses Handy noch nicht entfernt ist (bridgeGiveAway.runGiveAway).
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import BridgeSteps from './BridgeSteps.vue'
import BridgeSearching from './BridgeSearching.vue'
import BridgeStick from './BridgeStick.vue'
import { stepState, type Step } from './steps'
import { untilTime } from './bridgeTime'
import { useStorage } from '@/storage/useStorage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { pairingExpiresAt, type BridgePairing } from '@/pico/bridgePairings'
import type { GiveAwayItem } from '@/pico/bridgeGiveAway'
import { BRIDGE_GIVEAWAY_TEXT as G } from '@resqdocs/protocol-core-ui/terms'

type Mode = 'own' | 'guest'
type Phase =
  | 'intro' | 'connecting' | 'notfound' | 'release' | 'done' | 'stale' | 'holdTimeout' | 'stopped'
  | 'resetChoose' | 'resetHold' | 'resetGone' | 'removedHere' | 'guestWorking' | 'guestDone'
type ItemState = 'todo' | 'busy' | 'hold' | 'done'

const emit = defineEmits<{ (e: 'removed'): void }>()
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const storage = useStorage()
const pairing = useBridgePairing()
const mode = ref<Mode>('own')
const bridge = ref<{ bridgeId: string; name: string; until: string }>({ bridgeId: '', name: '', until: '' })
const phase = ref<Phase>('intro')
const items = ref<{ item: GiveAwayItem; state: ItemState }[]>([])
const newName = ref('')
const guestOnBridge = ref(false)
const holdLeft = ref(10)
const holding = ref(false)
let holdTimer: ReturnType<typeof setInterval> | null = null
let stopRun: (() => void) | null = null

const ble = computed(() => storage.settings.bridgeTransport === 'ble')
const name = computed(() => bridge.value.name || 'Die Bridge')
const ITEM_TEXT: Record<GiveAwayItem, string> = { guests: G.doGuests, text: G.doText, name: G.doName, self: G.doSelf }
const holdItem = computed(() => items.value.some((i) => i.item === 'text' && i.state === 'hold'))
const running = computed(() => items.value.some((i) => i.item === 'self' && i.state !== 'todo'))

const steps = computed<Step[]>(() => {
  const at = phase.value === 'intro' ? 0 : phase.value === 'connecting' || phase.value === 'notfound' ? 1 : phase.value === 'release' || phase.value === 'holdTimeout' || phase.value === 'stopped' ? 2 : 4
  return [
    { label: G.steps.what, icon: 'stick', state: stepState(0, at) },
    { label: G.steps.connect, icon: ble.value ? 'ble' : 'wifi', state: stepState(1, at) },
    { label: G.steps.release, icon: 'key', state: stepState(2, at) },
    { label: G.steps.done, icon: 'check', state: stepState(3, at) },
  ]
})
const showSteps = computed(() => mode.value === 'own' && ['intro', 'connecting', 'notfound', 'release', 'done', 'holdTimeout', 'stopped'].includes(phase.value))

function stopHold(): void {
  if (holdTimer) clearInterval(holdTimer)
  holdTimer = null
  holding.value = false
}
function reset(): void {
  goneFromIntro.value = false
  stopRun?.()
  stopRun = null
  stopHold()
  items.value = []
  newName.value = ''
  holdLeft.value = 10
}

/** Eigene Bridge abgeben. */
function open(b: { bridgeId: string; name: string }): void {
  reset()
  mode.value = 'own'
  bridge.value = { bridgeId: b.bridgeId, name: b.name, until: '' }
  phase.value = 'intro'
  sheet.value?.open()
}
/** Als Gast abmelden. */
function openGuest(b: BridgePairing): void {
  reset()
  mode.value = 'guest'
  bridge.value = { bridgeId: b.bridgeId, name: b.name, until: untilTime(pairingExpiresAt(b), Date.now()) }
  phase.value = 'intro'
  sheet.value?.open()
}
defineExpose({ open, openGuest })

function onClose(): void {
  stopRun?.()
  stopRun = null
  stopHold()
}
onBeforeUnmount(onClose)

async function giveAway(): Promise<void> {
  const stop = new Promise<void>((resolve) => (stopRun = resolve))
  items.value = []
  phase.value = 'connecting'
  // Ein unerwarteter Fehler (z. B. beim Speichern auf dem Handy) darf den Ablauf nicht im Kreisel stehen lassen: geführt
  // wie „nicht erreicht“, mit erneutem Versuch (Review Build 52).
  let r: Awaited<ReturnType<typeof pairing.giveAwayFully>> | 'unreachable'
  try {
    r = await pairing.giveAwayFully(bridge.value.bridgeId, {
    stop,
    onConnected: (list, n) => {
      items.value = list.map((item) => ({ item, state: 'todo' as ItemState }))
      newName.value = n
      phase.value = 'release'
    },
    onItem: (item, p) => {
      const row = items.value.find((i) => i.item === item)
      if (row) row.state = p
    },
  })
  } catch {
    r = 'unreachable'
  }
  stopRun = null
  // Entfernt ist entfernt, auch wenn das Fenster inzwischen zu ist: die Seite soll es wissen.
  if (r === 'done' || r === 'stale') emit('removed')
  if (!sheet.value?.isOpen()) return
  if (r === 'done') {
    phase.value = 'done'
  } else if (r === 'stale') {
    phase.value = 'stale'
  } else if (r === 'unreachable') phase.value = 'notfound'
  else if (r === 'needsReset') phase.value = 'resetChoose'
  else phase.value = r // holdTimeout, stopped
}

/** Abbrechen: stoppt den Ablauf (vor dem Entfernen dieses Handys) und schließt. */
function cancel(): void {
  stopRun?.()
  sheet.value?.close()
}

function startHold(): void {
  stopHold()
  holdLeft.value = 10
  holding.value = true
  holdTimer = setInterval(() => {
    holdLeft.value -= 1
    if (holdLeft.value <= 0) {
      if (holdTimer) clearInterval(holdTimer)
      holdTimer = null
    }
  }, 1000)
}

/** „Nur von diesem Handy entfernen“ direkt aus dem Anfang (eigene Bridge und Gast): Entfernen geht immer, auch ohne
 *  Verbindung zur Bridge (Maintainer 2026-12-16). Zurück führt dann an den Anfang statt in die Auswahl. */
const goneFromIntro = ref(false)
function onlyHere(): void {
  goneFromIntro.value = true
  phase.value = 'resetGone'
}
async function removeHere(): Promise<void> {
  stopHold()
  await pairing.forget(bridge.value.bridgeId)
  phase.value = 'removedHere'
  emit('removed')
}

async function leaveGuest(): Promise<void> {
  const stop = new Promise<void>((resolve) => (stopRun = resolve))
  phase.value = 'guestWorking'
  try {
    guestOnBridge.value = (await pairing.leaveAsGuest(bridge.value.bridgeId, stop)) === 'bridge'
  } catch {
    // Unerwarteter Fehler: wenigstens auf diesem Handy entfernen, Abschluss wie „nur hier entfernt“.
    await pairing.removeLocal(bridge.value.bridgeId).catch(() => {})
    guestOnBridge.value = false
  }
  stopRun = null
  emit('removed')
  if (!sheet.value?.isOpen()) return
  phase.value = 'guestDone'
}

const info = 'M12 11v5'
</script>

<template>
  <BridgeSheet ref="sheet" :title="mode === 'guest' ? G.guestTitle : phase === 'resetChoose' || phase === 'resetGone' ? G.resetTitle : phase === 'resetHold' ? G.holdTitle : G.title" @close="onClose">
    <div class="space-y-4" data-bridge-leave-sheet :data-leave-phase="phase">
      <BridgeSteps v-if="showSteps" :steps="steps" />

      <!-- Eigene Bridge: was passiert -->
      <template v-if="mode === 'own' && phase === 'intro'">
        <p class="text-base">{{ G.intro(name) }}</p>
        <ul class="space-y-2.5" data-leave-what>
          <li v-for="t in [G.itemGuests, G.itemText, G.itemName, G.itemSelf]" :key="t" class="flex items-start gap-3 text-[15px] leading-snug">
            <span class="mt-px grid size-[22px] shrink-0 place-items-center rounded-full bg-secondary text-secondary-content" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-3.5"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </span>
            <span>{{ t }}</span>
          </li>
        </ul>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path :d="info" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ G.introHint }}</span>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-start @click="giveAway">{{ G.next }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-leave-only-here @click="onlyHere">{{ G.resetGoneSub.replace(/\.$/, '') }}</button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="cancel">{{ G.cancel }}</button>
      </template>

      <template v-else-if="phase === 'connecting'">
        <BridgeSearching :title="ble ? G.connectingBle(name) : G.connectingWifi(name)" :hint="ble ? G.connectingBleHint : undefined" />
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="cancel">{{ G.cancel }}</button>
      </template>

      <template v-else-if="phase === 'notfound'">
        <p class="text-base">{{ G.notFound(name) }}</p>
        <ol class="space-y-2.5">
          <li class="flex items-start gap-3"><span class="grid h-[26px] w-[34px] shrink-0 place-items-center rounded-lg bg-primary text-primary-content">1</span><span class="text-[15px]">{{ G.checkPlugged }}<span class="block text-sm text-base-content/75">{{ G.checkPluggedSub }}</span></span></li>
          <li class="flex items-start gap-3"><span class="grid h-[26px] w-[34px] shrink-0 place-items-center rounded-lg bg-primary text-primary-content">2</span><span class="text-[15px]">{{ ble ? G.checkBle : G.checkWifi }}</span></li>
        </ol>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-retry @click="giveAway">{{ G.retry }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-leave-reset @click="phase = 'resetChoose'">{{ G.withoutConnection }}</button>
      </template>

      <template v-else-if="phase === 'release'">
        <ul class="space-y-2.5" data-leave-items>
          <li v-for="i in items" :key="i.item" class="flex items-center gap-3 text-[15px]" :data-leave-item="i.item" :data-state="i.state">
            <span v-if="i.state === 'done'" class="grid h-[26px] w-[34px] shrink-0 place-items-center rounded-lg bg-success text-success-content" aria-label="erledigt">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-4"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </span>
            <span v-else class="grid h-[26px] w-[34px] shrink-0 place-items-center rounded-lg bg-base-200">
              <span v-if="i.state !== 'todo'" class="loading loading-spinner loading-xs"></span>
            </span>
            <span>{{ ITEM_TEXT[i.item] }}</span>
          </li>
        </ul>
        <div v-if="holdItem" class="space-y-3 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" data-leave-hold>
          <p class="text-sm font-bold uppercase tracking-wider text-primary">{{ G.holdNow }}</p>
          <BridgeStick size="large" />
          <p class="text-[15px] leading-snug">{{ G.holdText }}</p>
        </div>
        <button v-if="!running" type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="cancel">{{ G.cancel }}</button>
      </template>

      <template v-else-if="phase === 'holdTimeout' || phase === 'stopped'">
        <p class="text-base leading-snug" role="status">{{ phase === 'holdTimeout' ? G.holdTimeout : G.stopped }}</p>
        <button v-if="phase === 'holdTimeout'" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" @click="giveAway">{{ G.holdAgain }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" @click="sheet?.close()">{{ G.done }}</button>
      </template>

      <template v-else-if="phase === 'done' || phase === 'stale' || phase === 'removedHere' || phase === 'guestDone'">
        <div class="space-y-3 text-center" role="status" data-leave-done>
          <span class="mx-auto grid size-[72px] place-items-center rounded-full bg-success/15 text-success" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="size-10"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <h4 class="text-xl font-bold">{{ phase === 'done' ? G.doneTitle : phase === 'guestDone' ? G.guestDoneTitle : G.staleTitle }}</h4>
          <p class="text-[15px] leading-snug text-base-content/75">
            {{ phase === 'done' ? G.doneText(newName, ble) : phase === 'stale' ? G.staleText(name) : phase === 'removedHere' ? G.removedHere(name) : guestOnBridge ? G.guestDoneBridge(name) : G.guestDoneLocal(bridge.until) }}
          </p>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" @click="sheet?.close()">{{ G.done }}</button>
      </template>

      <!-- Ohne Verbindung freigeben -->
      <template v-else-if="phase === 'resetChoose'">
        <button v-for="w in (['hand', 'gone'] as const)" :key="w" type="button" class="flex min-h-[76px] w-full items-start gap-3.5 rounded-2xl border border-base-300 bg-base-100 p-3.5 text-left" :data-leave-reset-way="w" @click="w === 'hand' ? (phase = 'resetHold') : (phase = 'resetGone')">
          <span class="min-w-0">
            <span class="block text-base font-bold">{{ w === 'hand' ? G.resetHand : G.resetGone }}</span>
            <span class="block text-sm leading-snug text-base-content/75">{{ w === 'hand' ? G.resetHandSub : G.resetGoneSub }}</span>
          </span>
        </button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="phase = 'notfound'">{{ G.back }}</button>
      </template>

      <template v-else-if="phase === 'resetHold'">
        <BridgeStick size="large" :lit="holding && holdLeft <= 0" />
        <progress class="progress w-full" :value="10 - holdLeft" max="10" aria-hidden="true"></progress>
        <p class="text-center text-base" role="status" aria-live="polite">
          {{ !holding ? G.holdHow : holdLeft > 0 ? G.holdCount(holdLeft) : G.holdRelease }}
        </p>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path :d="info" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ G.holdNote }}</span>
        </div>
        <button v-if="!holding" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-hold-start @click="startHold">{{ G.holdStart }}</button>
        <button v-else-if="holdLeft <= 0" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-remove-here @click="removeHere">{{ G.removeHere }}</button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="stopHold(); phase = 'resetChoose'">{{ G.back }}</button>
      </template>

      <template v-else-if="phase === 'resetGone'">
        <p class="text-base">{{ G.goneText(name) }}</p>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path :d="info" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ G.goneNote }}</span>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-remove-here @click="removeHere">{{ G.removeHere }}</button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="phase = goneFromIntro ? 'intro' : 'resetChoose'">{{ G.back }}</button>
      </template>

      <!-- Gast -->
      <template v-else-if="mode === 'guest' && phase === 'intro'">
        <p class="text-base leading-snug">{{ G.guestIntro(name, bridge.until) }}</p>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-leave-guest @click="leaveGuest">{{ G.guestGo }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-leave-only-here @click="onlyHere">{{ G.resetGoneSub.replace(/\.$/, '') }}</button>
        <button type="button" class="btn btn-ghost min-h-11 w-full rounded-xl" @click="cancel">{{ G.cancel }}</button>
      </template>
      <template v-else-if="phase === 'guestWorking'">
        <BridgeSearching :title="G.guestWorking(name)" />
      </template>
    </div>
  </BridgeSheet>
</template>
