<script setup lang="ts">
import { computed } from 'vue'
import { useFirmwareNotice } from '@/pico/useFirmwareNotice'
import { useFirmwareUpdate } from '@/pico/useFirmwareUpdate'
import { firmwareState } from '@/pico/bridgeSetup'
import { openBridgeSetup } from '@/composables/useBridgeSetup'
import { BRIDGE_SETUP_TEXT } from '@resqdocs/protocol-core-ui/terms'

/**
 * Globaler Update-Hinweis: erscheint unter dem Header auf allen Tabs,
 * sobald ein Bridge-Kontakt eine veraltete Firmware gemeldet hat. "Spaeter"
 * blendet den Hinweis fuer die laufende Sitzung aus. KEINE HTTP-Logik hier (nur Composables).
 * Build 43 (Prototyp „Bridge-Einrichtung 3.0“): „Jetzt aktualisieren“ öffnet den Ablauf „Bridge einrichten“ beim
 * Schritt Firmware und startet das Update dort (gleicher Ablauf useFirmwareUpdate, mit Fortschritt und Wiederverbinden
 * nach dem Neustart); danach geht es mit dem Koppeln weiter. Bei Firmware vor 0.6.0 sagt der Hinweis, wofür das Update
 * nötig ist. Künftige Updates (Bridge schon ab 0.6.0): nur das Fenster „Firmware“ mit gleich startendem Update, über
 * WLAN und Bluetooth gleich. Während eines Updates ist der Hinweis ausgeblendet (der Fortschritt steht im Fenster).
 */
const notice = useFirmwareNotice()
const fw = useFirmwareUpdate()
const forPairing = computed(() => firmwareState(notice.bridgeVersion.value) === 'old')
const shown = computed(() => notice.visible.value && !fw.running.value)

function onUpdate(): void {
  openBridgeSetup(forPairing.value ? { at: 'firmware', autoStart: true } : { firmwareOnly: true, autoStart: true })
}
</script>

<template>
  <div v-if="shown" class="mx-auto w-full max-w-xl px-4 pt-4 md:max-w-3xl md:px-6 xl:max-w-5xl">
    <div class="alert alert-info items-start text-sm" role="status">
      <div class="flex w-full flex-col gap-2">
        <span>
          <strong>Firmware-Update für die Bridge verfügbar:</strong>
          {{ notice.bridgeVersion.value }} → {{ notice.manifest?.version }}.
          <template v-if="forPairing">{{ BRIDGE_SETUP_TEXT.bannerWhy }}</template>
        </span>

        <div class="flex flex-wrap items-center gap-2">
          <button class="btn btn-primary btn-xs" type="button" data-firmware-banner-update @click="onUpdate">Jetzt aktualisieren</button>
          <!-- Schrift/Rahmen in der Textfarbe des Hinweises: btn-ghost allein nimmt die dunkle Seitenschrift
               und ist auf dem farbigen Hintergrund kaum lesbar. -->
          <button class="btn btn-ghost btn-xs border border-info-content/50 text-info-content" type="button" @click="notice.dismiss()">Später</button>
          <span class="text-xs opacity-70">Dauert ~1 Minute; die Bridge startet dabei neu.</span>
        </div>
      </div>
    </div>
  </div>
</template>
