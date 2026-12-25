// report.ts — Fehlerbericht zusammenbauen und (nur auf „Bericht senden“) verschlüsselt verschicken. Pur testbar
// (report.test.ts): Alles, was von außen kommt (Einstellungen, Protokoll, native Angaben, fetch), wird übergeben.
//
// Inhalte aus Einsatz, Vorlagen, Bausteinen oder der PZN-Bibliothek sind im Bericht nicht vorgesehen: Die Einstellungen
// gehen nur über eine feste Liste technischer Schalter hinein (REPORT_SETTINGS_KEYS), das Protokoll nimmt ohnehin nur
// Codes (logCore.ts), und Texte aus dem nativen Teil werden entschärft und gekürzt.
//
// Ausführlich nur bei Erweitert (Maintainer 2026-12-11), auf beiden Plattformen gleich: Bei normal und aus gehen von
// Abstürzen nur Art, Grund bzw. Signal, Zeit und Kurzbeschreibung mit (Android: Grund des App-Endes, eigene Notiz ohne
// Aufrufliste; iOS: Auszug aus MetricKit, eigene Notiz ohne Aufrufliste). Aufruflisten, ANR-Spuren, die vollständigen
// MetricKit-Berichte und das Systemprotokoll nur bei erweitert. Eigene Notizen (lastCrash, renderGone) nur, wenn
// aufgezeichnet wird.
import { encryptReport, type BugReportEnvelope } from '@resqdocs/protocol-core/bugReportCrypto'
import { DEFAULT_TRANSFER_BASE_URL } from '@resqdocs/protocol-core/transferClient'
import { prune, sanitizeCrashText, sanitizeErrorText, sanitizeTrace, tailText, type LogEntry } from './logCore.ts'
import type { NativeCollectResult } from './nativeDiagnostics.ts'

/** Öffentlicher Schlüssel des Empfängers (P-256, roh, base64). Den privaten hat nur der Maintainer. */
export const REPORT_PUBLIC_KEY = 'BA3Hl/gCZ17xGW58hrWmgs2lYc8n3MFp9yZCvgmiZdo0OdduGLSCtmuGoBiGw1kXj84d+y7cH7oAJ9xFCqR+/VM='

/** Was ist passiert? (Auswahl im Blatt, optional) */
export type ReportKind = 'closed' | 'broken' | 'other'
export const REPORT_KINDS: readonly ReportKind[] = ['closed', 'broken', 'other']
export const DESCRIPTION_MAX = 2000

/** Nur diese Einstellungen gehen in den Bericht: technische Schalter ohne Inhalte, Kennungen oder Adressen. */
export const REPORT_SETTINGS_KEYS = [
  'theme', 'bridgeTransport', 'defaultOs', 'typingDelayMs', 'hapticsLevel', 'scannerMode', 'scannerDiagnostics',
  'optionSearchPosition', 'caseDraftTtlHours', 'appUpdateCheck', 'diagLog', 'diagLogExtended', 'diagRetentionDays',
] as const

export interface ReportInput {
  app: { version: string; build: string | null; platform: string }
  native: NativeCollectResult
  /** Fallback ohne nativen Teil (Browser): navigator.userAgent. */
  userAgent?: string
  settings: Record<string, unknown>
  kind: ReportKind | null
  description: string
  log: LogEntry[]
  recording: 'aus' | 'normal' | 'erweitert'
  /** Aufbewahrung des Fehlerprotokolls: ältere eigene Absturz-Notizen gehen nicht mit. */
  retentionDays: number
  now: number
}

/** Feldnamen wie vereinbart (das Abholskript liest app, device, kind, description, log, native, extended, createdAt). */
export interface Report {
  v: 1
  app: { version: string; build: string | null; platform: string }
  device: { model: string; manufacturer: string; os: string; osVersion: string; sdk?: number; webview: string }
  settings: Record<string, string | number | boolean>
  kind: ReportKind | null
  description: string
  /** Stand der Aufzeichnung beim Senden: aus, normal oder erweitert. */
  recording: 'aus' | 'normal' | 'erweitert'
  extended: boolean
  log: LogEntry[]
  /** Wie viele ältere Einträge wegen der Größe weggelassen wurden (0 = keiner). */
  logOmitted: number
  native: {
    exitReasons?: { reason: string; time: number; description?: string; importance?: number; status?: number; trace?: string }[]
    lastCrash?: { time: number; kind: string; text: string }
    renderGone?: { time: number; didCrash: boolean }[]
    /** iOS: Auszug aus den MetricKit-Berichten (Art, Grund, Signal, Zeit), immer. */
    metricKitSummary?: MetricKitSummary[]
    /** iOS: vollständige MetricKit-Berichte, nur erweitert. */
    metricKit?: string[]
    logcat?: string
  }
  createdAt: string
}

/** Kurzfassung eines MetricKit-Diagnoseberichts: nur Art, Grund, Signal und Zeit, keine Aufrufliste. */
export interface MetricKitSummary {
  type: 'crash' | 'hang' | 'cpu' | 'diskWrite' | 'appLaunch'
  begin?: string
  end?: string
  appVersion?: string
  appBuild?: string
  exceptionType?: number
  exceptionCode?: number
  signal?: number
  terminationReason?: string
  /** Objective-C-Ausnahme: nur Name bzw. Klasse, nie die zusammengesetzte Meldung. */
  objcException?: string
  hangDuration?: string
}

const MK_TYPES: [string, MetricKitSummary['type']][] = [
  ['crashDiagnostics', 'crash'],
  ['hangDiagnostics', 'hang'],
  ['cpuExceptionDiagnostics', 'cpu'],
  ['diskWriteExceptionDiagnostics', 'diskWrite'],
  ['appLaunchDiagnostics', 'appLaunch'],
]

/** MetricKit-JSON (MXDiagnosticPayload.jsonRepresentation) auf die Kurzfassung bringen. Unlesbares fällt weg. */
export function summarizeMetricKit(json: string): MetricKitSummary[] {
  let p: Record<string, unknown>
  try {
    p = JSON.parse(json) as Record<string, unknown>
  } catch {
    return []
  }
  if (!p || typeof p !== 'object') return []
  const code = (v: unknown, max = 40): string | undefined => (typeof v === 'string' && v ? short(v, max) : undefined)
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const out: MetricKitSummary[] = []
  for (const [key, type] of MK_TYPES) {
    const list = Array.isArray(p[key]) ? (p[key] as Record<string, unknown>[]) : []
    for (const d of list.slice(0, 5)) {
      const m = (d?.diagnosticMetaData ?? {}) as Record<string, unknown>
      const objc = (m.objectiveCexceptionReason ?? {}) as Record<string, unknown>
      const s: MetricKitSummary = { type }
      const entries: [keyof MetricKitSummary, unknown][] = [
        ['begin', code(p.timeStampBegin)],
        ['end', code(p.timeStampEnd)],
        ['appVersion', code(m.appVersion, 20)],
        ['appBuild', code(m.appBuildVersion, 20)],
        ['exceptionType', num(m.exceptionType)],
        ['exceptionCode', num(m.exceptionCode)],
        ['signal', num(m.signal)],
        ['terminationReason', code(m.terminationReason, 120)],
        ['objcException', code(objc.exceptionName, 60) ?? code(objc.className, 60)],
        ['hangDuration', code(m.hangDuration, 20)],
      ]
      for (const [k, v] of entries) if (v !== undefined) (s as unknown as Record<string, unknown>)[k] = v
      out.push(s)
    }
  }
  return out.slice(0, 10)
}

const short = (v: unknown, max = 60): string => (typeof v === 'string' ? sanitizeErrorText(v, max) : '')

/** Bericht aus den Teilen bauen. Erst „Bericht senden“ schickt ihn; die Vorschau im Blatt zeigt genau dieses Objekt. */
export function buildReport(input: ReportInput): Report {
  const d = input.native.device ?? {}
  const settings: Record<string, string | number | boolean> = {}
  for (const k of REPORT_SETTINGS_KEYS) {
    const v = input.settings[k]
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) settings[k] = v
    else if (typeof v === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(v)) settings[k] = v
  }
  const extended = input.recording === 'erweitert'
  const recording = input.recording !== 'aus'
  const n = input.native
  const native: Report['native'] = {}
  if (n.exitReasons?.length) {
    native.exitReasons = n.exitReasons.slice(0, 5).map((r) => ({
      reason: short(r.reason, 40),
      time: Number(r.time) || 0,
      ...(r.description ? { description: short(r.description, 200) } : {}),
      ...(typeof r.importance === 'number' ? { importance: r.importance } : {}),
      ...(typeof r.status === 'number' ? { status: r.status } : {}),
      ...(extended && r.trace ? { trace: sanitizeTrace(r.trace, 8000) } : {}),
    }))
  }
  const since = input.now - Math.max(1, input.retentionDays) * 86_400_000
  // Eigene Notizen nur, wenn aufgezeichnet wird (aus: der native Teil hat sie beim Start ohnehin gelöscht).
  if (recording && n.lastCrash && Number(n.lastCrash.time) >= since) {
    native.lastCrash = { time: Number(n.lastCrash.time) || 0, kind: short(n.lastCrash.kind, 40), text: sanitizeCrashText(n.lastCrash.text, 6000, extended) }
  }
  const gone = recording ? (n.renderGone ?? []).filter((r) => Number(r.time) >= since) : []
  if (gone.length) native.renderGone = gone.slice(-5).map((r) => ({ time: Number(r.time) || 0, didCrash: r.didCrash === true }))
  const mk = (n.metricKit ?? []).slice(-3)
  const summary = mk.flatMap((m) => summarizeMetricKit(m)).slice(0, 10)
  if (summary.length) native.metricKitSummary = summary
  if (extended && mk.length) native.metricKit = mk.map((m) => sanitizeTrace(m, 20000))
  // Systemprotokoll vom Ende her kürzen: die Zeilen unmittelbar vor dem Fehler sind die wichtigen (Review 2026-12-12).
  if (extended && n.logcat) native.logcat = sanitizeTrace(tailText(n.logcat, 40000), 40000)
  return {
    v: 1,
    app: { version: short(input.app.version, 20), build: input.app.build ? short(input.app.build, 20) : null, platform: short(input.app.platform, 20) },
    device: {
      model: short(d.model, 40),
      manufacturer: short(d.manufacturer, 40),
      os: short(d.os ?? input.app.platform, 20),
      osVersion: short(d.osVersion, 20),
      ...(typeof d.sdk === 'number' ? { sdk: d.sdk } : {}),
      webview: short(d.webview ?? input.userAgent, 200),
    },
    settings,
    kind: input.kind && REPORT_KINDS.includes(input.kind) ? input.kind : null,
    description: input.description.trim().slice(0, DESCRIPTION_MAX),
    recording: input.recording,
    extended,
    // Vor dem Bericht aufräumen: Abgelaufenes und (bei normal) erweiterte Einträge gehen nicht mit.
    ...fitLog(recording ? prune(input.log, { enabled: true, extended, retentionDays: input.retentionDays }, input.now) : [], native),
    native,
    createdAt: new Date(input.now).toISOString(),
  }
}

/** Ziel für den Klartext (JSON vor gzip). Der Dienst nimmt höchstens 512 KB Umschlag an. */
export const REPORT_MAX_BYTES = 400_000

/** Protokoll auf die neuesten Einträge kürzen, bis der Bericht unter REPORT_MAX_BYTES bleibt. */
function fitLog(log: LogEntry[], native: Report['native']): { log: LogEntry[]; logOmitted: number } {
  // Einträge sind ASCII (Codes); Länge der Zeichenkette reicht als Maß und ist schnell genug für die Live-Vorschau.
  const bytes = (v: unknown): number => JSON.stringify(v).length
  const budget = REPORT_MAX_BYTES - new TextEncoder().encode(JSON.stringify(native)).length - 12000 // Rest des Berichts (Gerät, Kommentar ≤ 2000 Zeichen)
  let size = 2
  let keep = 0
  for (let i = log.length - 1; i >= 0; i--) {
    size += bytes(log[i]) + 1
    if (size > budget) break
    keep++
  }
  return { log: log.slice(log.length - keep), logOmitted: log.length - keep }
}

export class ReportSendError extends Error {}

export interface SendDeps {
  baseUrl?: string
  fetchImpl?: typeof fetch
  publicKey?: string
  encrypt?: (obj: unknown, key: string) => Promise<BugReportEnvelope>
  /** Abbrechen von außen (Knopf „Abbrechen“, Blatt geschlossen): Fehler-Code „aborted“. */
  signal?: AbortSignal
  /** Höchstdauer der Anfrage, danach Fehler-Code „timeout“. Standard SEND_TIMEOUT_MS. */
  timeoutMs?: number
}

export const SEND_TIMEOUT_MS = 20_000

/** Verschlüsseln und an den Dienst schicken. Liefert die Bericht-Nummer. Nur auf „Bericht senden“ aufrufen. */
export async function sendReport(report: Report, deps: SendDeps = {}): Promise<string> {
  const envelope = await (deps.encrypt ?? encryptReport)(report, deps.publicKey ?? REPORT_PUBLIC_KEY)
  const base = (deps.baseUrl ?? DEFAULT_TRANSFER_BASE_URL).replace(/\/+$/, '')
  if (deps.signal?.aborted) throw new ReportSendError('aborted')
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ctrl.abort()
  }, deps.timeoutMs ?? SEND_TIMEOUT_MS)
  const onAbort = (): void => ctrl.abort()
  deps.signal?.addEventListener('abort', onAbort)
  const failure = (): ReportSendError => new ReportSendError(timedOut ? 'timeout' : deps.signal?.aborted ? 'aborted' : 'offline')
  let res: Response
  let id: unknown
  try {
    try {
      res = await (deps.fetchImpl ?? fetch)(`${base}/v1/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
        signal: ctrl.signal,
      })
    } catch {
      throw failure()
    }
    if (!res.ok) throw new ReportSendError(res.status === 429 ? 'busy' : `http${res.status}`)
    try {
      id = ((await res.json()) as { id?: unknown })?.id
    } catch {
      if (ctrl.signal.aborted) throw failure()
      id = null
    }
  } finally {
    clearTimeout(timer)
    deps.signal?.removeEventListener('abort', onAbort)
  }
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{3,40}$/.test(id)) throw new ReportSendError('answer')
  return id
}
