// Wächter für die Einsatz-Maske: Die Erklärung der Zeichen steht auf Abruf hinter dem ⓘ statt als Dauerabsatz,
// und „nicht erhoben“ steht kurz und rechtsbündig in der Zeile statt als Satz unter dem Feld.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { INFO } from '../../../../../packages/protocol-core-ui/terms.ts'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')
const view = read('./EinsatzView.vue')
const field = read('./EinsatzField.vue')
const RIGHT = /class="ml-auto shrink-0 text-xs italic text-base-content\/75">nicht erhoben<\/span>/g

test('Erklärung der Zeichen: auf Abruf, kein Dauerabsatz', () => {
  assert.doesNotMatch(view, /Felder ausfüllen: tippe auf/)
  assert.match(view, /<InfoTip :info="INFO\.fillStates" \/>/)
  const text = [INFO.fillStates.text, ...INFO.fillStates.items.map((i) => `${i.term} ${i.text}`)].join(' ')
  for (const part of ['✓ bestätigt', '✎ eigener Wert', '− nicht erhoben', 'erscheint nicht im Protokolltext', 'Vorschau']) {
    assert.ok(text.includes(part), part)
  }
})

test('Feld auf „nicht erhoben“: kurzer Hinweis rechts in der Zeile, kein Satz darunter', () => {
  assert.equal((field.match(RIGHT) ?? []).length, 3, 'Mehrfachauswahl, Auswahl und Freitext')
  assert.doesNotMatch(field, /erscheint nicht im Protokolltext<\/p>/)
})

test('Abschnitt und Funktionen auf „nicht erhoben“: derselbe kurze Hinweis, rechts', () => {
  assert.equal((read('./EinsatzSection.vue').match(RIGHT) ?? []).length, 1)
  for (const f of ['ScoreFunction', 'MedplanFunction', 'AerzteFunction']) {
    const src = read(`../../../../../packages/protocol-core-ui/components/functions/${f}.vue`)
    assert.match(src, /class="text-right text-xs italic text-base-content\/75">nicht erhoben<\/p>/, f)
    assert.doesNotMatch(src, /erscheint nicht im Protokolltext<\/p>/, f)
  }
})

test('Abschnitt auf „nicht erhoben“ behält seine Form: als Kasten hohl, sonst an der Stelle seines Kopfs', () => {
  const section = read('./EinsatzSection.vue')
  const markup = section.slice(section.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')
  // Kasten: derselbe Rahmen und dieselbe Kopfzeile wie der erhobene Abschnitt, aber ohne Fläche.
  const hollow = markup.match(/<div v-if="excluded && renderAsCollapse" class="([^"]*)" data-section-excluded(?: :class="flach")?>\s*<div class="([^"]*)">/)
  assert.ok(hollow, 'hohler Kasten gefunden')
  const card = markup.match(/<details v-else-if="renderAsCollapse" class="([^"]*)"[^>]*>\s*<summary class="([^"]*)">/)
  assert.ok(card, 'Kasten des erhobenen Abschnitts gefunden')
  const words = (c: string): string[] => c.split(/\s+/).filter(Boolean).sort()
  assert.deepEqual(words(hollow[1]), words(card[1]).filter((c) => c !== 'bg-base-100' && c !== 'collapse-arrow'), 'gleicher Rahmen, nur ohne Fläche und ohne Pfeil')
  // Die Kopfzeile ist dieselbe, nur ohne Kopfband (rd-band ist eine Fläche).
  assert.deepEqual(words(hollow[2]).filter((c) => c !== 'cursor-default'), words(card[2]).filter((c) => c !== 'rd-band'), 'gleiche Kopfzeile: gleiche Höhe, gleiche Stellen')
  // Abgeschwächt wird nur die Fläche, nie die Schrift (Kontrast): keine Deckkraft, kein blasser Titel.
  const hollowBlock = markup.slice(markup.indexOf('data-section-excluded'), markup.indexOf('v-else-if="excluded"'))
  assert.doesNotMatch(hollowBlock, /opacity-|text-base-content\/[1-6]\d\b/)
  assert.match(hollowBlock, /<span class="text-xs italic text-base-content\/75">nicht erhoben<\/span>/)
  // Abschnitt ohne Aufklappen: ebenso eine hohle Karte, so groß wie sein Kopfband (gleiche Kopfzeile ohne Band).
  const flat = markup.match(/<div v-else-if="excluded" class="([^"]*)" data-section-excluded(?: :class="flach")?>\s*<div class="([^"]*)">/)
  const open = markup.match(/<section v-else class="([^"]*)"(?: :class="flach")?>\s*<div class="([^"]*)">/)
  assert.ok(flat && open, 'hohle Karte und Karte des Abschnitts gefunden')
  assert.deepEqual(words(flat[1]), words(hollow[1]).filter((c) => c !== 'collapse'), 'gleicher Rahmen wie der hohle Kasten')
  assert.deepEqual(words(flat[2]), words(open[2]).filter((c) => c !== 'rd-band' && c !== '-mx-4'), 'gleiche Kopfzeile wie der erhobene Abschnitt, ohne Band')
  const flatBlock = markup.slice(markup.indexOf('v-else-if="excluded"'), markup.indexOf('<details'))
  assert.doesNotMatch(flatBlock, /opacity-|text-base-content\/[1-6]\d\b|\bbg-/)
})

// „C überall“ (Maintainer 2026-12-08): Im Einsatz ist jeder Abschnitt eine Karte mit Kopfband, auf jeder Ebene.
// „nicht erhoben“ bleibt hohl und ohne Band, damit es von erhobenen Abschnitten unterscheidbar bleibt.
test('Kopfband: Abschnitt ohne Aufklappen ist eine Karte, ihr Kopf sitzt im Band', () => {
  const markup = read('./EinsatzSection.vue').replace(/<!--[\s\S]*?-->/g, '')
  const open = markup.match(/<section v-else class="([^"]*)"(?: :class="[^"]*")?>\s*<div class="([^"]*)">/)
  assert.ok(open, 'Abschnitt ohne Aufklappen gefunden')
  const card = open[1].split(/\s+/)
  for (const c of ['rounded-lg', 'border', 'border-base-300', 'bg-base-100', 'px-4', 'pb-4']) assert.ok(card.includes(c), `Karte: ${c}`)
  const head = open[2].split(/\s+/)
  for (const c of ['rd-band', '-mx-4', 'py-3', 'pl-4', 'pr-10']) assert.ok(head.includes(c), `Kopf im Band: ${c}`)
  // Die Karte gruppiert: keine Führungslinie, keine Einrückung, kein Extra-Abstand je Ebene.
  const section = markup.slice(markup.indexOf('<section v-else'), markup.indexOf('</section>'))
  assert.doesNotMatch(section, /border-l\b|pl-3\b|mt-5\b/)
  // Titel wie der Titel aufklappbarer Abschnitte (text-sm font-medium in Textfarbe), auf jeder Ebene gleich.
  assert.match(section, /<component :is="headingTag" class="text-sm font-medium">/)
  assert.doesNotMatch(markup, /uppercase|tracking-wide|text-\[11px\]/)
  // Pflichtfeld-Abzeichen rechts, in derselben Spalte wie bei aufklappbaren Abschnitten (pr-10).
  assert.match(section, /class="badge badge-warning badge-sm ml-auto /)
})

test('Kopfband: aufklappbarer Abschnitt hat das Band in der Kopfzeile', () => {
  const markup = read('./EinsatzSection.vue')
  const summary = markup.match(/<details v-else-if="renderAsCollapse" class="[^"]*"[^>]*>\s*<summary class="([^"]*)">/)
  assert.ok(summary)
  assert.ok(summary[1].split(/\s+/).includes('rd-band'))
})

test('Kopfband: „nicht erhoben“ hat kein Band und keine Fläche', () => {
  const markup = read('./EinsatzSection.vue').replace(/<!--[\s\S]*?-->/g, '')
  const blocks = markup.slice(0, markup.indexOf('<details')).split('data-section-excluded').slice(1)
  assert.equal(blocks.length, 2, 'als Kasten und als Abschnitt ohne Aufklappen')
  for (const b of blocks) assert.doesNotMatch(b, /rd-band|\bbg-base-/)
})

test('Kopfband: Farbe, Rundung und Trennlinie zentral in style.css', () => {
  const css = read('../../style.css')
  const band = css.match(/\.rd-band \{([^}]*)\}/)
  assert.ok(band)
  // Zwischen base-300 und base-100: auch im dunklen Thema sichtbar abgesetzt (base-200 ist dort kaum zu sehen).
  assert.match(band[1], /background-color: color-mix\(in oklab, var\(--color-base-300\) 55%, var\(--color-base-100\)\);/)
  // Rundung selbst, innen am 1 px Rahmen: Der Kasten schneidet nicht zu (overflow: hidden schnitte Dropdowns ab).
  assert.match(band[1], /border-radius: calc\(var\(--radius-lg\) - 1px\);/)
  const open = css.match(/section > \.rd-band,\s*details\[open\] > \.rd-band \{([^}]*)\}/)
  assert.ok(open, 'offen: Linie unter dem Band')
  assert.match(open[1], /border-bottom: 1px solid var\(--color-base-300\);/)
  assert.match(open[1], /border-end-start-radius: 0;\s*border-end-end-radius: 0;/)
  assert.match(open[1], /margin-bottom: 10px;/)
  assert.doesNotMatch(css, /\.rd-band[^{]*\{[^}]*(overflow|transition|animation)/, 'keine Animation, kein Zuschneiden')
})

// Ab Ebene 3 (Maintainer 2026-12-08): keine Karte in der Karte in der Karte, nur das Kopfband als Zwischenüberschrift
// über die volle Innenbreite der umgebenden Karte. Ebene 1 und 2 bleiben Karten.
test('Kopfband: ab Ebene 3 keine eigene Karte, nur das Band über die volle Breite', () => {
  const section = read('./EinsatzSection.vue')
  assert.match(section, /const flach = computed\(\(\) => \(\{ 'rd-ebene2': props\.depth === 1, 'rd-flach': props\.depth >= 2 \}\)\)/, 'depth 1 = Ebene 2 (Karte, enger), ab depth 2 = Ebene 3 (nur Band), Ebene 1 unberührt')
  const markup = section.slice(section.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')
  // Alle vier Formen (hohl als Kasten, hohl ohne Aufklappen, aufklappbar, ohne Aufklappen) folgen der Regel.
  const roots = [...markup.matchAll(/<(div|details|section) v-(?:if|else-if|else)\b[^>]*>/g)].map((m) => m[0])
  assert.equal(roots.length, 4)
  for (const r of roots) assert.match(r, /:class="flach"/, r)
  const css = read('../../style.css')
  const flat = css.match(/\.rd-flach \{([^}]*)\}/)
  assert.ok(flat)
  // Volle Innenbreite der umgebenden Karte (deren Innenabstand 12 px, Ebene 2), kein eigener Rahmen, keine eigene Fläche.
  for (const d of ['margin-inline: -0.75rem;', 'border-inline-width: 0;', 'border-radius: 0;', 'background-color: transparent;']) assert.ok(flat[1].includes(d), d)
  assert.match(css, /\.rd-flach:not\(\[data-section-excluded\]\) \{\s*border-block-width: 0;\s*\}/, 'erhoben: auch oben und unten kein Rahmen')
  // „nicht erhoben“ dort: hohle Zeile (Linien oben und unten bleiben), so hoch wie das zugeklappte Band: 11 + 28 + 11 + 2 = 52.
  assert.match(css, /\.rd-flach\[data-section-excluded\] > div \{\s*padding-block: 11px;\s*\}/)
  assert.match(css, /\.rd-flach > \.rd-band,\s*\.collapse\.rd-flach > summary:active \{\s*border-radius: 0;\s*\}/, 'eckiges Band, auch beim Antippen')
  // Ohne Einrückung im Text: Die Regel steht auf oberster Ebene, nicht in einem @layer (dort gewönnen die Utilities).
  assert.match(css, /^\.rd-flach \{/m)
})

// Gleiche Höhe (Maintainer 2026-12-08): Jedes Band ist so hoch wie ein Band mit Kästchen, ob aufklappbar oder nicht.
test('Kopfband: gleiche Mindesthöhe, mit und ohne Kästchen', () => {
  const css = read('../../style.css')
  const band = css.match(/\.rd-band \{([^}]*)\}/)
  assert.ok(band)
  // Kästchen size-7 (1.75rem) + py-3 (2 × 0.75rem) = 52 px; mit Trennlinie 1 px mehr.
  assert.match(band[1], /min-height: calc\(1\.75rem \+ 1\.5rem\);/)
  assert.match(css, /details\[open\] > \.rd-band \{\s*min-height: calc\(1\.75rem \+ 1\.5rem \+ 1px\);/)
  const markup = read('./EinsatzSection.vue').replace(/<!--[\s\S]*?-->/g, '')
  // Bänder zentrieren den Titel und haben genau die Innenabstände, mit denen die Rechnung aufgeht.
  for (const m of markup.matchAll(/class="([^"]*\brd-band\b[^"]*)"/g)) {
    const c = m[1].split(/\s+/)
    for (const w of ['flex', 'items-center', 'py-3']) assert.ok(c.includes(w), `${w} in ${m[1]}`)
  }
  // Das Kästchen hat size-7, und die hohlen „nicht erhoben“-Köpfe zeigen es immer (ohne v-if): gleiche Höhe.
  assert.match(read('./ContainerFillToggle.vue'), /\bsize-7\b/)
  const hollow = markup.slice(0, markup.indexOf('<details')).split('data-section-excluded').slice(1)
  for (const b of hollow) assert.match(b, /<ContainerFillToggle :node="node" \/>/)
})

// Verschachtelt weniger Seitenabstand (Maintainer 2026-12-08): Ebene 2 rückt auf 8 px an den Rahmen der äußeren Karte
// und hat innen 12 px (Band und Inhalt gleich); ab Ebene 3 Inhalt ebenso 12 px. Ebene 1 bleibt bei 16 px (px-4).
test('Kopfband: verschachtelte Karten mit weniger Seitenabstand, Ebene 1 unverändert', () => {
  const css = read('../../style.css')
  assert.match(css, /\.rd-ebene2 \{\s*margin-inline: -0\.5rem;\s*\}/, 'Ebene 2: 16 px Innenabstand der äußeren Karte minus 8 px')
  assert.match(css, /:is\(\.rd-ebene2, \.rd-flach\) \{\s*width: auto;\s*\}/, 'collapse hat width: 100 %; sonst verschöbe der negative Rand die Karte nur')
  assert.match(css, /section:is\(\.rd-ebene2, \.rd-flach\) \{\s*padding-inline: 0\.75rem;\s*\}/)
  assert.match(css, /section:is\(\.rd-ebene2, \.rd-flach\) > \.rd-band \{\s*margin-inline: -0\.75rem;\s*padding-left: 0\.75rem;\s*\}/, 'Band so breit wie die Karte, Kästchen über den Feldern')
  assert.match(css, /details:is\(\.rd-ebene2, \.rd-flach\) > \.collapse-title,\s*\[data-section-excluded\]:is\(\.rd-ebene2, \.rd-flach\) > div \{\s*padding-left: 0\.75rem;\s*\}/)
  assert.match(css, /details:is\(\.rd-ebene2, \.rd-flach\) > \.collapse-content \{\s*padding-inline: 0\.75rem;\s*\}/)
  // Ebene 1 behält ihre Karte mit 16 px (px-4, Kopf pl-4): keine Regel ohne Ebenen-Klasse ändert den Innenabstand.
  const markup = read('./EinsatzSection.vue')
  assert.match(markup, /<section v-else class="[^"]*\bpx-4\b[^"]*"/)
  assert.match(markup, /class="rd-band -mx-4 [^"]*\bpl-4\b/)
  assert.doesNotMatch(css, /(^|\n)\s*(section|details|\.collapse)\s*>\s*\.(rd-band|collapse-title|collapse-content)[^{]*\{[^}]*padding/, 'nur über rd-ebene2/rd-flach')
})
