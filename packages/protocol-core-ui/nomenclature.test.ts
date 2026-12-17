// node --test --experimental-strip-types
// Einheitliche Begriffe: Altbegriffe aus der Liste in terms.ts duerfen in sichtbaren Texten nicht zurueckkommen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
// Der Online-Editor liegt nicht in jedem Checkout, deshalb nur pruefen, was da ist.
const DIRS = ['apps/pico-pwa/src', 'apps/protocol-editor/src', 'packages/protocol-core-ui/components'].filter((d) => existsSync(join(ROOT, d)))
// Altcode ohne Oberflaeche und das abgeschaltete PZN-Woerterbuch.
const SKIP = /\.test\.|useCreatorSession|creatorSession|PznSection|PznNoticeBanner|useMedicationLookup/

const OLD_TERMS = [
  // Protokollbausteine heißen in ihrer Liste nicht „Abschnitt“ (Review Build 52).
  'Abschnitt exportieren', 'Importierter Abschnitt', 'Der Abschnitt wird gelöscht', 'Abschnitt als Link teilen',
  'Ausgabetext', 'Text-Ausgabe', 'in der Ausgabe', 'Geräte-ID', 'Bridge / Gerät', 'Bridge/Gerät', 'Gerät / Pico', 'Pico-Bridge',
  'BMP-Code', 'Medikamentenplan', 'Normalbefund', 'Mustertext', 'Als Baustein', 'Backup-', 'Live-Bibliothek', 'An Gerät senden',
  'In Zielgerät tippen', 'Diese Tour', 'Identifier (id)', 'KI-Hilfe', 'Standardtext', 'Protokoll-Vorlage', 'Protokoll-Editor', 'Ziel-OS',
  // Protokolltext statt Protokoll, gespeicherte Abschnitte statt Bausteine, eine Schreibweise, Umlaute im Text.
  'im Protokoll<', 'Protokoll wird', 'ungültiges Protokoll', 'Bausteine, Textbausteine', 'unter Bausteine gespeichert', 'Einsatz-Entwurf',
  'Geraet', 'liess sich', 'Link + QR', 'Abschließen', 'Einsatz abschließen',
  // Bridge: Nutzerbegriff „Eigene Bridge“ (Maintainer 2026-12-08, Prototyp Einstellungen > Bridge); im Code heißt es admin.
  'Verwalter', 'Als meine Bridge', 'Als Gast koppeln',
  // Vorlagen mit drei Arten (Maintainer 2026-12-16): Textvorlage, Protokollvorlage, Protokollbaustein; den Tab Bausteine
  // gibt es nicht mehr. „Vorlagen“ allein bleibt der Tab und der Oberbegriff.
  'Textbaustein', 'gespeicherter Abschnitt', 'gespeicherte Abschnitt', 'Gespeicherter Abschnitt', 'Gespeicherte Abschnitt',
  'gespeicherten Abschnitt', 'Gespeicherten Abschnitt', 'Für andere Vorlagen speichern', 'für andere Vorlagen speichern',
  'Unbenannte Vorlage', 'Neue Vorlage', 'Standard-Vorlage', 'Vorlage löschen', 'Vorlage umbenennen', 'Tab Bausteine',
  '„Bausteine“', '>Bausteine<',
]
// Die Seite „Neu“ der Einfuehrung nennt die alten Namen bewusst.
const ALLOWED_IN = { 'TabGuide.vue': ['Medikamentenplan'] } as Record<string, string[]>

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path)
    return /\.(vue|ts)$/.test(name) && !SKIP.test(name) ? [path] : []
  })
}
const withoutComments = (s: string) =>
  s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/\s.*$/gm, '')

test('keine Altbegriffe in sichtbaren Texten', () => {
  const hits: string[] = []
  for (const dir of DIRS) {
    for (const file of files(join(ROOT, dir))) {
      const text = withoutComments(readFileSync(file, 'utf8'))
      const allowed = ALLOWED_IN[file.split('/').pop()!] ?? []
      for (const term of OLD_TERMS) if (text.includes(term) && !allowed.includes(term)) hits.push(`${file.replace(ROOT, '')}: ${term}`)
    }
  }
  assert.deepEqual(hits, [])
})

test('terms.ts: keine Altbegriffe in den Texten selbst (Kommentare ausgenommen)', () => {
  const text = withoutComments(readFileSync(join(ROOT, 'packages/protocol-core-ui/terms.ts'), 'utf8'))
  // Die Kopfzeile nennt die Altbegriffe bewusst (Liste „nicht …“); sie ist Kommentar und fällt hier weg.
  const hits = ['Verwalter', 'Als meine Bridge', 'Als Gast koppeln', 'Textbaustein', 'gespeicherter Abschnitt', 'gespeicherte Abschnitt', 'Gespeicherte Abschnitt', 'gespeicherten Abschnitt', 'Für andere Vorlagen speichern', 'Unbenannte Vorlage'].filter((t) => text.includes(t))
  assert.deepEqual(hits, [])
})

const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')

test('die löschende Aktion im Einsatz nennt das Löschen', () => {
  const einsatz = read('apps/pico-pwa/src/components/rebuild/EinsatzView.vue')
  assert.match(einsatz, /data-einsatz-loeschen @click="showConfirm = true">Einsatz löschen</)
  assert.match(einsatz, /<h3 class="text-base font-semibold">Einsatz löschen\?<\/h3>/)
  // Dezent wie bisher: Textknopf, kein Hauptknopf.
  assert.match(einsatz, /class="btn btn-ghost btn-sm text-error" data-einsatz-loeschen/)
})

test('Vorlagen ohne Titel heißen überall gleich, nie nach ihrer Kennung', () => {
  const files = [
    'apps/pico-pwa/src/components/rebuild/LibraryBar.vue',
    'apps/pico-pwa/src/components/rebuild/EinsatzView.vue',
    'apps/pico-pwa/src/components/rebuild/TemplateIO.vue',
    'apps/protocol-editor/src/App.vue',
    'apps/protocol-editor/src/components/ShareDialog.vue',
    'packages/protocol-core-ui/components/SharePick.vue',
  ].filter((f) => existsSync(join(ROOT, f)))
  // Die Namen im Teilen-Fenster zeigt die gemeinsame Auswahl (SharePick), nicht mehr die beiden Fenster selbst.
  const ohneEigeneNamen = ['apps/pico-pwa/src/components/rebuild/TemplateIO.vue', 'apps/protocol-editor/src/components/ShareDialog.vue']
  for (const f of files) {
    const s = read(f)
    assert.doesNotMatch(s, /\|\| (p|t|active\.value\?)\.id\b/, `${f} zeigt die Kennung als Namen`)
    if (ohneEigeneNamen.includes(f)) assert.match(s, /<SharePick\b/, f)
    else assert.match(s, /templateLabel\(/, f)
  }
  assert.doesNotMatch(read('apps/pico-pwa/src/components/rebuild/EinsatzView.vue'), /\|\| 'Vorlage'/)
})
