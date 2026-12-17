// node --test --experimental-strip-types
// Lückentext, Mehrfachauswahl mit Suche (Maintainer 2026-12-16): nach dem Ankreuzen bleibt der Suchbegriff markiert und
// die Tastatur offen, wie bei der Suche der Felder im Einsatz (apps/pico-pwa/.../OptionSearchList.vue).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const gap = readFileSync(new URL('./components/cloze/GapAnswer.vue', import.meta.url), 'utf8')

test('Suchfeld: Tipp markiert erneut, Tippen hebt die Markierung auf', () => {
  assert.match(gap, /<input v-if="searchable" ref="searchInput" v-model="query" type="search" @click="onSearchTap" @input="onSearchInput"/)
})

test('Optionen halten den Fokus im Suchfeld und markieren den Begriff nach dem Ankreuzen', () => {
  assert.match(gap, /@pointerdown="keepSearch" @pointerup="endTap" @pointercancel="endTap"/)
  assert.match(gap, /if \(searching\) e\.preventDefault\(\)/)
  assert.match(gap, /caseValues\.setFill\([^\n]*\)\n\s*markSearchAfterTick\(\)/)
  assert.match(gap, /input\.setSelectionRange\(0, input\.value\.length\)\s*replaceOnTap = true/)
})
