// bridgeTransport.ts — der eine Weg der App zur Bridge: WLAN oder Bluetooth, je nach Einstellung, immer mit
// Anmeldung, sobald dieses Handy mit der Bridge gekoppelt ist.
//
// Alle Pico-Composables holen ihren HttpAdapter hier (statt capacitorHttpAdapter direkt), damit picoClient
// unverändert über beide Wege läuft. Gewählt wird bei jedem Auftrag neu: Ein Wechsel in den Einstellungen
// gilt sofort. Über Bluetooth zeigt die Adresse auf "ble://bridge", die Basis-URL der WLAN-Bridge bleibt.
import { useStorage } from '@/storage/useStorage'
import { preferencesAdapter } from '@/storage/preferencesAdapter'
import { capacitorHttpAdapter } from './httpAdapter'
import { createAuthedAdapter } from './authedAdapter'
import { createPairingStore } from './bridgePairings'
import { createBleHttpAdapter } from './ble/bleHttp'
import { createPluginLink, listenFinder, pluginFinder, scanGate } from './ble/bleLink'
import { bleCandidates, listenForKnown, selectKnownDevice, type ListenResult } from './ble/knownDevices'
import type { LinkState } from './ble/linkCore'
import { App } from '@capacitor/app'
import type { HttpAdapter } from './picoTypes'
import { diag, diagLog, errorCode } from '@/diagnostics/diag'

export const BLE_BASE_URL = 'ble://bridge'

/** Ereignis der Bluetooth-Leitung: verbunden, von der App getrennt (own), von der Bridge getrennt bzw. verloren (remote). */
export type BleLinkEvent = 'connected' | 'own' | 'remote'

/** Eine beim Lauschen gerade gesehene Bridge: Der nächste Aufbau nimmt sie ohne zweite Suche. */
const SEEN_HINT_MS = 5000

let shared: ReturnType<typeof create> | null = null

function create() {
  const storage = useStorage()
  const pairings = createPairingStore(preferencesAdapter)
  const wlan = createAuthedAdapter(capacitorHttpAdapter, pairings)
  let lastDevice: string | null = null
  let seenHint: { id: string; at: number } | null = null
  const linkListeners = new Set<(ev: BleLinkEvent) => void>()
  const emit = (ev: BleLinkEvent): void => {
    // Fehlerprotokoll (nur wenn eingeschaltet): Zustand der Bluetooth-Leitung.
    diagLog('bridge', 'bleLink', { state: ev })
    for (const cb of [...linkListeners]) cb(ev)
  }
  const link = createPluginLink(() => storage.settings.bleDeviceId, {
    // „Meine Bridges“ zuerst, zuletzt genutzte vorne; die Systemauswahl nur, wenn keine erreichbar ist (Oberfläche).
    select: async () => {
      const hint = seenHint
      seenHint = null
      if (hint && Date.now() - hint.at < SEEN_HINT_MS && hint.id === storage.settings.bleDeviceId) return hint.id
      const known = await pairings.all().catch(() => [])
      // Über die Scan-Sperre: kein Lauschen nebenher und nie gleichzeitig mit der Suche beim Senden (scanGate.scan).
      const candidates = bleCandidates(storage.settings.bleDeviceId, known)
      const id = await scanGate.exclusive(() => scanGate.scan(() => selectKnownDevice(candidates, pluginFinder)))
      if (id && id !== storage.settings.bleDeviceId) {
        await storage.saveSettings({ bleDeviceId: id, bleDeviceName: known.find((p) => p.bleDeviceId === id)?.name ?? '' })
      }
      return id
    },
    // Andere Bridge als zuletzt: Kennung und Anmeldung neu erfragen.
    onConnected: (id) => {
      if (lastDevice !== null && lastDevice !== id) ble.forget()
      lastDevice = id
      emit('connected')
    },
  })
  const ble = createAuthedAdapter(createBleHttpAdapter(link), pairings, Date.now, { identity: () => ({ bleDeviceId: link.connected() ? link.device() : null }) })
  // Bridge abgezogen: Nach dem Einstecken hat sie eine neue Nonce; die Anmeldung holt sie dann gleich frisch.
  link.onDisconnect(() => {
    const remote = link.lastDisconnect() === 'remote'
    if (remote) ble.forget()
    emit(remote ? 'remote' : 'own')
  })
  const candidates = async (): Promise<string[]> => bleCandidates(storage.settings.bleDeviceId, await pairings.all().catch(() => []))
  /** Lauschen auf die bekannten Bridges, ohne zu verbinden. */
  const listen = async (ms: number, stop?: Promise<void>): Promise<ListenResult> => listenForKnown(await candidates(), ms, listenFinder, stop)
  /** Mit der gesehenen Bridge (id) bzw. wie sonst gewählt (null) verbinden. Eine andere bekannte Bridge wird dabei
   *  die gewählte (wie select). */
  const connectTo = async (id: string | null, o: { timeoutMs?: number } = {}): Promise<void> => {
    if (id && id !== storage.settings.bleDeviceId) {
      const known = await pairings.all().catch(() => [])
      await storage.saveSettings({ bleDeviceId: id, bleDeviceName: known.find((p) => p.bleDeviceId === id)?.name ?? '' })
    }
    seenHint = id ? { id, at: Date.now() } : null
    await link.ensure(o.timeoutMs ? { connectTimeoutMs: o.timeoutMs } : undefined)
  }
  // Erst im echten Hintergrund (iOS didEnterBackground, Android onPause: „pause“) die Bluetooth-Verbindung freigeben
  // und nicht neu verbinden; ein laufender Auftrag wird dabei nicht abgeschnitten (linkCore.suspend). NICHT auf
  // appStateChange: iOS meldet dort schon „inaktiv“ bei Kontrollzentrum, Mitteilungen oder Face ID, mitten im Senden.
  void App.addListener('pause', () => { void link.suspend() }).catch(() => {})
  void App.addListener('resume', () => { link.resume() }).catch(() => {})
  const pick = () => (storage.settings.bridgeTransport === 'ble' ? ble : wlan)
  // Über Bluetooth ist der Host-Teil der Adresse bedeutungslos: aus "http://10.10.10.1/type" wird "ble://bridge/type".
  const route = (url: string) => (storage.settings.bridgeTransport === 'ble' ? url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, BLE_BASE_URL) : url)
  const adapter: HttpAdapter = {
    get: (url, opts) => pick().get(route(url), opts),
    post: (url, body, opts) => pick().post(route(url), body, opts),
  }
  return {
    adapter,
    pairings,
    forget: () => { wlan.forget(); ble.forget() },
    release: () => link.release(),
    connected: () => link.connected(),
    lastDisconnect: () => link.lastDisconnect(),
    keepUntil: (t: number | null) => link.keepUntil(t),
    state: (): LinkState => link.state(),
    epoch: () => link.epoch(),
    lost: (epoch: number) => link.lost(epoch),
    missed: (epoch: number) => link.missed(epoch),
    onEvent: (cb: (ev: BleLinkEvent) => void) => {
      linkListeners.add(cb)
      return () => { linkListeners.delete(cb) }
    },
    candidates,
    listen,
    connectTo,
  }
}

function get() {
  if (!shared) shared = create()
  return shared
}

/** Pfad eines Auftrags an die Bridge als Code (/type, /health, …), ohne Abfrage und ohne Adresse. */
function bridgePath(url: string): string {
  const m = /^[a-z]+:\/\/[^/]+(\/[A-Za-z0-9/_-]{0,30})/.exec(url)
  return m ? m[1] : '/other'
}

let loggingAdapter: HttpAdapter | null = null

/**
 * Erweitertes Fehlerprotokoll: jeder Auftrag an die Bridge mit Weg, Pfad, Status, Dauer und Größe des Auftrags in Bytes
 * (bei Bluetooth die Grundlage der Paketgrößen). Nie der Inhalt: Beim Tippen ist er der Protokolltext.
 */
function withDiag(inner: () => HttpAdapter): HttpAdapter {
  // Nur messen, wenn das erweiterte Fehlerprotokoll läuft; sonst geht der Auftrag unverändert durch (kein Kodieren
  // des Protokolltexts nur für die Bytezahl).
  const logging = (): boolean => diag.recording() && diag.settings()?.extended === true
  const run = async (method: 'GET' | 'POST', url: string, call: () => Promise<{ status: number }>, bytes: number) => {
    const started = Date.now()
    const transport = url.startsWith(BLE_BASE_URL) ? 'ble' : 'wlan'
    try {
      const r = await call()
      diagLog('bridge', 'request', { method, path: bridgePath(url), transport, status: r.status, ms: Date.now() - started, bytes }, { extended: true })
      return r
    } catch (e) {
      diagLog('bridge', 'request', { method, path: bridgePath(url), transport, status: 0, code: errorCode(e), ms: Date.now() - started, bytes }, { extended: true, lvl: 'warn' })
      throw e
    }
  }
  return {
    get: (url, opts) => (logging() ? (run('GET', url, () => inner().get(url, opts), 0) as ReturnType<HttpAdapter['get']>) : inner().get(url, opts)),
    post: (url, body, opts) => {
      if (!logging()) return inner().post(url, body, opts)
      let bytes = 0
      try {
        bytes = new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body) ?? '').length
      } catch {
        bytes = 0
      }
      return run('POST', url, () => inner().post(url, body, opts), bytes) as ReturnType<HttpAdapter['post']>
    },
  }
}

/** HttpAdapter für alle Aufträge an die Bridge (WLAN oder Bluetooth, mit Anmeldung). */
export function bridgeHttpAdapter(): HttpAdapter {
  if (!loggingAdapter) loggingAdapter = withDiag(() => get().adapter)
  return loggingAdapter
}

/** Gekoppelte Bridges dieses Handys. */
export function bridgePairings() {
  return get().pairings
}

/** Besteht gerade eine Bluetooth-Verbindung zur gewählten Bridge? */
export function bleLinkConnected(): boolean {
  return get().connected()
}

/** Grund der letzten Bluetooth-Trennung: 'own' (die App), 'remote' (die Bridge/der Funk), null (keine). */
export function bleLinkLastDisconnect(): 'own' | 'remote' | null {
  return get().lastDisconnect()
}

/** Bluetooth-Verbindung zur Bridge trennen (Wechsel auf WLAN, andere Bridge gewählt). */
export function releaseBleLink(): Promise<void> {
  return get().release()
}

/** Bluetooth-Verbindung während des Tippens halten (kalkulierte Tippzeit + 120 s, typingKeepAlive.ts); WLAN: ohne Wirkung. */
export function keepBridgeLinkUntil(t: number | null): void {
  get().keepUntil(t)
}

/** Nach dem Koppeln oder Wechsel des Wegs: Sitzungen (Bridge-Kennung, Nonce) neu aufbauen. */
export function forgetBridgeSessions(): void {
  get().forget()
}

/** Zustand der Bluetooth-Leitung (linkCore.ts). */
export function bleLinkState(): LinkState {
  return get().state()
}

/** Generation der Bluetooth-Leitung; gehört eine ausbleibende Antwort noch zu ihr? */
export function bleLinkEpoch(): number {
  return get().epoch()
}

/** Die Bridge antwortet auf der stehenden Leitung nicht mehr: als verloren abbauen (wie abgezogen). Sofort, ohne
 *  zweiten Versuch; nur beim Senden, das danach selbst neu verbindet (ble/bleSend.ts). */
export function bleLinkLost(epoch: number): void {
  get().lost(epoch)
}

/** Eine Antwort blieb aus (Herzschlag, Prüfung, Fortschritt). Verloren erst bei der zweiten in Folge auf derselben
 *  Leitung (Maintainer 2026-12-08, linkCore.missed). Rückgabe: ob die Leitung jetzt als verloren gilt. */
export function bleLinkMissed(epoch: number): boolean {
  return get().missed(epoch)
}

/** Ereignisse der Bluetooth-Leitung (verbunden, eigene Trennung, Trennung durch die Bridge). Rückgabe meldet ab. */
export function onBleLinkEvent(cb: (ev: BleLinkEvent) => void): () => void {
  return get().onEvent(cb)
}

/** Lauschen im Einsatz und auf der Seite Bridge: weicht jeder anderen Suche und jedem Verbinden (null). */
export function bleListenQuietly(ms: number): Promise<ListenResult | null> {
  return scanGate.listen((stop) => get().listen(ms, stop))
}

/** Laufendes Lauschen sofort stoppen (Hintergrund, anderer Tab). */
export function bleStopListening(): Promise<void> {
  return scanGate.preempt()
}

/** Läuft gerade eine Suche oder ein Senden, das das Funkteil für sich braucht? */
export function bleScanBusy(): boolean {
  return scanGate.busy()
}

/** Exklusiv lauschen und verbinden (Senden, „Bridge suchen“ im Verbinden-Fenster): kein Lauschen nebenher.
 *  stop beendet das Lauschen vorzeitig (Fenster geschlossen). */
export function bleSendExclusive<T>(fn: (o: { listen: (ms: number) => Promise<ListenResult>; connectTo: (id: string | null, c: { timeoutMs?: number }) => Promise<void> }) => Promise<T>, stop?: Promise<void>): Promise<T> {
  const s = get()
  return scanGate.exclusive(() => fn({ listen: (ms) => scanGate.scan(() => s.listen(ms, stop)), connectTo: s.connectTo }))
}
