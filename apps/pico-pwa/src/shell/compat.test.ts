// Wächter: Ältere Android-WebViews (Fehlerbericht OnePlus 8 Pro, Android 11, WebView 90) bekommen fehlende Funktionen
// ergänzt, bevor die App startet; vorhandene bleiben unangetastet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { installCompat } from './compat.ts'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

/** Eigener JS-Kontext ohne die neueren Funktionen, wie in einer alten WebView. */
function alteWebView(): typeof globalThis {
  const g = vm.runInNewContext('globalThis') as typeof globalThis
  vm.runInNewContext(
    'delete Object.hasOwn; delete Array.prototype.at; delete String.prototype.at; delete Array.prototype.findLast; delete Array.prototype.findLastIndex; delete globalThis.structuredClone',
    g as never,
  )
  return g
}

test('alte WebView: fehlende Funktionen werden ergänzt und verhalten sich wie die Norm', () => {
  const g = alteWebView()
  assert.equal(typeof (g.Object as { hasOwn?: unknown }).hasOwn, 'undefined')
  const added = installCompat(g)
  assert.deepEqual(added, ['Object.hasOwn', 'Array.prototype.at', 'String.prototype.at', 'Array.prototype.findLast', 'Array.prototype.findLastIndex', 'structuredClone'])
  const r = vm.runInNewContext(`({
    own: [Object.hasOwn({ a: 1 }, 'a'), Object.hasOwn({ a: 1 }, 'toString'), Object.hasOwn(Object.create({ x: 1 }), 'x')],
    at: [[1, 2, 3].at(-1), [1, 2, 3].at(0), [1, 2, 3].at(5), 'abc'.at(-1)],
    last: [[1, 2, 3, 4].findLast((x) => x % 2), [1, 2, 3, 4].findLastIndex((x) => x > 9)],
    enumerable: Object.keys(Array.prototype).length,
  })`, g as never)
  // Werte aus dem fremden Kontext haben eigene Prototypen: als JSON vergleichen (undefined wird dort null).
  assert.equal(JSON.stringify(r.own), '[true,false,false]')
  assert.equal(JSON.stringify(r.at), '[3,1,null,"c"]')
  assert.equal(JSON.stringify(r.last), '[3,-1]')
  assert.equal(r.enumerable, 0, 'nichts Aufzählbares an Array.prototype (for…in bliebe sonst nicht leer)')
  const src = { a: [1, { b: 'x' }], d: new (g.Date as DateConstructor)(5) }
  const copy = (g as unknown as { structuredClone: (v: unknown) => typeof src }).structuredClone(src)
  assert.notEqual(copy, src)
  assert.notEqual(copy.a, src.a)
  assert.equal(copy.d.getTime(), 5)
  assert.deepEqual(JSON.parse(JSON.stringify(copy)), JSON.parse(JSON.stringify(src)))
})

test('neue WebView: Vorhandenes wird nicht ersetzt', () => {
  // Ein leerer vm-Kontext hat alle Sprach-Funktionen, aber kein structuredClone (das stellt erst der Browser bzw. Node).
  const g = vm.runInNewContext('globalThis') as typeof globalThis
  const before = (g.Object as { hasOwn?: unknown }).hasOwn
  assert.deepEqual(installCompat(g), ['structuredClone'])
  assert.equal((g.Object as { hasOwn?: unknown }).hasOwn, before)
  assert.deepEqual(installCompat(globalThis), [], 'in Node (aktuell) fehlt nichts')
})

test('main.ts lädt compat.ts als erstes; die Vibration braucht Object.hasOwn nicht mehr', () => {
  const main = read('../main.ts')
  assert.match(main, /^(\/\/[^\n]*\n)*import '\.\/shell\/compat'\n/)
  assert.doesNotMatch(read('./hapticsRules.ts'), /Object\.hasOwn\(/)
})
