// Drittanbieter-Lizenzen: Erlaubtliste, Abgleich der gepflegten Listen mit Podfile.lock, Gradle und den
// Firmware-Hinweisen, THIRD_PARTY_NOTICES.md aktuell. Braucht node_modules der App (npm ci), kein Netz.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { APP, isAllowed, loadLists, splitCopyright, TextStore } from './lib.mjs'
import { allProblems, checkAndroid, checkFirmware, checkIos, firmwareRows, podsFromLock } from './check.mjs'
import { bundleMismatch, packageDirOf } from './vite-plugin.mjs'
import { compareVersions } from './version.mjs'

test('Erlaubtliste: SPDX-Ausdrücke mit OR, AND, WITH und Klammern', () => {
  assert.ok(isAllowed('MIT'))
  assert.ok(isAllowed('(MIT OR GPL-3.0-or-later)'))
  assert.ok(isAllowed('(MIT AND Zlib)'))
  assert.ok(isAllowed('Apache-2.0 AND BSD-3-Clause'))
  assert.ok(isAllowed('GPL-3.0-or-later WITH GCC-exception-3.1'))
  assert.ok(!isAllowed('GPL-3.0-only'))
  assert.ok(!isAllowed('MIT AND SSPL-1.0'))
  assert.ok(!isAllowed('UNLICENSED'))
  assert.ok(!isAllowed(''))
  assert.ok(!isAllowed(undefined))
  assert.ok(!isAllowed('(MIT'))
})

test('Copyright-Zeilen werden gelöst, Sätze des Lizenztexts nicht', () => {
  const { copyright, body } = splitCopyright('MIT License\n\nCopyright (c) 2020 Jemand\n\nPermission is hereby granted …\nThe above copyright notice and this permission notice …\n')
  assert.deepEqual(copyright, ['Copyright (c) 2020 Jemand'])
  assert.match(body, /The above copyright notice/)
  assert.doesNotMatch(body, /Jemand/)
  const apache = splitCopyright('      copyright notice that is included in or attached to the work\n   Copyright [yyyy] [name of copyright owner]\n')
  assert.deepEqual(apache.copyright, [])
})

test('Gleiche Lizenztexte werden nur einmal abgelegt', () => {
  const store = new TextStore()
  const a = store.add('MIT License\n\nPermission is hereby granted')
  const b = store.add('MIT License\r\n\r\nPermission  is hereby granted\n')
  assert.equal(a, b)
  assert.equal(Object.keys(store.texts).length, 1)
})

test('Modul-Kennungen werden ihrem npm-Paket zugeordnet', () => {
  assert.equal(packageDirOf('/x/apps/pico-pwa/node_modules/@vue/runtime-dom/dist/a.js'), '/x/apps/pico-pwa/node_modules/@vue/runtime-dom')
  assert.equal(packageDirOf('/x/node_modules/jszip/node_modules/safe-buffer/index.js?commonjs'), '/x/node_modules/jszip/node_modules/safe-buffer')
  assert.equal(packageDirOf('\0vite/preload-helper.js'), null)
  assert.equal(packageDirOf('/x/apps/pico-pwa/src/main.ts'), null)
})

test('Bundle und Erwartung: Abweichungen werden in beide Richtungen gemeldet', () => {
  assert.deepEqual(bundleMismatch(['a@1', 'b@1'], ['a@1', 'b@1']), [])
  const msgs = bundleMismatch(['a@1', 'neu@2'], ['a@1', 'fehlt@3'])
  assert.equal(msgs.length, 2)
  assert.match(msgs[0], /neu@2 steckt im Bundle/)
  assert.match(msgs[1], /fehlt@3 gehört laut Lockfile zur App/)
})

test('Versionen: höchste gewinnt, Vorabversion vor Freigabe', () => {
  assert.ok(compareVersions('1.10.0', '1.9.0') > 0)
  assert.ok(compareVersions('1.1.0-alpha06', '1.1.0') < 0)
  assert.ok(compareVersions('2.4.21', '2.2.20') > 0)
  assert.equal(compareVersions('1.0', '1.0'), 0)
})

test('Podfile.lock: Pods ohne Unterspezifikationen', () => {
  const pods = podsFromLock(readFileSync(path.join(APP, 'ios/App/Podfile.lock'), 'utf8'))
  assert.equal(pods.get('SQLCipher'), '4.10.0')
  assert.ok(!pods.has('SQLCipher/common'))
  assert.ok(pods.has('zxing-cpp'))
})

test('Gepflegte Listen: fehlender Pod, abweichende Gradle-Version und Firmware-Version werden erkannt', () => {
  const lists = loadLists()
  const ios = { ...lists, ios: lists.ios.filter((e) => e.pod !== 'SQLCipher') }
  assert.ok(checkIos(ios).some((p) => p.includes('SQLCipher')))
  const android = { ...lists, android: lists.android.map((e) => (e.coordinate === 'net.zetetic:sqlcipher-android' ? { ...e, version: '4.0.0' } : e)) }
  assert.ok(checkAndroid(android).some((p) => p.includes('sqlcipher-android')))
  const noPlay = { ...lists, android: lists.android.filter((e) => e.coordinate !== 'com.google.android.gms:play-services-auth') }
  assert.ok(checkAndroid(noPlay).some((p) => p.includes('play-services-auth')))
  const firmware = { ...lists, firmware: lists.firmware.map((e) => (e.notice === 'BTstack' ? { ...e, version: '1.5.0' } : e)) }
  assert.ok(checkFirmware(firmware).some((p) => p.includes('BTstack')))
})

test('Firmware-Tabelle: Fettdruck entfernt, Kopfzeilen übersprungen', () => {
  const rows = firmwareRows('| Komponente | Version |\n|---|---|\n| **BTstack** (BLE) | 1.6.2 (`x`) |\n')
  assert.deepEqual(rows, [['BTstack (BLE)', '1.6.2 (`x`)']])
})

test('Drittanbieter-Seite der Webseite ist aktuell und nennt alle Angebote (node scripts/licenses/page.mjs --write)', async () => {
  const { PAGE, renderPage } = await import('./page.mjs')
  const { readFileSync } = await import('node:fs')
  const html = renderPage()
  assert.equal(readFileSync(PAGE, 'utf8'), html, 'Seite veraltet: node scripts/licenses/page.mjs --write')
  for (const id of ['app', 'ios', 'android', 'firmware', 'editor', 'ki', 'web', 'texte']) assert.match(html, new RegExp(`<h2 id="${id}">`))
  for (const name of ['@zxing/browser', 'idb', 'hls.js', 'daisyui', 'tailwindcss']) assert.ok(html.includes(`>${name}</`), name)
  // Jeder Verweis auf einen Lizenztext hat sein Ziel.
  for (const m of html.matchAll(/href="#t-([0-9a-f]{12})"/g)) assert.ok(html.includes(`id="t-${m[1]}"`), m[1])
})

test('Alles stimmt: Listen, Lockfiles, Gradle, Firmware-Hinweise, Erlaubtliste und THIRD_PARTY_NOTICES.md', () => {
  assert.deepEqual(allProblems(), [])
})
