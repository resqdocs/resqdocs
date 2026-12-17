// node --test --experimental-strip-types
// Produktregel: Die App telefoniert nirgendwohin. Abschaltungen im Android-Build, die eine Prüfung der Bibliotheken
// (2026-12-14) ergeben hat; ohne sie ginge ohne Nutzeraktion etwas an Google.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const manifest = read('../../android/app/src/main/AndroidManifest.xml')
const gradle = read('../../android/app/build.gradle')

test('WebView sendet keine Diagnosedaten an Google', () => {
  assert.match(manifest, /<meta-data android:name="android\.webkit\.WebView\.MetricsOptOut" android:value="true" \/>/)
})

test('Emoji2 startet nicht (fragte bei jedem Start die Google-Play-Dienste an)', () => {
  const provider = manifest.slice(manifest.indexOf('android:name="androidx.startup.InitializationProvider"'))
  assert.ok(provider.length < manifest.length, 'InitializationProvider im Manifest')
  assert.match(provider.slice(0, provider.indexOf('</provider>')), /tools:node="merge"[\s\S]*<meta-data android:name="androidx\.emoji2\.text\.EmojiCompatInitializer" tools:node="remove" \/>/)
})

test('Werbe-ID entfernt, kein Firebase-Plugin', () => {
  assert.match(manifest, /<uses-permission android:name="com\.google\.android\.gms\.permission\.AD_ID" tools:node="remove" \/>/)
  assert.doesNotMatch(gradle, /apply plugin: 'com\.google\.gms\.google-services'/)
})

test('Gradle-Wächter sperrt Analyse, Werbung, Absturzmelder und Messung im Release', () => {
  const list = gradle.slice(gradle.indexOf('def verboten = ['), gradle.indexOf('def ids = '))
  for (const id of ['com.google.firebase:', 'com.google.android.datatransport:', 'com.facebook.', 'play-services-measurement', 'play-services-ads', 'play-services-analytics', 'play-services-clearcut', 'io.sentry', 'com.bugsnag']) {
    assert.ok(list.includes(id), id)
  }
  assert.match(gradle, /preBuild\.dependsOn|dependsOn\(?'pruefeScannerDatenschutz'|pruefeScannerDatenschutz/)
})
