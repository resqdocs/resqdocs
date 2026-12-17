// compat.ts — Ergänzungen für ältere Android-WebViews (als ERSTES in main.ts geladen).
//
// Fehlerbericht 2026-12-11/12: OnePlus 8 Pro mit Android 11 und WebView 90 (2021, nie aktualisiert). Dort fehlen
// Funktionen, die erst ab Chrome 92 bis 98 kamen; „Object.hasOwn is not a function“ brach bei jedem Tippen die
// Vibration ab. Vite übersetzt nur die Schreibweise, nicht fehlende Funktionen. Ergänzt wird nur, was fehlt, mit dem
// Verhalten der Norm für die Fälle, die die App nutzt. Keine Abhängigkeit, kein Netz.
type AnyFn = (...args: never[]) => unknown

function define(target: object, name: string, value: AnyFn): void {
  if (name in target) return
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false })
}

/** Ergänzt fehlende Funktionen am übergebenen globalen Objekt (Test: eigener vm-Kontext). Gibt die Namen zurück. */
export function installCompat(g: typeof globalThis = globalThis): string[] {
  const added: string[] = []
  const add = (target: object, name: string, label: string, value: AnyFn): void => {
    if (name in target) return
    define(target, name, value)
    added.push(label)
  }
  const O = g.Object
  // Chrome 93
  add(O, 'hasOwn', 'Object.hasOwn', ((obj: object, key: PropertyKey) => O.prototype.hasOwnProperty.call(O(obj), key)) as AnyFn)
  // Chrome 92: at() an Array und String
  function at(this: ArrayLike<unknown>, index: number): unknown {
    const len = this.length >>> 0
    let i = Math.trunc(Number(index)) || 0
    if (i < 0) i += len
    return i < 0 || i >= len ? undefined : this[i]
  }
  add(g.Array.prototype, 'at', 'Array.prototype.at', at as AnyFn)
  add(g.String.prototype, 'at', 'String.prototype.at', function (this: string, index: number) {
    return at.call(String(this), index)
  } as AnyFn)
  // Chrome 97
  add(g.Array.prototype, 'findLast', 'Array.prototype.findLast', function (this: unknown[], fn: (v: unknown, i: number, a: unknown[]) => unknown, self?: unknown) {
    for (let i = this.length - 1; i >= 0; i--) if (fn.call(self, this[i], i, this)) return this[i]
    return undefined
  } as AnyFn)
  add(g.Array.prototype, 'findLastIndex', 'Array.prototype.findLastIndex', function (this: unknown[], fn: (v: unknown, i: number, a: unknown[]) => unknown, self?: unknown) {
    for (let i = this.length - 1; i >= 0; i--) if (fn.call(self, this[i], i, this)) return i
    return -1
  } as AnyFn)
  // Chrome 98: tiefe Kopie. Die App kopiert damit nur reine Daten (Vorlagen, Einträge); Date bleibt Date, Zyklen
  // gibt es dort nicht. Alles andere (Map, Set, Blob …) wird wie bisher nicht angefasst.
  add(g, 'structuredClone', 'structuredClone', ((value: unknown) => {
    const copy = (v: unknown): unknown => {
      if (v === null || typeof v !== 'object') return v
      if (v instanceof g.Date) return new g.Date(v.getTime())
      if (g.Array.isArray(v)) return v.map(copy)
      const out: Record<string, unknown> = {}
      for (const k of O.keys(v)) out[k] = copy((v as Record<string, unknown>)[k])
      return out
    }
    return copy(value)
  }) as AnyFn)
  return added
}

installCompat()
