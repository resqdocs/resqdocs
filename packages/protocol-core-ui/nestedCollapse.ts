// nestedCollapse.ts — Im Einsatz gibt es keine Klappbox in einer Klappbox (Regel P4, docs/rework/einsatz-display.md,
// EinsatzSection.vue): Liegt ein Abschnitt in einem einklappbaren Abschnitt, wird er flach gezeigt und klappt mit diesem
// ein. Der Schalter „einklappbar“ am inneren Abschnitt wirkt dann nicht; die Eigenschaften sagen das (Maintainer
// 2026-12-16, Rückmeldung aus dem Test: Schalter an, Abschnitt ließ sich nicht einklappen).
import type { Container } from '@resqdocs/protocol-core/model'
import { findPath } from '@resqdocs/protocol-core/creator'

/** Der nächste einklappbare Vorfahr (ohne die Wurzel, die im Einsatz nie als Abschnitt erscheint), sonst null. */
export function collapsingAncestor(root: Container, id: string): Container | null {
  const path = findPath(root, id)
  for (let i = path.length - 2; i >= 1; i--) {
    const n = path[i]
    if (n.type === 'container' && n.collapsible === true) return n
  }
  return null
}
