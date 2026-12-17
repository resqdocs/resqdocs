<script setup lang="ts">
/** Nummern-Marke einer gewählten Option in einer Mehrfachauswahl mit „Reihenfolge wie angeklickt“: ihre Stelle im
 *  Protokolltext (Maintainer 2026-12-09 nach Klick-Prototyp). Stil wie die Anzahl im Medikationsplan
 *  (`badge badge-neutral badge-sm`), keine eigenen Farben. Die Zahl selbst ist für Screenreader verborgen, sie hören
 *  „an Stelle n“ (Muster wie RequiredMark). Die Nummern kommen aus selectionRanks (dieselbe Reihenfolge wie der Text).
 *
 *  Ohne `n` (Option nicht gewählt) hält ein unsichtbarer Platzhalter gleicher Breite den Platz frei: Lange Optionen
 *  brechen so gewählt und nicht gewählt gleich um, und beim Antippen springt keine Zeile. */
defineProps<{ n?: number }>()
</script>

<template>
  <span v-if="n !== undefined" class="badge badge-neutral badge-sm shrink-0 tabular-nums" aria-hidden="true" data-selection-rank>{{ n }}</span><span v-if="n !== undefined" class="sr-only">, an Stelle {{ n }}</span>
  <span v-else class="badge badge-neutral badge-sm invisible shrink-0 tabular-nums" aria-hidden="true">0</span>
</template>
