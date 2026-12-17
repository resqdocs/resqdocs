import Capacitor
import Darwin
import Foundation
import MetricKit

/**
 * „Fehler melden“ (src/diagnostics/): Geräteangaben und Absturz-Spuren für einen Fehlerbericht. Spricht mit niemandem;
 * gesendet wird nur aus der App, auf „Bericht senden“. Gleiche JS-API wie auf Android (DiagnosticsPlugin.kt).
 *
 * - Absturz-Handler und MetricKit-Abo gibt es NUR bei eingeschaltetem Fehlerprotokoll (configure, gemerkt in
 *   UserDefaults für den nächsten Start): beim Start nur dann gesetzt, beim Einschalten nachgesetzt, beim Ausschalten
 *   zurückgenommen. Ohne Fehlerprotokoll bleibt das Absturzverhalten also ganz das des Systems.
 *   Notiert werden die nicht abgefangene Objective-C-Ausnahme (Name, Grund, Aufrufliste) und das tödliche Signal (nur
 *   Zeit und Signalnummer, im Signal-Handler ausschließlich mit open/write/close in einen vorher angelegten Puffer).
 *   Danach läuft der Absturz unverändert weiter: vorheriger Ausnahme-Handler; beim Signal Standardverhalten setzen und
 *   zurückkehren (die Anweisung läuft erneut bzw. abort() löst erneut aus), damit Apples Absturzbericht unverfälscht
 *   die ursprüngliche Stelle zeigt.
 * - MetricKit-Absturzberichte: iOS sammelt sie selbst. Das Plugin liest sie (pastDiagnosticPayloads) nur in collect(),
 *   also nur für einen Bericht; zugestellte Berichte legt es nur bei eingeschaltetem Fehlerprotokoll ab.
 * - Aufbewahrung: Eigene Notizen, die älter sind als die gewählte Aufbewahrung, löscht configure/collect.
 * - Der Ordner Library/diagnostics (auch das Fehlerprotokoll der App, logStore.ts) ist von der Sicherung ausgenommen
 *   (isExcludedFromBackup).
 * - Beendet iOS den Inhalts-Prozess der WebView, lädt Capacitor die Seite schon selbst neu
 *   (WebViewDelegationHandler.webViewWebContentProcessDidTerminate: bridge.reset und reload). Das Fehlerprotokoll erkennt
 *   es beim nächsten Laden als unerwartetes Ende im Vordergrund (diag.ts), ein eigener Eingriff ist nicht nötig.
 *
 * configure({ record, extended, retentionDays }), collect({ extended, retentionDays }) -> { device, lastCrash?, metricKit? },
 * clear(), status() -> { notes }
 *
 * Registrierung wie die übrigen lokalen Plugins: registerPluginInstance in MainViewController.capacitorDidLoad(); die
 * Absturz-Handler setzt AppDelegate früh über DiagnosticsPlugin.installCrashHandlers() (nur bei Fehlerprotokoll an).
 */

// Zustand für die Absturz-Handler. Vorher angelegt, in den Handlern nur gelesen.
private var resqDiagRecord: Int32 = 0
private var resqSignalMarkerPath: UnsafeMutablePointer<CChar>?
private var resqSignalBuffer: UnsafeMutablePointer<UInt8>?
private var resqExceptionFilePath: String?
private var resqPreviousExceptionHandler: (@convention(c) (NSException) -> Void)?
private var resqPreviousSignalHandlers: [(@convention(c) (Int32) -> Void)?] = []
private let resqSignals: [Int32] = [SIGABRT, SIGSEGV, SIGBUS, SIGILL, SIGFPE, SIGTRAP]

/// Signal-Handler: async-signal-safe, nur time/open/write/close und der vorher angelegte Puffer. Schreibt
/// „<Sekunden> <Signal>\n“, setzt das Standardverhalten und kehrt zurück: Die fehlerhafte Anweisung läuft erneut
/// (SIGSEGV, SIGBUS, SIGILL, SIGFPE, SIGTRAP) bzw. abort() löst SIGABRT erneut aus, und die App stürzt wie ohne Handler
/// ab. Kein raise(): das stünde als eigener Rahmen in Apples Absturzbericht.
private func resqSignalHandler(_ sig: Int32) {
    if resqDiagRecord != 0, let path = resqSignalMarkerPath, let buf = resqSignalBuffer {
        var i = 63
        buf[i] = 10
        var s = Int(sig)
        repeat {
            i -= 1
            buf[i] = UInt8(48 + s % 10)
            s /= 10
        } while s > 0 && i > 32
        i -= 1
        buf[i] = 32
        var t = Int(time(nil))
        repeat {
            i -= 1
            buf[i] = UInt8(48 + t % 10)
            t /= 10
        } while t > 0 && i > 1
        let fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
        if fd >= 0 {
            _ = write(fd, buf + i, 64 - i)
            _ = close(fd)
        }
    }
    signal(sig, SIG_DFL)
    return
}

private func resqExceptionHandler(_ exception: NSException) {
    if resqDiagRecord != 0, let path = resqExceptionFilePath {
        let ms = Int(Date().timeIntervalSince1970 * 1000)
        let head = "\(exception.name.rawValue): \(exception.reason ?? "")"
        let stack = exception.callStackSymbols.prefix(60).joined(separator: "\n")
        let text = "\(ms)\nobjc\n\(head)\n\(stack)"
        try? String(text.prefix(8000)).write(toFile: path, atomically: true, encoding: .utf8)
    }
    resqPreviousExceptionHandler?(exception)
}

/// Nimmt zugestellte MetricKit-Berichte entgegen; abgelegt werden sie nur bei eingeschaltetem Fehlerprotokoll.
final class DiagnosticsMetricSubscriber: NSObject, MXMetricManagerSubscriber {
    static let shared = DiagnosticsMetricSubscriber()

    /// Messwerte (Akku, Start-Zeiten …) braucht der Bericht nicht.
    func didReceive(_ payloads: [MXMetricPayload]) {}

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        guard resqDiagRecord != 0 else { return }
        let dir = DiagnosticsPlugin.directory()
        for (n, payload) in payloads.suffix(3).enumerated() {
            let name = "metrickit-\(Int(Date().timeIntervalSince1970))-\(n).json"
            try? payload.jsonRepresentation().write(to: dir.appendingPathComponent(name), options: .atomic)
        }
        DiagnosticsPlugin.trimMetricFiles(keep: 3)
    }
}

@objc(DiagnosticsPlugin)
public class DiagnosticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DiagnosticsPlugin"
    public let jsName = "ResQDiagnostics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "collect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise)
    ]

    static let recordKey = "resq.diagnostics.record"
    static let extendedKey = "resq.diagnostics.extended"
    static let retentionKey = "resq.diagnostics.retentionDays"
    static let exceptionFile = "last-crash.txt"
    static let signalFile = "last-signal.txt"
    static let retentionChoices = [1, 3, 7, 30]
    private static var installed = false
    private static var excludedFromBackup = false
    private static let lock = NSLock()

    /// Library/diagnostics, angelegt und von der Sicherung (iCloud, Rechner) ausgenommen. Dort liegen auch das
    /// Fehlerprotokoll der App (logStore.ts) und die MetricKit-Ablagen.
    static func directory() -> URL {
        let base = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        var dir = base.appendingPathComponent("diagnostics", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if !excludedFromBackup {
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            if (try? dir.setResourceValues(values)) != nil {
                excludedFromBackup = true
            }
        }
        return dir
    }

    /// Aufbewahrung in Tagen: übergeben, sonst gemerkt, sonst 7.
    static func retentionDays(_ value: Int?) -> Int {
        if let v = value, retentionChoices.contains(v) { return v }
        let stored = UserDefaults.standard.integer(forKey: retentionKey)
        return retentionChoices.contains(stored) ? stored : 7
    }

    /// Eigene Notizen löschen, die älter sind als die Aufbewahrung. Das Alter steht in der Notiz bzw. im Dateinamen
    /// (metrickit-<Sekunden>-<n>.json); unlesbare MetricKit-Ablagen fallen ebenfalls weg.
    static func pruneNotes(days: Int) {
        let fm = FileManager.default
        let dir = directory()
        let cutoff = Int(Date().timeIntervalSince1970) - days * 86_400
        let exceptionURL = dir.appendingPathComponent(exceptionFile)
        if let text = try? String(contentsOf: exceptionURL, encoding: .utf8),
           let first = text.split(separator: "\n", maxSplits: 1).first,
           let ms = Int(first), ms / 1000 < cutoff {
            try? fm.removeItem(at: exceptionURL)
        }
        let signalURL = dir.appendingPathComponent(signalFile)
        if let text = try? String(contentsOf: signalURL, encoding: .utf8),
           let first = text.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: " ").first,
           let secs = Int(first), secs < cutoff {
            try? fm.removeItem(at: signalURL)
        }
        for name in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? [] where name.hasPrefix("metrickit-") {
            let parts = name.split(separator: "-")
            if parts.count >= 2, let secs = Int(parts[1]), secs >= cutoff { continue }
            try? fm.removeItem(at: dir.appendingPathComponent(name))
        }
    }

    /// Zahl der eigenen Notizen (für „Fehlerprotokoll löschen“ in den Einstellungen).
    static func noteCount() -> Int {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory().path)) ?? []
        return names.filter { $0 == exceptionFile || $0 == signalFile || $0.hasPrefix("metrickit-") }.count
    }

    static func trimMetricFiles(keep: Int) {
        let dir = directory()
        let files = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [])
            .filter { $0.hasPrefix("metrickit-") }
            .sorted()
        for name in files.dropLast(keep) {
            try? FileManager.default.removeItem(at: dir.appendingPathComponent(name))
        }
    }

    /// Früh in AppDelegate (didFinishLaunching). Legt den Ordner an (von der Sicherung ausgenommen) und setzt die
    /// Handler nur, wenn das Fehlerprotokoll an ist.
    static func installCrashHandlers() {
        let record = UserDefaults.standard.bool(forKey: recordKey)
        resqDiagRecord = record ? 1 : 0
        _ = directory()
        if record {
            setHandlers(true)
        }
    }

    /// Handler und MetricKit-Abo setzen (true) bzw. zurücknehmen (false). Ausgeschaltet gilt wieder, was vorher galt.
    static func setHandlers(_ on: Bool) {
        lock.lock()
        defer { lock.unlock() }
        if on == installed { return }
        installed = on
        if on {
            let dir = directory()
            resqExceptionFilePath = dir.appendingPathComponent(exceptionFile).path
            if resqSignalMarkerPath == nil {
                resqSignalMarkerPath = strdup(dir.appendingPathComponent(signalFile).path)
            }
            if resqSignalBuffer == nil {
                resqSignalBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: 64)
            }
            resqPreviousExceptionHandler = NSGetUncaughtExceptionHandler()
            NSSetUncaughtExceptionHandler(resqExceptionHandler)
            resqPreviousSignalHandlers = resqSignals.map { sig in signal(sig, resqSignalHandler) }
            MXMetricManager.shared.add(DiagnosticsMetricSubscriber.shared)
        } else {
            MXMetricManager.shared.remove(DiagnosticsMetricSubscriber.shared)
            NSSetUncaughtExceptionHandler(resqPreviousExceptionHandler)
            for (i, sig) in resqSignals.enumerated() {
                signal(sig, i < resqPreviousSignalHandlers.count ? resqPreviousSignalHandlers[i] : SIG_DFL)
            }
            resqPreviousSignalHandlers = []
        }
    }

    @objc func configure(_ call: CAPPluginCall) {
        let record = call.getBool("record") ?? false
        let extended = record && (call.getBool("extended") ?? false)
        let days = DiagnosticsPlugin.retentionDays(call.getInt("retentionDays"))
        UserDefaults.standard.set(record, forKey: DiagnosticsPlugin.recordKey)
        UserDefaults.standard.set(extended, forKey: DiagnosticsPlugin.extendedKey)
        UserDefaults.standard.set(days, forKey: DiagnosticsPlugin.retentionKey)
        resqDiagRecord = record ? 1 : 0
        DiagnosticsPlugin.setHandlers(record)
        DiagnosticsPlugin.pruneNotes(days: days)
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["notes": DiagnosticsPlugin.noteCount()])
    }

    @objc func collect(_ call: CAPPluginCall) {
        DiagnosticsPlugin.pruneNotes(days: DiagnosticsPlugin.retentionDays(call.getInt("retentionDays")))
        var result: [String: Any] = ["device": DiagnosticsPlugin.device()]
        if let crash = DiagnosticsPlugin.lastCrash() {
            result["lastCrash"] = crash
        }
        // MetricKit: was iOS selbst gesammelt hat (gelesen erst jetzt) und, bei eingeschaltetem Fehlerprotokoll,
        // früher zugestellte Berichte. Doppelte fallen weg.
        var seen = Set<String>()
        var reports: [String] = []
        let dir = DiagnosticsPlugin.directory()
        let stored = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasPrefix("metrickit-") }.sorted()
        for name in stored {
            if let data = try? Data(contentsOf: dir.appendingPathComponent(name)), let text = String(data: data, encoding: .utf8), !seen.contains(text) {
                seen.insert(text)
                reports.append(text)
            }
        }
        for payload in MXMetricManager.shared.pastDiagnosticPayloads.suffix(3) {
            if let text = String(data: payload.jsonRepresentation(), encoding: .utf8), !seen.contains(text) {
                seen.insert(text)
                reports.append(text)
            }
        }
        if !reports.isEmpty {
            result["metricKit"] = Array(reports.suffix(3))
        }
        call.resolve(result)
    }

    @objc func clear(_ call: CAPPluginCall) {
        let dir = DiagnosticsPlugin.directory()
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [])
            .filter { $0 == DiagnosticsPlugin.exceptionFile || $0 == DiagnosticsPlugin.signalFile || $0.hasPrefix("metrickit-") }
        for name in names {
            try? FileManager.default.removeItem(at: dir.appendingPathComponent(name))
        }
        call.resolve()
    }

    private static func device() -> [String: Any] {
        var info = utsname()
        uname(&info)
        let capacity = MemoryLayout.size(ofValue: info.machine)
        let model = withUnsafePointer(to: &info.machine) {
            $0.withMemoryRebound(to: CChar.self, capacity: capacity) { String(cString: $0) }
        }
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return [
            "model": model,
            "manufacturer": "Apple",
            "os": "ios",
            "osVersion": "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)"
        ]
    }

    /// Jüngste eigene Notiz: Beide Dateien werden gelesen, die neuere gilt. Zu einer Ausnahme gehört meist ein SIGABRT
    /// kurz danach (Signalzeit nur in Sekunden): Das Signal gilt darum erst als neuer, wenn es mehr als 2 s später kam.
    private static func lastCrash() -> [String: Any]? {
        let dir = directory()
        var exception: [String: Any]?
        var exceptionTime = 0
        if let text = try? String(contentsOf: dir.appendingPathComponent(exceptionFile), encoding: .utf8) {
            let parts = text.split(separator: "\n", maxSplits: 2, omittingEmptySubsequences: false)
            if parts.count == 3 {
                exceptionTime = Int(parts[0]) ?? 0
                exception = ["time": exceptionTime, "kind": String(parts[1]), "text": String(parts[2])]
            }
        }
        var signalNote: [String: Any]?
        var signalTime = 0
        if let text = try? String(contentsOf: dir.appendingPathComponent(signalFile), encoding: .utf8) {
            let parts = text.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: " ")
            if parts.count == 2 {
                signalTime = (Int(parts[0]) ?? 0) * 1000
                signalNote = ["time": signalTime, "kind": "signal", "text": "signal \(parts[1])"]
            }
        }
        if let e = exception, let s = signalNote {
            return signalTime > exceptionTime + 2000 ? s : e
        }
        return exception ?? signalNote
    }
}
