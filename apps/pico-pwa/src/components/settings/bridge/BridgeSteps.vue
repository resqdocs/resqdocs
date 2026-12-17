<script setup lang="ts">
/**
 * Schrittleiste mit Symbolen (Koppeln, Einsatz-Koppeln und „Bridge einrichten“), im Stil des Verbinden-Fensters: erledigt grün,
 * aktuell mit Akzent und Rand, offen neutral. Je Schritt nur eine kurze Beschriftung.
 */
import type { Step } from './steps'

defineProps<{ steps: Step[] }>()
</script>

<template>
  <ol class="grid grid-cols-4 gap-1" aria-label="Schritte" data-bridge-step-bar>
    <li v-for="(s, i) in steps" :key="i" class="space-y-2 text-center" :aria-current="s.state === 'active' ? 'step' : undefined">
      <span
        class="mx-auto grid size-[52px] place-items-center rounded-full transition-colors"
        :class="s.state === 'done' ? 'bg-success text-success-content' : s.state === 'active' ? 'border-2 border-primary bg-primary/15 text-primary' : 'bg-base-200 text-base-content/75'"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-[26px]">
          <template v-if="s.icon === 'search'"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></template>
          <template v-else-if="s.icon === 'clock'"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></template>
          <template v-else-if="s.icon === 'key'"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3M14 9l2 2" /></template>
          <template v-else-if="s.icon === 'hold'"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></template>
          <template v-else-if="s.icon === 'stick'">
            <path d="M8.75 16.75h6.5v5.5h-6.5z" />
            <rect x="6.25" y="1.75" width="11.5" height="15" rx="3" />
            <circle cx="12" cy="8.5" r="2.6" fill="currentColor" stroke="none" />
          </template>
          <template v-else-if="s.icon === 'link'"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></template>
          <template v-else-if="s.icon === 'send'"><path d="M4 12l16-8-6 16-2.5-6.5z" /><path d="M11.5 13.5 20 4" /></template>
          <!-- Verbindungsweg (Bridge einrichten): dieselben Zeichen wie die Kacheln der Seite Bridge. -->
          <template v-else-if="s.icon === 'wifi'"><path d="M8.3 15a5.2 5.2 0 0 1 7.4 0M5.1 11.9a9.7 9.7 0 0 1 13.8 0M1.9 8.7a14.2 14.2 0 0 1 20.2 0" /><circle cx="12" cy="18.6" r="1" fill="currentColor" /></template>
          <template v-else-if="s.icon === 'ble'"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></template>
          <path v-else d="M5 12.5l4.5 4.5L19 7.5" stroke-width="2.2" />
        </svg>
      </span>
      <p class="-mx-1 text-xs leading-tight" :class="s.state === 'active' ? 'font-semibold text-primary' : s.state === 'done' ? '' : 'text-base-content/75'">{{ s.label }}</p>
    </li>
  </ol>
</template>
