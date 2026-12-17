// node --test --experimental-strip-types
// Seite „Drittanbieter-Lizenzen“: Gruppen je Plattform, Lizenznamen, Suche, Laden (gzip und ungepackt) und dass App
// und Build-Plugin denselben Dateinamen nutzen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { LICENSES_FILE, filterEntries, groupsFor, licenseLabel, loadLicenses, type LicenseData, type LicenseEntry } from './thirdPartyLicenses.ts'
import { LICENSES_TEXT } from '../../../../packages/protocol-core-ui/terms.ts'

const entry = (over: Partial<LicenseEntry>): LicenseEntry => ({ name: 'x', version: '1.0.0', license: 'MIT', copyright: [], texts: [], ...over })

test('Gruppen: App, nur die eigene Plattform, Bridge-Firmware; im Browser beide Plattformen', () => {
  assert.deepEqual(groupsFor('ios'), ['app', 'ios', 'firmware'])
  assert.deepEqual(groupsFor('android'), ['app', 'android', 'firmware'])
  assert.deepEqual(groupsFor('web'), ['app', 'ios', 'android', 'firmware'])
})

test('Lizenznamen: SPDX bleibt, eigene Kennungen werden lesbar', () => {
  const names = LICENSES_TEXT.licenseNames
  assert.equal(licenseLabel('Apache-2.0 AND BSD-3-Clause', names), 'Apache-2.0 AND BSD-3-Clause')
  assert.equal(licenseLabel('LicenseRef-Android-SDK', names), 'Android Software Development Kit License (Google)')
  assert.equal(licenseLabel('LicenseRef-Unbekannt', names), 'LicenseRef-Unbekannt')
})

test('Jede eigene Lizenzkennung der gepflegten Listen hat einen Namen', () => {
  for (const f of ['ios', 'android', 'firmware']) {
    const list = JSON.parse(readFileSync(new URL(`../../licenses/${f}.json`, import.meta.url), 'utf8')) as LicenseEntry[]
    for (const e of list) for (const id of e.license.match(/LicenseRef-[\w.-]+/g) ?? []) assert.ok(LICENSES_TEXT.licenseNames[id], `${id} (${e.name}) ohne Namen in LICENSES_TEXT`)
  }
})

test('Suche: Name, Lizenz, lesbarer Lizenzname und Copyright, ohne Groß-/Kleinschreibung', () => {
  const list = [entry({ name: 'vue', copyright: ['Copyright (c) Evan You'] }), entry({ name: 'play-services-auth', license: 'LicenseRef-Android-SDK' }), entry({ name: 'BTstack', license: 'LicenseRef-BTstack-RP' })]
  const names = LICENSES_TEXT.licenseNames
  assert.equal(filterEntries(list, '', names).length, 3)
  assert.deepEqual(filterEntries(list, 'VUE', names).map((e) => e.name), ['vue'])
  assert.deepEqual(filterEntries(list, 'evan', names).map((e) => e.name), ['vue'])
  assert.deepEqual(filterEntries(list, 'google', names).map((e) => e.name), ['play-services-auth'])
  assert.deepEqual(filterEntries(list, 'raspberry', names).map((e) => e.name), ['BTstack'])
})

test('Laden: gzip-Datei aus dem Bundle, auch schon entpackt; Fehler bei fehlender Datei', async () => {
  const data: LicenseData = { groups: { app: [entry({ texts: ['t1'] })], ios: [], android: [], firmware: [] }, texts: { t1: 'MIT License' } }
  const json = JSON.stringify(data)
  let asked = ''
  const ok = (body: Uint8Array) => (async (url: string) => {
    asked = url
    return new Response(body as BodyInit)
  }) as unknown as typeof fetch
  assert.deepEqual(await loadLicenses('/', ok(new Uint8Array(gzipSync(json)))), data)
  assert.equal(asked, `/${LICENSES_FILE}`)
  assert.deepEqual(await loadLicenses('./', ok(new TextEncoder().encode(json))), data)
  const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
  await assert.rejects(loadLicenses('/', missing))
})

test('App und Build-Plugin nutzen denselben Dateinamen', () => {
  const plugin = readFileSync(new URL('../../../../scripts/licenses/vite-plugin.mjs', import.meta.url), 'utf8')
  assert.ok(plugin.includes(`export const LICENSES_FILE = '${LICENSES_FILE}'`))
  const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')
  assert.match(config, /plugins: \[[^\]]*thirdPartyLicensesPlugin\(\)/)
})

test('Open Source: Links zum öffentlichen Quellcode von App und Firmware, Navi-Zeile zur Seite', () => {
  const vue = readFileSync(new URL('../components/settings/OpenSourceSection.vue', import.meta.url), 'utf8')
  assert.match(vue, /const REPO = 'https:\/\/github\.com\/resqdocs\/resqdocs'/)
  assert.match(vue, /const FIRMWARE = `\$\{REPO\}\/tree\/main\/firmware`/)
  assert.match(vue, /target="_blank" rel="noopener"/)
  assert.match(vue, /\$emit\('openLicenses'\)/)
  const tab = readFileSync(new URL('../components/settings/SettingsTab.vue', import.meta.url), 'utf8')
  assert.match(tab, /<OpenSourceSection @open-licenses="page = 'licenses'" \/>/)
  assert.match(tab, /<ThirdPartyLicensesPage v-else-if="page === 'licenses'" @back="page = 'overview'" \/>/)
})
