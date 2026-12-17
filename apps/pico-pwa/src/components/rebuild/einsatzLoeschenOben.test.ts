// Wächter: „Einsatz löschen“ zusätzlich oben in der klebenden Leiste neben „Ausfüllen / Vorschau“
// (Maintainer 2026-12-11, Variante B). Hält fest:
//   - oben öffnet DIESELBE Rückfrage wie unten (kein zweiter Dialog, kein direktes Löschen; Destruktives im Einsatz
//     fragt nach, bindend 2026-07-01),
//   - Wort statt Symbol, gleicher dezenter Stil wie unten,
//   - der Umschalter springt nicht (steht immer links, der Knopf behält beim Zurücktreten seinen Platz),
//   - der obere tritt zurück, sobald der untere ganz im Bild ist; der Beobachter wird aufgeräumt,
//   - nach dem Löschen beginnt die Ansicht oben.
// Kein DOM-Testsetup für .vue-Dateien: Prüfung auf Quelltextebene über den echten Vue-Compiler (wie einsatzGuard).
// Das Verhalten im Browser (Scrollen, Sichtbarkeit) ist mit Playwright in WebKit und Chromium nachgemessen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require_ = createRequire(import.meta.url)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sfc = require_('@vue/compiler-sfc/dist/compiler-sfc.cjs.js') as any

const path = fileURLToPath(new URL('EinsatzView.vue', import.meta.url))
const { descriptor } = sfc.parse(readFileSync(path, 'utf8'))
const script = descriptor.scriptSetup.content as string
const template = (descriptor.template.content as string).replace(/<!--[\s\S]*?-->/g, '')

/** Öffnendes Tag des Elements mit diesem Attribut (bis zum schließenden >, Attribute über mehrere Zeilen). */
function tagWith(attr: string): string {
  const i = template.search(new RegExp(`\\s${attr}[\\s>]`))
  assert.ok(i !== -1, `${attr} nicht gefunden`)
  const start = template.lastIndexOf('<', i)
  return template.slice(start, template.indexOf('>', i) + 1)
}
function bodyOf(fn: string): string {
  const start = script.search(new RegExp(`function\\s+${fn}\\s*\\(`))
  assert.ok(start !== -1, `Funktion ${fn} nicht gefunden`)
  const rest = script.slice(start + 1)
  const next = rest.search(/\n(?:async\s+)?function\s+\w+\s*\(|\n\/\/ /)
  return next === -1 ? rest : rest.slice(0, next)
}

const top = tagWith('data-einsatz-loeschen-oben')
const bottom = tagWith('data-einsatz-loeschen')

test('oben öffnet dieselbe Rückfrage wie unten, löscht nicht direkt', () => {
  assert.match(top, /@click="showConfirm = true"/)
  assert.match(bottom, /@click="showConfirm = true"/)
  assert.doesNotMatch(top, /confirmReset|caseValues|reset\(/, 'der obere Knopf darf nie selbst löschen')
  // Genau eine Lösch-Rückfrage im Einsatz, mit unverändertem Wortlaut.
  assert.equal(template.match(/Einsatz löschen\?/g)?.length, 1)
  assert.equal(template.match(/@click="confirmReset"/g)?.length, 1)
  assert.match(template, />Endgültig löschen</)
})

test('oben: das Wort „Einsatz löschen“, gleicher dezenter Stil wie unten', () => {
  const i = template.indexOf(top)
  assert.match(template.slice(i + top.length, i + top.length + 40), /^\s*Einsatz löschen\s*</)
  assert.match(top, /class="btn btn-ghost btn-sm [^"]*text-error"/)
  assert.doesNotMatch(top, /btn-error|btn-primary|<svg/)
})

test('gleiche Bedingung wie unten: oben nur, wenn die Vorlage Abschnitte hat', () => {
  assert.match(top, /v-if="root\.children\.length"/)
  assert.match(template, /<div v-if="root\.children\.length" class="border-t/)
})

test('Umschalter springt nicht: immer links, der Knopf tritt ohne v-if/v-show und ohne Animation zurück', () => {
  const bar = tagWith('ref="topBar"')
  assert.match(bar, /\bsticky top-0\b/)
  assert.match(bar, /\bjustify-between\b/)
  assert.doesNotMatch(bar, /\bjustify-center\b/, 'zentriert würde der Umschalter springen, sobald der Knopf erscheint')
  assert.match(top, /:class="\{ invisible: bottomDeleteInView \}"/, 'zurücktreten per visibility, der Platz bleibt')
  assert.doesNotMatch(top, /v-show|bottomDeleteInView"?\s*v-if|transition|animate/)
  // Eine Zeile ohne Umbruch.
  assert.doesNotMatch(bar, /flex-wrap|flex-col/)
})

test('der obere tritt zurück, sobald der untere ganz im Bild ist; der Beobachter wird aufgeräumt', () => {
  assert.match(bottom, /ref="bottomDelete"/)
  assert.match(script, /new IntersectionObserver\(/)
  assert.match(script, /intersectionRatio >= 0\.9/)
  assert.match(script, /root: tabScrollerOf\(el\)/, 'gemessen im Scrollbereich des Tabs (Tab-Leiste und Tastatur außerhalb)')
  assert.match(script, /onBeforeUnmount\(stopBottomDeleteObserver\)/)
  assert.match(bodyOf('stopBottomDeleteObserver'), /\.disconnect\(\)/)
})

test('nach dem Löschen beginnt die Ansicht oben', () => {
  assert.match(bodyOf('confirmReset'), /scrollTabToTop\('einsatz'/)
})
