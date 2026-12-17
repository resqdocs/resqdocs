// Bruecke zum nativen Scanner: Optionen fuer das Plugin und Abbildung seiner Antwort, ohne das Plugin selbst.
// Haelt fest: Ohne Mehrfach-Optionen bleiben Aufruf und Ergebnis unveraendert; mit ihnen gehen Schalter,
// Texte und bekannte PZN an das Plugin, und jeder Code der Liste wird wie das Einzelergebnis dekodiert.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPluginScanOptions, createNativeScanRunner, mapPluginResult, type PluginResult, type ScannerTheme } from './nativeScanner.ts'
import type { OwnScreenGate } from '../backup/autoBackupTrigger.ts'
import { BMP_PROFILE, PACKAGE_PROFILE, QR_PROFILE } from './scanProfiles.ts'

const b64 = (latin1: string): string => Buffer.from(latin1, 'latin1').toString('base64')

const THEME: ScannerTheme = { base100: '#ffffff', base300: '#dddddd', baseContent: '#112233', primary: '#ff7a66', primaryContent: '#141b30' }

const MULTI = {
  on: true,
  toggleLabel: 'Mehrere Packungen',
  doneLabel: 'Fertig',
  countOne: '1 Packung erfasst',
  countMany: '{n} Packungen erfasst',
  duplicateLabel: 'Schon in der Liste',
  known: ['01234567', '07654321'],
}

test('Optionen ohne multi: genau die bisherigen Felder, kein Mehrfach-Feld', () => {
  const options = buildPluginScanOptions(PACKAGE_PROFILE, {}, THEME)
  assert.deepStrictEqual(options, {
    formats: PACKAGE_PROFILE.formats,
    decoder: PACKAGE_PROFILE.decoder,
    codeSizeMm: PACKAGE_PROFILE.codeSizeMm,
    startZoomDelayMs: 0,
    title: PACKAGE_PROFILE.title,
    hint: PACKAGE_PROFILE.hint,
    cancelLabel: 'Abbrechen',
    torchLabel: 'Licht',
    showDiagnostics: false,
    theme: THEME,
  })
  assert.deepStrictEqual(Object.keys(options), [
    'formats', 'decoder', 'codeSizeMm', 'startZoomDelayMs', 'title', 'hint', 'cancelLabel', 'torchLabel', 'showDiagnostics', 'theme',
  ])
})

test('Optionen ohne multi: Start-Zoom-Verzoegerung und Diagnose wie bisher', () => {
  const options = buildPluginScanOptions(BMP_PROFILE, { showDiagnostics: true }, undefined)
  assert.equal(options.startZoomDelayMs, BMP_PROFILE.startZoomDelayMs)
  assert.equal(options.showDiagnostics, true)
  assert.equal(options.theme, undefined)
  assert.equal('multi' in options, false)
})

test('Optionen mit multi: Anfangsstellung, Schalter-Beschriftung, Texte und bekannte PZN gehen an das Plugin', () => {
  const options = buildPluginScanOptions(PACKAGE_PROFILE, { multi: MULTI }, THEME)
  assert.equal(options.multi, true)
  assert.equal(options.multiToggleLabel, 'Mehrere Packungen')
  assert.equal(options.doneLabel, 'Fertig')
  assert.equal(options.countOne, '1 Packung erfasst')
  assert.equal(options.countMany, '{n} Packungen erfasst')
  assert.equal(options.duplicateLabel, 'Schon in der Liste')
  assert.deepStrictEqual(options.known, ['01234567', '07654321'])
  // Die bisherigen Felder bleiben daneben unveraendert.
  assert.equal(options.title, PACKAGE_PROFILE.title)
  assert.equal(options.cancelLabel, 'Abbrechen')
})

test('Optionen mit multi: Schalter aus wird als multi=false gesendet, der Schalter bleibt sichtbar', () => {
  const options = buildPluginScanOptions(PACKAGE_PROFILE, { multi: { ...MULTI, on: false, known: [] } }, THEME)
  assert.equal(options.multi, false)
  assert.equal(options.multiToggleLabel, 'Mehrere Packungen')
  assert.deepStrictEqual(options.known, [])
})

test('Ergebnis ohne items: genau die bisherige Form', () => {
  const outcome = mapPluginResult(
    { status: 'found', format: 'CODE_39', bytesBase64: b64('-01234567'), text: '-01234567', diag: 'Kamera 0' },
    'iso-8859-1',
  )
  assert.deepStrictEqual(outcome, { status: 'found', raw: '-01234567', format: 'code39', diag: 'Kamera 0' })
  assert.deepStrictEqual(Object.keys(outcome), ['status', 'raw', 'format', 'diag'])
})

test('Ergebnis mit items: jeder Code wie das Einzelergebnis dekodiert, Reihenfolge bleibt, erster steht oben', () => {
  const first = { format: 'DATA_MATRIX', bytesBase64: b64('[)>\u001e06\u001d9N110123456712'), text: 'egal' }
  const second = { format: 'PZN', bytesBase64: b64('-07654321'), text: '-07654321' }
  const third = { format: 'ITF', bytesBase64: b64('Grüße'), text: 'egal' }
  const outcome = mapPluginResult({ status: 'found', ...first, diag: '', items: [first, second, third], multiOn: true }, 'iso-8859-1')
  assert.deepStrictEqual(outcome, {
    status: 'found',
    raw: '[)>\u001e06\u001d9N110123456712',
    format: 'datamatrix',
    diag: '',
    items: [
      { raw: '[)>\u001e06\u001d9N110123456712', format: 'datamatrix' },
      { raw: '-07654321', format: 'code39' },
      // ISO-8859-1: Bytes 1:1, unbekanntes Format bleibt 'unknown'.
      { raw: 'Grüße', format: 'unknown' },
    ],
    multiOn: true,
  })
})

test('Ergebnis mit items: Zeichensatz des Profils gilt auch fuer die Liste (UTF-8)', () => {
  const bytesBase64 = Buffer.from('Grüße', 'utf8').toString('base64')
  const item = { format: 'QR_CODE', bytesBase64, text: 'egal' }
  const outcome = mapPluginResult({ status: 'found', ...item, items: [item], multiOn: false }, QR_PROFILE.charset)
  assert.deepStrictEqual(outcome, {
    status: 'found',
    raw: 'Grüße',
    format: 'qrcode',
    diag: '',
    items: [{ raw: 'Grüße', format: 'qrcode' }],
    multiOn: false,
  })
})

test('Abbruch: multiOn nur, wenn das Plugin es liefert', () => {
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: 'x' }, 'iso-8859-1'), { status: 'cancelled', diag: 'x' })
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled' }, 'iso-8859-1'), { status: 'cancelled', diag: '' })
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: '', multiOn: true }, 'iso-8859-1'), {
    status: 'cancelled',
    diag: '',
    multiOn: true,
  })
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: '', multiOn: false }, 'iso-8859-1'), {
    status: 'cancelled',
    diag: '',
    multiOn: false,
  })
})

test('verweigert und Fehler: unveraendert', () => {
  assert.deepStrictEqual(mapPluginResult({ status: 'denied' }, 'iso-8859-1'), { status: 'denied' })
  assert.deepStrictEqual(mapPluginResult({ status: 'error', code: 'camera', diag: 'd' }, 'iso-8859-1'), {
    status: 'error',
    message: 'Kamera konnte nicht gestartet werden',
    diag: 'd',
  })
  assert.deepStrictEqual(mapPluginResult({ status: 'error', code: 'no_result' }, 'iso-8859-1'), {
    status: 'error',
    message: 'Scan fehlgeschlagen',
    diag: '',
  })
})

// Gemerkter Zoom je Scan-Art: Der zuletzt selbst eingestellte Zoom geht als rememberedZoom an den Scanner, der ihn
// sofort setzt (kein Start-Zoom, kein verzoegerter Sprung). Zurueck kommt der Zoom nur zum Merken, wenn der Nutzer
// selbst gezoomt hat.
test('Optionen: gemerkter Zoom geht als rememberedZoom mit, ohne ihn bleibt der Aufruf wie bisher', () => {
  const ohne = buildPluginScanOptions(BMP_PROFILE, {}, THEME)
  assert.equal('rememberedZoom' in ohne, false)
  const mit = buildPluginScanOptions(BMP_PROFILE, { rememberedZoom: 1.8 }, THEME)
  assert.equal(mit.rememberedZoom, 1.8)
  // Die Start-Zoom-Verzoegerung des Profils geht weiter mit; der Scanner laesst sie bei gemerktem Zoom weg.
  assert.equal(mit.startZoomDelayMs, BMP_PROFILE.startZoomDelayMs)
  // Auch mit Mehrfach-Schalter (Packung).
  assert.equal(buildPluginScanOptions(PACKAGE_PROFILE, { multi: MULTI, rememberedZoom: 0.6 }, THEME).rememberedZoom, 0.6)
  // Unbrauchbare Werte gehen nicht mit.
  for (const bad of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1000]) {
    assert.equal('rememberedZoom' in buildPluginScanOptions(QR_PROFILE, { rememberedZoom: bad }, THEME), false, String(bad))
  }
})

test('Profile haben feste, verschiedene Kennungen fuer den gemerkten Zoom', () => {
  assert.equal(PACKAGE_PROFILE.id, 'packung')
  assert.equal(BMP_PROFILE.id, 'medikationsplan')
  assert.equal(QR_PROFILE.id, 'qr')
})

test('Ergebnis: userZoom nur, wenn der Nutzer selbst gezoomt hat (Treffer, Mehrfach-Treffer, Abbruch)', () => {
  const found = { status: 'found' as const, format: 'QR_CODE', bytesBase64: b64('x'), text: 'x', diag: '' }
  // Selbst gezoomt: Wert kommt mit, auf zwei Stellen gerundet (Android liefert Float -> Double).
  assert.equal((mapPluginResult({ ...found, zoom: 2.4000000953674316, userZoomed: true }, 'utf-8') as { userZoom?: number }).userZoom, 2.4)
  // Nicht selbst gezoomt: der Zoom (Start-Zoom oder gemerkter) wird nicht neu gemerkt.
  const nicht = mapPluginResult({ ...found, zoom: 2, userZoomed: false }, 'utf-8')
  assert.deepStrictEqual(nicht, { status: 'found', raw: 'x', format: 'qrcode', diag: '' })
  // Mehrfach-Treffer und Abbruch tragen den Zoom ebenso.
  const item = { format: 'PZN', bytesBase64: b64('-07654321'), text: '-07654321' }
  const many = mapPluginResult({ status: 'found', ...item, items: [item], multiOn: true, zoom: 1.5, userZoomed: true }, 'iso-8859-1')
  assert.equal((many as { userZoom?: number }).userZoom, 1.5)
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: '', zoom: 0.6, userZoomed: true }, 'iso-8859-1'), {
    status: 'cancelled',
    diag: '',
    userZoom: 0.6,
  })
  // Ohne Kamera (kein zoom) oder mit kaputtem Wert: nichts zu merken.
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: '', userZoomed: true }, 'iso-8859-1'), { status: 'cancelled', diag: '' })
  assert.deepStrictEqual(mapPluginResult({ status: 'cancelled', diag: '', zoom: Number.NaN, userZoomed: true }, 'iso-8859-1'), { status: 'cancelled', diag: '' })
})

// Zweiter Scan (Testerfund Android 2.6.0): Blieb die Antwort des Scanners aus, hing das Overlay und der Knopf „QR-Code
// scannen“ tat bis zum Neustart nichts. Ein neuer Scan löst den hängenden ab; zählt nur noch der neueste.
function fakeGate(): { gate: OwnScreenGate; held: () => number } {
  let n = 0
  const gate: OwnScreenGate = {
    hold() {
      n++
      let done = false
      return () => {
        if (done) return
        done = true
        n--
      }
    },
    background: () => true,
    foreground: () => true,
    isOpen: () => n > 0,
  }
  return { gate, held: () => n }
}

test('Runner: ein neuer Scan löst einen hängenden ab, dessen späte Antwort wird verworfen', async () => {
  const answers: ((r: PluginResult) => void)[] = []
  const { gate, held } = fakeGate()
  const run = createNativeScanRunner(() => new Promise<PluginResult>((res) => answers.push(res)), gate)
  const first = run(QR_PROFILE)
  assert.equal(held(), 1)
  const second = run(QR_PROFILE)
  assert.equal(answers.length, 2, 'der zweite Tipp startet den Scanner wirklich neu')
  assert.equal(held(), 1, 'der hängende Scan hält die Sicherung nicht mehr fest')
  answers[1]({ status: 'found', format: 'QR_CODE', bytesBase64: b64('https://resq.li/abcde'), text: '' })
  assert.deepEqual(await second, { status: 'found', raw: 'https://resq.li/abcde', format: 'qrcode', diag: '' })
  assert.equal(held(), 0)
  // Die Antwort des alten Aufrufs kommt doch noch: sie zählt nicht.
  answers[0]({ status: 'found', format: 'QR_CODE', bytesBase64: b64('alt'), text: '' })
  assert.deepEqual(await first, { status: 'superseded' })
  assert.equal(held(), 0)
})

test('Runner: ohne Ablösung bleibt das Ergebnis wie bisher, auch Fehler und Abbruch', async () => {
  const { gate, held } = fakeGate()
  const cancel = createNativeScanRunner(async () => ({ status: 'cancelled' }), gate)
  assert.deepEqual(await cancel(QR_PROFILE), { status: 'cancelled', diag: '' })
  const broken = createNativeScanRunner(async () => { throw new Error('kaputt') }, gate)
  assert.deepEqual(await broken(QR_PROFILE), { status: 'error', message: 'kaputt', diag: '' })
  const themed = createNativeScanRunner(async (o) => ({ status: 'cancelled', diag: o.theme?.primary ?? '' }), gate)
  assert.deepEqual(await themed(QR_PROFILE, {}, () => THEME), { status: 'cancelled', diag: THEME.primary })
  assert.equal(held(), 0)
})
