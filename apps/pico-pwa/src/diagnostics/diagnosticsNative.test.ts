// node --test --experimental-strip-types
// „Fehler melden“: ResQDiagnostics ist ein LOKALES Plugin (kein npm-Paket). Festgehalten wird die Kette auf beiden
// Plattformen (im Container nicht kompilierbar): gleicher Name und gleiche Methoden, Registrierung (lokale Plugins
// registriert Capacitor nie von selbst; iOS braucht den Eintrag im Xcode-Projekt), eigene Notizen nur bei
// eingeschaltetem Fehlerprotokoll, Systemangaben nur in collect, kein Netzwerk, kein Standort, Schutz der WebView.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')
const ios = (file: string): string => read(`../../ios/App/${file}`)
const android = (file: string): string => read(`../../android/app/src/main/${file}`)
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const swift = ios('App/DiagnosticsPlugin.swift')
const kotlin = android('java/app/resqdocs/DiagnosticsPlugin.kt')
const layer = read('./nativeDiagnostics.ts')

test('ein Plugin-Name und dieselben Methoden auf beiden Plattformen und in der App', () => {
  assert.match(layer, /registerPlugin<ResQDiagnosticsPlugin>\('ResQDiagnostics'\)/)
  assert.match(swift, /public let jsName = "ResQDiagnostics"/)
  assert.match(kotlin, /@CapacitorPlugin\(name = "ResQDiagnostics"\)/)
  for (const method of ['configure', 'collect', 'clear', 'status']) {
    assert.match(swift, new RegExp(`CAPPluginMethod\\(name: "${method}", returnType: CAPPluginReturnPromise\\)`), `iOS: ${method}`)
    assert.match(swift, new RegExp(`@objc func ${method}\\(_ call: CAPPluginCall\\)`), `iOS: ${method}`)
    assert.match(kotlin, new RegExp(`@PluginMethod\\s+fun ${method}\\(call: PluginCall\\)`), `Android: ${method}`)
    assert.match(layer, new RegExp(`\\b${method}\\((options|\\))`), `JS: ${method}`)
  }
})

test('iOS: lokal registriert, Handler früh gesetzt, im Xcode-Projekt', () => {
  const delegate = ios('App/AppDelegate.swift')
  assert.match(delegate, /class MainViewController: CAPBridgeViewController \{[\s\S]*?registerPluginInstance\(DiagnosticsPlugin\(\)\)/)
  assert.match(delegate, /didFinishLaunchingWithOptions[^{]*\{\s*(\/\/[^\n]*\n\s*)*DiagnosticsPlugin\.installCrashHandlers\(\)/)
  const project = ios('App.xcodeproj/project.pbxproj')
  assert.match(project, /DiagnosticsPlugin\.swift in Sources \*\/ = \{isa = PBXBuildFile/)
  assert.match(project, /DiagnosticsPlugin\.swift \*\/ = \{isa = PBXFileReference; lastKnownFileType = sourcecode\.swift;[^}]*path = App\/DiagnosticsPlugin\.swift/)
  assert.equal((project.match(/DiagnosticsPlugin\.swift in Sources \*\//g) ?? []).length, 2, 'Build-Datei und Eintrag in der Sources-Phase')
  assert.equal((project.match(/\/\* DiagnosticsPlugin\.swift \*\/,/g) ?? []).length, 1, 'in der Gruppe App')
})

test('Android: registriert, Absturz-Handler vor super.onCreate', () => {
  const main = android('java/app/resqdocs/MainActivity.java')
  assert.match(main, /DiagnosticsPlugin\.installCrashHandler\(this\);[\s\S]*registerPlugin\(app\.resqdocs\.DiagnosticsPlugin\.class\);[\s\S]*super\.onCreate\(savedInstanceState\)/)
  assert.match(kotlin, /@JvmStatic\s+fun installCrashHandler\(context: Context\)/)
})

test('eigene Absturz-Notizen nur bei eingeschaltetem Fehlerprotokoll, der Absturz geht danach weiter', () => {
  const k = code(kotlin)
  assert.match(k, /Thread\.setDefaultUncaughtExceptionHandler \{ thread, error ->\s*if \(record\) \{/)
  assert.match(k, /previous\?\.uncaughtException\(thread, error\)/)
  assert.match(k, /record = prefs\.getBoolean\(KEY_RECORD, false\)/, 'Standard aus')
  const s = code(swift)
  assert.match(s, /private func resqSignalHandler\(_ sig: Int32\) \{\s*if resqDiagRecord != 0/)
  assert.match(s, /private func resqExceptionHandler\(_ exception: NSException\) \{\s*if resqDiagRecord != 0/)
  assert.match(s, /resqPreviousExceptionHandler\?\(exception\)/)
  assert.match(s, /func didReceive\(_ payloads: \[MXDiagnosticPayload\]\) \{\s*guard resqDiagRecord != 0 else \{ return \}/)
  assert.match(s, /let record = UserDefaults\.standard\.bool\(forKey: recordKey\)\s*resqDiagRecord = record \? 1 : 0/, 'Standard aus')
})

test('iOS: Handler und MetricKit-Abo nur bei eingeschaltetem Fehlerprotokoll; Signal: Standardverhalten und zurückkehren', () => {
  const s = code(swift)
  // Beim Start nur bei „an“ gesetzt, beim Umschalten gesetzt bzw. zurückgenommen.
  const install = s.slice(s.indexOf('static func installCrashHandlers()'), s.indexOf('static func setHandlers('))
  assert.match(install, /if record \{\s*setHandlers\(true\)\s*\}/)
  assert.doesNotMatch(install, /NSSetUncaughtExceptionHandler|signal\(|MXMetricManager/)
  const set = s.slice(s.indexOf('static func setHandlers('), s.indexOf('@objc func configure'))
  assert.match(set, /if on \{[\s\S]*NSSetUncaughtExceptionHandler\(resqExceptionHandler\)[\s\S]*signal\(sig, resqSignalHandler\)[\s\S]*MXMetricManager\.shared\.add\(DiagnosticsMetricSubscriber\.shared\)/)
  assert.match(set, /\} else \{\s*MXMetricManager\.shared\.remove\(DiagnosticsMetricSubscriber\.shared\)\s*NSSetUncaughtExceptionHandler\(resqPreviousExceptionHandler\)/)
  assert.match(set, /signal\(sig, i < resqPreviousSignalHandlers\.count \? resqPreviousSignalHandlers\[i\] : SIG_DFL\)/, 'vorherige Signal-Handler zurück')
  assert.equal((s.match(/MXMetricManager\.shared\.add\(/g) ?? []).length, 1, 'nur in setHandlers')
  assert.match(s.slice(s.indexOf('@objc func configure')), /DiagnosticsPlugin\.setHandlers\(record\)/)
  // Kein raise(): die Anweisung läuft erneut bzw. abort() löst erneut aus, Apples Absturzbericht bleibt unverfälscht.
  const handler = s.slice(s.indexOf('private func resqSignalHandler'), s.indexOf('private func resqExceptionHandler'))
  assert.match(handler, /signal\(sig, SIG_DFL\)\s*return\s*\}\s*$/)
  assert.doesNotMatch(handler, /raise\(/)
})

test('iOS: letzte Notiz aus beiden Dateien, die neuere gilt (Signal kurz nach der Ausnahme zählt zur Ausnahme)', () => {
  const s = code(swift)
  const fn = s.slice(s.indexOf('private static func lastCrash()'))
  assert.ok(fn.indexOf('exceptionFile') < fn.indexOf('signalFile'))
  assert.doesNotMatch(fn.slice(0, fn.indexOf('signalFile')), /return \[/, 'die Ausnahme beendet das Lesen nicht')
  assert.match(fn, /if let e = exception, let s = signalNote \{\s*return signalTime > exceptionTime \+ 2000 \? s : e\s*\}\s*return exception \?\? signalNote/)
})

test('Aufbewahrung gilt auch für native Notizen: configure und collect räumen auf', () => {
  const s = code(swift)
  assert.match(s.slice(s.indexOf('@objc func configure')), /DiagnosticsPlugin\.pruneNotes\(days: days\)/)
  assert.match(s, /@objc func collect\(_ call: CAPPluginCall\) \{\s*DiagnosticsPlugin\.pruneNotes\(days: DiagnosticsPlugin\.retentionDays\(call\.getInt\("retentionDays"\)\)\)/)
  assert.match(s, /name\.hasPrefix\("metrickit-"\) \{[\s\S]*?secs >= cutoff \{ continue \}[\s\S]*?removeItem/, 'MetricKit-Ablagen nach Alter')
  const k = code(kotlin)
  assert.match(k, /fun configure\(call: PluginCall\) \{[\s\S]*?pruneNotes\(days\)\s*call\.resolve\(\)/)
  assert.match(k, /fun collect\(call: PluginCall\) \{\s*pruneNotes\(retentionDays\(context, call\.getInt\("retentionDays"\)\)\)/)
  const prune = k.slice(k.indexOf('private fun pruneNotes('), k.indexOf('fun collect('))
  assert.match(prune, /\.takeLast\(MAX_RENDER_LINES\)/, 'render-gone.txt gekürzt')
  assert.match(prune, /if \(time < cutoff\) crash\.delete\(\)/)
  assert.match(layer, /configure\(\{ record, extended: record && extended, retentionDays \}\)/)
  assert.match(layer, /collect\(\{ extended, retentionDays \}\)/)
})

test('Fehlerprotokoll und native Notizen nicht in Systemsicherungen; übrige App-Daten unverändert', () => {
  const s = code(swift)
  assert.match(s, /values\.isExcludedFromBackup = true\s*if \(try\? dir\.setResourceValues\(values\)\) != nil/)
  assert.match(s, /base\.appendingPathComponent\("diagnostics", isDirectory: true\)/)
  assert.match(s, /static func installCrashHandlers\(\) \{[\s\S]*?_ = directory\(\)/, 'Ordner beim Start ausgenommen, auch ohne Fehlerprotokoll')
  // Derselbe Ordner wie das Fehlerprotokoll der App
  assert.match(read('./logStore.ts'), /const PATH = 'diagnostics\/fehlerprotokoll\.jsonl'/)
  assert.match(read('./logStore.ts'), /Capacitor\.getPlatform\(\) === 'ios' \? Directory\.Library : Directory\.Data/)
  const manifest = android('AndroidManifest.xml')
  assert.match(manifest, /android:allowBackup="true"\s+android:dataExtractionRules="@xml\/data_extraction_rules"\s+android:fullBackupContent="@xml\/backup_rules"/)
  const legacy = android('res/xml/backup_rules.xml')
  const modern = android('res/xml/data_extraction_rules.xml')
  for (const xml of [legacy, modern]) {
    const rules = xml.replace(/<!--[\s\S]*?-->/g, '')
    assert.doesNotMatch(rules, /<include/, 'keine include-Regel: alles andere bleibt in der Sicherung')
    assert.equal((rules.match(/<exclude /g) ?? []).length, xml === modern ? 2 : 1)
    for (const m of rules.matchAll(/<exclude ([^>]*)\/>/g)) assert.match(m[1], /^domain="file" path="diagnostics\/" $/)
  }
  assert.match(modern, /<cloud-backup>[\s\S]*<\/cloud-backup>\s*<device-transfer>[\s\S]*<\/device-transfer>/)
  assert.match(kotlin, /private fun dir\(context: Context\): File = File\(context\.filesDir, DIR\)/, 'files\/diagnostics = Domäne file')
})

// Erhobene Daten wie die App-Store-Angaben (Anleitung 2026-12-14): Fehlerbericht = Absturz-, Leistungs- (MetricKit: Hänger,
// CPU, Schreiblast, Start), Diagnose- und Supportdaten, Fehlerprotokoll = Produktinteraktion (Tabwechsel, Senden),
// Kurzlink = andere Nutzerinhalte (der Dienst kennt den Schlüssel, solange er gilt). Alles nicht verknüpft, kein Tracking.
test('iOS-Datenschutz-Manifest: Gründe für UserDefaults, Startzeit, Datei-Zeitstempel; erhobene Daten nicht verknüpft, kein Tracking', () => {
  const plist = ios('App/PrivacyInfo.xcprivacy')
  assert.match(plist, /<key>NSPrivacyTracking<\/key>\s*<false\/>/)
  assert.match(plist, /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/)
  for (const [api, reason] of [['UserDefaults', 'CA92.1'], ['SystemBootTime', '35F9.1'], ['FileTimestamp', 'C617.1']]) {
    assert.match(plist, new RegExp(`<string>NSPrivacyAccessedAPICategory${api}</string>\\s*<key>NSPrivacyAccessedAPITypeReasons</key>\\s*<array>\\s*<string>${reason.replace('.', '\\.')}</string>\\s*</array>`), api)
  }
  const types = [...plist.matchAll(/<string>NSPrivacyCollectedDataType(\w+)<\/string>\s*<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<false\/>\s*<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<false\/>\s*<key>NSPrivacyCollectedDataTypePurposes<\/key>\s*<array>\s*<string>NSPrivacyCollectedDataTypePurposeAppFunctionality<\/string>\s*<\/array>/g)].map((m) => m[1])
  assert.deepEqual(types, ['CrashData', 'OtherDiagnosticData', 'CustomerSupport', 'PerformanceData', 'ProductInteraction', 'OtherUserContent'])
  assert.doesNotMatch(plist, /<true\/>/)
  // Als Ressource im Ziel App (Copy Bundle Resources), eindeutige Kennungen
  const project = ios('App.xcodeproj/project.pbxproj')
  const file = /(\w{24}) \/\* PrivacyInfo\.xcprivacy \*\/ = \{isa = PBXFileReference; lastKnownFileType = text\.xml; path = PrivacyInfo\.xcprivacy; sourceTree = "<group>"; \};/.exec(project)
  assert.ok(file, 'Dateiverweis')
  const build = new RegExp(`(\\w{24}) /\\* PrivacyInfo\\.xcprivacy in Resources \\*/ = \\{isa = PBXBuildFile; fileRef = ${file![1]} `).exec(project)
  assert.ok(build, 'Build-Datei')
  const resources = project.slice(project.indexOf('isa = PBXResourcesBuildPhase;'), project.indexOf('/* End PBXResourcesBuildPhase section */'))
  assert.match(resources, new RegExp(`${build![1]} /\\* PrivacyInfo\\.xcprivacy in Resources \\*/,`))
  const appGroup = project.slice(project.indexOf('/* App */ = {\n\t\t\tisa = PBXGroup;'), project.indexOf('path = App;'))
  assert.match(appGroup, new RegExp(`${file![1]} /\\* PrivacyInfo\\.xcprivacy \\*/,`), 'in der Gruppe App (Pfad App/)')
  for (const id of [file![1], build![1]]) assert.equal(project.split(id).length - 1, id === file![1] ? 3 : 2, `Kennung ${id} eindeutig verwendet`)
})

test('iOS-Signal-Handler: nur async-signal-sichere Aufrufe (kein Swift-String, kein FileManager, kein malloc)', () => {
  const s = code(swift)
  const handler = s.slice(s.indexOf('private func resqSignalHandler'), s.indexOf('private func resqExceptionHandler'))
  assert.ok(handler.length > 100)
  assert.doesNotMatch(handler, /FileManager|String\(|"\\\(|\.write\(to|Date\(|print\(|NSLog|allocate|Array|\[\]/)
  assert.match(handler, /open\(path, O_WRONLY \| O_CREAT \| O_TRUNC, 0o600\)/)
  assert.match(s, /resqSignalBuffer = UnsafeMutablePointer<UInt8>\.allocate\(capacity: 64\)/, 'Puffer vorher angelegt')
})

test('Systemangaben (Grund des App-Endes, MetricKit) nur in collect gelesen; Spur und logcat nur erweitert', () => {
  const k = code(kotlin)
  const collect = k.slice(k.indexOf('fun collect('), k.indexOf('fun clear('))
  assert.match(collect, /exitReasons\(wantExtended\)/)
  assert.match(collect, /if \(wantExtended\) readLogcat\(\)/)
  assert.match(collect, /val wantExtended = call\.getBoolean\("extended", false\) == true && record && extended/)
  assert.equal((k.match(/getHistoricalProcessExitReasons/g) ?? []).length, 1)
  assert.ok(k.indexOf('getHistoricalProcessExitReasons') > k.indexOf('private fun exitReasons'))
  assert.match(k, /if \(Build\.VERSION\.SDK_INT < Build\.VERSION_CODES\.R\) return list/, 'vor Android 11 überspringen')
  assert.match(k, /if \(withTrace && info\.reason == 6\)/, 'Spur nur bei ANR und nur erweitert')
  assert.match(k, /"logcat", "-d", "-v", "threadtime", "-t", "500", "--pid=\$\{Process\.myPid\(\)\}"/, 'nur eigene Zeilen')
  const s = code(swift)
  assert.equal((s.match(/pastDiagnosticPayloads/g) ?? []).length, 1)
  assert.ok(s.indexOf('pastDiagnosticPayloads') > s.indexOf('@objc func collect'))
  assert.ok(s.indexOf('pastDiagnosticPayloads') < s.indexOf('@objc func clear'))
})

test('Android-logcat: Positivliste technischer Quellen, MAC-Adressen maskiert, Absturzmeldungen entschärft', () => {
  const k = code(kotlin)
  const tags = /LOGCAT_TAGS = setOf\(([^)]*)\)/.exec(k)?.[1] ?? ''
  assert.deepEqual([...tags.matchAll(/"(\w+)"/g)].map((m) => m[1]), ['AndroidRuntime', 'ActivityThread', 'art', 'libc', 'DEBUG', 'WebViewFactory', 'ActivityManager', 'ProcessState', 'Choreographer'])
  const fn = k.slice(k.indexOf('private fun readLogcat()'))
  assert.match(fn, /val m = lineRe\.find\(raw\) \?: continue/, 'unlesbare Zeilen fallen weg')
  assert.match(fn, /if \(tag !in LOGCAT_TAGS && !tag\.startsWith\("ResQ"\)\) continue/)
  assert.match(fn, /macRe\?\.replace\(raw, "XX:XX:XX:XX:XX:XX"\) \?: raw/)
  assert.match(fn, /if \(tag == "AndroidRuntime"\) \{[\s\S]*?maskMessageLine\(/)
  // Bei Überlänge fallen die ältesten Zeilen weg, nie die neuesten vor dem Fehler (Review 2026-12-12).
  assert.match(fn, /while \(total > MAX_LOGCAT_CHARS && kept\.size > 1\) total -= kept\.removeFirst\(\)\.length \+ 1/)
  assert.doesNotMatch(fn, /> MAX_LOGCAT_CHARS\) break/)
  assert.doesNotMatch(k, /CONTENT_TAGS/, 'keine Sperrliste mehr')
  // Die gleiche Zeilenform wie die Positivliste erwartet
  const re = new RegExp(/LOGCAT_LINE by lazy \{ safeRegex\("(.*)"\) \}/.exec(k)![1].replace(/\\\\/g, '\\'))
  assert.equal(re.exec('12-11 10:00:00.123  1234  1256 E AndroidRuntime: FATAL EXCEPTION: main')?.[1], 'AndroidRuntime')
  assert.equal(re.exec('12-11 10:00:00.123  1234  1256 I chromium: [INFO:CONSOLE(1)] "Patient"')?.[1], 'chromium')
})

test('Android-Absturz-Notiz: Meldungszeilen schon beim Schreiben entschärft, wie in logCore.ts', () => {
  const k = code(kotlin)
  assert.match(k, /val text = maskCrashText\(trace\.take\(MAX_CRASH_CHARS\)\) \+ "\\nthread=" \+ thread\.name/)
  assert.match(k, /if \(t\.isEmpty\(\) \|\| t\.startsWith\("at "\) \|\| t\.startsWith\("\.\.\. "\)\) return line/)
  assert.match(k, /MESSAGE_LINE by lazy \{ safeRegex\("\^\(\\\\s\*\(\?:Caused by: \|Suppressed: \)\?\)/)
  assert.match(k, /if \(CODE_WORD\?\.matches\(w\) == true\) out\.add\(w\) else if \(out\.lastOrNull\(\) != "…"\) out\.add\("…"\)/)
})

test('Android: stirbt die Darstellung der WebView, startet die App sauber neu, ohne Schleife; notiert nur mit Aufzeichnung', () => {
  const k = code(kotlin)
  // Anmeldung in handleOnStart: Bridge.Builder.create() ersetzt die Listener aus load() (Capacitor 8.6.2).
  assert.match(k, /override fun handleOnStart\(\) \{[\s\S]*?bridge\?\.addWebViewListener\(object : WebViewListener\(\) \{\s*override fun onRenderProcessGone\(webView: WebView\?, detail: RenderProcessGoneDetail\?\): Boolean \{\s*return try \{ handleRenderGone\(detail\) \}/)
  assert.doesNotMatch(/override fun load\(\) \{[\s\S]*?\n    \}/.exec(k)![0], /addWebViewListener/, 'nicht in load(): der Listener ginge verloren')
  const fn = k.slice(k.indexOf('private fun handleRenderGone'), k.indexOf('private fun restartApp'))
  assert.match(fn, /if \(record\) \{/)
  assert.match(fn, /Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.O && detail != null\) detail\.didCrash\(\)/, 'didCrash erst ab Android 8')
  // Schleifenschutz über den Neustart hinweg (gemerkt, elapsedRealtime), 60 s; zweiter Fall: das System entscheidet.
  assert.match(k, /RESTART_GUARD_MS = 60_000L/)
  assert.match(fn, /if \(last in 1\.\.now && now - last < RESTART_GUARD_MS\) return false/)
  assert.match(fn, /prefs\.edit\(\)\.putLong\(KEY_LAST_RESTART, now\)\.commit\(\)/, 'vor dem Neustart sicher gespeichert')
  assert.match(fn, /Handler\(Looper\.getMainLooper\(\)\)\.post \{ restartApp\(act, launch\) \}\s*return true\s*\}\s*$/)
  assert.doesNotMatch(k, /\.recreate\(\)/, 'kein Neuaufbau im selben Prozess mehr')
  const restart = k.slice(k.indexOf('private fun restartApp'), k.indexOf('@PluginMethod'))
  // Entwurf des Einsatzes zuerst festschreiben, dann neue Aufgabe starten, alte beenden, Prozess verlassen.
  const order = ['getSharedPreferences(CAPACITOR_PREFS, Context.MODE_PRIVATE).edit().commit()', 'Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK', 'act.startActivity(launch)', 'act.finishAffinity()', 'Process.killProcess(Process.myPid())', 'exitProcess(0)']
  let at = -1
  for (const step of order) {
    const i = restart.indexOf(step)
    assert.ok(i > at, step)
    at = i
  }
  assert.match(k, /CAPACITOR_PREFS = "CapacitorStorage"/, 'Datei von @capacitor/preferences')
})

test('clear löscht die eigenen Notizen; Ausschalten in der App ruft es', () => {
  assert.match(code(kotlin), /File\(d, CRASH_FILE\)\.delete\(\)\s*File\(d, RENDER_FILE\)\.delete\(\)/)
  assert.match(code(swift), /\$0 == DiagnosticsPlugin\.exceptionFile \|\| \$0 == DiagnosticsPlugin\.signalFile \|\| \$0\.hasPrefix\("metrickit-"\)/)
  assert.match(read('./diag.ts'), /if \(!enabled && \(first \|\| wasOn === true\)\) void clearNative\(\)/, 'auch beim Start mit „aus“')
})

test('das Plugin spricht mit niemandem, kein Standort, keine Google-Dienste', () => {
  for (const src of [code(kotlin), code(swift)]) {
    assert.doesNotMatch(src, /https?:\/\/|URLSession|HttpURLConnection|OkHttp|openConnection|java\.net|Socket/)
    assert.doesNotMatch(src, /CoreLocation|CLLocationManager|LocationManager|com\.google\.|\.gms\./)
  }
  assert.doesNotMatch(code(layer), /fetch\(|XMLHttpRequest/)
})

test('im Browser leere Antworten statt Fehler', () => {
  assert.match(layer, /if \(!native\(\)\) return \{\}/)
  assert.match(layer, /if \(!native\(\)\) return\n/)
})

test('Android: Suchmuster sind ICU-tauglich, lazy und abgesichert (Build 44 stürzte beim Start ab)', () => {
  // Android übersetzt Regex mit ICU. „[:“ am Anfang einer Zeichenklasse ist dort eine POSIX-Eigenschaft wie [:alpha:]
  // und bricht das Übersetzen ab (U_REGEX_PROPERTY_SYNTAX); auf der JVM fällt das nicht auf. Ein statisch
  // übersetztes Muster riss so in Build 44 die ganze App beim Öffnen mit.
  const dir = new URL('../../android/app/src/main/java/app/resqdocs/', import.meta.url)
  const files = ['DiagnosticsPlugin.kt', 'scanner/ScanActivity.kt']
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8')
    for (const m of src.matchAll(/(?:Regex|safeRegex)\("((?:[^"\\]|\\.)*)"\)/g)) {
      const pattern = m[1].replace(/\\\\/g, '\\')
      // ICU liest „[:“ als Anfang von „[:name:]“, sobald später irgendwo „:]“ folgt ([:;,]…[,;:] in Build 44).
      const posix = /(^|[^\\[])\[:/.exec(pattern)
      assert.ok(!posix || !pattern.slice(posix.index + posix[0].length).includes(':]'), `${f}: „[:“ mit späterem „:]“ (ICU: POSIX-Eigenschaft): ${pattern}`)
    }
  }
  const k = code(kotlin)
  assert.doesNotMatch(k, /private val [A-Z_]+ = Regex\(/, 'Muster im Plugin nur lazy über safeRegex, nie im statischen Initialisierer')
  assert.match(k, /private fun safeRegex\(pattern: String\): Regex\? = try \{ Regex\(pattern\) \} catch \(_: Throwable\) \{ null \}/)
  const main = android('java/app/resqdocs/MainActivity.java')
  assert.match(main, /try \{\s*app\.resqdocs\.DiagnosticsPlugin\.installCrashHandler\(this\);\s*\} catch \(Throwable ignored\) \{/, 'Diagnose darf den Start nie verhindern')
})
