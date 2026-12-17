<script setup lang="ts">
/**
 * Zeichnung der Bridge (freigegebene Skizze, Maintainer 2026-12-08): dunkles Gehäuse, Licht unten links, die
 * U-förmige Knopfzunge hervorgehoben, Doppelschlitz, Waben-Lüftung, Beschriftung „Licht“ und „Knopf“, kein Kabel.
 * Das Gehäuse hat in beiden Themen seine echte Farbe (es ist ein Gerät, keine Fläche der App). Die Beschriftung
 * folgt dem Thema.
 *   small: kleine Ansicht für die Karte „Deine Bridge“; lit = grünes Licht (nur, wenn verbunden).
 *   large: Knopf halten beim Koppeln, mit Beschriftung.
 */
defineProps<{ size: 'small' | 'large'; lit?: boolean }>()

// Waben der Lüftung: drei bzw. fünf Reihen, versetzt (aus der freigegebenen Skizze).
const HEX_ROWS: [number, number[]][] = [
  [45.4, [262.4, 272.0, 281.6]],
  [53.7, [257.6, 267.2, 276.8, 286.4]],
  [62.0, [252.9, 262.4, 272.0, 281.6, 291.1]],
  [70.3, [257.6, 267.2, 276.8, 286.4]],
  [78.6, [262.4, 272.0, 281.6]],
]
function hex(cx: number, cy: number): string {
  const r = 2.3
  return [[4, 2.3], [0, 4.6], [-4, 2.3], [-4, -2.3], [0, -4.6], [4, -2.3]].map(([x, y]) => `${(cx + x).toFixed(1)},${(cy + y * (r / 2.3)).toFixed(1)}`).join(' ')
}
const HEXES = HEX_ROWS.flatMap(([y, xs]) => xs.map((x) => hex(x, y)))
</script>

<template>
  <svg v-if="size === 'small'" aria-hidden="true" viewBox="0 0 100 46" class="h-[42px] w-[92px] shrink-0" data-bridge-stick="small">
    <rect x="1" y="1" width="98" height="44" rx="9" fill="#1f2a44" stroke="#34425f" stroke-width="1" />
    <rect x="5" y="5" width="90" height="36" rx="6" fill="none" stroke="#34425f" stroke-width="1" />
    <circle v-if="lit" cx="13" cy="35" r="5.5" fill="#4cd47a" opacity="0.28" />
    <circle cx="13" cy="35" r="2.6" :fill="lit ? '#4cd47a' : '#3a4560'" data-bridge-led />
    <path d="M30 12 V 28 A 6 6 0 0 0 42 28 V 12" fill="none" stroke="#e8705f" stroke-width="2" stroke-linecap="round" />
    <rect x="54" y="13" width="2" height="20" rx="1" fill="#0c1222" />
    <rect x="58" y="13" width="2" height="20" rx="1" fill="#0c1222" />
    <g fill="#0c1222">
      <circle cx="74" cy="18" r="2.2" /><circle cx="80" cy="18" r="2.2" /><circle cx="86" cy="18" r="2.2" />
      <circle cx="71" cy="24" r="2.2" /><circle cx="77" cy="24" r="2.2" /><circle cx="83" cy="24" r="2.2" /><circle cx="89" cy="24" r="2.2" />
      <circle cx="74" cy="30" r="2.2" /><circle cx="80" cy="30" r="2.2" /><circle cx="86" cy="30" r="2.2" />
    </g>
  </svg>
  <svg
    v-else
    role="img"
    aria-label="ResQDocs-Bridge: Knopf auf dem Deckel gedrückt halten, bis das Licht dauerhaft leuchtet"
    viewBox="162 12 188 112"
    class="h-auto w-[290px] max-w-full"
    data-bridge-stick="large"
  >
    <g transform="translate(170,22) scale(0.85) translate(-110,-18)">
      <rect x="110" y="18" width="202" height="88" rx="16" fill="#1f2a44" stroke="#34425f" stroke-width="1" />
      <rect x="117" y="25" width="188" height="74" rx="11" fill="none" stroke="#34425f" stroke-width="1.5" />
      <circle cx="132" cy="84" r="10" fill="#4cd47a" opacity="0.28" />
      <circle cx="132" cy="84" r="4.2" fill="#4cd47a" />
      <path d="M160 38 V 70 A 12 12 0 0 0 184 70 V 38" fill="#c8413a" fill-opacity="0.22" stroke="#e8705f" stroke-width="2.5" stroke-linecap="round" />
      <circle cx="172" cy="62" r="13" fill="none" stroke="#ffb3a8" stroke-width="1.4" stroke-dasharray="3 3" />
      <circle cx="172" cy="62" r="4.5" fill="#ffb3a8" />
      <rect x="216" y="40" width="4" height="40" rx="2" fill="#0c1222" />
      <rect x="224" y="40" width="4" height="40" rx="2" fill="#0c1222" />
      <polygon v-for="(p, i) in HEXES" :key="i" :points="p" fill="#0c1222" />
    </g>
    <text x="176" y="116" font-size="11" fill="currentColor" class="text-base-content/75">Licht</text>
    <text x="208" y="116" font-size="11" font-weight="700" fill="currentColor" class="text-primary">Knopf</text>
  </svg>
</template>
