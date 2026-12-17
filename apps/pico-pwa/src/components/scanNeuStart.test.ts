// Wächter: Ein Tipp auf einen Scan-Knopf startet immer einen neuen Scan.
//
// Testerfund (Android 2.6.0): Nach einem Import per QR öffnete „QR-Code scannen“ die Kamera nicht mehr, erst ein Neustart
// half. Das Overlay hängt an einem Flag, das nur die Antwort des Scanners zurücksetzt. Blieb sie aus, stand das Flag auf
// „offen“, und jeder weitere Tipp setzte es nur noch einmal auf true: nichts geschah. Jetzt zählt jeder Tipp einen
// Schlüssel hoch (Overlay neu eingehängt), und die späte Antwort des alten Aufrufs wird verworfen (nativeScanner.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const tpl = (s: string): string => s.slice(s.indexOf('<template>'))

/** Jede Stelle mit eigenem Flag: Datei, Flag, Schlüssel, Start-Funktion. */
const STELLEN = [
  { file: './rebuild/TemplateIO.vue', flag: 'qrScanOpen', key: 'qrScanKey', start: 'startQrScan' },
  { file: './rebuild/MedplanReviewSheet.vue', flag: 'scanOpen', key: 'scanKey', start: 'startScan' },
  { file: './rebuild/AerzteReviewSheet.vue', flag: 'scanOpen', key: 'scanKey', start: 'startScan' },
  { file: './settings/PznLibraryPage.vue', flag: 'scanning', key: 'scanKey', start: 'startScan' },
]

for (const s of STELLEN) {
  test(`${s.file}: Scan-Knopf hängt das Overlay neu ein, auch wenn es noch offen steht`, () => {
    const src = read(s.file)
    assert.match(tpl(src), new RegExp(`<CodeScanOverlay v-if="${s.flag}" :key="${s.key}"`))
    const fn = src.slice(src.indexOf(`function ${s.start}(): void {`))
    assert.ok(fn.length < src.length, `${s.start} fehlt`)
    const body = fn.slice(0, fn.indexOf('\n}'))
    assert.ok(body.indexOf(`${s.key}.value++`) >= 0 && body.indexOf(`${s.key}.value++`) < body.indexOf(`${s.flag}.value = true`), 'erst Schlüssel, dann öffnen')
    // Kein Knopf setzt das Flag direkt: das wäre bei hängendem Overlay wieder wirkungslos.
    assert.doesNotMatch(tpl(src), new RegExp(`@click="${s.flag} = true"`))
  })
}

test('Medikationsplan (geteiltes Paket): Packungs-Kamera bekommt bei jedem Start einen neuen Schlüssel', () => {
  const src = readFileSync(new URL('../../../../packages/protocol-core-ui/components/functions/MedplanFunction.vue', import.meta.url), 'utf8')
  assert.match(src, /pkgScanKey\.value\+\+\n\s*pkgScanOpen\.value = true/)
  assert.match(src, /<component :is="medplanScan\.packageScanner" :key="pkgScanKey"/)
})

test('CodeScanOverlay verwirft die späte Antwort eines abgelösten oder geschlossenen Scans', () => {
  const src = read('./CodeScanOverlay.vue')
  const fn = src.slice(src.indexOf('async function runNative'), src.indexOf('function webHints'))
  assert.match(fn, /await scanNative\([^\n]*\n(\s*\/\/[^\n]*\n)*\s*if \(disposed \|\| r\.status === 'superseded'\) return/)
})

test('CodeScanOverlay liegt in einem daisyUI-Fenster am Fenster, nicht in der Box (dort wäre es eingeengt)', () => {
  const src = read('./CodeScanOverlay.vue')
  assert.match(src, /modalHost\.value = anchor\.value\?\.closest<HTMLElement>\('\.modal-box'\)\?\.closest<HTMLElement>\('\.modal'\) \?\? null/)
  // Außerhalb eines Fensters bleibt alles, wo es war (Teleport aus).
  assert.match(tpl(src), /<span ref="anchor" hidden \/>\s*<Teleport :to="modalHost \?\? 'body'" :disabled="!modalHost">\s*<div v-if="!nativeAvailable \|\| error"[^>]*data-scan-overlay>/)
})

test('Daten: Abbrechen bei einem Link ohne Reservierung lässt den Empfang samt „QR-Code scannen“ sichtbar', () => {
  const src = read('./rebuild/TemplateIO.vue')
  const fn = src.slice(src.indexOf('async function releaseLink'), src.indexOf('async function receiveViaLink'))
  assert.match(fn, /if \(focus\.value === 'link'\) focus\.value = 'all'/)
  assert.doesNotMatch(fn, /focus\.value = 'file'/)
  // Beide Abschnitte zeigen sich bei 'all': Datei/Einfügen und Empfangen mit dem Scan-Knopf.
  assert.match(tpl(src), /<div v-if="focus !== 'link'" class="flex flex-col gap-2">/)
  assert.match(tpl(src), /<div v-if="focus !== 'file'" ref="receiveSection"/)
})
