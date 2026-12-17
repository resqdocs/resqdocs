// importNote.ts — wo der Hinweis nach dem Übernehmen eines Imports hinzeigt.
//
// Seit dem Tab Vorlagen mit drei Gruppen (Maintainer 2026-12-16) liegt alles Übernommene im Tab Vorlagen:
// Protokollvorlagen, Textvorlagen und Protokollbausteine. Der Hinweis nennt den Tab nur, wenn man nicht schon dort ist.
import type { AppTab } from '@/composables/useActiveTab'

/** Was übernommen wurde (für den Text der Meldung; der Ort ist immer der Tab Vorlagen). */
export type ImportZiel = 'vorlagen' | 'bausteine' | 'beide'

/** 'keiner': man ist schon im Tab Vorlagen; 'vorlagen': „Du findest sie in Vorlagen“. */
export type ImportOrt = 'keiner' | 'vorlagen'

export function importOrt(_ziel: ImportZiel, aktiv: AppTab): ImportOrt {
  return aktiv === 'protokolle' ? 'keiner' : 'vorlagen'
}
