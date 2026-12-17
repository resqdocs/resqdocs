// Wächter: Nummern-Marke der Mehrfachauswahl „Reihenfolge wie angeklickt“ (Maintainer 2026-12-09 nach Klick-Prototyp).
// - Jede Liste, in der eine Mehrfachauswahl im Einsatz ausgefüllt wird, zeigt die Marke: Einsatz-Feld (Kästchen und
//   Aufklappliste), große Auswahl mit Suche, Lücke im Lückentext und das Ausprobieren im Editor.
// - Die Nummern kommen aus selectionRanks (dieselbe Reihenfolge wie der Protokolltext), nicht aus eigener Zählung.
// - Umgeschaltet wird auf der gespeicherten Klick-Reihenfolge (multiPicked), nicht auf der Anzeige-Reihenfolge
//   (multiSelected): sonst ginge die Klick-Reihenfolge verloren, sobald der Schalter aus ist oder „immer vorn“ greift.
// - Stil ausschließlich wie die Anzahl im Medikationsplan (badge badge-neutral badge-sm), Zahl aria-hidden, dafür
//   „an Stelle n“ für Screenreader.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')

const ORTE: [string, number][] = [
  ['../../apps/pico-pwa/src/components/rebuild/EinsatzField.vue', 2],
  ['../../apps/pico-pwa/src/components/rebuild/OptionSearchList.vue', 1],
  ['components/cloze/GapAnswer.vue', 1],
  ['../../apps/protocol-editor/src/components/TryNode.vue', 1],
]

test('jede Mehrfachauswahl im Einsatz zeigt die Nummern-Marke', () => {
  for (const [f, n] of ORTE) {
    const src = read(f)
    assert.equal(src.match(/<SelectionRank\b/g)?.length ?? 0, n, `${f}: Marke fehlt in einer Liste`)
  }
})

test('Nummern aus selectionRanks, Umschalten auf der Klick-Reihenfolge', () => {
  for (const [f] of ORTE) {
    const src = read(f)
    if (f.endsWith('OptionSearchList.vue')) {
      assert.match(src, /ranks\?: ReadonlyMap<string, number>/, `${f}: Nummern kommen vom Feld`)
      continue
    }
    assert.match(src, /selectionRanks\(/, `${f}: Nummern nicht aus selectionRanks`)
    assert.match(src, /toggleMultiOption\([^\n]*multiPicked\(/, `${f}: Umschalten nicht auf der Klick-Reihenfolge`)
    assert.doesNotMatch(src, /toggleMultiOption\([^\n]*(multiSelected|selectedSet|chosen\.value)/, `${f}: Umschalten auf der Anzeige-Reihenfolge`)
  }
})

test('Marke im Stil der Anzahl im Medikationsplan, barrierefrei', () => {
  const src = read('components/SelectionRank.vue')
  const tpl = src.slice(src.indexOf('<template>'))
  assert.match(tpl, /class="badge badge-neutral badge-sm[" ]/)
  assert.match(tpl, /aria-hidden="true"/)
  assert.match(tpl, /class="sr-only">, an Stelle \{\{ n \}\}/)
  assert.doesNotMatch(tpl, /(bg|text|border)-(primary|secondary|accent|\[)/, 'keine eigenen Farben')
  assert.match(read('components/functions/MedplanFunction.vue'), /class="badge badge-neutral badge-sm"/, 'Vorbild hat sich geändert')
})
