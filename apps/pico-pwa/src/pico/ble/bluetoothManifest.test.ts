// Läuft mit:  node --test --experimental-strip-types
//
// Wächter für Bluetooth zur Bridge: keine Standortberechtigung, kein Heimsender im Plugin, feste Version,
// Erklärtext für iOS. Gegenstück zu bridgeWifiNative.test.ts (WLAN).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const app = new URL('../../../', import.meta.url).pathname
const read = (p: string) => readFileSync(join(app, p), 'utf8')

test('Standortberechtigungen des Plugins werden in jedem Build-Typ entfernt, Suche ohne Standort', () => {
  // Alle Build-Typen aus build.gradle, nicht nur debug/release: ein neuer Typ (z. B. releaseTest) hat eigene Quellen
  // und bekäme sonst die Standortrechte des Plugins.
  const gradle = read('android/app/build.gradle')
  const block = gradle.slice(gradle.indexOf('buildTypes {'))
  const types = [...block.matchAll(/^ {8}(\w+) \{/gm)].map((m) => m[1])
  assert.ok(types.includes('debug') && types.includes('release') && types.includes('releaseTest'), types.join(','))
  for (const bt of types) {
    const m = read(`android/app/src/${bt}/AndroidManifest.xml`)
    assert.match(m, /ACCESS_FINE_LOCATION" tools:node="remove"/, bt)
    assert.match(m, /ACCESS_COARSE_LOCATION" tools:node="remove"/, bt)
  }
  const main = read('android/app/src/main/AndroidManifest.xml')
  assert.match(main, /BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation"/)
  assert.match(main, /android\.hardware\.bluetooth_le" android:required="false"/)
  assert.match(read('src/pico/ble/bleLink.ts'), /androidNeverForLocation: true/)
})

test('iOS: Erklärtext für Bluetooth vorhanden, kein Standort', () => {
  const plist = read('ios/App/App/Info.plist')
  assert.match(plist, /<key>NSBluetoothAlwaysUsageDescription<\/key>/)
  assert.doesNotMatch(plist, /NSLocation/)
})

test('Plugin mit fester Version; der native Teil spricht mit niemandem und braucht keine Google-Dienste', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.dependencies['@capacitor-community/bluetooth-le'], /^\d+\.\d+\.\d+$/, 'Version fest (ohne ^), neue Versionen bewusst prüfen')
  const root = join(app, 'node_modules/@capacitor-community/bluetooth-le')
  if (!existsSync(root)) return // ohne installierte Abhängigkeiten nichts zu prüfen
  const files: string[] = []
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(kt|java|swift|m|gradle)$/.test(f)) files.push(p)
    }
  }
  for (const d of ['android/src', 'ios']) if (existsSync(join(root, d))) walk(join(root, d))
  assert.ok(files.length > 0)
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(src, /URLSession|HttpURLConnection|OkHttp|openConnection|firebase|com\.google\.android\.gms|analytics/i, f)
  }
})
