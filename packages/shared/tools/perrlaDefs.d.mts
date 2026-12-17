// Typen zu perrlaDefs.mjs (eine Quelle fuer die PERRLA-Definitionen).
import type { PERRLARow } from '../model.ts'

export type PerrlaWeite = 'eng' | 'mittel' | 'weit' | 'na'
export type PerrlaJaNein = 'ja' | 'nein' | 'na'
export type PerrlaLicht = 'prompt' | 'traege' | 'keine' | 'na'
export type PerrlaAkko = 'ok' | 'auff' | 'ng'
export type PerrlaGroesser = 're' | 'li'
export type PerrlaSeite = 're' | 'li' | 'bds'

export const PERRLA_WEITEN: readonly PerrlaWeite[]
export const PERRLA_JA_NEIN: readonly PerrlaJaNein[]
export const PERRLA_LICHT: readonly PerrlaLicht[]
export const PERRLA_AKKO: readonly PerrlaAkko[]
export const PERRLA_GROESSER: readonly PerrlaGroesser[]
export const PERRLA_SEITEN: readonly PerrlaSeite[]
export const PERRLA_KEYS: Readonly<Record<'weite' | 'gleich' | 'gleichSeite' | 'rund' | 'rundSeite' | 'licht' | 'lichtSeite' | 'akko', keyof PERRLARow>>

export type PerrlaCompleteRow = PERRLARow & Required<Pick<PERRLARow, 'perrlaWeite' | 'perrlaGleich' | 'perrlaRund' | 'perrlaLicht'>>

export function perrlaComplete(row: PERRLARow | undefined | null): row is PerrlaCompleteRow
export function perrlaEnumFields(): Record<string, readonly string[]>
export function perrla(row: PerrlaCompleteRow): {
  positive: boolean
  untestable: boolean
  /** Kein Pupillen-Punkt prüfbar (die Akkommodation kann geprüft sein). */
  pupilsUntestable: boolean
  findings: string[]
  notTestable: string[]
  body: string
  text: string
}
