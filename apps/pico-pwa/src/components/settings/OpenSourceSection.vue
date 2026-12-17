<script setup lang="ts">
/**
 * Open Source / Lizenz. Faktische Hinweise, keine Rechtsberatung. Links zum öffentlichen Quellcode (App und
 * Bridge-Firmware) öffnen den Browser nur auf Tippen; die Drittanbieter-Lizenzen sind eine eigene Unterseite.
 */
import { LICENSES_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

defineEmits<{ openLicenses: [] }>()

const REPO = 'https://github.com/resqdocs/resqdocs'
const FIRMWARE = `${REPO}/tree/main/firmware`
</script>

<template>
  <div class="space-y-2" data-open-source>
      <h3 class="font-medium">Open Source</h3>
      <ul class="list-disc pl-5 text-sm text-base-content/80">
        <li>{{ T.ownLicense }}: <strong>GPL-3.0-or-later</strong> (siehe <span class="font-mono">LICENSE</span> im Projekt-Repository).</li>
        <li>Verwendete externe Pakete unterliegen <strong>ihren eigenen Lizenzen</strong>.</li>
        <li>
          {{ T.sourceApp }}:
          <a draggable="false" :href="REPO" target="_blank" rel="noopener" class="link link-primary break-words" data-open-source-repo>github.com/resqdocs/resqdocs</a>
        </li>
        <li>
          {{ T.sourceFirmware }}:
          <a draggable="false" :href="FIRMWARE" target="_blank" rel="noopener" class="link link-primary break-words" data-open-source-firmware>github.com/resqdocs/resqdocs/tree/main/firmware</a>
        </li>
      </ul>
      <!-- Navi-Zeile zur Unterseite (Muster wie die Navi-Zeilen der Einstellungen, Rahmen wie „Sichern und übernehmen“). -->
      <button
        type="button"
        class="card w-full border border-base-300 bg-base-100 text-left transition hover:bg-base-200"
        :aria-label="`${T.title} öffnen`"
        data-open-licenses
        @click="$emit('openLicenses')"
      >
        <div class="card-body flex-row items-center justify-between gap-3 p-4">
          <div class="flex min-w-0 flex-col">
            <span class="font-medium">{{ T.title }}</span>
            <span class="text-xs text-base-content/75">{{ T.navSub }}</span>
          </div>
          <span class="text-base-content/75" aria-hidden="true">›</span>
        </div>
      </button>
      <p class="text-xs text-base-content/75">Dies ist ein Hinweis, keine Rechtsberatung.</p>
  </div>
</template>
