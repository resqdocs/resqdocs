// node --test --experimental-strip-types
// Hinweis „Fehler melden“ mit 3.0 für alle (Maintainer 2026-12-15): einmal, neutral, nach den anderen Vollbildern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUG_HINT_ID, BUG_PATH, bugHintDue } from '../composables/bugReportHint.ts'
import { BUG_REPORT_TEXT as T } from '../../../../packages/protocol-core-ui/terms.ts'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')

test('einmal für alle: fällig, bis gesehen', () => {
  assert.equal(bugHintDue([]), true)
  assert.equal(bugHintDue([BUG_HINT_ID]), false)
})

test('nie über einem anderen Vollbild: nach Haftungshinweis, Einführung und Bridge-Hinweis; Links warten', () => {
  const c = read('./BugReportHint.vue')
  assert.match(c, /setup\.ready\.value && disclaimer\.ready\.value && !disclaimer\.needsAck\.value && tourClosed\.value &&\s*!setup\.hintPending\.value && !setupHintShown\.value && !setupHintSeen\.value && bugHintDue/)
  // Kam der Bridge-Hinweis in dieser Sitzung, erst beim nächsten Start (er führt weiter in die Bridge).
  assert.match(c, /watch\(setupHintShown, \(v\) => \{ if \(v\) setupHintSeen\.value = true \}, \{ immediate: true \}\)/)
  const app = read('../App.vue')
  assert.match(app, /setupHintShown\.value \|\|[\s\S]*?bugHintShown\.value,/)
  assert.match(app, /<BridgeSetupHint \/>\s*<BugReportHint \/>/)
})

test('Inhalt: Käfer, Punkt = Fehlerprotokoll läuft, nur Fehler, keine Nutzungsauswertung, keine Patientendaten, neutral', () => {
  assert.match(T.hintPunktTitle, /Fehlerprotokoll läuft/)
  assert.match(T.hintNurFehler, /Keine Auswertung, wie du die App benutzt/)
  assert.match(T.hintNurFehler, /Patientendaten werden nie übertragen/)
  assert.match(T.hintNurFehler, /„Bericht senden“/)
  for (const t of [T.hintSub, T.hintKaefer, T.hintPunkt, T.hintNurFehler, T.hintErweitert]) assert.doesNotMatch(t, /\b(ich|mir|mich)\b/i, 'neutral, nicht in Ich-Form')
})

test('bildlich: der Käfer wie oben in der Kopfzeile, einmal ohne, einmal mit Punkt (Maintainer 2026-12-16)', () => {
  const icon = read('./BugHintIcon.vue')
  const app = read('../App.vue')
  const at = app.indexOf('data-header-bug')
  const headerPath = app.slice(app.indexOf('<path', at), app.indexOf('/>', app.indexOf('<path', at)) + 2)
  assert.ok(headerPath.includes(`d="${BUG_PATH}"`), 'gleicher Pfad wie der Käfer in der Kopfzeile')
  assert.match(icon, /:d="BUG_PATH"/)
  assert.match(icon, /<span class="grid size-8 place-items-center rounded-full bg-primary\/15 text-primary">/)
  assert.match(icon, /<span v-if="dot" class="absolute right-1\.5 top-1\.5 h-2 w-2 rounded-full bg-primary">/)
  const c = read('./BugReportHint.vue')
  assert.match(c, /<BugHintIcon data-bug-hint-icon \/>/)
  assert.match(c, /<BugHintIcon dot data-bug-hint-icon-dot \/>/)
})

test('klare Empfehlung: erweitertes Fehlerprotokoll, gerade bei Absturz; Knopf schaltet beide Stufen ein', () => {
  assert.match(T.hintErweitertTitle, /Empfehlung: erweitertes Fehlerprotokoll/)
  assert.match(T.hintErweitert, /Absturz/)
  const c = read('./BugReportHint.vue')
  assert.match(c, /saveSettings\(\{ diagLog: true, diagLogExtended: true, dismissedHints:/)
  assert.match(c, /data-bug-report-hint-extended @click="enableExtended"/)
})
