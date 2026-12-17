// Kennung und Fälligkeit der Erklärung „Blutverdünnung und Diabetes“ (rein, node-testbar; medZusatzHint.ts).
export const MED_ZUSATZ_HINT_ID = 'medplan-zusatz-3.0'

export function medZusatzHintDue(dismissed: readonly string[]): boolean {
  return !dismissed.includes(MED_ZUSATZ_HINT_ID)
}
