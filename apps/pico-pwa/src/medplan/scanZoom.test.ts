// Laeuft mit:  node --test --experimental-strip-types
//
// Gemerkter Zoom des nativen Scanners je Scan-Art (Packung, Medikationsplan, QR-Code). Anlass: Testerbericht
// Galaxy S24 Ultra, Build 52, „Kamera springt beim Start des Scans“ (verzoegerter Start-Zoom des Medikationsplans),
// dazu je nach Geraet voller oder kein Start-Zoom. Wer selbst zoomt, bekommt beim naechsten Oeffnen genau diesen Zoom,
// auch nach einem Neustart der App, und die Kamera springt nicht mehr.
//
// Kotlin und Swift lassen sich hier nicht uebersetzen; festgehalten wird der Quelltext beider Plattformen (Paritaet):
// - die Option rememberedZoom wird gelesen und beim Start gesetzt, Start-Zoom und verzoegerter Start-Zoom entfallen dann;
// - jedes Ergebnis (Treffer, Mehrfach, Abbruch) meldet zoom und userZoomed;
// - die Diagnosezeile nennt „Zoom gemerkt“.
// Dazu: die App merkt sich den Zoom in den Einstellungen (nicht localStorage), es bleibt bei einem Kamera-Weg.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeScanZoomMap, sanitizeScanZoom, SCAN_PROFILE_IDS, withScanZoom } from './scanZoom.ts'
import { BMP_PROFILE, PACKAGE_PROFILE, QR_PROFILE } from './scanProfiles.ts'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const androidDir = '../../android/app/src/main/java/app/resqdocs/scanner/'
const iosDir = '../../ios/App/App/Scanner/'
const kOptions = code(read(`${androidDir}ScanOptions.kt`))
const kActivity = code(read(`${androidDir}ScanActivity.kt`))
const kPlugin = code(read(`${androidDir}ScannerPlugin.kt`))
const sPlugin = code(read(`${iosDir}ScannerPlugin.swift`))
const sController = code(read(`${iosDir}ScanViewController.swift`))
const overlay = read('../components/CodeScanOverlay.vue')

/** Rumpf einer Funktion bis zur naechsten Deklaration derselben Ebene. */
function body(src: string, head: string): string {
  const i = src.indexOf(head)
  assert.ok(i >= 0, `${head} fehlt`)
  const rest = src.slice(i + head.length)
  const next = rest.search(/\n {4}(private |override |@objc |func |fun )/)
  return src.slice(i, next >= 0 ? i + head.length + next : undefined)
}

// ---------------------------------------------------------------- Werte

test('Zoom-Werte: nur endliche Zahlen im groben Bereich, auf zwei Stellen gerundet', () => {
  assert.equal(sanitizeScanZoom(1), 1)
  assert.equal(sanitizeScanZoom(0.6), 0.6)
  assert.equal(sanitizeScanZoom(2.4000000953674316), 2.4)
  for (const bad of [0, 0.1, -2, 101, Number.NaN, Number.POSITIVE_INFINITY, '2', null, undefined, {}]) {
    assert.equal(sanitizeScanZoom(bad), null, String(bad))
  }
})

test('Zoom je Scan-Art: jede Art eigener Eintrag, die alte Map bleibt unberuehrt', () => {
  assert.deepEqual([...SCAN_PROFILE_IDS].sort(), [BMP_PROFILE.id, PACKAGE_PROFILE.id, QR_PROFILE.id].sort())
  const leer = {}
  const a = withScanZoom(leer, 'packung', 2.5)
  assert.deepEqual(leer, {}, 'nicht in place (DEFAULT_SETTINGS.scannerZoom ist ein geteiltes Objekt)')
  const b = withScanZoom(a, 'medikationsplan', 1.2)
  assert.deepEqual(b, { packung: 2.5, medikationsplan: 1.2 })
  assert.deepEqual(withScanZoom(b, 'packung', 3), { packung: 3, medikationsplan: 1.2 })
  assert.deepEqual(withScanZoom(b, 'qr', Number.NaN), b, 'unbrauchbarer Wert aendert nichts')
  assert.deepEqual(normalizeScanZoomMap({ qr: 1.5, fremd: 2, packung: 'x' }), { qr: 1.5 })
  assert.deepEqual(normalizeScanZoomMap(undefined), {})
})

// ---------------------------------------------------------------- App-Seite

test('App: gemerkter Zoom der Scan-Art geht an den Scanner, eigener Zoom wird in den Einstellungen gemerkt', () => {
  assert.match(overlay, /const rememberedZoom = storage\.settings\.scannerZoom\[props\.profile\.id\]/)
  assert.match(overlay, /scanNative\(props\.profile, \{[^}]*rememberedZoom[^}]*\}\)/)
  assert.match(overlay, /storage\.saveSettings\(\{ scannerZoom: withScanZoom\(storage\.settings\.scannerZoom, props\.profile\.id, userZoom\) \}\)/)
  assert.doesNotMatch(overlay, /localStorage/, 'nicht im Browser-Speicher, sondern in den App-Einstellungen')
})

// ---------------------------------------------------------------- Android

test('Android: Option rememberedZoom wird gelesen und an die Activity weitergegeben', () => {
  assert.match(kOptions, /val rememberedZoom: Float,/)
  assert.match(kOptions, /rememberedZoom = rememberedZoomOf\(call\.getFloat\("rememberedZoom"\)\)/)
  assert.match(kOptions, /intent\.putExtra\(K_REMEMBERED_ZOOM, rememberedZoom\)/)
  assert.match(kOptions, /rememberedZoom = rememberedZoomOf\(intent\.getFloatExtra\(K_REMEMBERED_ZOOM, 0f\)\)/)
})

test('Android: mit gemerktem Zoom sofort setzen (geklemmt), kein Start-Zoom und kein verzoegerter Sprung', () => {
  const f = body(kActivity, 'private fun applyStartZoom(')
  assert.match(f, /options\.rememberedZoom/)
  assert.match(f, /keptZoom\.coerceIn\(zoomState\.minZoomRatio, zoomState\.maxZoomRatio\)/, 'in den Bereich des Geraets geklemmt')
  assert.match(f, /val zoom = if \(remembered > 0f\) \{\s*remembered\s*\} else \{\s*StartZoom\.compute\(/, 'Start-Zoom nur ohne gemerkten Zoom')
  assert.match(f, /val delayed = remembered <= 0f && /, 'verzoegerter Start-Zoom nur ohne gemerkten Zoom')
  assert.match(f, /if \(remembered > 0f\) \{\s*cam\.cameraControl\.setZoomRatio\(remembered\)\s*\} else if \(delayed\)/)
  assert.match(f, /Zoom gemerkt/)
})

test('Android: jedes Ergebnis meldet Zoom und eigenes Zoomen, das Plugin gibt beides bei Treffer und Abbruch weiter', () => {
  const finish = body(kActivity, 'private fun finishWith(')
  assert.match(finish, /putExtra\(EXTRA_ZOOM, it\.zoomRatio\)/)
  assert.match(finish, /putExtra\(EXTRA_USER_ZOOMED, userZoomed\)/)
  assert.ok(finish.indexOf('EXTRA_ZOOM') < finish.indexOf('releaseCamera()'), 'vor dem Freigeben der Kamera lesen')
  assert.equal((kPlugin.match(/putZoom\(out, data\)/g) ?? []).length, 2, 'Treffer und Abbruch')
  assert.match(kPlugin, /out\.put\("zoom", /)
  assert.match(kPlugin, /out\.put\("userZoomed", /)
  // Geste und Regler setzen userZoomed weiterhin.
  assert.equal((kActivity.match(/userZoomed = true/g) ?? []).length >= 2, true)
})

// ---------------------------------------------------------------- iOS

test('iOS: Option rememberedZoom wird gelesen', () => {
  assert.match(sPlugin, /let rememberedZoom: Double/)
  assert.match(sPlugin, /call\.getDouble\("rememberedZoom"\)/)
})

test('iOS: gemerkter Zoom in der Einheit der Hauptlinse, nach dem Start der Session, ohne Start-Zoom und ohne Sprung', () => {
  const f = body(sController, 'private func configureDevice(')
  assert.match(f, /options\.rememberedZoom \* wideFactor/, 'gleiche Einheit wie gelesen (Umschaltpunkt der Hauptlinse)')
  assert.match(f, /cam\.minAvailableVideoZoomFactor\), cam\.maxAvailableVideoZoomFactor\)/)
  assert.match(f, /let delayed = remembered == nil && /, 'verzoegerter Start-Zoom nur ohne gemerkten Zoom')
  assert.match(f, /cam\.videoZoomFactor = remembered \?\? \(delayed \? oneX : zoom\)/)
  assert.match(f, /Zoom gemerkt/)
  const session = body(sController, 'private func configureSession(')
  assert.ok(session.indexOf('session.startRunning()') < session.indexOf('configureDevice(cam)'), 'erst starten, dann zoomen')
})

test('iOS: jedes Ergebnis meldet Zoom und eigenes Zoomen in derselben Einheit', () => {
  assert.match(sController, /var onFinish: \(\(ScanOutcome, ScanZoom\?\) -> Void\)\?/)
  assert.match(sController, /s\.onFinish\?\(outcome, s\.zoomReport\(\)\)/)
  assert.match(body(sController, 'private func zoomReport('), /ScanZoom\(zoom: Double\(factor \/ mainLensFactor\), userZoomed: userZoomed\)/)
  assert.match(sPlugin, /call\.resolve\(outcome\.asDictionary\(zoom: zoom\)\)/)
  const dict = body(sPlugin, 'func asDictionary(')
  assert.match(dict, /case \.found, \.foundMany, \.cancelled, \.cancelledWithSwitch:/)
  assert.match(dict, /out\["zoom"\] = z\.zoom/)
  assert.match(dict, /out\["userZoomed"\] = z\.userZoomed/)
})
