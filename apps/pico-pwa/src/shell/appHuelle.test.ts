// Wächter für die App-Hülle: Kopfzeile, Inhalt und Tab-Leiste stehen fest, das Dokument scrollt nie, jeder Tab
// scrollt in seinem eigenen Bereich. Vorher scrollte die App als ganzes Dokument; iOS schob dann beim Fokus in ein
// Feld die ganze Seite samt Kopfzeile hoch, und alle Tabs teilten sich eine Scrollposition.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const src = new URL('..', import.meta.url).pathname
const read = (f: string): string => readFileSync(join(src, f), 'utf8')
const app = read('App.vue')
const template = app.slice(app.indexOf('<template>'))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : []
  })
}

test('Dokument scrollt nie und federt nicht: html und body ohne Scroll', () => {
  const css = read('style.css')
  assert.match(css, /html,\s*body \{\s*overflow: hidden;\s*overscroll-behavior: none;\s*\}/)
})

test('Hülle füllt den Bildschirm: Kopfzeile, Inhalt, Tab-Leiste untereinander in voller Höhe', () => {
  assert.match(template, /<div class="flex h-dvh flex-col overflow-hidden[^"]*" data-app-shell>/)
  const header = template.match(/<header class="navbar([^"]*)"/)?.[1] ?? ''
  assert.doesNotMatch(header, /\bsticky\b|\bfixed\b/, 'die Kopfzeile ist Teil der Hülle, nicht an einen Seiten-Scroll gehängt')
  assert.match(header, /\bshrink-0\b/)
  assert.match(header, /env\(safe-area-inset-top\)/, 'Kopfzeile weicht der Statusleiste aus')
  assert.match(template, /<main class="relative min-h-0 w-full flex-1">/)
  const dock = template.match(/<nav class="dock([^"]*)"/)?.[1] ?? ''
  assert.match(dock, /\bstatic\b/, 'Tab-Leiste steht in der Hülle statt daisyUI-fixed am Fensterrand')
  assert.match(dock, /\bshrink-0\b/)
  // Höhe und unterer Innenabstand der Tab-Leiste (inkl. safe-area-inset-bottom) kommen von daisyUI .dock.
  assert.doesNotMatch(dock, /(^|\s)(h-|pb-|py-|p-)/, 'Höhe und Sicherheitsabstand der Leiste nicht überschreiben')
})

test('je Tab ein eigener Scrollbereich, der beim Ausblenden seine Position behält', () => {
  const areas = [...template.matchAll(/<div v-show="activeTab === '(\w+)'" class="([^"]*)" data-tab-scroll="(\w+)">/g)]
  assert.deepEqual(areas.map((m) => m[1]).sort(), ['einsatz', 'einstellungen', 'protokolle'], 'drei Tabs (Maintainer 2026-12-16)')
  for (const [, tab, cls, name] of areas) {
    assert.equal(name, tab)
    assert.match(cls, /\babsolute inset-0\b/, tab)
    assert.match(cls, /\boverflow-y-auto\b/, tab)
    assert.match(cls, /\boverscroll-y-contain\b/, `${tab}: am Rand läuft das Wischen nicht auf die Hülle über`)
    // Abstand oben am Inhalt: sonst hält ein klebender Umschalter (sticky top-0) Abstand zur Kopfzeile.
    assert.doesNotMatch(cls, /(^|\s)(md:)?(p|pt|py)-\d/, `${tab}: kein Innenabstand oben am Scrollbereich`)
  }
  // Keine gemerkten Fenster-Positionen mehr: jeder Bereich behält seine eigene.
  assert.doesNotMatch(app, /scrollPositions/)
})

test('Tab-Wechsel blendet weich ein: nur Deckkraft, etwa 150 ms, nicht bei „Bewegung reduzieren“', () => {
  const css = read('style.css')
  // Nur Deckkraft, kein Schieben; kein Endzustand, der hängen bleibt.
  assert.match(css, /@keyframes rd-tab-in \{\s*from \{ opacity: 0; \}\s*\}/)
  const rule = css.match(/@media \(prefers-reduced-motion: no-preference\) \{\s*\[data-tab-scroll\] \{\s*animation: ([^;]+);\s*\}\s*\}/)
  assert.ok(rule, 'Animation nur ohne „Bewegung reduzieren“')
  const ms = Number(rule[1].match(/rd-tab-in (\d+)ms/)?.[1])
  assert.ok(ms >= 120 && ms <= 180, `Dauer ${ms} ms`)
  assert.doesNotMatch(rule[1], /forwards|both|infinite/)
  assert.doesNotMatch(css.replace(rule[0], ''), /\[data-tab-scroll\][^{]*\{[^}]*(animation|transition|transform)/, 'sonst keine Bewegung am Tab-Bereich')
  // Der Wechsel selbst bleibt sofort: v-show am Bereich, keine <Transition>, die den alten Tab stehen ließe.
  assert.doesNotMatch(template, /<Transition|<transition/)
  // Derselbe Tab noch einmal: kein neues Einblenden (der Bereich wird nicht aus- und eingeblendet). Ein Tipp geht nur
  // nach oben, ein Doppeltipp schließt die Unterseiten (Maintainer 2026-12-17).
  assert.match(app, /if \(activeTab\.value === tab\) \{[\s\S]*?\} else scrollTabToTop\(tab\)\s*return\s*\}\s*lastTabTap = \{ tab: '', at: 0 \}\s*activeTab\.value = tab/)
})

test('kein Fenster-Scroll mehr in der App: alles läuft über den Bereich des Tabs', () => {
  const bad: string[] = []
  for (const file of sourceFiles(src)) {
    const text = readFileSync(file, 'utf8')
    if (/window\.(scrollTo|scrollBy|scroll)\(|window\.(scrollY|pageYOffset)|document\.(scrollingElement|documentElement\.scrollTop|body\.scrollTop)/.test(text)) {
      bad.push(file.slice(src.length))
    }
  }
  assert.deepEqual(bad, [])
  assert.match(read('shell/tabScroll.ts'), /\[\$\{TAB_SCROLL_ATTR\}="\$\{tab\}"\]/)
  // Erneutes Antippen des aktiven Tabs (Maintainer 2026-12-17): ein Tipp nur nach oben, ein Doppeltipp schließt alle
  // Unterseiten des Tabs (z. B. PZN-Bibliothek) und führt zu seiner Startseite.
  assert.match(app, /const DOUBLE_TAP_MS = 400/)
  assert.match(app, /if \(activeTab\.value === tab\) \{[\s\S]*?const double = [\s\S]*?if \(double\) \{[\s\S]*?closeSubpages\(tab\)[\s\S]*?\} else scrollTabToTop\(tab\)/)
  assert.doesNotMatch(app, /pageHeader\.value\.close\(\)/)
  assert.match(read('shell/back.ts'), /export function closeSubpages\(tab: BackTab\): boolean/)
})

test('klebende Umschalter hängen am Tab-Bereich, ohne feste Annahme über die Höhe der Kopfzeile', () => {
  for (const f of ['components/rebuild/EinsatzView.vue', 'components/rebuild/EditorView.vue']) {
    const t = read(f)
    assert.match(t, /<div class="sticky top-0 z-\[5\]/, f)
  }
  for (const file of sourceFiles(src)) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /safe-area-inset-top,0px\)\+4rem/, file.slice(src.length))
  }
})

test('Tipp-Anzeige steht in der Hülle über der Tab-Leiste und verdeckt keinen Inhalt', () => {
  const t = read('components/TypingProgressBar.vue')
  const root = t.slice(t.indexOf('<template>')).match(/v-if="typing\.visible\.value && s"\s*class="([^"]*)"/)?.[1] ?? ''
  assert.doesNotMatch(root, /\bfixed\b/)
  assert.match(root, /\bshrink-0\b/)
  assert.ok(template.indexOf('<TypingProgressBar />') < template.indexOf('<nav class="dock'), 'über der Tab-Leiste')
  assert.ok(template.indexOf('</main>') < template.indexOf('<TypingProgressBar />'), 'unter dem Inhalt')
  assert.doesNotMatch(template, /pb-64|pb-24/, 'kein Platzhalter mehr für überlagernde Leisten')
})

test('Bridge-Seite: nachgeladener Stand reserviert seinen Platz, Zielgerät-Auswahl nicht abgeschnitten', () => {
  // Seit 3.0 steht der Stand des Knopf-Texts als Wert in seiner Zeile unter „Diese Bridge“: Die Zeile hat ihre Höhe
  // von Anfang an, der Wert erscheint darin (kein v-if), nichts darunter rutscht nach.
  const t = read('components/settings/bridge/BridgePage.vue')
  const row = t.slice(t.lastIndexOf('<button', t.indexOf('data-row-button-text')), t.indexOf('</button>', t.indexOf('data-row-button-text')))
  assert.match(row, /class="flex min-h-14 w-full items-center/, 'feste Mindesthöhe der Zeile')
  const value = row.match(/<span[^>]*>\{\{ buttonTextValue \}\}<\/span>/)?.[0] ?? 'fehlt'
  assert.doesNotMatch(value, /v-if/, 'Wert immer da, nicht per v-if')
  // Zielgerät: Knopfgruppe in voller Breite, gleich breite Spalten, Beschriftung nie abgeschnitten (keine feste Breite).
  const p = read('components/settings/bridge/BridgeTargetPicker.vue')
  assert.match(p, /class="grid gap-1\.5" :class="withThisDevice \? 'grid-cols-2' : 'grid-cols-3'"/)
  assert.doesNotMatch(p, /(^|\s)w-32(\s|$)|truncate/)
})

test('Einstellungen: Unterseite öffnet oben, „‹ Einstellungen“ kehrt an die alte Stelle zurück', () => {
  const t = read('components/settings/SettingsTab.vue')
  assert.match(t, /if \(before === 'overview'\) overviewTop = scroller\.scrollTop/)
  assert.match(t, /const top = p === 'overview' \? overviewTop : 0/)
  assert.match(t, /tabScroller\('einstellungen'\)/)
})

test('flüssige Animationen: nichts animiert Größe, Abstand oder Höhe (Maintainer 2026-12-01, iPhone 17 Pro)', () => {
  // Gemessen in WebKit: Vorher starteten bei jedem Auf-/Zuklappen, Tab-Wechsel und Umschalten zur Vorschau rund 31
  // „radio“-Animationen (Innenabstand) gleichzeitig, dazu Höhe/Mindesthöhe/Innenabstand des Abschnitts. Das ordnet
  // die Seite je Bild neu an und ruckelt in der Web-Ansicht von iOS. Quellen: docs/sources.md („Bildrate auf iOS“).
  const css = read('style.css')
  const block = css.slice(css.indexOf('--- Flüssige Animationen'))
  assert.ok(block.length > 200, 'Abschnitt „Flüssige Animationen“ fehlt in style.css')
  assert.match(block, /\.radio:checked,\s*\.radio\[aria-checked='true'\] \{\s*animation: none;/)
  assert.match(block, /\.collapse:not\(td, tr, colgroup\),\s*\.collapse:not\(td, tr, colgroup\):is\(details\)::details-content,\s*\.collapse-content \{\s*transition: none;/)
  // der Ersatz bewegt nur die Deckkraft (Grafikkarte), keine Größe und keine Verschiebung
  const frames = block.slice(block.indexOf('@keyframes rd-section-in'), block.indexOf('@media (prefers-reduced-motion'))
  assert.match(frames, /opacity: 0;/)
  assert.doesNotMatch(frames, /height|padding|margin|transform|translate/)
  assert.match(block, /@media \(prefers-reduced-motion: no-preference\) \{\s*details\.collapse\[open\] > \.collapse-content \{\s*animation: rd-section-in 160ms ease-out;/)
  // Tab-Leiste: keine animierte Breite
  const dock = block.slice(block.indexOf('.dock >'))
  assert.match(dock, /transition: background-color 0\.1s ease-out;/)
  assert.doesNotMatch(dock.slice(0, dock.indexOf('}')), /width/)
})
