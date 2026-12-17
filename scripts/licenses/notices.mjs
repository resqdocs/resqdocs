#!/usr/bin/env node
// THIRD_PARTY_NOTICES.md aus denselben Daten erzeugen, aus denen die App ihre Seite „Drittanbieter-Lizenzen“
// baut: npm-Pakete laut Lockfile (ohne die als „nicht im Bundle“ geführten), iOS, Android und Firmware aus den
// gepflegten Listen. check.mjs vergleicht die Datei mit dieser Ausgabe.
//
//   node scripts/licenses/notices.mjs           Ausgabe auf die Konsole
//   node scripts/licenses/notices.mjs --write   THIRD_PARTY_NOTICES.md schreiben
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { APP, ROOT, CSS_PACKAGES, TextStore, expectedBundled, loadLists, readNpmPackage, splitCopyright, readTextFile } from './lib.mjs'

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
const row = (cells) => `| ${cells.map(cell).join(' | ')} |`
const head = (cells) => [row(cells), `|${cells.map(() => '---').join('|')}|`]

function copyrightOf(e) {
  if (e.copyright) return e.copyright
  if (e.npm) return readNpmPackage(path.join(APP, 'node_modules', e.npm), new TextStore()).copyright
  return (e.texts ?? []).flatMap((t) => splitCopyright(readTextFile(t)).copyright)
}

/** npm-Pakete der App: Ordner laut Lockfile zu den erwarteten Schlüsseln. */
function npmPackages(lists) {
  const lock = JSON.parse(readFileSync(path.join(APP, 'package-lock.json'), 'utf8')).packages
  const keys = new Set(expectedBundled(lists))
  const dirs = []
  for (const [k, v] of Object.entries(lock)) {
    const name = k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length)
    if (k.includes('node_modules/') && keys.has(`${name}@${v.version}`) && (!v.dev || CSS_PACKAGES.includes(name))) dirs.push(path.join(APP, k))
  }
  const store = new TextStore()
  return dirs.map((d) => readNpmPackage(d, store)).sort((a, b) => a.name.localeCompare(b.name))
}


export function renderNotices() {
  const lists = loadLists()
  const npm = npmPackages(lists)
  const out = []
  out.push(
    '# Drittanbieter-Hinweise (Third-Party Notices)',
    '',
    '<!-- Erzeugt von scripts/licenses/notices.mjs. Nicht von Hand ändern: node scripts/licenses/notices.mjs --write -->',
    '',
    'ResQDocs (lizenziert unter `GPL-3.0-or-later`, siehe [`LICENSE`](LICENSE) und [`NOTICE.md`](NOTICE.md))',
    'liefert die unten aufgeführten Komponenten Dritter mit aus. Jede Komponente unterliegt **ihrer eigenen',
    'Lizenz**; die Copyright- und Lizenzhinweise bleiben erhalten.',
    '',
    'Die App zeigt dieselbe Liste mit den vollständigen Lizenztexten offline unter **Einstellungen → Info &',
    'Rechtliches → Drittanbieter-Lizenzen**. Quellen: `apps/pico-pwa/package-lock.json` und die installierten',
    'Pakete (npm), `apps/pico-pwa/ios/App/Podfile.lock` (iOS), die Gradle-Dateien der App und der Plugins (Android)',
    'sowie [`FIRMWARE_THIRD_PARTY_NOTICES.md`](FIRMWARE_THIRD_PARTY_NOTICES.md) (Bridge-Firmware). Die gepflegten',
    'Listen und Lizenztexte liegen unter `apps/pico-pwa/licenses/`; `node scripts/licenses/check.mjs` prüft sie gegen',
    'diese Quellen, der Build der App prüft das ausgelieferte Bundle.',
    '',
    '## App: npm-Pakete im ausgelieferten Bundle',
    '',
    'Ermittelt aus dem Bundle selbst (auch nachgeladene Teile). Tailwind CSS und daisyUI sind enthalten, weil ihr',
    'erzeugtes CSS ausgeliefert wird.',
    '',
    ...head(['Paket', 'Version', 'Lizenz', 'Copyright']),
    ...npm.map((p) => row([p.name, p.version, p.license, p.copyright.join('; ') || '(ohne Copyright-Zeile im Lizenztext)'])),
    '',
    '## iOS: native Bibliotheken (Podfile.lock)',
    '',
    ...head(['Pod', 'Version', 'Lizenz', 'Copyright', 'Quelle']),
    ...lists.ios.map((e) => row([e.pod, e.version, e.license, copyrightOf(e).join('; '), e.npm ? `npm-Paket \`${e.npm}\`` : e.url])),
    '',
    '## Android: native Bibliotheken (Gradle)',
    '',
    'Direkt eingebunden sind die Plugin-Projekte und Bibliotheken aus `android/app/build.gradle` und den',
    '`build.gradle` der Plugins (Version wie von Gradle gewählt: die höchste angeforderte, Vorgaben aus',
    '`constraints` eingerechnet). Die über sie mitkommenden (transitiven) Bibliotheken sind mit',
    '`scripts/licenses/android-resolve.mjs` aus den Maven-Metadaten nachgerechnet (Spalte „über“); bei',
    '„deklariert“ wählt Gradle über eine Abhängigkeit eine höhere Version als in den Gradle-Dateien steht.',
    '',
    '`play-services-*` und `googleid` (für die Google-Anmeldung der Drive-Sicherung) sind Bibliotheken von Google',
    'unter der [Android Software Development Kit License](https://developer.android.com/studio/terms), also keine',
    'Open-Source-Lizenz.',
    '',
    ...head(['Bibliothek', 'Version', 'Lizenz', 'Copyright', 'über']),
    ...lists.android.map((e) =>
      row([
        e.gradleProject ? `${e.name} (\`${e.gradleProject}\`)` : e.coordinate,
        e.declared ? `${e.version} (deklariert ${e.declared})` : e.version,
        e.license,
        copyrightOf(e).join('; '),
        e.via ?? 'direkt',
      ]),
    ),
    '',
    '## Bridge-Firmware (`bridge_s2.bin`, mit der App ausgeliefert)',
    '',
    'Einzelheiten, Pflichten und offene Punkte: [`FIRMWARE_THIRD_PARTY_NOTICES.md`](FIRMWARE_THIRD_PARTY_NOTICES.md).',
    'Quellcode der Firmware: Ordner [`firmware/`](firmware/) dieses Repositorys.',
    '',
    ...head(['Komponente', 'Version', 'Lizenz', 'Copyright']),
    ...lists.firmware.map((e) => row([e.name, e.version, e.license, copyrightOf(e).join('; ')])),
    '',
    '## npm-Pakete im Lockfile, die nicht ausgeliefert werden',
    '',
    'Sie stehen im Produktionsbaum von `package-lock.json`, landen aber nicht im Bundle (der Build prüft das).',
    '',
    ...head(['Paket', 'Version', 'Grund']),
    ...lists.notInBundle.map((e) => row([e.name, e.version, e.reason])),
    '',
    'Reine Build- und Entwicklungswerkzeuge (Vite, TypeScript, `vue-tsc`, `@vitejs/plugin-vue`, `@tailwindcss/vite`,',
    'Capacitor-CLI u. a.) sind nicht Teil der App.',
    '',
  )
  return out.join('\n')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = renderNotices()
  if (process.argv.includes('--write')) {
    writeFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.md'), text)
    console.log('THIRD_PARTY_NOTICES.md geschrieben')
  } else process.stdout.write(text)
}
