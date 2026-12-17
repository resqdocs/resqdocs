// Direkt deklarierte Android-Abhängigkeiten aus den Gradle-Dateien lesen (ohne Gradle, ohne Netz): App
// (android/app/build.gradle, variables.gradle) und die Plugins aus capacitor.settings.gradle. Versionen wie in
// Gradle: Variablen aus variables.gradle vor den Vorgaben der Plugins, die höchste angeforderte Version gewinnt,
// Vorgaben aus constraints heben die Version an. compileOnly, Test- und Annotation-Abhängigkeiten zählen nicht.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { compareVersions } from './version.mjs'
import { APP } from './lib.mjs'

const ANDROID = path.join(APP, 'android')
const RUNTIME = /^\s*(implementation|api|runtimeOnly)\b\s*\(?\s*['"]([^'"]+)['"]/

function rootVars() {
  const vars = {}
  for (const m of readFileSync(path.join(ANDROID, 'variables.gradle'), 'utf8').matchAll(/^\s*(\w+)\s*=\s*['"]?([^'"\n]+?)['"]?\s*$/gm)) vars[m[1]] = m[2]
  return vars
}

/** Variablen einer Gradle-Datei: lokale def-Werte und ext-Vorgaben (Wert aus variables.gradle, sonst der Vorgabewert). */
function fileVars(text, root) {
  const vars = { ...root }
  for (const m of text.matchAll(/(?:ext\.)?(\w+)\s*=\s*project\.hasProperty\(\s*['"](\w+)['"]\s*\)\s*\?\s*rootProject\.ext\.\w+\s*:\s*['"]([^'"]+)['"]/g)) {
    vars[m[1]] = root[m[2]] ?? m[3]
  }
  for (const m of text.matchAll(/^\s*def\s+(\w+)\s*=\s*['"]([^'"]+)['"]/gm)) vars[m[1]] = m[2]
  return vars
}

function expand(s, vars) {
  return s.replace(/\$\{?(\w+)\}?/g, (_, v) => {
    if (!(v in vars)) throw new Error(`Gradle-Variable ${v} unbekannt`)
    return vars[v]
  })
}

/** Plugins aus capacitor.settings.gradle: Projektname und Ordner. */
export function androidPlugins() {
  const text = readFileSync(path.join(ANDROID, 'capacitor.settings.gradle'), 'utf8')
  return [...text.matchAll(/project\('(:[^']+)'\)\.projectDir = new File\('([^']+)'\)/g)].map((m) => ({ project: m[1], dir: path.resolve(ANDROID, m[2]) }))
}

/** Social Login: Anbieter, die capacitor.config.ts ausschaltet, binden ihre Bibliotheken nicht ein. */
function disabledGroups() {
  const cfg = readFileSync(path.join(APP, 'capacitor.config.ts'), 'utf8')
  return /facebook:\s*false/.test(cfg) ? ['com.facebook.android'] : []
}

/** Alle Deklarationen mit Herkunft. */
export function androidDeclarations() {
  const root = rootVars()
  const files = [path.join(ANDROID, 'app/build.gradle'), ...androidPlugins().map((p) => path.join(p.dir, 'build.gradle'))]
  const skipGroups = disabledGroups()
  const out = []
  for (const file of files) {
    if (!existsSync(file)) throw new Error(`Gradle-Datei fehlt: ${path.relative(APP, file)} (npm ci ausgeführt?)`)
    const text = readFileSync(file, 'utf8')
    const vars = fileVars(text, root)
    let inConstraints = false
    // Zweig nur für das Veröffentlichen der Plugins (CAP_PLUGIN_PUBLISH): im App-Build gilt der else-Zweig.
    let publishOnly = false
    for (const line of text.split('\n')) {
      if (/^\s*constraints\s*\{/.test(line)) inConstraints = true
      if (/CAP_PLUGIN_PUBLISH/.test(line)) publishOnly = true
      else if (publishOnly && /\}\s*else\s*\{/.test(line)) publishOnly = false
      const m = !publishOnly && line.match(RUNTIME)
      if (m) {
        const coord = expand(m[2], vars).replace(/@aar$/, '')
        const [group, module, version] = coord.split(':')
        if (version && !skipGroups.includes(group)) out.push({ group, module, version, file: path.relative(APP, file), constraint: inConstraints })
      }
      if (inConstraints && /^\s*\}\s*$/.test(line) && !/^\s{8,}/.test(line)) inConstraints = false
    }
  }
  // Das Kotlin-Plugin der App bringt die Standardbibliothek in der Version des Plugins mit.
  const app = readFileSync(path.join(ANDROID, 'app/build.gradle'), 'utf8')
  const kgp = readFileSync(path.join(ANDROID, 'build.gradle'), 'utf8').match(/kotlin-gradle-plugin:([\d.]+)/)?.[1]
  if (/apply plugin: 'kotlin-android'/.test(app) && kgp) out.push({ group: 'org.jetbrains.kotlin', module: 'kotlin-stdlib', version: kgp, file: 'android/build.gradle', constraint: false })
  return out
}

/** Direkte Abhängigkeiten mit der Version, die Gradle wählt (höchste angeforderte). */
export function declaredAndroid() {
  const best = new Map()
  for (const d of androidDeclarations()) {
    const k = `${d.group}:${d.module}`
    const cur = best.get(k)
    if (!cur || compareVersions(d.version, cur.version) > 0) best.set(k, { group: d.group, module: d.module, version: d.version })
  }
  return [...best.values()].sort((a, b) => `${a.group}:${a.module}`.localeCompare(`${b.group}:${b.module}`))
}
