// diag.ts — das Fehlerprotokoll der App (eine Instanz) und seine Verdrahtung mit App-Lebenszyklus und Fehler-Handlern.
//
// Standard AUS: Bis die Einstellungen geladen sind, merkt sich der Logger frühe Ereignisse nur im Arbeitsspeicher; ist
// die Aufzeichnung aus, verwirft configure() sie, und kein Listener schreibt etwas (logCore.ts). Die Listener selbst
// sind immer angemeldet, rufen aber nur log(), das bei ausgeschalteter Aufzeichnung sofort zurückkehrt.
import { ref, watch, type App } from 'vue'
import { createLogger, lastSessionEnd, sanitizeErrorText, type LogCategory, type LogValue, type LogOptions } from './logCore'
import { fileLogStore } from './logStore'
import { clearNative, configureNative } from './nativeDiagnostics'

export const diag = createLogger({ store: fileLogStore })

/** Zahl der gespeicherten Einträge und ob aufgezeichnet wird, reaktiv für Einstellungen, Blatt und Käfer-Knopf. */
export const diagCount = ref(0)
export const diagRecording = ref(false)
diag.onChange(() => {
  diagCount.value = diag.count()
  diagRecording.value = diag.recording()
})

/** Kurzform für die Verdrahtung in der App. Wirft nie. */
export function diagLog(cat: LogCategory, msg: string, data?: Record<string, LogValue>, opts?: LogOptions): void {
  diag.log(cat, msg, data, opts)
}

/** Fehlerkennung ohne Text: Klassenname bzw. bekannte Merkmale (HTTP-Status, Kopplung, Bluetooth unsicher). */
export function errorCode(err: unknown): string {
  const e = err as { name?: unknown; status?: unknown; kind?: unknown; uncertain?: unknown; code?: unknown } | null
  const parts: string[] = []
  const name = typeof e?.name === 'string' ? e.name : typeof err
  parts.push(/^[A-Za-z0-9_]{1,30}$/.test(name) ? name : 'Error')
  if (typeof e?.status === 'number') parts.push(String(e.status))
  if (typeof e?.kind === 'string' && /^[a-zA-Z]{1,16}$/.test(e.kind)) parts.push(e.kind)
  if (typeof e?.code === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(e.code)) parts.push(e.code)
  if (e?.uncertain === true) parts.push('uncertain')
  return parts.join(':').slice(0, 40)
}

let installed = false

/**
 * Einmal beim Start (main.ts): Fehler-Handler, Lebenszyklus. Schreibt nichts, solange die Aufzeichnung aus ist.
 * Die Einstellungen kommen über connectDiagSettings (App.vue), sobald sie geladen sind.
 */
export function installDiagnostics(app: App): void {
  if (installed) return
  installed = true
  const previous = app.config.errorHandler
  app.config.errorHandler = (err, instance, info) => {
    // Vue-Info ist ein fester Code (z. B. „setup function“, in Produktion eine Nummer); nur als Code übernehmen.
    diag.logError('vue', err, { kind: String(info).replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 40) })
    if (previous) previous(err, instance, info)
    else console.error(err)
  }
  window.addEventListener('error', (ev) => {
    diag.logError('window', ev.error ?? ev.message, { line: Number(ev.lineno) || 0, col: Number(ev.colno) || 0 })
  })
  window.addEventListener('unhandledrejection', (ev) => diag.logError('promise', ev.reason))
  // Lebenszyklus: Vorder-/Hintergrund. Beim Verlassen sofort schreiben (die App kann danach beendet werden).
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden'
    diag.log('app', hidden ? 'background' : 'foreground')
    if (hidden) void diag.flush()
  })
  window.addEventListener('pagehide', () => {
    diag.log('app', 'pagehide')
    void diag.flush()
  })
  // Erweitert: Warnungen und Fehler der Programmkonsole, ohne Werte. Nur der erste Teil, wenn er ein fester Text ist
  // (entschärft wie Fehlermeldungen); alle weiteren Teile (Objekte, Werte) bleiben draußen.
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      const first = typeof args[0] === 'string' ? sanitizeErrorText(args[0], 120) : typeof args[0]
      diag.log('error', 'console', { level, errMsg: first }, { extended: true, lvl: level === 'warn' ? 'warn' : 'error' })
    }
  }
  window.addEventListener('online', () => diag.log('app', 'network', { online: true }, { extended: true }))
  window.addEventListener('offline', () => diag.log('app', 'network', { online: false }, { extended: true }))
}

interface DiagSettingsSource {
  diagLog: boolean
  diagLogExtended: boolean
  diagRetentionDays: number
}

/**
 * Einstellungen anbinden (App.vue, nachdem sie geladen sind) und bei jeder Änderung übernehmen. Beim Start mit
 * Aufzeichnung: Version notieren und prüfen, ob die letzte Sitzung im Vordergrund unerwartet endete (Absturz der App
 * oder der WebView, Beenden durch das System). Ausschalten löscht das Protokoll und die nativen Notizen, ebenso ein
 * Start mit ausgeschalteter Aufzeichnung (falls beim Ausschalten etwas liegen blieb, etwa nach einem Absturz).
 */
export function connectDiagSettings(settings: DiagSettingsSource, app: { version: () => string; build: () => string | null; platform: string }): void {
  let first = true
  watch(
    () => [settings.diagLog, settings.diagLogExtended, settings.diagRetentionDays] as const,
    async ([enabled, extended, days], before) => {
      const wasOn = before ? before[0] : null
      await diag.configure({ enabled, extended, retentionDays: days })
      void configureNative(enabled, extended, days)
      if (!enabled && (first || wasOn === true)) void clearNative()
      if (enabled && first) {
        // Nur Lebenszyklus-Ereignisse zählen (lastSessionEnd): ein `network` nach `background` ist kein Absturz.
        const last = lastSessionEnd(diag.entries())
        if (last?.unexpected) {
          diag.log('app', 'prevEndUnexpected', { lastEv: last.lastEv.slice(0, 40), agoS: Math.round((Date.now() - last.t) / 1000) }, { lvl: 'warn' })
        }
      }
      if (enabled && (first || wasOn === false)) {
        diag.log('app', first ? 'start' : 'recordOn', { version: app.version(), build: app.build() ?? '', platform: app.platform, days })
      }
      first = false
    },
    { immediate: true },
  )
}
