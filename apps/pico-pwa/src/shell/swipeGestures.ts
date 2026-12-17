// swipeGestures.ts — Wischgesten auf iOS an EINER Stelle (Regeln: swipeRules.ts).
//
// Kein Fenster und keine Seite braucht dafür eigenen Code: Gefragt wird die Seite selbst, was zuoberst liegt
// (backLayer.ts), und geschlossen wird über den Weg, den das Fenster ohnehin hat, bzw. über die gemeldete
// Unterseite (back.ts). Die Fläche folgt dem Finger; erst beim Loslassen entscheidet sich, ob die Geste auslöst
// oder die Fläche zurückfedert.
//
// Bewegt wird über die CSS-Eigenschaft `translate`, nicht über `transform`: So bleibt unberührt, was Vue oder
// daisyUI an `transform` setzen. Die Animationen beim Loslassen laufen über die Web Animations API.
//
// Android bleibt unberührt: Dort gibt es die Zurück-Geste des Systems (shell/back.ts).
import { closeLayer, topLayer } from '@resqdocs/protocol-core-ui/backLayer'
import { EDGE_PX, TOP_GUARD_PX, completes, decide, downMode, endVelocity, holdsScroll, resisted, type Axis } from './swipeRules'

export interface SwipeBackTarget {
  /** Die Fläche, die dem Finger folgt (der Bereich des sichtbaren Tabs). */
  page: HTMLElement
  /** Der Schritt zurück (derselbe wie bei der Zurück-Geste von Android). */
  back: () => void
  /** Nach dem Schritt noch offen, weil die Seite erst nachfragt: Die Fläche kommt zurück ins Bild. */
  stays?: () => boolean
}

interface Gesture {
  axis: Axis
  id: number
  x0: number
  y0: number
  el: HTMLElement
  /** Strecke, die „ganz weg“ bedeutet (Breite der Seite bzw. Höhe des Fensters). */
  extent: number
  /** Gesperrt: folgt nur gedämpft und löst nie aus. */
  locked: boolean
  phase: 'wait' | 'drag'
  moved: number
  samples: { t: number; v: number }[]
  /** Auslösen: gibt zurück, ob danach noch etwas offen ist, das zurückgeholt werden muss. */
  commit: () => (() => boolean) | null
  saved: { translate: string; transition: string; willChange: string; boxShadow: string } | null
}

let gesture: Gesture | null = null
let busy = false // eine Animation läuft noch: keine neue Geste
let pendingRestore: (() => void) | null = null

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const position = (axis: Axis, v: number): string => (axis === 'x' ? `${v}px 0` : `0 ${v}px`)

function hold(g: Gesture): void {
  g.saved = { translate: g.el.style.translate, transition: g.el.style.transition, willChange: g.el.style.willChange, boxShadow: g.el.style.boxShadow }
  g.el.style.transition = 'none' // sonst zieht die Fläche dem Finger nach
  g.el.style.willChange = 'translate'
  // Die Seite hat keine eigene Fläche: Eine weiche Kante links zeigt, dass sie als Ganzes zur Seite gleitet.
  if (g.axis === 'x') g.el.style.boxShadow = '-12px 0 24px -8px rgb(0 0 0 / 0.22)'
}
function restore(g: Gesture): void {
  if (!g.saved) return
  g.el.style.translate = g.saved.translate
  g.el.style.transition = g.saved.transition
  g.el.style.willChange = g.saved.willChange
  g.el.style.boxShadow = g.saved.boxShadow
  g.saved = null
}

/** Von `from` nach `to` gleiten; danach steht die Fläche bei `to`. Ohne Bewegung (Einstellung des Systems): sofort. */
function glide(g: Gesture, from: number, to: number, done: () => void): void {
  g.el.style.translate = position(g.axis, to)
  const distance = Math.abs(to - from)
  if (reducedMotion() || distance < 1 || typeof g.el.animate !== 'function') {
    done()
    return
  }
  const duration = Math.round(Math.max(120, Math.min(240, distance * 0.6)))
  const a = g.el.animate([{ translate: position(g.axis, from) }, { translate: position(g.axis, to) }], { duration, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
  let finished = false
  const end = (): void => {
    if (finished) return
    finished = true
    done()
  }
  a.onfinish = end
  a.oncancel = end
  setTimeout(end, duration + 80) // falls die Animation nie meldet (Fläche inzwischen entfernt)
}

function isOpen(layer: Element): boolean {
  if (!layer.isConnected || (layer as HTMLElement).hidden) return false
  return layer.matches('dialog') ? (layer as HTMLDialogElement).open : layer.matches('.modal-open')
}

/** Unter dem Finger bis zur Fläche: Steht ein scrollbarer Bereich nicht ganz oben, gehört das Ziehen dem Scrollen. */
function scrolledBelow(target: Element, box: Element): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return true
    if (el === box) break
  }
  return false
}

function downGesture(t: Touch, target: Element, layer: Element): Gesture | null {
  const mode = downMode(layer, window.innerWidth)
  const box = layer.querySelector<HTMLElement>('.modal-box')
  if (!mode || !box || !box.contains(target) || t.clientY < TOP_GUARD_PX) return null
  if (mode === 'window') {
    // nur an der Titelzeile des Fensters
    const header = target.closest('header')
    if (!header || !box.contains(header)) return null
  } else {
    // Blatt: nicht in Feldern, die selbst auf Ziehen reagieren, und nur solange der Inhalt oben steht
    if (target.closest('textarea, select, input[type="range"], [contenteditable=""], [contenteditable="true"], [data-no-swipe]')) return null
    if (scrolledBelow(target, box)) return null
  }
  return {
    axis: 'y',
    id: t.identifier,
    x0: t.clientX,
    y0: t.clientY,
    el: box,
    extent: Math.max(box.getBoundingClientRect().height, 1),
    locked: layer.hasAttribute('data-swipe-locked'),
    phase: 'wait',
    moved: 0,
    samples: [],
    commit: () => {
      closeLayer(layer)
      return () => isOpen(layer)
    },
    saved: null,
  }
}

function backGesture(t: Touch, target: Element, backTarget: () => SwipeBackTarget | null): Gesture | null {
  if (t.clientX > EDGE_PX) return null
  const found = backTarget()
  // Nur auf der Seite selbst: Kopfzeile (‹) und Tab-Leiste behalten ihre Tipps.
  if (!found || !found.page.contains(target)) return null
  return {
    axis: 'x',
    id: t.identifier,
    x0: t.clientX,
    y0: t.clientY,
    el: found.page,
    extent: Math.max(found.page.getBoundingClientRect().width, 1),
    locked: false,
    phase: 'wait',
    moved: 0,
    samples: [],
    commit: () => {
      found.back()
      // Fragt die Seite erst nach, gleitet sie zurück; sonst blendet die vorige Ansicht ein.
      return found.stays?.() ? found.stays : null
    },
    saved: null,
  }
}

function touchOf(e: TouchEvent, id: number, list: 'touches' | 'changedTouches'): Touch | null {
  const touches = e[list]
  for (let i = 0; i < touches.length; i++) if (touches[i].identifier === id) return touches[i]
  return null
}

/** Die Fläche zurück an ihren Platz, danach ist wieder alles wie vor der Geste. */
function settleBack(g: Gesture): void {
  busy = true
  glide(g, g.moved, 0, () => {
    restore(g)
    busy = false
  })
}

/** Nach dem Auslösen: einmal ausführen, sobald Vue die Seite gewechselt bzw. das Fenster entfernt hat. Nicht allein
 *  am Bildtakt: Der ruht, wenn die App gerade in den Hintergrund geht; dann bliebe die Fläche weggeschoben stehen. */
function afterUpdate(fn: () => void): void {
  let ran = false
  const once = (): void => {
    if (ran) return
    ran = true
    fn()
  }
  requestAnimationFrame(() => requestAnimationFrame(once))
  setTimeout(once, 120)
}

function settleOut(g: Gesture): void {
  busy = true
  glide(g, g.moved, g.extent, () => {
    let stillOpen: (() => boolean) | null = null
    try {
      stillOpen = g.commit()
    } catch {
      // Schließen gescheitert: Die Fläche kommt zurück, die Gesten bleiben bedienbar.
      stillOpen = () => true
    }
    afterUpdate(() => {
      if (stillOpen?.()) {
        // Das Fenster bleibt (z. B. fragt es erst nach): zurück ins Bild.
        g.moved = g.extent
        glide(g, g.extent, 0, () => {
          restore(g)
          busy = false
        })
        return
      }
      if (stillOpen) {
        // Geschlossen. Manche Fenster blenden noch aus oder bleiben unsichtbar im Dokument: erst danach aufräumen,
        // sonst spränge die Fläche beim Ausblenden noch einmal ins Bild.
        const tidy = (): void => {
          if (pendingRestore !== tidy) return
          pendingRestore = null
          restore(g)
        }
        pendingRestore = tidy
        setTimeout(tidy, 400)
        busy = false
        return
      }
      // Zurück aus der Unterseite: Die Seite zeigt jetzt die vorige Ansicht, sie blendet kurz ein.
      restore(g)
      if (!reducedMotion() && typeof g.el.animate === 'function') g.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' })
      busy = false
    })
  })
}

/**
 * Einmal beim Start der App (nur iOS und die Vorschau im Browser). `backTarget` nennt die Unterseite, aus der das
 * Wischen vom linken Rand zurückführt, oder null (keine offen, oder ein Fenster liegt darüber).
 */
export function installSwipeGestures(backTarget: () => SwipeBackTarget | null): void {
  const onStart = (e: TouchEvent): void => {
    if (gesture) {
      // zweiter Finger: keine Geste, die Fläche geht zurück
      const g = gesture
      gesture = null
      if (g.phase === 'drag') settleBack(g)
      return
    }
    if (busy || e.touches.length !== 1) return
    const t = e.touches[0]
    const target = e.target instanceof Element ? e.target : null
    if (!target) return
    pendingRestore?.() // ein eben geschlossenes Fenster ist jetzt sicher weg
    const layer = topLayer()
    gesture = layer ? downGesture(t, target, layer) : backGesture(t, target, backTarget)
  }

  const onMove = (e: TouchEvent): void => {
    const g = gesture
    if (!g) return
    const t = touchOf(e, g.id, 'touches')
    if (!t) return
    const dx = t.clientX - g.x0
    const dy = t.clientY - g.y0
    if (g.phase === 'wait') {
      const d = decide(g.axis, dx, dy)
      if (d === 'cancel') {
        gesture = null
        return
      }
      if (d === 'wait') {
        if (holdsScroll(g.axis, dx, dy) && e.cancelable) e.preventDefault()
        return
      }
      g.phase = 'drag'
      hold(g)
    }
    if (e.cancelable) e.preventDefault() // die Geste gehört jetzt uns: nichts scrollt mit
    const raw = Math.max(0, g.axis === 'x' ? dx : dy)
    g.moved = g.locked ? resisted(raw) : Math.min(raw, g.extent)
    g.el.style.translate = position(g.axis, g.moved)
    g.samples.push({ t: e.timeStamp, v: raw })
    if (g.samples.length > 12) g.samples.shift()
  }

  const onEnd = (e: TouchEvent): void => {
    const g = gesture
    if (!g || !touchOf(e, g.id, 'changedTouches')) return
    gesture = null
    if (g.phase !== 'drag') return
    const fires = e.type === 'touchend' && !g.locked && completes(g.moved, g.extent, endVelocity(g.samples))
    if (fires) settleOut(g)
    else settleBack(g)
  }

  // touchmove ist NICHT passiv: Nur so lässt sich das Mitscrollen verhindern, sobald die Geste feststeht. Ohne
  // laufende Geste kehrt der Aufruf sofort zurück.
  document.addEventListener('touchstart', onStart, { capture: true, passive: true })
  document.addEventListener('touchmove', onMove, { capture: true, passive: false })
  document.addEventListener('touchend', onEnd, { capture: true, passive: true })
  document.addEventListener('touchcancel', onEnd, { capture: true, passive: true })
}
