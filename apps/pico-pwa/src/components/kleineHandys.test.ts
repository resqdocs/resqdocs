// node --test --experimental-strip-types
// Kleine Handys (320 und 360 px, Prüfung vor Build 53): nichts ragt aus Karten oder Fenstern, der Einsatz lässt sich
// nicht seitlich verschieben, Statusknöpfe haben 44 px Tippfläche bei unveränderter Optik (Maintainer 2026-12-16).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const r = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8')
const core = (p: string): string => r(`../../../../packages/protocol-core-ui/components/${p}`)

test('Kopfzeilen der Funktionen brechen um, statt „Zurücksetzen“ aus der Karte zu schieben', () => {
  for (const f of ['functions/MedplanFunction.vue', 'functions/AerzteFunction.vue', 'functions/ScoreFunction.vue']) {
    assert.match(core(f), /<div class="flex flex-wrap items-center gap-x-2">/, f)
  }
})

test('Rückfragen im Einsatz: unter 400 px untereinander, 44 px hoch', () => {
  const v = r('./rebuild/EinsatzView.vue')
  assert.equal((v.match(/<div class="modal-action grid grid-cols-1 gap-2 min-\[400px\]:flex">/g) ?? []).length, 2)
  assert.match(v, /class="btn btn-ghost min-h-11" @click="cancelSwitch">Weiter bearbeiten/)
})

test('Statusknöpfe: 28 px sichtbar, 44 px Tippfläche', () => {
  for (const f of ['./TriStateToggle.vue', './rebuild/ContainerFillToggle.vue', '../../../../packages/protocol-core-ui/components/functions/FunctionFillToggle.vue']) {
    assert.match(r(f), /class="relative grid size-7 shrink-0 [^"]*after:absolute after:-inset-2 after:content-\[''\]"/, f)
  }
})

test('Sicherung: drei gleich breite Teile; Verbinden-Fenster: Schrittnamen bleiben in ihrer Spalte', () => {
  assert.match(r('./settings/BackupSection.vue'), /<div class="join mt-2 grid w-full grid-cols-3">/)
  assert.doesNotMatch(r('./BridgeConnectDialog.vue'), /<p class="-mx-2 text-\[13px\]/)
})

test('Lücken in der Textvorlagen-Zeile: Vorlese-Text bleibt in der gekürzten Zeile (kein seitliches Scrollen)', () => {
  // sr-only ist absolut positioniert; ohne `relative` an der Lücke entkommt es dem overflow:hidden der Zeile.
  assert.match(core('snippet/SnippetText.vue'), /<span v-if="p\.gap" class="relative rounded border[^"]*"[^>]*><span class="sr-only">Lücke: <\/span>/)
})

test('Einklappbarer Abschnitt in einem einklappbaren Abschnitt klappt für sich (Maintainer 2026-12-17)', () => {
  assert.match(r('./rebuild/EinsatzSection.vue'), /const renderAsCollapse = computed\(\(\) => Boolean\(props\.node\.collapsible\)\)/)
  const cp = core('ContainerProperties.vue')
  assert.doesNotMatch(cp, /collapseOuter|data-nested-collapse-note/)
  assert.match(cp, /<input type="checkbox" class="toggle toggle-sm shrink-0" :checked="node\.collapsible === true" @change=/)
})

test('Verschachtelte Abschnitte haben Luft zu Feldern davor und danach (Maintainer 2026-12-17)', () => {
  const css = r('../style.css')
  assert.match(css, /:not\(\.rd-band, \.rd-ebene2, \.rd-flach\) \+ :is\(\.rd-ebene2, \.rd-flach\),\n:is\(\.rd-ebene2, \.rd-flach\) \+ :not\(\.rd-ebene2, \.rd-flach\) \{\n  margin-top: 1rem;\n\}/)
  // Zwei Abschnitte hintereinander bleiben eng (6 px, Maintainer 2026-12-17)
  assert.doesNotMatch(css, /:is\(\.rd-ebene2, \.rd-flach\) \+ :is\(\.rd-ebene2, \.rd-flach\)/)
})
