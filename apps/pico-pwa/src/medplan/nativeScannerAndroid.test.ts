// Laeuft mit:  node --test --experimental-strip-types
//
// Android-Scanner: Absicherung gegen eine Kamera, die beim zweiten Scan (z. B. zweiter Vorlagen-Import per QR)
// nicht mehr aufgeht. Übersetzen und ausführen lässt sich der Kotlin-Code hier nicht; festgehalten wird der
// Quelltext:
// - Capacitor 8 übergibt dem Activity-Callback null, wenn es den gemerkten Aufruf nicht findet. Ein
//   nicht-null-Parameter endete in einer verschluckten NullPointerException, das Promise blieb offen.
// - Ein neuer Scan beantwortet einen noch offenen Vorgänger sofort mit cancelled/superseded, eine noch offene
//   alte ScanActivity schließt sich, ihr spätes Ergebnis erkennt das Plugin an der Callback-ID und verwirft es.
// - Die ScanActivity gibt beim Schließen die Kamera sofort frei, und zwar nur ihre eigenen Anwendungsfälle.
// Es bleibt bei einem Kamera-Weg (CodeScanOverlay.vue -> nativeScanner.ts -> ResQScanner.scan).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createNativeScanRunner, type PluginResult } from './nativeScanner.ts'
import type { OwnScreenGate } from '../backup/autoBackupTrigger.ts'
import { QR_PROFILE } from './scanProfiles.ts'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const dir = '../../android/app/src/main/java/app/resqdocs/scanner/'
const plugin = code(read(`${dir}ScannerPlugin.kt`))
const activity = code(read(`${dir}ScanActivity.kt`))
const fn = (src: string, head: string): string => {
  const i = src.indexOf(head)
  assert.ok(i >= 0, `${head} fehlt`)
  const next = src.indexOf('\n    private fun ', i + head.length)
  const nextOverride = src.indexOf('\n    override fun ', i + head.length)
  const ends = [next, nextOverride].filter((n) => n > 0)
  return src.slice(i, ends.length ? Math.min(...ends) : undefined)
}

test('Plugin: Activity-Callback nimmt null an und kehrt dann still zurück', () => {
  assert.match(plugin, /@ActivityCallback\s+private fun scanResult\(pending: PluginCall\?, result: ActivityResult\)/)
  assert.match(fn(plugin, 'private fun scanResult('), /^private fun scanResult\([^)]*\) \{\n\s*val call = pending \?: return\n/)
  assert.doesNotMatch(plugin, /scanResult\(call: PluginCall,/, 'kein nicht-null-Parameter mehr')
})

test('Plugin: ein neuer Scan beantwortet den offenen Vorgänger mit cancelled/superseded', () => {
  assert.match(plugin, /@PluginMethod\s+fun scan\(call: PluginCall\) \{\n\s*supersedePending\(\)\n/, 'zuerst, noch vor der Berechtigung')
  const supersede = fn(plugin, 'private fun supersedePending()')
  assert.match(supersede, /val previousId = activeCallId \?: return/)
  assert.match(supersede, /bridge\.getSavedCall\(previousId\) \?: return/, 'über die gemerkten Aufrufe von Capacitor')
  assert.match(supersede, /bridge\.releaseCall\(previous\)/)
  assert.match(supersede, /previous\.resolve\(JSObject\(\)\.put\("status", "cancelled"\)\.put\("diag", "superseded"\)\)/)
  assert.match(plugin, /@Volatile private var activeCallId: String\? = null/, 'scan() und scanResult laufen in verschiedenen Threads')
})

test('Plugin: Callback-ID geht mit, das Ergebnis eines abgelösten Scans wird verworfen', () => {
  const start = fn(plugin, 'private fun startScan')
  assert.match(start, /intent\.putExtra\(ScanActivity\.EXTRA_CALL_ID, call\.callbackId\)\n\s*activeCallId = call\.callbackId\n\s*startActivityForResult\(call, intent, "scanResult"\)/)
  const result = fn(plugin, 'private fun scanResult(')
  assert.match(result, /val resultCallId = data\?\.getStringExtra\(ScanActivity\.EXTRA_CALL_ID\)\n\s*if \(resultCallId != null && resultCallId != call\.callbackId\) return\n/)
  assert.match(result, /if \(activeCallId == call\.callbackId\) activeCallId = null\n\s*bridge\.releaseCall\(call\)/)
  // Die Prüfung steht vor jeder Antwort an die App.
  assert.ok(result.indexOf('resultCallId != call.callbackId') < result.indexOf('call.resolve('))
})

test('ScanActivity: gibt die Callback-ID mit jedem Ergebnis zurück', () => {
  assert.match(activity, /const val EXTRA_CALL_ID = "scan\.callId"/)
  const finishWith = fn(activity, 'private fun finishWith(')
  assert.match(finishWith, /intent\.getStringExtra\(EXTRA_CALL_ID\)\?\.let \{ out\.putExtra\(EXTRA_CALL_ID, it\) \}/)
})

test('ScanActivity: Kamera beim Schließen sofort frei, nur die eigenen Anwendungsfälle, mehrfach unschädlich', () => {
  const finishWith = fn(activity, 'private fun finishWith(')
  assert.match(finishWith, /setResult\(code, out\)\n\s*releaseCamera\(\)\n\s*finish\(\)/)
  const release = fn(activity, 'private fun releaseCamera()')
  assert.match(release, /val provider = cameraProvider \?: return/, 'zweiter Aufruf tut nichts')
  assert.match(release, /cameraProvider = null/)
  assert.match(release, /analysis\?\.clearAnalyzer\(\)/)
  assert.match(release, /provider\.unbind\(preview, analysis\)/)
  // unbindAll() gilt für den ganzen Prozess und schaltete die Kamera eines gleich danach gestarteten Scans mit ab.
  assert.doesNotMatch(release, /unbindAll/)
  assert.match(activity, /override fun onPause\(\) \{\n\s*super\.onPause\(\)\n\s*if \(isFinishing\) releaseCamera\(\)/, 'auch Zurück ohne finishWith')
  assert.match(fn(activity, 'override fun onDestroy()'), /releaseCamera\(\)/)
  assert.match(activity, /cameraProvider = provider\n\s*boundPreview = preview\n\s*boundAnalysis = analysis/)
  assert.match(fn(activity, 'private fun bindCamera('), /^private fun bindCamera\([^)]*\) \{\n\s*if \(isFinishing\) return\n/, 'nach dem Schließen nicht mehr binden')
  // Der Analyse-Thread wird wie bisher in onDestroy beendet.
  assert.match(fn(activity, 'override fun onDestroy()'), /analysisExecutor\.shutdown\(\)/)
})

test('ScanActivity: eine neue Instanz schließt einen noch offenen Vorgänger', () => {
  assert.match(activity, /private var running: WeakReference<ScanActivity>\? = null/)
  const create = fn(activity, 'override fun onCreate(')
  assert.match(create, /super\.onCreate\(savedInstanceState\)\n\s*running\?\.get\(\)\?\.let \{ previous ->\n\s*if \(previous !== this && !previous\.isFinishing && !previous\.isChangingConfigurations\) previous\.finishSuperseded\(\)\n\s*\}\n\s*running = WeakReference\(this\)/)
  assert.match(fn(activity, 'override fun onDestroy()'), /if \(running\?\.get\(\) === this\) running = null/)
  const superseded = fn(activity, 'private fun finishSuperseded()')
  assert.match(superseded, /if \(!done\.compareAndSet\(false, true\)\) return\n\s*finishWith\(RESULT_CANCELED, null\)/)
})

test('App: die Antwort cancelled/superseded eines abgelösten Aufrufs zählt nicht', async () => {
  const answers: ((r: PluginResult) => void)[] = []
  const gate: OwnScreenGate = { hold: () => () => {}, background: () => true, foreground: () => true, isOpen: () => false }
  const run = createNativeScanRunner(() => new Promise<PluginResult>((res) => answers.push(res)), gate)
  const first = run(QR_PROFILE)
  const second = run(QR_PROFILE)
  // So antwortet das Android-Plugin dem Vorgänger, sobald der neue Scan ankommt.
  answers[0]({ status: 'cancelled', diag: 'superseded' })
  assert.deepEqual(await first, { status: 'superseded' })
  answers[1]({ status: 'cancelled', diag: '' })
  assert.deepEqual(await second, { status: 'cancelled', diag: '' })
})
