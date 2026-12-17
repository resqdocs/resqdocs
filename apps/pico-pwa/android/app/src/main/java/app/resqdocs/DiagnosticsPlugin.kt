package app.resqdocs

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import kotlin.system.exitProcess

/**
 * „Fehler melden“ (src/diagnostics/): Geräteangaben und Absturz-Spuren für einen Fehlerbericht. Spricht mit niemandem;
 * gesendet wird nur aus der App, auf „Bericht senden“.
 *
 * - Eigene Absturz-Notiz (nicht abgefangene Ausnahme -> Datei im App-Speicher) NUR, wenn das Fehlerprotokoll an ist
 *   (configure, gemerkt für den nächsten Start). Der vorherige Handler bekommt den Absturz danach wie bisher.
 *   Meldungszeilen der Aufrufliste (erste Zeile, „Caused by: …“, „Suppressed: …“) werden schon beim Schreiben
 *   entschärft (maskMessageLine): Art bleibt, vom Text nur technische Wörter. Meldungen zitieren oft Eingaben ohne
 *   Anführungszeichen (org.json: „Value … of type java.lang.String cannot be converted …“).
 * - Was Android selbst festhält (Grund des letzten App-Endes, ab Android 11) liest das Plugin nur in collect(), also nur
 *   für einen Bericht.
 * - Stirbt der Darstellungsprozess der WebView, startet das Plugin die App sauber neu (neuer Prozess), statt sie mit ihm
 *   sterben zu lassen (immer, das ist Fehlerschutz, kein Protokoll); notiert wird es nur bei eingeschaltetem
 *   Fehlerprotokoll. Der laufende Einsatz liegt als Entwurf in den Preferences (bei jeder Änderung gespeichert); vor dem
 *   Neustart werden ausstehende Schreibvorgänge festgeschrieben, danach ist er wieder da. Passiert es zweimal binnen
 *   RESTART_GUARD_MS (gemerkt über den Neustart hinweg), entscheidet wie bisher das System (keine Schleife).
 * - Systemprotokoll der App (logcat, nur eigene Zeilen und nur aus einer Positivliste technischer Quellen,
 *   LOGCAT_TAGS; MAC-Adressen maskiert, Absturzmeldungen entschärft) nur im erweiterten Fehlerprotokoll und nur beim
 *   Erstellen eines Berichts.
 * - Aufbewahrung: Eigene Notizen, die älter sind als die gewählte Aufbewahrung, löscht configure/collect
 *   (render-gone.txt wird gekürzt).
 * - Der Ordner files/diagnostics (auch das Fehlerprotokoll der App, logStore.ts) ist von Sicherung und Geräte-Umzug
 *   ausgenommen: res/xml/backup_rules.xml (bis Android 11) und res/xml/data_extraction_rules.xml (ab Android 12).
 *
 * configure({ record, extended, retentionDays }), collect({ extended, retentionDays }) ->
 * { device, exitReasons, lastCrash?, renderGone?, logcat? }, clear(), status() -> { notes }
 */
@CapacitorPlugin(name = "ResQDiagnostics")
class DiagnosticsPlugin : Plugin() {

    companion object {
        private const val PREFS = "resq_diagnostics"
        private const val KEY_RECORD = "record"
        private const val KEY_EXTENDED = "extended"
        private const val KEY_RETENTION = "retentionDays"
        private val RETENTION_CHOICES = setOf(1, 3, 7, 30)
        private const val DAY_MS = 86_400_000L
        private const val MAX_RENDER_LINES = 20
        private const val DIR = "diagnostics"
        private const val CRASH_FILE = "last-crash.txt"
        private const val RENDER_FILE = "render-gone.txt"
        private const val MAX_CRASH_CHARS = 8000
        private const val MAX_TRACE_CHARS = 16000
        private const val MAX_LOGCAT_CHARS = 60000
        private const val RESTART_GUARD_MS = 60_000L
        private const val KEY_LAST_RESTART = "lastRenderRestart"
        /** Datei von @capacitor/preferences (Standardgruppe): dort liegt der Entwurf des laufenden Einsatzes. */
        private const val CAPACITOR_PREFS = "CapacitorStorage"

        /** Positivliste: nur Zeilen dieser technischen Quellen gehen ins Systemprotokoll des Berichts (ResQ…: eigene). */
        private val LOGCAT_TAGS = setOf(
            "AndroidRuntime", "ActivityThread", "art", "libc", "DEBUG", "WebViewFactory", "ActivityManager", "ProcessState",
            "Choreographer",
        )
        /** logcat -v threadtime: Datum Zeit PID TID Stufe Tag: Meldung */
        // Alle Muster: erst bei Bedarf und abgesichert übersetzen. Android nutzt ICU-Regex, das strenger ist als die
        // JVM (z. B. „[:“ am Anfang einer Zeichenklasse = POSIX-Eigenschaft). Ein Fehler hier darf nie den
        // App-Start treffen (Build 44: Absturz beim Öffnen durch [:;,] im statischen Initialisierer).
        private fun safeRegex(pattern: String): Regex? = try { Regex(pattern) } catch (_: Throwable) { null }
        private val LOGCAT_LINE by lazy { safeRegex("^\\S+\\s+\\S+\\s+\\d+\\s+\\d+\\s+[VDIWEF]\\s+([^:]*?)\\s*:") }
        private val MAC by lazy { safeRegex("\\b[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\\1){4}[0-9A-Fa-f]{2}\\b") }
        /** Meldungszeile: Einrückung, „Caused by: “/„Suppressed: “, Klassenname, Rest. */
        private val MESSAGE_LINE by lazy { safeRegex("^(\\s*(?:Caused by: |Suppressed: )?)([A-Za-z_$][\\w$.]*)(:\\s*(.*))?$") }
        /** Technische Wörter, die stehen bleiben: qualifizierte Namen und Adressen (wie CODE_WORD_RE in logCore.ts). */
        private val CODE_WORD by lazy { safeRegex("^(?:[\\[(<]*[A-Za-z_$][\\w$]*(?:[.$][A-Za-z_$][\\w$]*)+[\\])>]*[;:,]?|0x[0-9A-Fa-f]+[,;:]?)$") }

        /** Meldungstext auf technische Wörter bringen; alles andere wird zu „…“. */
        internal fun maskWords(text: String): String {
            val out = ArrayList<String>()
            for (w in text.split(Regex("\\s+"))) {
                if (w.isEmpty()) continue
                if (CODE_WORD?.matches(w) == true) out.add(w) else if (out.lastOrNull() != "…") out.add("…")
            }
            return out.joinToString(" ")
        }

        /** Zeile einer Aufrufliste („at …“, „... 12 more“) bleibt; jede andere Zeile ist Meldung und wird entschärft. */
        internal fun maskMessageLine(line: String): String {
            val t = line.trimStart()
            if (t.isEmpty() || t.startsWith("at ") || t.startsWith("... ")) return line
            val m = MESSAGE_LINE?.find(line) ?: return maskWords(line)
            val rest = m.groupValues[4]
            val tail = if (rest.isNotEmpty()) ": " + maskWords(rest) else if (m.groupValues[3].isNotEmpty()) ":" else ""
            return m.groupValues[1] + m.groupValues[2].take(200) + tail
        }

        internal fun maskCrashText(trace: String): String = trace.lineSequence().joinToString("\n") { maskMessageLine(it) }

        @Volatile private var record = false
        @Volatile private var extended = false
        private var installed = false

        private fun dir(context: Context): File = File(context.filesDir, DIR).also { it.mkdirs() }

        private fun readFlags(context: Context) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            record = prefs.getBoolean(KEY_RECORD, false)
            extended = record && prefs.getBoolean(KEY_EXTENDED, false)
        }

        private fun retentionDays(context: Context, value: Int?): Int {
            if (value != null && value in RETENTION_CHOICES) return value
            val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_RETENTION, 7)
            return if (stored in RETENTION_CHOICES) stored else 7
        }

        /** Früh in MainActivity.onCreate (vor super.onCreate). Schreibt nur bei eingeschaltetem Fehlerprotokoll. */
        @JvmStatic
        fun installCrashHandler(context: Context) {
            val app = context.applicationContext
            readFlags(app)
            if (installed) return
            installed = true
            val previous = Thread.getDefaultUncaughtExceptionHandler()
            Thread.setDefaultUncaughtExceptionHandler { thread, error ->
                if (record) {
                    try {
                        val trace = android.util.Log.getStackTraceString(error).ifEmpty { error.javaClass.name }
                        val text = maskCrashText(trace.take(MAX_CRASH_CHARS)) + "\nthread=" + thread.name
                        File(dir(app), CRASH_FILE).writeText("${System.currentTimeMillis()}\njava\n$text")
                    } catch (_: Throwable) {
                        // Notiz ist Hilfe, kein Muss: der Absturz geht unverändert weiter.
                    }
                }
                previous?.uncaughtException(thread, error)
            }
        }
    }

    private var renderListenerAdded = false

    override fun load() {
        readFlags(context)
    }

    // Erst hier anmelden, nicht in load(): Bridge.Builder.create() ersetzt die Listener-Liste nach dem Laden der
    // Plugins (Capacitor 8.6.2, Bridge.java setWebViewListeners) - ein Listener aus load() ginge verloren.
    // Capacitors eigenes SystemBars-Plugin meldet sich aus demselben Grund in handleOnStart an.
    override fun handleOnStart() {
        super.handleOnStart()
        if (renderListenerAdded) return
        try {
            bridge?.addWebViewListener(object : WebViewListener() {
                override fun onRenderProcessGone(webView: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                    return try { handleRenderGone(detail) } catch (_: Throwable) { false }
                }
            })
            renderListenerAdded = true
        } catch (_: Throwable) {
        }
    }

    private fun handleRenderGone(detail: RenderProcessGoneDetail?): Boolean {
        val didCrash = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null) detail.didCrash() else true
        if (record) {
            try {
                File(dir(context), RENDER_FILE).appendText("${System.currentTimeMillis()} ${if (didCrash) 1 else 0}\n")
            } catch (_: Exception) {
            }
        }
        // Schleifenschutz über den Neustart hinweg: elapsedRealtime zählt seit dem Gerätestart, auch über Prozesse.
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = SystemClock.elapsedRealtime()
        val last = prefs.getLong(KEY_LAST_RESTART, 0L)
        if (last in 1..now && now - last < RESTART_GUARD_MS) return false
        val act = activity ?: return false
        val launch = act.packageManager.getLaunchIntentForPackage(act.packageName) ?: return false
        prefs.edit().putLong(KEY_LAST_RESTART, now).commit()
        // Nicht innerhalb des Rückrufs: erst danach neu starten.
        Handler(Looper.getMainLooper()).post { restartApp(act, launch) }
        return true
    }

    /**
     * Sauberer Neustart: ausstehende Preferences festschreiben (Entwurf des Einsatzes), die App als neue Aufgabe starten,
     * die alte beenden und den Prozess verlassen; Android startet die App in einem frischen Prozess.
     */
    private fun restartApp(act: Activity, launch: Intent) {
        try {
            // @capacitor/preferences schreibt mit apply(). Ein commit() auf dieselbe Datei läuft in derselben
            // Warteschlange und kehrt erst zurück, wenn auch die ausstehenden Schreibvorgänge auf der Platte sind.
            act.getSharedPreferences(CAPACITOR_PREFS, Context.MODE_PRIVATE).edit().commit()
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            act.startActivity(launch)
            act.finishAffinity()
        } catch (_: Exception) {
            // Neustart nicht möglich: Der Prozess endet trotzdem, wie ohne diesen Schutz.
        }
        Process.killProcess(Process.myPid())
        exitProcess(0)
    }

    @PluginMethod
    fun configure(call: PluginCall) {
        val rec = call.getBoolean("record", false) == true
        val ext = rec && call.getBoolean("extended", false) == true
        val days = retentionDays(context, call.getInt("retentionDays"))
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_RECORD, rec)
            .putBoolean(KEY_EXTENDED, ext)
            .putInt(KEY_RETENTION, days)
            .apply()
        record = rec
        extended = ext
        pruneNotes(days)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val d = dir(context)
        val result = JSObject()
        result.put("notes", listOf(CRASH_FILE, RENDER_FILE).count { File(d, it).exists() })
        call.resolve(result)
    }

    /** Eigene Notizen älter als die Aufbewahrung löschen; render-gone.txt auf die gültigen, letzten Zeilen kürzen. */
    private fun pruneNotes(days: Int) {
        try {
            val d = dir(context)
            val cutoff = System.currentTimeMillis() - days * DAY_MS
            val crash = File(d, CRASH_FILE)
            if (crash.exists()) {
                val time = crash.bufferedReader().use { it.readLine() }?.trim()?.toLongOrNull() ?: 0L
                if (time < cutoff) crash.delete()
            }
            val render = File(d, RENDER_FILE)
            if (render.exists()) {
                val keep = render.readLines().filter { line ->
                    (line.trim().split(' ').firstOrNull()?.toLongOrNull() ?: 0L) >= cutoff
                }.takeLast(MAX_RENDER_LINES)
                if (keep.isEmpty()) render.delete() else render.writeText(keep.joinToString("\n", postfix = "\n"))
            }
        } catch (_: Exception) {
        }
    }

    @PluginMethod
    fun collect(call: PluginCall) {
        pruneNotes(retentionDays(context, call.getInt("retentionDays")))
        val wantExtended = call.getBoolean("extended", false) == true && record && extended
        val result = JSObject()
        result.put("device", device())
        result.put("exitReasons", exitReasons(wantExtended))
        readCrash()?.let { result.put("lastCrash", it) }
        readRenderGone()?.let { result.put("renderGone", it) }
        if (wantExtended) readLogcat()?.let { result.put("logcat", it) }
        call.resolve(result)
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        val d = dir(context)
        File(d, CRASH_FILE).delete()
        File(d, RENDER_FILE).delete()
        call.resolve()
    }

    private fun device(): JSObject {
        val d = JSObject()
        d.put("model", Build.MODEL ?: "")
        d.put("manufacturer", Build.MANUFACTURER ?: "")
        d.put("os", "android")
        d.put("osVersion", Build.VERSION.RELEASE ?: "")
        d.put("sdk", Build.VERSION.SDK_INT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val pkg = WebView.getCurrentWebViewPackage()
            if (pkg != null) d.put("webview", "${pkg.packageName} ${pkg.versionName ?: ""}")
        }
        return d
    }

    private fun reasonName(reason: Int): String = when (reason) {
        1 -> "exitSelf"
        2 -> "signaled"
        3 -> "lowMemory"
        4 -> "crash"
        5 -> "crashNative"
        6 -> "anr"
        7 -> "initFailure"
        8 -> "permissionChange"
        9 -> "excessiveResources"
        10 -> "userRequested"
        11 -> "userStopped"
        12 -> "dependencyDied"
        13 -> "other"
        14 -> "freezer"
        15 -> "packageStateChange"
        16 -> "packageUpdated"
        else -> "unknown"
    }

    /** Grund der letzten App-Enden (Android 11+). Die Spur nur bei ANR (Text) und nur im erweiterten Fehlerprotokoll. */
    private fun exitReasons(withTrace: Boolean): JSArray {
        val list = JSArray()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return list
        try {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            for (info in am.getHistoricalProcessExitReasons(context.packageName, 0, 5)) {
                val o = JSObject()
                o.put("reason", reasonName(info.reason))
                o.put("time", info.timestamp)
                info.description?.let { o.put("description", it) }
                o.put("importance", info.importance)
                o.put("status", info.status)
                if (withTrace && info.reason == 6) {
                    try {
                        info.traceInputStream?.bufferedReader()?.use { r ->
                            val buf = CharArray(MAX_TRACE_CHARS)
                            var n = 0
                            while (n < buf.size) {
                                val got = r.read(buf, n, buf.size - n)
                                if (got < 0) break
                                n += got
                            }
                            o.put("trace", String(buf, 0, n))
                        }
                    } catch (_: Exception) {
                    }
                }
                list.put(o)
            }
        } catch (_: Exception) {
        }
        return list
    }

    private fun readCrash(): JSObject? {
        return try {
            val f = File(dir(context), CRASH_FILE)
            if (!f.exists()) return null
            val lines = f.readText().split('\n', limit = 3)
            if (lines.size < 3) return null
            val o = JSObject()
            o.put("time", lines[0].trim().toLongOrNull() ?: 0L)
            o.put("kind", lines[1].trim())
            o.put("text", lines[2])
            o
        } catch (_: Exception) {
            null
        }
    }

    private fun readRenderGone(): JSArray? {
        return try {
            val f = File(dir(context), RENDER_FILE)
            if (!f.exists()) return null
            val list = JSArray()
            for (line in f.readLines().takeLast(5)) {
                val parts = line.trim().split(' ')
                if (parts.size != 2) continue
                val o = JSObject()
                o.put("time", parts[0].toLongOrNull() ?: 0L)
                o.put("didCrash", parts[1] == "1")
                list.put(o)
            }
            list
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Eigene Zeilen des Systemprotokolls (ohne Berechtigung lesbar), nur aus der Positivliste LOGCAT_TAGS und eigenen
     * Quellen (ResQ…). MAC-Adressen werden maskiert, Meldungen von AndroidRuntime (Absturz) wie die Absturz-Notiz entschärft.
     */
    private fun readLogcat(): String? {
        return try {
            val p = ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", "500", "--pid=${Process.myPid()}").redirectErrorStream(true).start()
            // Vom Ende her: logcat liefert chronologisch, bei Überlänge fallen die ältesten Zeilen weg, nicht die neuesten
            // unmittelbar vor dem Fehler (Review 2026-12-12).
            val kept = ArrayDeque<String>()
            var total = 0
            val lineRe = LOGCAT_LINE ?: return null
            val macRe = MAC
            p.inputStream.bufferedReader().useLines { lines ->
                for (raw in lines) {
                    val m = lineRe.find(raw) ?: continue
                    val tag = m.groupValues[1].trim()
                    if (tag !in LOGCAT_TAGS && !tag.startsWith("ResQ")) continue
                    var line = macRe?.replace(raw, "XX:XX:XX:XX:XX:XX") ?: raw
                    if (tag == "AndroidRuntime") {
                        val head = m.range.last + 1
                        line = line.substring(0, head) + " " + maskMessageLine(line.substring(head).trim())
                    }
                    kept.addLast(line)
                    total += line.length + 1
                    while (total > MAX_LOGCAT_CHARS && kept.size > 1) total -= kept.removeFirst().length + 1
                }
            }
            p.destroy()
            if (kept.isEmpty()) "" else kept.joinToString("\n", postfix = "\n")
        } catch (_: Exception) {
            null
        }
    }
}
