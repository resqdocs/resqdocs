// vorlagenGruppen.ts — welche Gruppe im Tab Vorlagen aufgeklappt ist (für die Sitzung, kein Speichern). Start:
// Protokollvorlagen offen, die anderen zu, damit die Liste der Vorlagen ohne Scrollen zu sehen ist.
import { reactive } from 'vue'

export type VorlagenGruppe = 'text' | 'proto' | 'block'
export const gruppeOffen = reactive<Record<VorlagenGruppe, boolean>>({ text: false, proto: true, block: false })
