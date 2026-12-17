<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import InfoTip from '@resqdocs/protocol-core-ui/components/InfoTip.vue'
import { INFO, LICENSES_TEXT as T } from '@resqdocs/protocol-core-ui/terms'
import { filterEntries, groupsFor, licenseLabel, loadLicenses, type LicenseData, type LicenseEntry } from '@/licenses/thirdPartyLicenses'

/**
 * Einstellungen > Info & Rechtliches > Open Source > Drittanbieter-Lizenzen. Aufbau wie die Seiten Bridge und
 * PZN-Bibliothek (‹ Einstellungen, Überschrift, Abschnitte mit Liste wie „Meine Bridges“). Die Liste entsteht beim
 * Build aus dem Bundle und den gepflegten Listen (scripts/licenses), liegt in der App und wird erst hier geladen.
 * Je Eintrag Name, Version und Lizenz; aufgeklappt Copyright, Quelle und der volle Lizenztext.
 */
defineEmits<{ back: [] }>()

const data = ref<LicenseData | null>(null)
const failed = ref(false)
const query = ref('')
const open = ref<string | null>(null)

async function load(): Promise<void> {
  failed.value = false
  try {
    data.value = await loadLicenses(import.meta.env.BASE_URL)
  } catch {
    failed.value = true
  }
}
onMounted(load)

const groups = computed(() =>
  groupsFor(Capacitor.getPlatform()).map((id) => {
    const all = data.value?.groups[id] ?? []
    return { id, ...T.groups[id], total: all.length, entries: filterEntries(all, query.value, T.licenseNames) }
  }),
)
const nothingFound = computed(() => !!data.value && groups.value.every((g) => !g.entries.length))

const keyOf = (group: string, e: LicenseEntry): string => `${group}:${e.name}@${e.version}`
function toggle(key: string): void {
  open.value = open.value === key ? null : key
}
const label = (e: LicenseEntry): string => licenseLabel(e.license, T.licenseNames)
</script>

<template>
  <div class="space-y-[22px]" data-licenses-page>
    <div class="space-y-3">
      <button type="button" class="btn btn-ghost btn-sm -ml-2 min-h-11 gap-1 px-2" data-licenses-back @click="$emit('back')">
        <span aria-hidden="true">‹</span> Einstellungen
      </button>
      <div class="space-y-1">
        <div class="flex items-center gap-1">
          <h2 class="text-[22px] font-bold leading-tight">{{ T.title }}</h2>
          <InfoTip :info="INFO.thirdPartyLicenses" />
        </div>
        <p class="text-sm text-base-content/75">{{ T.intro }}</p>
      </div>
    </div>

    <label class="input flex w-full items-center gap-2" data-licenses-search>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" class="size-5 shrink-0 text-base-content/75" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></svg>
      <input v-model="query" type="search" class="min-w-0 flex-1 text-base" :placeholder="T.searchPlaceholder" :aria-label="T.searchLabel" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" />
    </label>

    <div v-if="failed" role="alert" class="alert alert-warning text-sm" data-licenses-error>
      <span class="min-w-0 flex-1">{{ T.loadError }}</span>
      <button class="btn btn-sm min-h-11" type="button" @click="load">{{ T.retry }}</button>
    </div>
    <div v-else-if="!data" class="space-y-2.5" aria-hidden="true">
      <span class="skeleton block h-4 w-24"></span>
      <span class="skeleton block h-40 w-full"></span>
    </div>

    <p v-if="nothingFound" class="text-sm text-base-content/75" data-licenses-none>{{ T.noMatch }}</p>

    <template v-if="data">
      <section v-for="g in groups" v-show="g.entries.length" :key="g.id" class="space-y-2.5" :aria-label="g.title" :data-licenses-group="g.id">
        <div class="space-y-0.5">
          <div class="flex items-center justify-between gap-3">
            <h3 class="text-[15px] font-semibold uppercase tracking-wide text-base-content/75">{{ g.title }}</h3>
            <span class="badge badge-ghost badge-sm">{{ g.entries.length === g.total ? g.total : `${g.entries.length} / ${g.total}` }}</span>
          </div>
          <p class="text-[13px] leading-snug text-base-content/75">{{ g.text }}</p>
        </div>
        <div class="overflow-hidden rounded-box bg-base-100 shadow">
          <div v-for="e in g.entries" :key="keyOf(g.id, e)" class="border-b border-base-300 last:border-b-0" data-license-entry>
            <button type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left" :aria-expanded="open === keyOf(g.id, e)" @click="toggle(keyOf(g.id, e))">
              <span class="min-w-0 flex-1">
                <span class="block break-words text-[15px] font-semibold leading-snug">{{ e.name }}</span>
                <span class="block break-words text-[13px] text-base-content/75">{{ e.version }} · {{ label(e) }}</span>
              </span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="size-5 shrink-0 text-base-content/75 transition-transform" :class="{ 'rotate-180': open === keyOf(g.id, e) }" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            <div v-if="open === keyOf(g.id, e)" class="mx-4 mb-3.5 space-y-2 overflow-hidden rounded-2xl bg-base-200 px-3.5 py-3" data-license-detail>
              <p v-for="c in e.copyright" :key="c" class="break-words text-[13px] leading-snug">{{ c }}</p>
              <p v-if="e.via" class="text-[13px] leading-snug text-base-content/75">{{ T.via(e.via) }}</p>
              <p v-if="e.note" class="text-[13px] leading-snug text-base-content/75">{{ e.note }}</p>
              <p v-if="e.url" class="break-words text-[13px] leading-snug">
                <span class="text-base-content/75">{{ e.texts.length ? T.source : T.textAt }}:</span>{{ ' ' }}<a draggable="false" :href="e.url" target="_blank" rel="noopener" class="link link-primary">{{ e.url.replace(/^https?:\/\//, '') }}</a>
              </p>
              <pre v-for="t in e.texts" :key="t" class="select-text whitespace-pre-wrap break-words border-t border-base-300 pt-2 font-mono text-[11px] leading-snug" data-license-text>{{ data.texts[t] }}</pre>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
