<script setup lang="ts">
/**
 * Testtext senden (usePicoDevice.sendTest, POST /type): prüft, ob die Bridge richtig tippt. Der Text lebt nur im
 * Arbeitsspeicher. Zielgerät hier nur die Geräte, in die die Bridge tippt (nie das Handy selbst, targetDevice.ts).
 */
import { computed, ref } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import BridgeTargetPicker from './BridgeTargetPicker.vue'
import { usePicoDevice } from '@/pico/usePicoDevice'
import { useStorage } from '@/storage/useStorage'
import { bridgeOs } from '@/pico/targetDevice'
import TermText from '@/components/TermText.vue'
import { BRIDGE_PAGE_TEXT as T, BRIDGE_SEND_TEXT } from '@resqdocs/protocol-core-ui/terms'

const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const storage = useStorage()
const { testText, os, busy, sendTest } = usePicoDevice()
// kind 'info': Hinweis, kein Fehler („Die Bridge tippt noch.“, Maintainer 2026-12-09), im selben Stil wie beim Senden
// im Einsatz (EinsatzView.vue, sendMsg).
const msg = ref<{ kind: 'ok' | 'info' | 'err'; text: string } | null>(null)
/** Nur Bridge-Ziele: bridgeOs macht aus allem anderen Windows. */
const target = computed({ get: () => os.value as string, set: (v: string) => { os.value = bridgeOs(v) } })

function open(): void {
  msg.value = null
  if (!testText.value) testText.value = T.testDefault
  os.value = bridgeOs(storage.settings.defaultOs)
  sheet.value?.open()
}
defineExpose({ open })

async function send(): Promise<void> {
  msg.value = null
  const r = await sendTest()
  msg.value = r.ok
    ? { kind: 'ok', text: T.testSent(r.typed ?? 0) }
    : r.stillTyping
      ? { kind: 'info', text: BRIDGE_SEND_TEXT.stillTyping }
      : { kind: 'err', text: T.testFailed(r.error ?? '') }
}
function onClose(): void {
  testText.value = '' // nicht im Arbeitsspeicher liegen lassen
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="T.testTitle" @close="onClose">
    <div class="space-y-4" data-bridge-test>
      <p class="text-[15px] leading-snug text-base-content/75">{{ T.testIntro }}</p>
      <label class="block space-y-2">
        <span class="block text-[15px] font-semibold">{{ T.testLabel }}</span>
        <textarea v-model="testText" rows="3" class="textarea textarea-bordered min-h-[110px] w-full rounded-xl text-[15px]" :aria-label="T.testTitle" data-emoji-free></textarea>
        <span class="block text-[13px] text-base-content/75">{{ T.testNoPatientData }}</span>
      </label>
      <div class="space-y-2">
        <span class="block text-[15px] font-semibold">{{ T.target }}</span>
        <BridgeTargetPicker v-model="target" :with-this-device="false" />
      </div>
      <p v-if="msg" class="text-[15px]" :class="msg.kind === 'ok' ? 'text-success' : msg.kind === 'info' ? 'text-base-content/75' : 'text-error'" role="status" data-bridge-test-msg><TermText :text="msg.text" /></p>
      <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="busy || !testText.trim()" data-bridge-test-send @click="send">
        <span v-if="busy" class="loading loading-spinner loading-sm"></span>{{ T.testSend }}
      </button>
    </div>
  </BridgeSheet>
</template>
