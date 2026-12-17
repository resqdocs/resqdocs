<script setup lang="ts">
/**
 * Eingabe-Sheet der Funktion „PERRLA" (Pupillen-Befund): Weite, gleich weit, rund, Lichtreaktion, Akkommodation.
 * Einfache Antworten statt Millimeter (Maintainer 2026-12-07); was sie bedeuten und wo die Millimeter-Grenzen
 * liegen, steht im Hilfetext jeder Zeile. Seite nur bei einem auffälligen Befund. Die Akkommodation ist mit
 * „nicht geprüft" vorbelegt; die vier anderen Punkte sind nicht vorbelegt (ein nicht angetippter Punkt ist „nicht
 * erhoben", kein unterstelltes „unauffällig"), dafür gibt es „Alle unauffällig". Werte und Text: tools/perrlaDefs.mjs.
 * Aufbau wie Fast4dSheet: Kopf, Status und Aktionen stehen fest, nur die Liste scrollt.
 */
import { computed, reactive } from 'vue'
import type { PERRLARow } from '@resqdocs/protocol-core/model'
import { perrla, perrlaComplete } from '@resqdocs/protocol-core/tools/perrlaDefs.mjs'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { INFO } from '@resqdocs/protocol-core-ui/terms'
import { unchangedSince } from '@resqdocs/protocol-core-ui/sheetGuard'

const props = defineProps<{ initial?: PERRLARow }>()
const emit = defineEmits<{ apply: [row: PERRLARow]; close: [] }>()

type Key = 'perrlaWeite' | 'perrlaGleich' | 'perrlaRund' | 'perrlaLicht' | 'perrlaAkko'
type SideKey = 'perrlaGleichSeite' | 'perrlaRundSeite' | 'perrlaLichtSeite'
// short: dieselbe Beschriftung mit Trennstellen (weiches Trennzeichen), damit vier Antworten auch bei 320 px
// nebeneinander passen; Screenreader lesen label.
interface Opt { v: string; glyph: string; label: string; short?: string; tone: 'ok' | 'warn' | 'none' }
interface Item { key: Key; letter: string; name: string; help: string; opts: Opt[]; sideKey?: SideKey; sideWhen?: string[]; sides?: { v: string; label: string }[] }

const NA: Opt = { v: 'na', glyph: '–', label: 'nicht prüfbar', tone: 'none' }
const SEITEN = [{ v: 're', label: 'rechts' }, { v: 'li', label: 'links' }, { v: 'bds', label: 'beidseits' }]
// Hilfetexte mit Quellen in docs/medical-sources.md (PERRLA).
const ITEMS: Item[] = [
  {
    key: 'perrlaWeite', letter: 'P', name: 'Pupillen – Weite',
    help: 'Bei normalem Licht ansehen. Mittelweit: etwa 2–4 mm (im Dunkeln bis 8 mm normal). Eng: unter etwa 2 mm. Weit: über etwa 4 mm bei Licht.',
    opts: [{ v: 'eng', glyph: '!', label: 'eng', tone: 'warn' }, { v: 'mittel', glyph: '✓', label: 'mittelweit', short: 'mittel\u00ADweit', tone: 'ok' }, { v: 'weit', glyph: '!', label: 'weit', tone: 'warn' }, NA],
  },
  {
    key: 'perrlaGleich', letter: 'E', name: 'Equal – gleich weit',
    help: 'Beide Pupillen vergleichen. Mehr als 1 mm Unterschied gilt als ungleich (Anisokorie). Bis 1 mm Unterschied ist normal und kommt bei bis zu 20 % der Menschen vor.',
    opts: [{ v: 'ja', glyph: '✓', label: 'ja', tone: 'ok' }, { v: 'nein', glyph: '!', label: 'nein', tone: 'warn' }, NA],
    sideKey: 'perrlaGleichSeite', sideWhen: ['nein'], sides: [{ v: 're', label: 'rechts größer' }, { v: 'li', label: 'links größer' }],
  },
  {
    key: 'perrlaRund', letter: 'R', name: 'Round – rund',
    help: 'Ist jede Pupille rund? Eine ovale oder entrundete Pupille ist ein Warnzeichen.',
    opts: [{ v: 'ja', glyph: '✓', label: 'ja', tone: 'ok' }, { v: 'nein', glyph: '!', label: 'nein', tone: 'warn' }, NA],
    sideKey: 'perrlaRundSeite', sideWhen: ['nein'], sides: SEITEN,
  },
  {
    key: 'perrlaLicht', letter: 'RL', name: 'Reactive to Light – Lichtreaktion',
    help: 'Jedes Auge einzeln mit der Lampe anleuchten. Prompt: wird sofort enger. Träge: langsam oder wenig. Keine (lichtstarr): weniger als 1 mm Reaktion.',
    opts: [{ v: 'prompt', glyph: '✓', label: 'prompt', tone: 'ok' }, { v: 'traege', glyph: '!', label: 'träge', tone: 'warn' }, { v: 'keine', glyph: '!', label: 'keine', tone: 'warn' }, NA],
    sideKey: 'perrlaLichtSeite', sideWhen: ['traege', 'keine'], sides: SEITEN,
  },
  {
    key: 'perrlaAkko', letter: 'A', name: 'Accommodation – Akkommodation',
    help: 'Vom Blick in die Ferne auf einen nahen Finger schauen lassen: Die Pupillen werden enger. Gehört nicht zur üblichen Pupillenprüfung; zählt nur, wenn erhoben.',
    opts: [{ v: 'ok', glyph: '✓', label: 'unauffällig', short: 'unauf\u00ADfällig', tone: 'ok' }, { v: 'auff', glyph: '!', label: 'auffällig', short: 'auf\u00ADfällig', tone: 'warn' }, { v: 'ng', glyph: '–', label: 'nicht geprüft', tone: 'none' }],
  },
]
const REQUIRED: Key[] = ['perrlaWeite', 'perrlaGleich', 'perrlaRund', 'perrlaLicht']

const picked = reactive<Record<Key, string | null>>({
  perrlaWeite: props.initial?.perrlaWeite ?? null,
  perrlaGleich: props.initial?.perrlaGleich ?? null,
  perrlaRund: props.initial?.perrlaRund ?? null,
  perrlaLicht: props.initial?.perrlaLicht ?? null,
  perrlaAkko: props.initial?.perrlaAkko ?? 'ng', // vorbelegt: PERRLA bleibt vollständig
})
const side = reactive<Record<SideKey, string | null>>({
  perrlaGleichSeite: props.initial?.perrlaGleichSeite ?? null,
  perrlaRundSeite: props.initial?.perrlaRundSeite ?? null,
  perrlaLichtSeite: props.initial?.perrlaLichtSeite ?? null,
})
// Tipp neben das Fenster schließt nur, solange nichts geändert wurde.
const unchanged = unchangedSince(() => [picked, side])

function pick(it: Item, v: string): void {
  picked[it.key] = v
  // Seite gehört nur zu einem auffälligen Befund.
  if (it.sideKey && !it.sideWhen?.includes(v)) side[it.sideKey] = null
}
function toggleSide(k: SideKey, v: string): void {
  side[k] = side[k] === v ? null : v
}
function allNormal(): void {
  picked.perrlaWeite = 'mittel'
  picked.perrlaGleich = 'ja'
  picked.perrlaRund = 'ja'
  picked.perrlaLicht = 'prompt'
  side.perrlaGleichSeite = null
  side.perrlaRundSeite = null
  side.perrlaLichtSeite = null
}

const openCount = computed(() => REQUIRED.filter((k) => picked[k] == null).length)
const row = computed<PERRLARow | null>(() => {
  if (openCount.value > 0) return null
  const r: Record<string, string> = {}
  for (const it of ITEMS) {
    const v = picked[it.key]
    if (v == null) continue
    r[it.key] = v
    const s = it.sideKey ? side[it.sideKey] : null
    if (it.sideKey && s && it.sideWhen?.includes(v)) r[it.sideKey] = s
  }
  return r as PERRLARow
})
const result = computed(() => (row.value && perrlaComplete(row.value) ? perrla(row.value) : null))

// Farbe der GEWÄHLTEN Option (volle Klassen-Literale). Die Bedeutung tragen Zeichen und Text, die Farbe unterstützt nur.
function gridCols(it: Item): string {
  return it.opts.length === 4 ? 'grid-cols-2 min-[400px]:grid-cols-4' : it.opts.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
}
function optClass(it: Item, o: Opt): string {
  if (picked[it.key] !== o.v) return ''
  return o.tone === 'ok' ? 'btn-success' : o.tone === 'warn' ? 'btn-warning' : 'btn-neutral'
}
// Badge wie die Einsatz-Ampel: auffällig gelb, alles erhoben und unauffällig grün, sonst neutral. Kein Rot.
const resultClass = computed(() => {
  const r = result.value
  if (!r) return ''
  if (r.positive) return 'badge-warning'
  return r.notTestable.length === 0 ? 'badge-success' : 'badge-neutral'
})
const resultLabel = computed(() => {
  const r = result.value
  if (!r) return ''
  return r.untestable || (r.pupilsUntestable && !r.positive) ? 'PERRLA nicht prüfbar' : r.positive ? 'PERRLA auffällig' : 'PERRLA unauffällig'
})
const resultDetail = computed(() => {
  const r = result.value
  if (!r || r.untestable) return r ? 'Kein Punkt prüfbar.' : ''
  const parts = [r.positive ? `${r.findings.length} auffällig` : '', r.notTestable.length ? `${r.notTestable.length} nicht prüfbar` : ''].filter(Boolean)
  return parts.join(', ')
})

function apply(): void {
  if (row.value) emit('apply', row.value)
}
</script>

<template>
  <Teleport to="body">
    <div class="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" :data-swipe-locked="unchanged() ? undefined : ''" aria-label="PERRLA erheben">
      <div class="modal-box flex max-h-[90vh] flex-col space-y-3 overflow-hidden pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div class="flex shrink-0 items-center gap-2">
          <h3 class="text-base font-semibold">PERRLA erheben</h3>
          <button type="button" class="btn btn-ghost btn-sm ml-auto min-h-11" @click="allNormal">Alle unauffällig</button>
        </div>

        <div class="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1">
          <div v-for="it in ITEMS" :key="it.key" class="flex flex-col space-y-2 border-t border-base-300 py-3 first:border-t-0">
            <div class="flex items-start gap-2">
              <span class="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-base-200 px-1 text-xs font-bold" aria-hidden="true">{{ it.letter }}</span>
              <div class="min-w-0">
                <p class="text-sm font-semibold">{{ it.name }}</p>
                <p class="text-xs text-base-content/75">{{ it.help }}</p>
              </div>
            </div>
            <!-- Raster statt join: vier Antworten passen auf schmalen Handys (320 px) nicht in eine Reihe; dort stehen
                 sie in zwei Reihen, ab 400 px in einer. Gemessen in Chromium und WebKit. -->
            <div class="grid w-full gap-1.5" :class="gridCols(it)" role="group" :aria-label="it.name">
              <button
                v-for="o in it.opts"
                :key="o.v"
                type="button"
                class="btn btn-sm h-auto min-h-11 min-w-0 gap-1 px-1.5 py-1 leading-tight"
                :class="optClass(it, o)"
                :aria-pressed="picked[it.key] === o.v"
                :aria-label="`${it.name}: ${o.label}`"
                @click="pick(it, o.v)"
              >
                <span aria-hidden="true">{{ o.glyph }}</span>
                <span class="min-w-0">{{ o.short ?? o.label }}</span>
              </button>
            </div>
            <div v-if="it.sideKey && it.sides && it.sideWhen?.includes(picked[it.key] ?? '')" class="flex flex-wrap items-center gap-2" role="group" :aria-label="`${it.name}: Seite`">
              <span class="text-xs text-base-content/75">Seite</span>
              <button
                v-for="s in it.sides"
                :key="s.v"
                type="button"
                class="btn btn-sm min-h-11 rounded-full px-4"
                :class="side[it.sideKey] === s.v ? 'btn-neutral' : 'btn-outline'"
                :aria-pressed="side[it.sideKey] === s.v"
                @click="toggleSide(it.sideKey, s.v)"
              >
                {{ s.label }}
              </button>
            </div>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-2 rounded-lg bg-base-200 p-2 text-sm">
          <p class="min-w-0 flex-1" role="status">
            <template v-if="result">
              <span class="badge badge-sm align-middle" :class="resultClass">{{ resultLabel }}</span>
              <span v-if="resultDetail" class="ml-2 text-base-content/75">{{ resultDetail }}</span>
            </template>
            <span v-else class="italic text-base-content/75">Noch {{ openCount }} von 4 Punkten offen.</span>
          </p>
          <InfoTip :info="INFO.perrlaColors" />
        </div>

        <div class="modal-action mt-0 shrink-0">
          <button type="button" class="btn btn-ghost btn-sm min-h-11" @click="emit('close')">Abbrechen</button>
          <button type="button" class="btn btn-primary btn-sm min-h-11" :disabled="!result" @click="apply">Übernehmen</button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Abbrechen" @click="unchanged() && emit('close')"></button>
    </div>
  </Teleport>
</template>
