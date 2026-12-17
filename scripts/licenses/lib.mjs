// Drittanbieter-Lizenzen der App: gemeinsame Bausteine für das Build-Plugin (Anzeige in der App), den
// Erzeuger von THIRD_PARTY_NOTICES.md und die Prüfung in der CI. Reines Node, kein Netz.
//
// Quellen:
//   - npm: package-lock.json der App (Produktionsbaum) und die installierten Pakete (package.json, LICENSE*, NOTICE*)
//   - iOS/Android/Firmware: gepflegte Listen unter apps/pico-pwa/licenses/, geprüft gegen Podfile.lock,
//     die Gradle-Dateien und FIRMWARE_THIRD_PARTY_NOTICES.md
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const APP = path.join(ROOT, 'apps/pico-pwa')
export const DATA = path.join(APP, 'licenses')
export const TEXTS = path.join(DATA, 'texts')

/**
 * Erlaubte Lizenzen (SPDX-Kennungen bzw. LicenseRef). Abgeleitet aus den tatsächlich ausgelieferten Komponenten.
 * Eine Lizenz, die hier fehlt, lässt Build und Prüfung fehlschlagen.
 */
export const ALLOWED = {
  MIT: 'permissiv',
  'Apache-2.0': 'permissiv, NOTICE-Dateien werden mitgeführt',
  ISC: 'permissiv',
  '0BSD': 'permissiv',
  'BSD-2-Clause': 'permissiv',
  'BSD-3-Clause': 'permissiv',
  Zlib: 'permissiv',
  'MPL-2.0': 'schwaches Copyleft je Datei, Quelle öffentlich (npm-Paket)',
  'LGPL-2.1-or-later': 'Firmware: arduino-pico Core und Bibliotheken, Quelle und Relink über das Repository',
  'GPL-3.0-or-later WITH GCC-exception-3.1': 'Firmware: GCC-Laufzeit',
  'LicenseRef-CYW43-RP': 'Firmware: cyw43-driver, nur mit Raspberry-Pi-Hardware',
  'LicenseRef-BTstack-RP': 'Firmware: BTstack, nur mit Raspberry-Pi-Hardware',
  'LicenseRef-ARM-memcpy': 'Firmware: BSD-artiger Hinweis von ARM Ltd',
  'LicenseRef-newlib': 'Firmware: newlib-Sammellizenz (BSD-/MIT-artige Einzelhinweise)',
  'LicenseRef-PublicDomain': 'gemeinfrei',
  'LicenseRef-Android-SDK': 'Android: Google-Bibliotheken unter der Android Software Development Kit License',
}

/** Atome eines SPDX-Ausdrucks als Baum: { op: 'OR'|'AND', parts } oder ein Blatt (string). */
export function parseSpdx(expr) {
  const tokens = String(expr).replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/).filter(Boolean)
  let i = 0
  function primary() {
    if (tokens[i] === '(') {
      i++
      const node = orExpr()
      if (tokens[i++] !== ')') throw new Error(`SPDX-Ausdruck ohne schließende Klammer: ${expr}`)
      return node
    }
    let id = tokens[i++]
    if (!id) throw new Error(`SPDX-Ausdruck unvollständig: ${expr}`)
    // „X WITH Y“ bleibt ein Blatt: die Ausnahme gehört zur Lizenz.
    if (tokens[i] === 'WITH') {
      id = `${id} WITH ${tokens[i + 1]}`
      i += 2
    }
    return id
  }
  function andExpr() {
    const parts = [primary()]
    while (tokens[i] === 'AND') {
      i++
      parts.push(primary())
    }
    return parts.length === 1 ? parts[0] : { op: 'AND', parts }
  }
  function orExpr() {
    const parts = [andExpr()]
    while (tokens[i] === 'OR') {
      i++
      parts.push(andExpr())
    }
    return parts.length === 1 ? parts[0] : { op: 'OR', parts }
  }
  const tree = orExpr()
  if (i !== tokens.length) throw new Error(`SPDX-Ausdruck nicht lesbar: ${expr}`)
  return tree
}

/** Ist der Ausdruck mit der Erlaubtliste erfüllbar? Bei OR genügt eine Möglichkeit, bei AND müssen alle passen. */
export function isAllowed(expr, allowed = ALLOWED) {
  if (!expr || typeof expr !== 'string') return false
  let tree
  try {
    tree = parseSpdx(expr)
  } catch {
    return false
  }
  const ok = (n) => (typeof n === 'string' ? Object.hasOwn(allowed, n) : n.op === 'OR' ? n.parts.some(ok) : n.parts.every(ok))
  return ok(tree)
}

// „Copyright (c) 2020 …“, „Copyright 2020-present …“, „Copyright © …“, „(c) 2014 …“; nicht Sätze des Lizenztexts
// wie „copyright notice that is included …“ oder die Vorlage „Copyright [yyyy] [name of copyright owner]“.
const COPYRIGHT_LINE = /^\s*(copyright\s*(\(c\)|©|\d{4})|\(c\)\s*\d{4}|©\s*\d{4})/i

/** Copyright-Zeilen aus einem Lizenztext lösen. Der Rest bleibt wörtlich (für gleiche Texte nur einmal abgelegt). */
export function splitCopyright(text) {
  const copyright = []
  const body = []
  for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (COPYRIGHT_LINE.test(line) && line.length < 200) copyright.push(line.trim())
    else body.push(line)
  }
  return { copyright, body: body.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '') + '\n' }
}

/** Ablage gleicher Lizenztexte unter einer Kennung (Inhalts-Hash über den normalisierten Text). */
export class TextStore {
  constructor() {
    this.texts = {}
  }
  add(text) {
    const norm = String(text).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim() + '\n'
    const id = createHash('sha256').update(norm.replace(/\s+/g, ' ')).digest('hex').slice(0, 12)
    if (!this.texts[id]) this.texts[id] = norm
    return id
  }
}

const LICENSE_FILE = /^(licen[cs]e|copying)(\b|[-_.])/i
const NOTICE_FILE = /^notice(\b|[-_.])/i

/** Lizenz- und NOTICE-Dateien eines Pakets (oberste Ebene), sortiert für stabile Ausgabe. */
export function licenseFiles(dir) {
  const names = readdirSync(dir).sort()
  return {
    license: names.filter((n) => LICENSE_FILE.test(n)).map((n) => path.join(dir, n)),
    notice: names.filter((n) => NOTICE_FILE.test(n)).map((n) => path.join(dir, n)),
  }
}

function repoUrl(pkg) {
  const r = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  const raw = pkg.homepage || r || ''
  const url = raw.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, 'https://github.com/')
  if (/^[\w-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}`
  return /^https?:\/\//.test(url) ? url.replace(/#readme$/, '') : undefined
}

/** Ein installiertes npm-Paket lesen: Name, Version, Lizenz, Copyright und Lizenztext. */
export function readNpmPackage(dir, store) {
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const license = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type
  const files = licenseFiles(dir)
  const copyright = []
  const texts = []
  for (const f of files.license) {
    const { copyright: c, body } = splitCopyright(readFileSync(f, 'utf8'))
    copyright.push(...c)
    texts.push(store.add(body))
  }
  for (const f of files.notice) texts.push(store.add(readFileSync(f, 'utf8')))
  return { name: pkg.name, version: pkg.version, license, copyright: [...new Set(copyright)], texts, url: repoUrl(pkg), dir }
}

/** Standardtext einer Lizenz aus apps/pico-pwa/licenses/texts/<Kennung>.txt (für Pakete ohne eigene Lizenzdatei). */
export function readTextFile(name) {
  const file = path.join(TEXTS, name)
  if (!existsSync(file)) throw new Error(`Lizenztext fehlt: apps/pico-pwa/licenses/texts/${name}`)
  return readFileSync(file, 'utf8')
}

/** Produktionsbaum aus package-lock.json: alle Pakete außer dev-only, Verweisen und Plattform-Binärpaketen. */
export function productionTree(appDir = APP) {
  const lock = JSON.parse(readFileSync(path.join(appDir, 'package-lock.json'), 'utf8'))
  const out = []
  for (const [key, v] of Object.entries(lock.packages)) {
    if (!key.startsWith('node_modules/') && !key.includes('/node_modules/')) continue
    if (v.dev || v.devOptional || v.link) continue
    // Optionale Plattform-Pakete (z. B. native Rollup-Binaries) sind nie Teil der App.
    if (v.optional && (v.os || v.cpu)) continue
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
    out.push({ key, name, version: v.version, license: v.license, optional: !!v.optional })
  }
  return out
}

/** Eintrag im Lockfile zu einem Paketnamen (oberste Ebene), auch für Dev-Abhängigkeiten (Tailwind, daisyUI). */
export function lockEntry(name, appDir = APP) {
  const lock = JSON.parse(readFileSync(path.join(appDir, 'package-lock.json'), 'utf8'))
  return lock.packages[`node_modules/${name}`]
}

/** Pakete, deren CSS über Tailwind in style.css landet (keine JS-Module, daher fest benannt). */
export const CSS_PACKAGES = ['tailwindcss', 'daisyui']

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** Gepflegte Listen laden. */
export function loadLists() {
  return {
    notInBundle: readJson(path.join(DATA, 'npm-not-in-bundle.json')),
    ios: readJson(path.join(DATA, 'ios.json')),
    android: readJson(path.join(DATA, 'android.json')),
    firmware: readJson(path.join(DATA, 'firmware.json')),
  }
}

/**
 * Schlüssel „name@version“ der npm-Pakete, die laut Lockfile mit der App ausgeliefert werden: Produktionsbaum
 * ohne die als „nicht im Bundle“ geführten, dazu das CSS von Tailwind und daisyUI.
 */
export function expectedBundled(lists = loadLists(), appDir = APP) {
  const skip = new Set(lists.notInBundle.map((e) => `${e.name}@${e.version}`))
  const keys = productionTree(appDir)
    .map((p) => `${p.name}@${p.version}`)
    .filter((k) => !skip.has(k))
  for (const name of CSS_PACKAGES) keys.push(`${name}@${lockEntry(name, appDir).version}`)
  return [...new Set(keys)].sort()
}

/**
 * Ein Eintrag einer gepflegten Liste. Lizenztexte bleiben wörtlich (aus licenses/texts oder dem npm-Paket);
 * Copyright wie angegeben, sonst aus den Texten gelesen.
 */
function nativeEntry(e, store, appDir) {
  const out = { name: e.name, version: e.version, license: e.license, copyright: [], texts: [] }
  if (e.url) out.url = e.url
  if (e.via) out.via = e.via
  if (e.note) out.note = e.note
  if (e.npm) {
    // Native Teile eines npm-Pakets (Capacitor und Plugins): Lizenz und Text aus dem Paket selbst.
    const p = readNpmPackage(path.join(appDir, 'node_modules', e.npm), store)
    out.copyright.push(...p.copyright)
    out.texts.push(...p.texts)
    out.url ??= p.url
  }
  for (const t of e.texts ?? []) {
    const text = readTextFile(t)
    if (!e.copyright) out.copyright.push(...splitCopyright(text).copyright.filter((c) => !out.copyright.includes(c)))
    out.texts.push(store.add(text))
  }
  if (e.copyright) out.copyright = [...e.copyright]
  return out
}

/**
 * Daten für die Seite „Drittanbieter-Lizenzen“. `bundledDirs`: Paketordner der npm-Pakete, die im Bundle stecken
 * (vom Build-Plugin ermittelt, ohne CSS-Pakete).
 */
export function buildDataset(bundledDirs, appDir = APP) {
  const lists = loadLists()
  const store = new TextStore()
  const npm = [...bundledDirs, ...CSS_PACKAGES.map((n) => path.join(appDir, 'node_modules', n))]
    .map((d) => readNpmPackage(d, store))
    .map(({ dir: _dir, ...rest }) => rest)
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  for (const p of npm) {
    // Ohne eigene Lizenzdatei: Standardtext der Lizenz (aus licenses/texts), damit kein Eintrag ohne Text bleibt.
    if (!p.texts.length && p.license) p.texts.push(store.add(readTextFile(`${p.license}.txt`)))
  }
  const group = (list) => list.map((e) => nativeEntry(e, store, appDir))
  return {
    groups: {
      app: npm,
      ios: group(lists.ios),
      android: group(lists.android),
      firmware: group(lists.firmware),
    },
    texts: store.texts,
  }
}

/** Alle Einträge des Datensatzes auf Lizenz und Text prüfen. Liefert Fehlermeldungen. */
export function datasetProblems(data) {
  const problems = []
  for (const [group, entries] of Object.entries(data.groups)) {
    for (const e of entries) {
      const label = `${group}: ${e.name} ${e.version}`
      if (!e.license) problems.push(`${label} ohne Lizenzangabe`)
      else if (!isAllowed(e.license)) problems.push(`${label} hat eine nicht erlaubte Lizenz (${e.license})`)
      if (!e.texts.length && !e.url) problems.push(`${label} ohne Lizenztext`)
      for (const t of e.texts) if (!data.texts[t]) problems.push(`${label}: Lizenztext ${t} fehlt`)
    }
  }
  return problems
}
