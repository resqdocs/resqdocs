// Laeuft mit:  node --test --experimental-strip-types
//
// Wischgesten auf iOS (Maintainer 2026-12-01): Regeln ohne DOM, dazu Wächter auf die Stellen, an denen die Gesten
// eingehängt sind. Das Verhalten am Bildschirm (Fläche folgt dem Finger) wurde im Browser mit Touch geprüft.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DECIDE_PX, EDGE_PX, NARROW_MAX_PX, completes, decide, downMode, endVelocity, holdsScroll, resisted } from './swipeRules.ts'

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const el = (...classes: string[]) => ({ matches: (sel: string) => sel.split(',').some((s) => classes.includes(s.trim())) })

test('entscheiden: erst ab einem kleinen Stück, nur in Richtung der Geste und deutlich überwiegend', () => {
  assert.equal(decide('x', 3, 2), 'wait')
  assert.equal(decide('x', DECIDE_PX + 4, 2), 'lock', 'nach rechts')
  assert.equal(decide('x', -(DECIDE_PX + 4), 0), 'cancel', 'nach links ist kein Zurück')
  assert.equal(decide('x', 10, 14), 'cancel', 'senkrecht überwiegt: der Finger scrollt')
  assert.equal(decide('x', 10, 9), 'cancel', 'schräg zählt nicht')
  assert.equal(decide('y', 1, 12), 'lock', 'nach unten')
  assert.equal(decide('y', 0, -12), 'cancel', 'nach oben ist kein Schließen')
  assert.equal(decide('y', 14, 10), 'cancel', 'waagerecht überwiegt')
})

test('solange nichts feststeht, wartet das Scrollen nur, wenn der Finger schon in Richtung der Geste läuft', () => {
  assert.equal(holdsScroll('x', 4, 1), true)
  assert.equal(holdsScroll('x', 1, 4), false)
  assert.equal(holdsScroll('x', -4, 0), false)
  assert.equal(holdsScroll('y', 1, 5), true)
  assert.equal(holdsScroll('y', 0, -5), false)
})

test('auslösen: ab gut einem Drittel der Strecke oder bei schnellem Wischen, sonst federt die Fläche zurück', () => {
  assert.equal(completes(150, 393, 0), true, 'weit genug')
  assert.equal(completes(100, 393, 0.1), false, 'kurz und langsam')
  assert.equal(completes(60, 393, 0.8), true, 'kurz, aber schnell')
  assert.equal(completes(20, 393, 2), false, 'ein Zucken löst nichts aus')
  assert.equal(completes(0, 393, 5), false)
  assert.equal(completes(100, 0, 1), false)
})

test('gesperrtes Fenster folgt nur gedämpft und nie weit', () => {
  assert.equal(resisted(0), 0)
  assert.equal(resisted(40), 10)
  assert.equal(resisted(1000), 48)
  assert.equal(resisted(-5), 0)
})

test('Geschwindigkeit am Ende zählt nur die letzten Augenblicke', () => {
  assert.equal(endVelocity([]), 0)
  assert.equal(endVelocity([{ t: 0, v: 0 }]), 0)
  // erst langsam, dann schnell: gemessen wird das Ende
  const v = endVelocity([{ t: 0, v: 0 }, { t: 300, v: 30 }, { t: 350, v: 80 }, { t: 400, v: 130 }])
  assert.ok(Math.abs(v - 1) < 0.01, `1 px/ms erwartet, war ${v}`)
  // am Ende angehalten: keine Geschwindigkeit
  assert.equal(endVelocity([{ t: 0, v: 0 }, { t: 50, v: 100 }, { t: 400, v: 100 }, { t: 450, v: 100 }]), 0)
})

test('nach unten ziehen: Blätter überall, Vollbild-Fenster an der Titelzeile, Rückfragen und Kamera nie', () => {
  assert.equal(downMode(el('.modal-bottom'), 393), 'sheet')
  assert.equal(downMode(el('.modal-top'), 393), 'window')
  assert.equal(downMode(el('[data-swipe-header]'), 393), 'window')
  assert.equal(downMode(el('.modal-open'), 393), null, 'Rückfrage (mittiger Dialog)')
  assert.equal(downMode(el('.fixed.inset-0'), 393), null, 'Kamera, Prüf-Fenster, Hinweise')
  assert.equal(downMode(el('.modal-bottom'), NARROW_MAX_PX), null, 'breiter Bildschirm: mittiger Dialog')
  assert.equal(downMode(el('.modal-top'), 1024), null)
})

test('der Randbereich für „zurück“ ist schmal: Inhalt mit 16 px Rand, Regler und Ziehgriffe liegen weiter innen', () => {
  assert.ok(EDGE_PX >= 16 && EDGE_PX <= 24, `${EDGE_PX} px`)
})

test('eingehängt nur auf iOS und in der Vorschau, an EINER Stelle; Android behält seine Zurück-Geste', () => {
  const back = read('back.ts')
  const install = back.slice(back.indexOf('export function installAppBack'))
  const android = install.indexOf("getPlatform() === 'android'")
  const ret = install.indexOf('return', android)
  const swipe = install.indexOf('installSwipeGestures(swipeBackTarget)')
  assert.ok(android > 0 && swipe > ret, 'Android kehrt vorher zurück')
  assert.equal(back.split('installSwipeGestures(').length - 1, 1, 'genau ein Aufruf')
  // zurück = derselbe Schritt wie bei Android, nie über ein Fenster hinweg, nie ein Tab-Wechsel
  const target = back.slice(back.indexOf('export function swipeBackTarget'), back.indexOf('/** Einmal beim Start der App. */'))
  assert.match(target, /if \(topLayer\(\)\) return null/)
  assert.match(target, /openSubpage\(subpages, activeTab\.value\)/)
  assert.doesNotMatch(target, /HOME_TAB|activeTab\.value =/)
})

test('geschlossen wird über den Weg des Fensters, bewegt über translate, Mitscrollen wird verhindert', () => {
  const g = read('swipeGestures.ts')
  assert.match(g, /closeLayer\(layer\)/, 'kein eigener Schließen-Weg')
  assert.doesNotMatch(g, /style\.transform/, 'transform gehört Vue und daisyUI')
  assert.match(g, /addEventListener\('touchmove', onMove, \{ capture: true, passive: false \}\)/)
  assert.match(g, /if \(e\.cancelable\) e\.preventDefault\(\)/)
  // bleibt das Fenster offen (es fragt erst nach), kommt es zurück ins Bild
  assert.match(g, /if \(stillOpen\?\.\(\)\)/)
  // ein zweiter Finger bricht ab
  assert.match(g, /e\.touches\.length !== 1/)
  // Vollbild-Fenster nur an der Titelzeile; Blätter nicht in Feldern und nur, wenn der Inhalt oben steht
  assert.match(g, /target\.closest\('header'\)/)
  assert.match(g, /scrolledBelow\(target, box\)/)
  assert.match(g, /t\.clientY < TOP_GUARD_PX/)
})

test('Rechner mit geänderten Werten sind gesperrt (wie der Tipp daneben), Optionen bearbeiten hat die Titelzeile', () => {
  const dir = fileURLToPath(new URL('../../../../packages/protocol-core-ui/components/functions/', import.meta.url))
  const sheets = readdirSync(dir).filter((f) => f.endsWith('Sheet.vue')).map((f) => [f, readFileSync(dir + f, 'utf8')] as const)
  const guarded = sheets.filter(([, s]) => s.includes('unchanged() && emit('))
  assert.ok(guarded.length >= 8, `${guarded.length} Rechner mit Schutz gefunden`)
  for (const [f, s] of guarded) assert.match(s, /:data-swipe-locked="unchanged\(\) \? undefined : ''"/, `${f}: Sperre für das Wegziehen fehlt`)
  const options = readFileSync(fileURLToPath(new URL('../../../../packages/protocol-core-ui/components/OptionsDialog.vue', import.meta.url)), 'utf8')
  assert.match(options, /data-back-escape data-swipe-header/)
})
