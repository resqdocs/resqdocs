// Wächter: Ordnung der Einstellungen nach Aufgabe und Häufigkeit (Maintainer 2026-12-12). Oben die Bridge mit ihrem
// Stand und die Bedienung der App, dann „Deine Daten“, unten „Hilfe und Technik“. Die Namen der Bereiche bleiben,
// weil Anleitung, Hinweise und Rechtstexte sie nennen; gespeicherte Werte ändern sich nicht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const tab = read('./SettingsTab.vue')
const overview = tab.slice(tab.indexOf('data-settings-overview'))
const app = read('./AppSettingsSection.vue')

function inOrder(src: string, marks: string[], was: string): void {
  let at = -1
  for (const m of marks) {
    const i = src.indexOf(m, at + 1)
    assert.ok(i > at, `${was}: „${m}“ fehlt oder steht an der falschen Stelle`)
    at = i
  }
}

test('Übersicht: Bridge, App-Einstellungen, „Deine Daten“, „Hilfe und Technik“ in dieser Reihenfolge', () => {
  inOrder(
    overview,
    [
      'aria-label="Bridge öffnen"',
      '<AppSettingsSection />',
      'data-settings-group>Deine Daten</h3>',
      'aria-label="PZN-Bibliothek öffnen"',
      'aria-label="Sicherung und Wiederherstellung ein- oder ausklappen"',
      'aria-label="Daten und lokale Daten ein- oder ausklappen"',
      'data-settings-group>Hilfe und Technik</h3>',
      'aria-label="Fehlerberichte ein- oder ausklappen"',
      'aria-label="Scanner für den Medikationsplan ein- oder ausklappen"',
      'aria-label="Versionsverlauf öffnen"',
      'aria-label="Info und Rechtliches ein- oder ausklappen"',
    ],
    'Übersicht',
  )
  assert.equal(overview.match(/data-settings-group>/g)?.length, 2, 'zwei Gruppen, keine Überschrift über einer einzelnen Zeile')
})

test('Namen der Bereiche bleiben (Anleitung, Hinweise und Rechtstexte nennen sie)', () => {
  for (const name of ['Datenschutz &amp; lokale Daten', 'Sicherung &amp; Wiederherstellung', 'Info &amp; Rechtliches', 'PZN-Bibliothek (persönlich)', 'Versionsverlauf', 'Scanner für den Medikationsplan']) {
    assert.ok(overview.includes(name), name)
  }
  assert.match(overview, /\{\{ BUG_REPORT_TEXT\.settingsTitle \}\}/)
  assert.match(app, /<h3 class="font-medium">App-Einstellungen<\/h3>/)
})

test('Technik des Scanners ist eingeklappt, nicht mehr eine Karte ganz oben', () => {
  assert.match(
    overview,
    /<div class="collapse collapse-arrow bg-base-100 shadow" data-scanner-collapse>\s*<input type="checkbox"[^>]*\/>\s*<div class="collapse-title min-h-11 font-semibold">Scanner für den Medikationsplan<\/div>\s*<div class="collapse-content[^"]*">\s*<ScannerSection \/>/,
  )
  assert.doesNotMatch(read('./ScannerSection.vue'), /class="card /)
})

test('App-Einstellungen: Aussehen, Rückmeldung, Listen, Versionshinweis; der Verweis auf die Bridge steht unten', () => {
  inOrder(
    app,
    [
      '<legend class="fieldset-legend">Design</legend>',
      '<legend class="fieldset-legend">Erscheinung</legend>',
      '<legend class="fieldset-legend">Vibration</legend>',
      '<legend class="fieldset-legend">Suche in langen Listen</legend>',
      'Auf neue App-Versionen hinweisen',
      'data-moved-to-bridge',
      'Einstellungen werden lokal gespeichert',
    ],
    'App-Einstellungen',
  )
})
