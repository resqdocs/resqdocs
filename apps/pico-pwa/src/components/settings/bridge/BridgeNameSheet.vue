<script setup lang="ts">
/**
 * Name der Bridge (POST /config, usePicoDevice.setSsidId): fester Anfang „ResQDocs-“, dahinter der eigene Teil.
 * Regel wie in der Firmware (ConfigStore.h ssidIdValid): A-Z a-z 0-9 _ -, 1 bis 23 Zeichen (picoClient.isValidSsidId).
 * Gespeichert: Fenster sofort zu, die Seite Bridge bestätigt, übernimmt den neuen Namen und verbindet selbst neu
 * (Maintainer 2026-12-16: „dann muss dieses Fenster zugehen und das Handy nach dem neuen Bridge-Namen suchen“).
 */
import { computed, ref } from 'vue'
import BridgeSheet from './BridgeSheet.vue'
import { shortName } from './bridgeTime'
import { usePicoDevice } from '@/pico/usePicoDevice'
import { isValidSsidId } from '@/pico/picoClient'
import TermText from '@/components/TermText.vue'
import { BRIDGE_PAGE_TEXT as T } from '@resqdocs/protocol-core-ui/terms'

const emit = defineEmits<{ (e: 'renamed', v: { oldName: string; newName: string }): void }>()
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const { busy, setSsidId } = usePicoDevice()
const draft = ref('')
const msg = ref<{ ok: boolean; text: string } | null>(null)
const valid = computed(() => isValidSsidId(draft.value.trim()))
/** Name vor dem Umbenennen: Danach kennt das Handy die Bridge nur unter diesem und muss den neuen übernehmen. */
const oldName = ref('')

function open(name: string): void {
  oldName.value = name
  draft.value = shortName(name)
  msg.value = null
  sheet.value?.open()
}
defineExpose({ open })

async function save(): Promise<void> {
  const id = draft.value.trim()
  msg.value = null
  const r = await setSsidId(id)
  if (!r.ok) {
    msg.value = { ok: false, text: T.nameFailed(r.error ?? '') }
    return
  }
  sheet.value?.close()
  emit('renamed', { oldName: oldName.value, newName: `ResQDocs-${id}` })
}
</script>

<template>
  <BridgeSheet ref="sheet" :title="T.nameTitle">
    <div class="space-y-4" data-bridge-name>
      <p class="text-[15px] leading-snug text-base-content/75">{{ T.nameIntro }}</p>
      <label class="block space-y-2">
        <span class="block text-[15px] font-semibold">{{ T.rowName }}</span>
        <span class="flex items-center overflow-hidden rounded-xl border-[1.5px] focus-within:border-base-content" :class="draft.trim() && !valid ? 'border-error' : 'border-base-content/75'">
          <span class="select-none pl-3.5 font-mono text-[17px] text-base-content/75" aria-hidden="true">ResQDocs-</span>
          <input
            v-model="draft"
            class="min-h-[50px] min-w-0 flex-1 bg-transparent pl-0.5 pr-3.5 font-mono text-[17px] outline-none"
            maxlength="23"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck="false"
            :aria-label="T.nameTitle"
            :aria-invalid="draft.trim() && !valid ? 'true' : undefined"
            data-bridge-name-input
          />
        </span>
        <span class="block text-[13px]" :class="draft.trim() && !valid ? 'text-error' : 'text-base-content/75'">{{ T.nameRule }}</span>
      </label>
      <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
        <span>{{ T.nameNote }}</span>
      </div>
      <p v-if="msg" class="text-sm text-error" role="status"><TermText :text="msg.text" /></p>
      <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="busy || !valid" data-bridge-name-save @click="save">
        <span v-if="busy" class="loading loading-spinner loading-sm"></span>{{ T.save }}
      </button>
    </div>
  </BridgeSheet>
</template>
