<script setup lang="ts">
// Text aus terms.ts mit Tab-Platzhaltern ({einstellungen} …): Platzhalter werden zum Tab-Verweis mit Icon (TabRef),
// wie im ⓘ (InfoTip). So zeigen auch Meldungen den Tab, statt „Einstellungen“ als blanken Text.
import TabRef from '@resqdocs/protocol-core-ui/components/TabRef.vue'
import { infoSegments } from '@resqdocs/protocol-core-ui/terms'

defineProps<{ text: string }>()
</script>

<template>
  <template v-for="(seg, i) in infoSegments(text)" :key="i"><TabRef v-if="'tab' in seg" :tab="seg.tab" /><template v-else>{{ seg.text }}</template></template>
</template>
