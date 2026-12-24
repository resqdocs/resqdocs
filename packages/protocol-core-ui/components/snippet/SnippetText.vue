<script setup lang="ts">
/**
 * Text einer Textvorlage mit hervorgehobenen Lücken, wie offene Lücken im Lückentext (ClozeText): gestrichelter
 * Rahmen, darin die Bezeichnung bzw. die Optionen. Nur zum Ansehen (Listen, Vorschau); Zeilen, Kürzen und Schrift
 * bestimmt der Aufrufer. `flat`: Zeilenumbrüche und mehrfache Leerzeichen als ein Leerzeichen (einzeilige Vorschau).
 */
import { computed } from 'vue'
import { gapCaption, parseSnippetGaps } from '@resqdocs/protocol-core/snippetGaps'

const props = defineProps<{ text: string; flat?: boolean }>()

const pieces = computed(() =>
  parseSnippetGaps(props.text).map((p) =>
    typeof p === 'string' ? { gap: false, text: props.flat ? p.replace(/\s+/g, ' ') : p } : { gap: true, text: gapCaption(p) },
  ),
)
</script>

<template>
  <!-- flat (gekürzte Zeile): Lücke als Block in der Zeile. Am Kürzungsrand verschwindet sie dann ganz hinter dem „…“
       (text-overflow blendet solche Blöcke aus), statt mit einem Stück Rahmen dahinter stehen zu bleiben.
       `relative` an der Lücke: Der unsichtbare Vorlese-Text („Lücke: “, sr-only = absolut) hängt sonst nicht an der
       gekürzten Zeile, sondern weiter oben, und ragt bei langen Texten tausende Pixel nach rechts. Der Tab ließ sich
       dann seitlich ins Leere schieben (iPhone, Tab Vorlagen mit aufgeklappten Textvorlagen, 3.0.0). -->
  <template v-for="(p, i) in pieces" :key="i"><span v-if="p.gap" class="relative rounded border border-dashed border-base-content/70 px-[3px] text-base-content/80" :class="flat ? 'inline-block leading-tight' : '[-webkit-box-decoration-break:clone] [box-decoration-break:clone]'" data-snippet-gap><span class="sr-only">Lücke: </span>{{ p.text }}</span><template v-else>{{ p.text }}</template></template>
</template>
