<script setup lang="ts">
/**
 * Eine Gruppe im Tab Vorlagen (Textvorlagen, Protokollvorlagen, Protokollbausteine; Maintainer 2026-12-16, Entwurf
 * „Vorlagen mit Bausteinen“): Kopf mit Titel, Zahl, Pfeil und ⓘ, darunter der Inhalt. Aufklappen rückt die Gruppe
 * an den oberen Rand, damit man gleich darin arbeitet. Der Inhalt bleibt eingehängt (v-show), Slot `persistent`
 * ist auch zugeklappt da (Liste der Protokollvorlagen: Fenster für eingehende Links und Dateien).
 */
import { nextTick, ref } from 'vue'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { VORLAGEN_TAB_TEXT as T, type InfoText } from '@resqdocs/protocol-core-ui/terms'

defineProps<{ title: string; count: number; info?: InfoText; group: string }>()
const open = defineModel<boolean>('open', { required: true })
const el = ref<HTMLElement | null>(null)

function toggle(): void {
  open.value = !open.value
  if (open.value) void nextTick(() => el.value?.scrollIntoView({ block: 'start' }))
}
</script>

<template>
  <section ref="el" class="card bg-base-100 shadow [scroll-margin-block-start:0.75rem]" :data-vorlagen-gruppe="group">
    <div class="flex items-center gap-2 py-2 pl-4 pr-2">
      <button
        type="button"
        class="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left"
        :aria-expanded="open"
        :aria-label="open ? T.close(title) : T.open(title)"
        data-vorlagen-gruppe-kopf
        @click="toggle"
      >
        <h2 class="min-w-0 truncate text-[17px] font-bold">{{ title }}</h2>
        <span class="badge badge-neutral badge-sm shrink-0">{{ count }}</span>
        <svg class="ml-auto size-5 shrink-0 text-base-content/75" :class="{ 'rotate-180': open }" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <InfoTip v-if="info" :info="info" />
    </div>
    <div v-show="open" class="px-3 pb-3" data-vorlagen-gruppe-inhalt>
      <slot />
    </div>
    <slot name="persistent" />
  </section>
</template>
