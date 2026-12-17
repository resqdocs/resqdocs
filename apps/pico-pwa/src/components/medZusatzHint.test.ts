// node --test --experimental-strip-types
// Erklärung „Blutverdünnung und Diabetes“ (Maintainer 2026-12-16): einmal, bevor die Liste mit Zusatz aufgeht; vor dem
// Fenster, nie darüber. „Zur PZN-Bibliothek“ lässt die Liste zu und öffnet die Bibliothek.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MED_ZUSATZ_HINT_ID, medZusatzHintDue } from '../composables/medZusatzHintDue.ts'
import { MED_ZUSATZ_HINT_TEXT as T } from '../../../../packages/protocol-core-ui/terms.ts'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')

test('einmal: fällig, bis gesehen', () => {
  assert.equal(medZusatzHintDue([]), true)
  assert.equal(medZusatzHintDue([MED_ZUSATZ_HINT_ID]), false)
})

test('vor dem Fenster: die Liste wartet auf die Antwort, „library“ lässt sie zu', () => {
  const m = read('../../../../packages/protocol-core-ui/components/functions/MedplanFunction.vue')
  assert.match(m, /if \(\(zeigeBv\.value \|\| zeigeDm\.value\) && medplanScan\?\.zusatzIntro && \(await medplanScan\.zusatzIntro\(\{ canLeave: !props\.inDialog \}\)\) === 'library'\) return false\s*sheetOpen\.value = true/)
  assert.match(m, /if \(await openSheet\(\)\) addRow\(\)/, '„＋ Medikament“ legt erst nach der Erklärung eine Zeile an')
  assert.match(read('./rebuild/listCapture.ts'), /zusatzIntro: medZusatzIntro,/)
  assert.match(read('../App.vue'), /<MedZusatzHint \/>/)
  assert.match(read('./settings/SettingsTab.vue'), /watch\(pznLibraryRequest, \(\) => \{[\s\S]*?page\.value = 'pznLibrary'/)
})

test('Inhalt: App ordnet nicht selbst zu, PZN-Bibliothek, im Einsatz, Diabetes erst mit Insulin oder Typ', () => {
  assert.deepEqual(T.rows.map((r) => r.key), ['du', 'bibliothek', 'einsatz', 'diabetes'])
  assert.match(T.rows[0].text, /ordnet Medikamente nicht selbst zu/)
  assert.match(T.rows[1].text, /„Der Reihe nach nachtragen“/)
  assert.match(T.rows[3].text, /Insulin/)
})

test('Hinweis unter der Karte: Eintrag ohne Zusatz heißt nicht mehr „Nichts zu wählen“', () => {
  const m = read('../../../../packages/protocol-core-ui/components/functions/MedplanFunction.vue')
  assert.match(m, /`In der PZN-Bibliothek ohne \$\{ohne\.join\(' und '\)\}\. Trifft etwas zu, hier wählen und in die PZN-Bibliothek übernehmen\.`/)
})
