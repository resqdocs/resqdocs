#!/usr/bin/env node
// Lizenzprüfung ohne Build und ohne Netz (läuft in test-all und in der CI):
//   - gepflegte iOS-Liste gegen Podfile.lock, Android-Liste gegen die Gradle-Dateien, Firmware-Liste gegen
//     FIRMWARE_THIRD_PARTY_NOTICES.md (fehlt etwas oder weicht eine Version ab: Fehler)
//   - npm: Produktionsbaum des Lockfiles, jede Lizenz erlaubt, „nicht im Bundle“-Liste aktuell
//   - jede Lizenz auf der Erlaubtliste, jeder Text vorhanden, kein Text ohne Verwendung
//   - THIRD_PARTY_NOTICES.md entspricht dem, was scripts/licenses/notices.mjs erzeugt
// Dass das Bundle zur Liste passt, prüft das Build-Plugin (vite-plugin.mjs) bei jedem Build.
//
//   node scripts/licenses/check.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { APP, ROOT, TEXTS, ALLOWED, CSS_PACKAGES, isAllowed, loadLists, lockEntry, productionTree } from './lib.mjs'
import { androidPlugins, declaredAndroid } from './gradle.mjs'
import { renderNotices } from './notices.mjs'

/** PODS aus Podfile.lock: Name (ohne Unterspezifikation) und Version. */
export function podsFromLock(text) {
  const pods = new Map()
  const block = text.split(/^PODS:\s*$/m)[1]?.split(/^\S/m)[0] ?? ''
  for (const m of block.matchAll(/^ {2}- "?([^\s/(]+)(?:\/[^\s(]+)? \(([^)]+)\)/gm)) pods.set(m[1], m[2])
  return pods
}

export function checkIos(lists = loadLists()) {
  const problems = []
  const pods = podsFromLock(readFileSync(path.join(APP, 'ios/App/Podfile.lock'), 'utf8'))
  const listed = new Map(lists.ios.map((e) => [e.pod, e]))
  for (const [pod, version] of pods) {
    const e = listed.get(pod)
    if (!e) problems.push(`iOS: Pod ${pod} ${version} fehlt in apps/pico-pwa/licenses/ios.json`)
    else if (e.version !== version) problems.push(`iOS: ${pod} steht mit ${e.version} in ios.json, Podfile.lock hat ${version}`)
  }
  for (const e of lists.ios) if (!pods.has(e.pod)) problems.push(`iOS: ${e.pod} steht in ios.json, aber nicht in Podfile.lock`)
  for (const e of lists.ios.filter((x) => x.npm)) {
    const v = lockEntry(e.npm)?.version
    if (v !== e.version) problems.push(`iOS: ${e.pod} ${e.version} passt nicht zu ${e.npm} ${v} im Lockfile`)
  }
  return problems
}

export function checkAndroid(lists = loadLists()) {
  const problems = []
  const byCoord = new Map(lists.android.filter((e) => e.coordinate).map((e) => [e.coordinate, e]))
  for (const d of declaredAndroid()) {
    const k = `${d.group}:${d.module}`
    const e = byCoord.get(k)
    if (!e) problems.push(`Android: ${k}:${d.version} (Gradle) fehlt in apps/pico-pwa/licenses/android.json`)
    else if ((e.declared ?? e.version) !== d.version) problems.push(`Android: ${k} steht mit ${e.declared ?? e.version} in android.json, Gradle verlangt ${d.version}`)
  }
  const projects = new Map(lists.android.filter((e) => e.gradleProject).map((e) => [e.gradleProject, e]))
  for (const p of androidPlugins()) {
    const e = projects.get(p.project)
    if (!e) {
      problems.push(`Android: Plugin-Projekt ${p.project} fehlt in android.json`)
      continue
    }
    const v = lockEntry(e.npm)?.version
    if (v !== e.version) problems.push(`Android: ${p.project} ${e.version} passt nicht zu ${e.npm} ${v} im Lockfile`)
  }
  for (const k of projects.keys()) if (!androidPlugins().some((p) => p.project === k)) problems.push(`Android: ${k} steht in android.json, aber nicht in capacitor.settings.gradle`)
  return problems
}

/** Zeilen der Komponenten-Tabellen aus FIRMWARE_THIRD_PARTY_NOTICES.md: [Komponente, Version]. */
export function firmwareRows(md) {
  const rows = []
  for (const line of md.split('\n')) {
    if (!/^\|/.test(line) || /^\|\s*-/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((c) => c.trim().replace(/\*\*/g, ''))
    if (['Komponente', 'Bestandteil'].includes(cells[0])) continue
    rows.push(cells)
  }
  return rows
}

export function checkFirmware(lists = loadLists()) {
  const problems = []
  const md = readFileSync(path.join(ROOT, 'FIRMWARE_THIRD_PARTY_NOTICES.md'), 'utf8')
  const main = md.split(/^## /m).find((s) => s.startsWith('In der ausgelieferten Binary'))
  if (!main) return ['Firmware: Abschnitt „In der ausgelieferten Binary enthaltene Komponenten“ fehlt in FIRMWARE_THIRD_PARTY_NOTICES.md']
  const match = (cell) =>
    lists.firmware.filter((e) => cell.startsWith(e.notice)).sort((a, b) => b.notice.length - a.notice.length)[0]
  const used = new Set()
  const tables = main.split(/^### /m)
  // Haupttabelle: jede Komponente; Tabelle des OTA-Bootloaders: nur was dort eigene Lizenz hat (uzlib).
  for (const [i, part] of tables.entries()) {
    for (const [cell, version] of firmwareRows(part)) {
      const e = match(cell)
      if (i > 0) {
        if (e) used.add(e)
        continue
      }
      if (!e) {
        problems.push(`Firmware: „${cell.slice(0, 60)}“ fehlt in apps/pico-pwa/licenses/firmware.json`)
        continue
      }
      used.add(e)
      const ok = e.version === '(mit Core)' ? version.includes('mit Core') : version.includes(e.version)
      if (!ok) problems.push(`Firmware: ${e.name} steht mit ${e.version} in firmware.json, FIRMWARE_THIRD_PARTY_NOTICES.md nennt „${version}“`)
    }
  }
  for (const e of lists.firmware) if (!used.has(e)) problems.push(`Firmware: ${e.name} steht in firmware.json, aber nicht in FIRMWARE_THIRD_PARTY_NOTICES.md`)
  return problems
}

export function checkNpm(lists = loadLists()) {
  const problems = []
  const tree = productionTree()
  const inTree = new Set(tree.map((p) => `${p.name}@${p.version}`))
  for (const e of lists.notInBundle) {
    if (!inTree.has(`${e.name}@${e.version}`)) problems.push(`npm: ${e.name}@${e.version} steht in npm-not-in-bundle.json, aber nicht (mehr) im Lockfile`)
    if (!e.reason) problems.push(`npm: ${e.name} in npm-not-in-bundle.json ohne Grund`)
  }
  const skip = new Set(lists.notInBundle.map((e) => `${e.name}@${e.version}`))
  for (const p of tree) {
    if (skip.has(`${p.name}@${p.version}`)) continue
    if (!p.license) problems.push(`npm: ${p.name}@${p.version} ohne Lizenzangabe im Lockfile`)
    else if (!isAllowed(p.license)) problems.push(`npm: ${p.name}@${p.version} hat eine nicht erlaubte Lizenz (${p.license})`)
  }
  for (const name of CSS_PACKAGES) {
    const l = lockEntry(name)
    if (!l) problems.push(`npm: ${name} fehlt im Lockfile (CSS im Bundle)`)
    else if (!isAllowed(l.license)) problems.push(`npm: ${name} hat eine nicht erlaubte Lizenz (${l.license})`)
  }
  return problems
}

export function checkLists(lists = loadLists()) {
  const problems = []
  const used = new Set()
  for (const [group, entries] of Object.entries({ ios: lists.ios, android: lists.android, firmware: lists.firmware })) {
    for (const e of entries) {
      const label = `${group}: ${e.name}`
      if (!e.license) problems.push(`${label} ohne Lizenz`)
      else if (!isAllowed(e.license)) problems.push(`${label} hat eine nicht erlaubte Lizenz (${e.license})`)
      if (!e.npm && !(e.texts ?? []).length && !e.url) problems.push(`${label} ohne Lizenztext und ohne Verweis`)
      if (!e.npm && !(e.texts ?? []).length && !['LicenseRef-Android-SDK', 'LicenseRef-PublicDomain'].includes(e.license)) problems.push(`${label} ohne Lizenztext`)
      for (const t of e.texts ?? []) {
        used.add(t)
        if (!existsSync(path.join(TEXTS, t))) problems.push(`${label}: Lizenztext ${t} fehlt in apps/pico-pwa/licenses/texts`)
      }
    }
  }
  for (const f of readdirSync(TEXTS)) if (!used.has(f)) problems.push(`Lizenztext ${f} wird von keinem Eintrag verwendet`)
  for (const id of Object.keys(ALLOWED)) if (!isAllowed(id)) problems.push(`Erlaubtliste: ${id} ist kein lesbarer SPDX-Ausdruck`)
  return problems
}

export function checkNotices() {
  const file = path.join(ROOT, 'THIRD_PARTY_NOTICES.md')
  const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
  return current === renderNotices() ? [] : ['THIRD_PARTY_NOTICES.md ist nicht aktuell: node scripts/licenses/notices.mjs --write']
}

export function allProblems() {
  const lists = loadLists()
  return [...checkNpm(lists), ...checkIos(lists), ...checkAndroid(lists), ...checkFirmware(lists), ...checkLists(lists), ...checkNotices()]
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = allProblems()
  if (problems.length) {
    console.error(`Lizenzprüfung: ${problems.length} Fehler`)
    for (const p of problems) console.error(`- ${p}`)
    process.exit(1)
  }
  const l = loadLists()
  console.log(`Lizenzprüfung in Ordnung: iOS ${l.ios.length}, Android ${l.android.length}, Firmware ${l.firmware.length}, npm nicht im Bundle ${l.notInBundle.length}`)
}
