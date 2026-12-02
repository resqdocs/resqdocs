// swipeRules.ts — Regeln der Wischgesten auf iOS, ohne DOM (prüfbar mit einfachen Werten).
//
// Zwei Gesten, wie man sie von iOS kennt (Maintainer 2026-12-01, Quellen in docs/sources.md „Wischgesten auf iOS“):
//   - vom linken Rand nach rechts: zurück aus einer Unterseite (Vorlage → Liste, Einstellungen → Übersicht),
//     derselbe Schritt wie die Zurück-Geste von Android (shell/back.ts).
//   - nach unten ziehen: ein Fenster schließen. Blätter von unten überall auf dem Blatt (solange der Inhalt oben
//     steht), Fenster über den ganzen Bildschirm nur an der Titelzeile (in der Liste gehört das Ziehen dem Scrollen).
// Die Gesten ergänzen die Knöpfe (‹, „Fertig“), sie ersetzen sie nicht. Geschlossen wird immer über den Weg, den das
// Fenster selbst hat (backLayer.ts); hier entsteht keine zweite Logik für ungespeicherte Eingaben.

/** Breite des Randbereichs links, in dem „zurück“ beginnt. Regler und Ziehgriffe liegen weiter innen. */
export const EDGE_PX = 20
/** Oben bleibt ein Streifen frei: Dort beginnt die Mitteilungszentrale des Systems. */
export const TOP_GUARD_PX = 24
/** Nach so viel Bewegung steht fest, ob es die Geste ist oder etwas anderes (Scrollen, Tippen). */
export const DECIDE_PX = 8
/** Blätter und Vollbild-Fenster gibt es nur unter dieser Breite; darüber sind es mittige Dialoge. */
export const NARROW_MAX_PX = 640

export type Axis = 'x' | 'y'
export type Decision = 'lock' | 'cancel' | 'wait'

const along = (axis: Axis, dx: number, dy: number): [number, number] => (axis === 'x' ? [dx, dy] : [dy, dx])

/**
 * Ist die Bewegung die Geste? 'wait' = noch zu klein, 'lock' = ja (in Richtung der Achse und deutlich überwiegend),
 * 'cancel' = nein (rückwärts oder quer: der Finger scrollt oder tut etwas anderes).
 */
export function decide(axis: Axis, dx: number, dy: number): Decision {
  const [main, cross] = along(axis, dx, dy)
  if (Math.abs(main) < DECIDE_PX && Math.abs(cross) < DECIDE_PX) return 'wait'
  return main >= DECIDE_PX && main > Math.abs(cross) * 1.2 ? 'lock' : 'cancel'
}

/** Solange noch nichts feststeht: Bewegt sich der Finger schon in Richtung der Geste, wartet das Scrollen. */
export function holdsScroll(axis: Axis, dx: number, dy: number): boolean {
  const [main, cross] = along(axis, dx, dy)
  return main > 0 && main >= Math.abs(cross)
}

/**
 * Löst das Loslassen die Geste aus? Ab gut einem Drittel der Strecke, oder bei schnellem Wischen (px je ms) nach
 * einem kurzen Stück. Sonst federt die Fläche zurück.
 */
export function completes(distance: number, extent: number, velocity: number): boolean {
  if (distance <= 0 || extent <= 0) return false
  return distance > extent * 0.35 || (velocity > 0.5 && distance > 40)
}

/** Gesperrtes Fenster (z. B. Rechner mit geänderten Werten): folgt dem Finger nur gedämpft und schließt nicht. */
export function resisted(distance: number): number {
  return distance <= 0 ? 0 : Math.min(48, distance * 0.25)
}

/** Geschwindigkeit am Ende der Geste aus den letzten Messpunkten (px je ms), 0 ohne brauchbare Punkte. */
export function endVelocity(samples: readonly { t: number; v: number }[], windowMs = 100): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  let first = last
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > windowMs) break
    first = samples[i]
  }
  const dt = last.t - first.t
  return dt > 0 ? (last.v - first.v) / dt : 0
}

/** Die wenigen DOM-Fähigkeiten, die die Regeln brauchen (in Tests durch einfache Objekte ersetzbar). */
export interface SwipeEl {
  matches(selector: string): boolean
}

/** 'sheet' = Blatt von unten, 'window' = Fenster über den ganzen Bildschirm (Geste nur an der Titelzeile). */
export type DownMode = 'sheet' | 'window'

/**
 * Lässt sich dieses Fenster nach unten wegziehen, und wo beginnt die Geste? Rückfragen (mittige Dialoge), Kamera,
 * Prüf-Fenster und Hinweise beim Start gehören nicht dazu: Sie verlangen eine Entscheidung oder man bewegt dabei
 * das Gerät. Auf breiten Bildschirmen sind Blätter und Fenster mittige Dialoge, dort gibt es die Geste nicht.
 */
export function downMode(layer: SwipeEl, viewportWidth: number): DownMode | null {
  if (viewportWidth >= NARROW_MAX_PX) return null
  if (layer.matches('.modal-bottom')) return 'sheet'
  if (layer.matches('.modal-top, [data-swipe-header]')) return 'window'
  return null
}
