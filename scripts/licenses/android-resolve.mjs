#!/usr/bin/env node
// Wartungswerkzeug (braucht Netz, läuft nicht in der CI): rechnet aus den direkt deklarierten Android-Abhängigkeiten
// (Gradle-Dateien der App und der Plugins) die transitiven Bibliotheken nach, mit Version und Lizenz laut Maven-
// Metadaten (Gradle Module Metadata bzw. POM von Google Maven und Maven Central). Regel wie in Gradle: die höchste
// angeforderte Version gewinnt, Versions-Vorgaben (dependencyConstraints) gelten für Module im Graphen.
// Das ersetzt keinen Gradle-Lauf: Ergebnis vor dem Übernehmen nach apps/pico-pwa/licenses/android.json prüfen.
//
//   node scripts/licenses/android-resolve.mjs          Tabelle aller Bibliotheken (direkt und transitiv)
//   node scripts/licenses/android-resolve.mjs --json   dasselbe als JSON
import { declaredAndroid } from './gradle.mjs'
import { compareVersions } from './version.mjs'

const REPOS = ['https://dl.google.com/dl/android/maven2', 'https://repo1.maven.org/maven2']
const cache = new Map()

async function get(url) {
  if (cache.has(url)) return cache.get(url)
  const p = fetch(url).then((r) => (r.ok ? r.text() : null)).catch(() => null)
  cache.set(url, p)
  return p
}

async function artifactFile(g, a, v, ext) {
  for (const base of REPOS) {
    const text = await get(`${base}/${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}.${ext}`)
    if (text) return { text, base }
  }
  return null
}

const maxV = (a, b) => (!a ? b : !b ? a : compareVersions(a, b) >= 0 ? a : b)

function pomValue(xml, tag) {
  return xml.match(new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`))?.[1]
}

function pomInfo(xml) {
  const licenses = [...xml.matchAll(/<license>([\s\S]*?)<\/license>/g)].map((m) => ({ name: pomValue(m[1], 'name'), url: pomValue(m[1], 'url') }))
  const deps = []
  const block = xml.match(/<dependencies>([\s\S]*?)<\/dependencies>/)?.[1] ?? ''
  // Nur die Abhängigkeiten außerhalb von <dependencyManagement>.
  const managed = xml.match(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/)?.[0] ?? ''
  const own = managed && managed.includes(block) ? '' : block
  for (const m of own.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const d = m[1]
    const scope = pomValue(d, 'scope') ?? 'compile'
    if (!['compile', 'runtime'].includes(scope) || pomValue(d, 'optional') === 'true') continue
    let version = pomValue(d, 'version') ?? ''
    version = version.replace(/^\[([^,\]]+)\]$/, '$1')
    deps.push({ group: pomValue(d, 'groupId'), module: pomValue(d, 'artifactId'), version })
  }
  return { licenses, deps, name: pomValue(xml.replace(/<parent>[\s\S]*?<\/parent>/, '').replace(/<dependencies>[\s\S]*$/, ''), 'name') }
}

function runtimeVariant(mod) {
  const vs = mod.variants ?? []
  const usage = (v) => v.attributes?.['org.gradle.usage']
  return (
    vs.find((v) => usage(v) === 'java-runtime' && v.attributes?.['org.jetbrains.kotlin.platform.type'] === 'androidJvm') ??
    vs.find((v) => usage(v) === 'java-runtime' && /release/i.test(v.name)) ??
    vs.find((v) => usage(v) === 'java-runtime' && (!v.attributes?.['org.jetbrains.kotlin.platform.type'] || v.attributes['org.jetbrains.kotlin.platform.type'] === 'jvm')) ??
    vs.find((v) => usage(v) === 'java-runtime')
  )
}

const reqVersion = (d) => d.version?.strictly ?? d.version?.requires ?? d.version?.prefers

/** Abhängigkeiten und Vorgaben eines Moduls in einer Version. */
async function metadata(g, a, v) {
  const pom = await artifactFile(g, a, v, 'pom')
  const info = pom ? pomInfo(pom.text) : { licenses: [], deps: [] }
  const modFile = await artifactFile(g, a, v, 'module')
  if (modFile) {
    const mod = JSON.parse(modFile.text)
    const variant = runtimeVariant(mod)
    if (variant?.['available-at']) {
      const at = variant['available-at']
      return { ...info, deps: [{ group: at.group, module: at.module, version: at.version }], constraints: [], redirect: true }
    }
    if (variant) {
      return {
        ...info,
        deps: (variant.dependencies ?? []).map((d) => ({ group: d.group, module: d.module, version: reqVersion(d) })).filter((d) => d.version),
        constraints: (variant.dependencyConstraints ?? []).map((d) => ({ group: d.group, module: d.module, version: reqVersion(d) })).filter((d) => d.version),
      }
    }
  }
  return { ...info, constraints: [], found: !!pom }
}

export async function resolve(direct) {
  let selected = new Map(direct.map((d) => [`${d.group}:${d.module}`, d.version]))
  for (let round = 0; round < 20; round++) {
    const requested = new Map(direct.map((d) => [`${d.group}:${d.module}`, d.version]))
    const constraints = new Map()
    const via = new Map()
    const seen = new Set()
    const queue = [...requested.keys()]
    const meta = new Map()
    while (queue.length) {
      const ga = queue.shift()
      if (seen.has(ga)) continue
      seen.add(ga)
      const [g, a] = ga.split(':')
      const v = selected.get(ga) ?? requested.get(ga)
      const m = await metadata(g, a, v)
      meta.set(ga, { ...m, version: v })
      for (const d of m.deps) {
        const k = `${d.group}:${d.module}`
        requested.set(k, maxV(requested.get(k), d.version))
        if (!via.has(k)) via.set(k, ga)
        if (!seen.has(k)) queue.push(k)
      }
      for (const c of m.constraints) constraints.set(`${c.group}:${c.module}`, maxV(constraints.get(`${c.group}:${c.module}`), c.version))
    }
    const next = new Map()
    for (const [k, v] of requested) next.set(k, maxV(v, constraints.get(k)))
    const stable = next.size === selected.size && [...next].every(([k, v]) => selected.get(k) === v)
    selected = next
    if (stable) return { selected, meta, via }
  }
  throw new Error('Auflösung kommt nicht zur Ruhe')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const direct = declaredAndroid().map((d) => ({ group: d.group, module: d.module, version: d.version }))
  const { selected, meta, via } = await resolve(direct)
  const directKeys = new Set(direct.map((d) => `${d.group}:${d.module}`))
  const rows = [...selected]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => {
      const m = meta.get(k)
      // Kotlin-/KMP-Module verweisen auf ihre Android-/JVM-Variante (available-at): Eintrag unter dem
      // angeforderten Namen, die Variante wird nicht doppelt geführt.
      const variant = m?.redirect ? `${m.deps[0].group}:${m.deps[0].module}` : undefined
      return { coordinate: k, version: v, direct: directKeys.has(k), via: directKeys.has(k) ? undefined : via.get(k), licenses: m?.licenses ?? [], name: m?.name, variant }
    })
  const variants = new Set(rows.filter((r) => r.variant).map((r) => r.variant))
  rows.splice(0, rows.length, ...rows.filter((r) => !variants.has(r.coordinate)))
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2))
  else for (const r of rows) console.log(`${r.direct ? 'D' : 'T'} ${r.coordinate}:${r.version}  ${r.licenses.map((l) => l.name).join(' | ') || '?'}${r.via ? `  (über ${r.via})` : ''}`)
}
