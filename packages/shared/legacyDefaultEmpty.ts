// legacyDefaultEmpty.ts — Altbestand: `defaultEmpty` an einer Einzelauswahl.
//
// Bis 2.5.0 wirkte „Startet ohne Auswahl“ nur bei Mehrfachauswahl; an einer Einzelauswahl (options ohne multiple)
// war die Angabe wirkungslos, die App wählte die Standard-Option vor. Der Editor entfernte sie dort beim Speichern
// der Optionen, Vorlagen aus JSON oder vom KI-Assistenten konnten sie behalten. Seit 3.0.0 wirkt sie auch an der
// Einzelauswahl (fill.ts startsEmpty). Damit eine gespeicherte Vorlage nach dem Update nicht plötzlich ohne
// Vorauswahl startet, wird die Angabe EINMAL beim Übergang von 2.x entfernt: App über die SQLite-Migration v12 (nur
// wenn die Datenbank von v10 oder älter kommt, also von 2.5.0 oder früher), Online-Editor über IndexedDB v4.
// Danach angelegte Vorlagen behalten die Angabe, sie ist dann gewollt.
import type { Container, Node } from './model.ts'

/** Entfernt `defaultEmpty` an Einzelauswahl-Feldern (options ohne multiple). Ein Textfeld ohne Optionen bleibt, dort war und
 *  ist die Angabe ohne Wirkung. Gibt den Baum (Kopie bei Änderung) und die Zahl der Felder zurück. */
export function stripLegacySingleDefaultEmpty(root: Container): { tree: Container; changed: number } {
  let changed = 0
  const visit = (n: Node): Node => {
    if (n.type === 'container') {
      let touched = false
      const children = n.children.map((c) => {
        const next = visit(c)
        if (next !== c) touched = true
        return next
      })
      return touched ? { ...n, children } : n
    }
    if (n.type === 'field' && n.defaultEmpty === true && n.multiple !== true && !!n.options?.some((o) => o !== '')) {
      changed++
      const { defaultEmpty: _weg, ...rest } = n
      return rest
    }
    return n
  }
  return { tree: visit(root) as Container, changed }
}

/** Dasselbe für eine JSON-Zeichenkette (Datenbank-Zeile); null, wenn nichts zu ändern ist oder das JSON unlesbar ist. */
export function stripLegacySingleDefaultEmptyJson(json: string): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  const c = parsed as Container | null
  if (!c || typeof c !== 'object' || c.type !== 'container' || !Array.isArray(c.children)) return null
  const r = stripLegacySingleDefaultEmpty(c)
  return r.changed ? JSON.stringify(r.tree) : null
}
