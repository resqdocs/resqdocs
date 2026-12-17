// Eigener Text eines Lückentexts (Maintainer 2026-12-05): Statt der Lücken gibt der Abschnitt einen frei
// geschriebenen Text aus. Reine Logik, node-getestet.
//
// Gespeichert am Füllzustand des Abschnitts (`own` an 'confirmed'/'excluded', model.ts), nicht als eigener
// Eintrag. Damit gilt:
//  - Die Antworten in den Lücken bleiben unberührt; mit eigenem Text RUHEN sie: nicht in der Ausgabe, nicht
//    offen, keine Abweichung, und sie lösen keine Abhängigkeit aus (wie ein nicht erhobenes Quellfeld).
//  - „Nicht erhoben“ am Abschnitt lässt `own` stehen (toggleExcluded trägt es mit); beide Stände ruhen dann.
//  - Zurück zum Lückentext setzt nur `on: false`; der Text ruht und kommt beim nächsten Wechsel wörtlich wieder.
//  - Ältere App-Versionen kennen `own` nicht und geben den Lückentext aus. Die Vorlage ändert sich nicht.
//
// Was „Lücke des Lückentexts“ heißt, steht in cloze.ts: ein Element direkt im Abschnitt, das in einer Lücke
// steht. Lücken, die ihren Wert von anderer Stelle übernehmen, gehören dorthin und ruhen nicht.

import type { ClozeOwn, Container, FieldFill, Node } from './model.ts'
import { clozeGapIds, clozeOf } from './cloze.ts'

type Values = Record<string, FieldFill>

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** Eigener Text am Füllzustand eines Abschnitts oder null. Defensiv gegen fremde/alte Daten. */
export function clozeOwnOf(fill: FieldFill | undefined): ClozeOwn | null {
  if (!fill || (fill.state !== 'confirmed' && fill.state !== 'excluded')) return null
  const raw = (fill as { own?: unknown }).own
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.text !== 'string') return null
  return { text: o.text, on: o.on === true, basis: typeof o.basis === 'string' ? o.basis : '', defaults: count(o.defaults), open: count(o.open) }
}

/** Gibt dieser Lückentext-Abschnitt gerade seinen eigenen Text aus (statt der Lücken)? */
export function ownTextOn(container: Container, values: Values): boolean {
  return !!clozeOf(container) && clozeOwnOf(values[container.id])?.on === true
}

/** Die Elemente, die dem Lückentext selbst gehören: direkte Kinder (keine Abschnitte), die in einer Lücke stehen. */
export function ownGapNodes(container: Container): Node[] {
  const cloze = clozeOf(container)
  if (!cloze) return []
  const ids = new Set(clozeGapIds(cloze))
  return container.children.filter((c) => c.type !== 'container' && ids.has(c.id))
}

/** Ruht das Element gerade, weil sein Abschnitt (`parent`) einen eigenen Text statt des Lückentexts ausgibt? */
export function isRestingGap(parent: Container | null, nodeId: string, values: Values): boolean {
  if (!parent || !ownTextOn(parent, values)) return false
  return ownGapNodes(parent).some((n) => n.id === nodeId)
}

/** Eigener Text ist an, aber leer, und der Lückentext hat Pflicht-Lücken: dann gilt der Abschnitt als offen
 *  (Maintainer 2026-12-05). Wie überall wird nichts gesperrt, nur markiert. */
export function ownTextRequiredOpen(container: Container, values: Values): boolean {
  const own = clozeOwnOf(values[container.id])
  if (!clozeOf(container) || !own?.on || own.text.trim() !== '') return false
  return ownGapNodes(container).some((n) => n.type !== 'container' && n.required === true)
}

/** Eigenen Text aus dem aktuellen Lückentext beginnen. `sentence` ist der Text, wie er gerade im Protokoll
 *  steht (renderClozeSentence): nicht erhobene und offene Lücken fehlen, es kommt nichts hinzu. */
export function startOwn(sentence: string, defaults: number, open: number): ClozeOwn {
  return { text: sentence, on: true, basis: sentence, defaults: count(defaults), open: count(open) }
}
