// logCore.ts — Fehlerprotokoll für „Fehler melden“: Ringpuffer, Aufbewahrung, Datenschutz-Prüfung. Ohne Capacitor,
// pur testbar (logCore.test.ts); die App verdrahtet es in diag.ts mit dem Datei-Speicher (logStore.ts).
//
// Grundsätze (Maintainer 2026-12-11):
// - Standard: AUS. Bis die Aufzeichnung in den Einstellungen eingeschaltet ist, wird nichts gespeichert. Ereignisse vor
//   dem Laden der Einstellungen bleiben nur im Arbeitsspeicher und werden verworfen, wenn die Aufzeichnung aus ist.
// - Aufbewahrung wählbar (Tage); Älteres fällt beim Start und laufend beim Schreiben heraus, dazu eine Obergrenze.
// - Datenschutz: Die API nimmt nur feste Ereignisnamen und kurze Codes. Keine Protokolltexte, Feldwerte, Namen,
//   PZN-Daten, Vorlageninhalte, Transfer-Schlüssel, Adressen. Unzulässiges wird verworfen (nie geworfen: das Protokoll
//   darf die App nicht stören) und gezählt.
// - Absturzfest: jeder Eintrag geht spätestens nach FLUSH_MS in die Datei (Anhängen), Fehler sofort, und beim
//   Verlassen der App (pagehide/visibilitychange) ohne Wartezeit.

export type LogCategory = 'app' | 'bridge' | 'scan' | 'transfer' | 'error' | 'native'
export type LogLevel = 'info' | 'warn' | 'error'
export type LogValue = number | boolean | string

export interface LogEntry {
  /** Zeitpunkt (ms seit 1970). */
  t: number
  lvl: LogLevel
  cat: LogCategory
  /** Fester Ereignisname, z. B. „tab“, „send.fail“. */
  msg: string
  data?: Record<string, LogValue>
  /** 1 = nur im erweiterten Protokoll aufgezeichnet (beim Abschalten der Stufe gelöscht). */
  x?: 1
}

export interface LogSettings {
  /** Aufzeichnung an (Einstellung „Fehlerprotokoll aufzeichnen“). Standard aus. */
  enabled: boolean
  /** Zweite Stufe „Erweitertes Fehlerprotokoll“; wirkt nur, wenn enabled. */
  extended: boolean
  /** Aufbewahrung in Tagen (RETENTION_DAYS). */
  retentionDays: number
}

/** Speicher des Protokolls: eine Textdatei mit einer JSON-Zeile je Eintrag. */
export interface LogStore {
  read(): Promise<string>
  append(text: string): Promise<void>
  write(text: string): Promise<void>
  remove(): Promise<void>
}

export const CATEGORIES: readonly LogCategory[] = ['app', 'bridge', 'scan', 'transfer', 'error', 'native']
export const RETENTION_DAYS = [1, 3, 7, 30] as const
export const DEFAULT_RETENTION_DAYS = 7
/** Obergrenze an Einträgen je Stufe. */
export const MAX_ENTRIES = { normal: 500, extended: 3000 } as const
export const FLUSH_MS = 1000
const DAY_MS = 86_400_000
/** Puffer im Arbeitsspeicher, solange die Einstellungen noch nicht geladen sind (nie gespeichert, wenn aus). */
const PRE_CONFIG_MAX = 100

/**
 * Erlaubte Schlüssel für Zusatzangaben. Alles andere wird verworfen. Bewusst NICHT dabei: text, value, title, name,
 * label, url, key, pzn, content, query, link, id (Kennungen von Vorlagen/Bridges/Transfers).
 */
export const DATA_KEYS: ReadonlySet<string> = new Set([
  'ms', 'code', 'status', 'reason', 'transport', 'tab', 'from', 'to', 'ok', 'count', 'bytes', 'chars', 'kind',
  'method', 'path', 'platform', 'version', 'build', 'state', 'step', 'mode', 'sdk', 'attempt', 'level', 'source',
  'result', 'items', 'format', 'multi', 'retry', 'cause', 'agoS', 'lastEv', 'days', 'entries', 'line', 'col',
  'errName', 'errMsg', 'stack', 'lost', 'didCrash', 'prio', 'online', 'hidden',
])
/** Kurze Codes: Buchstaben, Ziffern und . _ : / - , höchstens 40 Zeichen, keine Leerzeichen (also kein Text). */
const CODE_RE = /^[A-Za-z0-9_.:/-]{0,40}$/
/** Ereignisnamen: klein beginnend, kurz, ohne Leerzeichen. */
const EVENT_RE = /^[a-z][A-Za-z0-9.]{0,39}$/
/** Diese Schlüssel tragen bereinigten Fehlertext (sanitizeErrorText) und dürfen länger sein; nur in der Kategorie error. */
const ERROR_TEXT_KEYS: ReadonlySet<string> = new Set(['errMsg', 'stack'])

/**
 * Fehlertexte (Meldung, Stack) entschärfen: Ein JSON-Parse-Fehler zitiert z. B. den Anfang der Eingabe, und das kann
 * ein Vorlageninhalt sein. Darum: alles in Anführungszeichen wird zu …, Adressen verlieren Abfrage und Fragment,
 * lange Zahlenfolgen (PZN, Telefonnummern) werden zu #, und der Text wird gekürzt.
 */
export function sanitizeErrorText(raw: unknown, max = 300): string {
  let s = typeof raw === 'string' ? raw : raw == null ? '' : String(raw)
  if (s.length > max * 4) s = s.slice(0, max * 4) // vor den Ersetzungen kürzen: lange Eingaben bleiben schnell
  s = s
    .replace(/"[^"\n]*"?/g, '"…"')
    .replace(/'[^'\n]*'?/g, "'…'")
    .replace(/`[^`\n]*`?/g, '`…`')
    .replace(/„[^“\n]*“?/g, '„…“')
    .replace(/«[^»\n]*»?/g, '«…»')
    // Adressen: nur Schema, Host und Pfad bleiben (kein ?…, kein #…).
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#)]*)[?#][^\s)]*/gi, '$1')
    // Ziffernfolgen ab 5 Stellen (PZN, Telefon, Kennungen) und E-Mail-Adressen. Zeile:Spalte im Stack (…js:1:123456)
    // bleibt stehen: Gebündelte Dateien haben lange Spaltennummern, ohne sie ist der Stack wertlos.
    .replace(/(:\d{1,7}:\d{1,7})(?=[)\s]|$)|\d{5,}/g, (_m: string, lineCol?: string) => lineCol ?? '#')
    .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[a-z]{2,24}/gi, '…@…')
  return s.length > max ? s.slice(0, max) + '…' : s
}

/**
 * System-Spuren (Stack-Bäume von MetricKit, ANR-Trace, logcat): Adressen und Zahlen bleiben (sonst unbrauchbar), aber
 * Adressen verlieren Abfrage und Fragment, E-Mail-Adressen fallen weg, und der Text wird gekürzt.
 */
/** Lebenszyklus-Ereignisse der App (Kategorie app). Nur sie sagen, wie die letzte Sitzung endete; `network` oder
 *  `reportSent` können nach `background` kommen und sind kein Zeichen für einen Absturz (Review 2026-12-12). */
export const LIFECYCLE_EVENTS: readonly string[] = ['start', 'recordOn', 'foreground', 'background', 'pagehide']
const ENDED_NORMALLY: readonly string[] = ['background', 'pagehide', 'recordOn']

/** Letztes Lebenszyklus-Ereignis des Protokolls und ob die Sitzung damit unerwartet endete; null ohne Ereignis. */
export function lastSessionEnd(entries: readonly LogEntry[]): { lastEv: string; t: number; unexpected: boolean } | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    if (e.cat === 'app' && LIFECYCLE_EVENTS.includes(e.msg)) return { lastEv: e.msg, t: e.t, unexpected: !ENDED_NORMALLY.includes(e.msg) }
  }
  return null
}

/** Der Anfang eines Textes wird abgeschnitten, das Ende bleibt (Systemprotokoll: die neuesten Zeilen zählen). Höchstens
 *  `max` Zeichen, bei Kürzung mit „…“ am Anfang und ab einem Zeilenanfang. */
export function tailText(raw: unknown, max: number): string {
  const text = typeof raw === 'string' ? raw : ''
  if (text.length <= max) return text
  const cut = text.slice(text.length - (max - 1))
  const nl = cut.indexOf('\n')
  return '…' + (nl >= 0 ? cut.slice(nl) : cut)
}

export function sanitizeTrace(raw: unknown, max: number): string {
  const text = typeof raw === 'string' ? raw : ''
  const s = (text.length > max ? text.slice(0, max) : text)
    .replace(/([a-z][a-z0-9+.-]{0,20}:\/\/[^\s?#)"]{0,2000})[?#][^\s)"]{0,2000}/gi, '$1')
    .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[a-z]{2,24}/gi, '…@…')
    // MAC-Adressen (Bluetooth, WLAN) kennzeichnen Geräte.
    .replace(/\b[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}\b/g, 'XX:XX:XX:XX:XX:XX')
  return text.length > max ? s + '…' : s
}

/** Zeile einer Aufrufliste: „at …“ (Java/Kotlin, auch eingerückt), „… 12 more“, nummerierter Rahmen (iOS „0   App …“, nativ auch mit Raute davor). */
const FRAME_LINE_RE = /^\s*(at\s|\.\.\.\s\d+\s(more|common)|#?\d+\s)/
/** Technische Wörter einer Meldung, die stehen bleiben: qualifizierte Namen (java.lang.String, org.json.JSONException),
 *  Objective-C-Selektoren (-[__NSCFString, objectForKey:]:) und Adressen (0x…). Alles andere kann Inhalt sein. */
const CODE_WORD_RE = /^(?:[[(<]*[A-Za-z_$][\w$]*(?:[.$][A-Za-z_$][\w$]*)+[\])>]*[:;,]?|[-+]\[[A-Za-z_]\w*|[A-Za-z_]\w*:\]:?|0x[0-9A-Fa-f]+[,;:]?)$/

/**
 * Meldungszeile einer Absturz-Notiz (erste Zeile, „Caused by: …“, „Suppressed: …“): Die Art (Klassenname) bleibt, vom
 * Meldungstext nur technische Wörter (CODE_WORD_RE); alles andere wird zu „…“. Grund: Meldungen zitieren oft Eingaben
 * ohne Anführungszeichen (org.json: „Value Herr Mueller … of type java.lang.String cannot be converted …“).
 */
export function sanitizeCrashMessage(line: string, max = 400): string {
  const m = /^(\s*(?:Caused by: |Suppressed: )?)([A-Za-z_$][\w$.]*)(:\s*(.*))?$/.exec(line)
  if (!m) return maskWords(line).slice(0, max)
  const rest = m[4] ?? ''
  const masked = rest ? ': ' + maskWords(rest) : m[3] ? ':' : ''
  return sanitizeErrorText(m[1] + m[2].slice(0, 200) + masked, max)
}

function maskWords(text: string): string {
  const out: string[] = []
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (CODE_WORD_RE.test(w)) out.push(w)
    else if (out[out.length - 1] !== '…') out.push('…')
  }
  return out.join(' ')
}

/**
 * Absturz-Notiz: Jede Zeile, die kein Rahmen der Aufrufliste ist (FRAME_LINE_RE), ist Meldung und wird entschärft
 * (sanitizeCrashMessage); Rahmen bleiben lesbar (sanitizeTrace). withStack = false: nur die erste Zeile, die
 * Kurzbeschreibung (Art und technische Wörter), ohne Aufrufliste (Stufe normal).
 */
export function sanitizeCrashText(raw: unknown, max: number, withStack = true): string {
  const lines = (typeof raw === 'string' ? raw : '').slice(0, max * 2).split('\n')
  if (!withStack) return sanitizeCrashMessage(lines[0] ?? '')
  const out = lines.map((line, i) => (i > 0 && FRAME_LINE_RE.test(line) ? sanitizeTrace(line, 500) : /^thread=/.test(line) ? line.replace(/[^\w=.:# -]/g, '').slice(0, 60) : sanitizeCrashMessage(line)))
  const s = out.join('\n')
  return s.length > max ? s.slice(0, max) + '…' : s
}

export type Rejection = 'event' | 'category' | 'key' | 'value'

/** Prüft ein Ereignis. null = zulässig, sonst der Grund der Ablehnung. */
export function rejectReason(cat: string, msg: string, data?: Record<string, unknown>): Rejection | null {
  if (!CATEGORIES.includes(cat as LogCategory)) return 'category'
  if (!EVENT_RE.test(msg)) return 'event'
  if (!data) return null
  for (const [k, v] of Object.entries(data)) {
    if (!DATA_KEYS.has(k)) return 'key'
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return 'value'
      continue
    }
    if (typeof v === 'boolean') continue
    if (typeof v !== 'string') return 'value'
    if (ERROR_TEXT_KEYS.has(k)) {
      if (cat !== 'error' && cat !== 'native') return 'value'
      continue // bereits durch sanitizeErrorText gelaufen (logError)
    }
    if (!CODE_RE.test(v)) return 'value'
  }
  return null
}

function normalizeRetention(days: number): number {
  return (RETENTION_DAYS as readonly number[]).includes(days) ? days : DEFAULT_RETENTION_DAYS
}

/** Einträge nach Alter und Obergrenze kürzen (pur). Im normalen Modus fallen erweiterte Einträge weg. */
export function prune(entries: LogEntry[], settings: LogSettings, now: number): LogEntry[] {
  if (!settings.enabled) return []
  const since = now - normalizeRetention(settings.retentionDays) * DAY_MS
  const kept = entries.filter((e) => e.t >= since && e.t <= now + DAY_MS && (settings.extended || !e.x))
  const max = settings.extended ? MAX_ENTRIES.extended : MAX_ENTRIES.normal
  return kept.length > max ? kept.slice(kept.length - max) : kept
}

/** Datei-Inhalt (JSON-Zeilen) lesen; kaputte Zeilen (z. B. halb geschrieben beim Absturz) fallen weg. */
export function parseLines(text: string): LogEntry[] {
  const out: LogEntry[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const e = JSON.parse(line) as LogEntry
      if (typeof e?.t === 'number' && typeof e.msg === 'string' && CATEGORIES.includes(e.cat)) out.push(e)
    } catch {
      /* angeschnittene Zeile */
    }
  }
  return out
}

const toLines = (entries: LogEntry[]): string => entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : '')

export interface LoggerDeps {
  store: LogStore
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (h: unknown) => void
}

export interface LogOptions {
  /** Nur im erweiterten Protokoll aufzeichnen. */
  extended?: boolean
  lvl?: LogLevel
}

export function createLogger(deps: LoggerDeps) {
  const now = deps.now ?? Date.now
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))

  let settings: LogSettings | null = null // null = Einstellungen noch nicht geladen
  let entries: LogEntry[] = []
  let pending: LogEntry[] = [] // noch nicht in der Datei
  let preConfig: LogEntry[] = []
  let timer: unknown = null
  let chain: Promise<void> = Promise.resolve() // Dateizugriffe nacheinander
  let rejected = 0
  const listeners = new Set<() => void>()

  const active = (): boolean => settings?.enabled === true
  const notify = (): void => listeners.forEach((fn) => fn())
  function queue(job: () => Promise<void>): Promise<void> {
    chain = chain.then(job).catch(() => {
      /* Speicher nicht verfügbar: Protokoll ist Hilfe, kein Muss */
    })
    return chain
  }

  function flush(): Promise<void> {
    if (timer != null) {
      clearTimer(timer)
      timer = null
    }
    if (!active() || !pending.length) return chain
    const batch = pending
    pending = []
    return queue(() => deps.store.append(toLines(batch)))
  }

  function rewrite(): Promise<void> {
    pending = []
    const snapshot = entries
    return queue(() => (snapshot.length ? deps.store.write(toLines(snapshot)) : deps.store.remove()))
  }

  function push(entry: LogEntry, immediate: boolean): void {
    if (!settings) {
      // Einstellungen noch nicht geladen: nur merken (Arbeitsspeicher), entschieden wird in configure().
      preConfig.push(entry)
      if (preConfig.length > PRE_CONFIG_MAX) preConfig.shift()
      return
    }
    if (!active()) return
    if (entry.x && !settings.extended) return
    entries.push(entry)
    const max = settings.extended ? MAX_ENTRIES.extended : MAX_ENTRIES.normal
    const since = now() - normalizeRetention(settings.retentionDays) * DAY_MS
    // Laufend aufräumen: über die Obergrenze (mit etwas Spiel) oder der älteste Eintrag ist abgelaufen -> neu schreiben.
    if (entries.length > max + 50 || (entries[0] && entries[0].t < since)) {
      entries = prune(entries, settings, now())
      void rewrite()
    } else {
      pending.push(entry)
      if (immediate) void flush()
      else if (timer == null) timer = setTimer(() => void flush(), FLUSH_MS)
    }
    notify()
  }

  /** Ereignis aufzeichnen. Wirft nie; Unzulässiges wird verworfen und gezählt. */
  function log(cat: LogCategory, msg: string, data?: Record<string, LogValue>, opts: LogOptions = {}): void {
    try {
      if (rejectReason(cat, msg, data)) {
        rejected++
        return
      }
      if (settings && !active()) return // aus: nichts, auch nicht im Arbeitsspeicher
      const entry: LogEntry = { t: now(), lvl: opts.lvl ?? (cat === 'error' ? 'error' : 'info'), cat, msg }
      if (data && Object.keys(data).length) entry.data = { ...data }
      if (opts.extended) entry.x = 1
      push(entry, entry.lvl === 'error')
    } catch {
      /* nie stören */
    }
  }

  /** Fehler (window.onerror, unhandledrejection, Vue): Name, bereinigte Meldung und gekürzter Stack. */
  function logError(source: string, err: unknown, extra?: Record<string, LogValue>): void {
    const e = err as { name?: unknown; message?: unknown; stack?: unknown } | null
    const name = typeof e?.name === 'string' && CODE_RE.test(e.name) ? e.name : typeof err
    const data: Record<string, LogValue> = {
      source: CODE_RE.test(source) ? source : 'other',
      errName: name.slice(0, 40),
      errMsg: sanitizeErrorText(e?.message ?? (typeof err === 'string' ? err : '')),
      ...extra,
    }
    if (typeof e?.stack === 'string') data.stack = sanitizeErrorText(e.stack.split('\n').slice(0, 12).join('\n'), 1500)
    log('error', 'uncaught', data, { lvl: 'error' })
  }

  /** Einstellungen übernehmen (beim Start nach dem Laden und bei jeder Änderung). */
  async function configure(next: LogSettings): Promise<void> {
    const before = settings
    settings = { enabled: next.enabled === true, extended: next.enabled === true && next.extended === true, retentionDays: normalizeRetention(next.retentionDays) }
    const early = preConfig
    preConfig = []
    if (!settings.enabled) {
      // Aus (oder ausgeschaltet): nichts behalten, Datei löschen.
      const had = entries.length > 0 || pending.length > 0 || before?.enabled === true || before === null
      entries = []
      pending = []
      if (timer != null) clearTimer(timer)
      timer = null
      if (had) await queue(() => deps.store.remove())
      notify()
      return
    }
    if (!before?.enabled) {
      // Erstes Einschalten bzw. Start mit Aufzeichnung: Datei lesen, aufräumen, Frühes anhängen.
      let stored: LogEntry[] = []
      await queue(async () => {
        stored = parseLines(await deps.store.read().catch(() => ''))
      })
      // Was während des Einlesens ankam (Fehler beim Start, erste Bridge-Ereignisse), liegt schon in entries und darf
      // nicht verloren gehen (Review 2026-12-12); rewrite() schreibt alles zusammen und leert pending.
      const meanwhile = entries
      entries = prune([...stored, ...early.filter((e) => settings!.extended || !e.x), ...meanwhile], settings, now())
      await rewrite()
    } else if (before.extended !== settings.extended || before.retentionDays !== settings.retentionDays) {
      const prunedEntries = prune(entries, settings, now())
      if (prunedEntries.length !== entries.length) {
        entries = prunedEntries
        await rewrite()
      }
    }
    notify()
  }

  /** Alles löschen (Knopf „Fehlerprotokoll löschen“). Die Aufzeichnung bleibt, wie sie eingestellt ist. */
  async function clear(): Promise<void> {
    entries = []
    pending = []
    preConfig = []
    await queue(() => deps.store.remove())
    notify()
  }

  return {
    log,
    logError,
    configure,
    clear,
    flush,
    /** Kopie der gespeicherten Einträge (für den Bericht). */
    entries: (): LogEntry[] => entries.slice(),
    count: (): number => entries.length,
    settings: (): LogSettings | null => (settings ? { ...settings } : null),
    /** Zahl der abgewiesenen Ereignisse (Tests, Wächter). */
    rejected: (): number => rejected,
    /** Nur für Tests und Anzeige: Wird gerade etwas behalten? */
    recording: active,
    onChange(fn: () => void): () => void {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** Wartet, bis alle Dateizugriffe durch sind (Tests). */
    idle: (): Promise<void> => chain,
  }
}

export type Logger = ReturnType<typeof createLogger>
