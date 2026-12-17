// bridgeWifiJoin.ts — reine Logik hinter „Mit Bridge-WLAN verbinden“ (testbar, ohne Capacitor).
//
// Das native Plugin (bridgeWifi.ts) bittet das System, das Handy mit dem WLAN der Bridge zu verbinden.
// Hier wird nur zugeordnet: Was hat das System geantwortet, und ist die Bridge danach wirklich erreichbar?
// „Verbunden“ heißt erst, wenn die Bridge antwortet; die Antwort des Systems allein reicht dafür nicht
// (iOS meldet auch dann Erfolg, wenn kein passendes WLAN in Reichweite war).

/** Das WLAN jeder Bridge heißt „ResQDocs-<ID>“. Die ID kennt die App erst nach der ersten Verbindung. */
export const BRIDGE_WIFI_PREFIX = 'ResQDocs-'
/** Für alle Bridges gleich und bewusst öffentlich (steht auch in der Anleitung). Kein Einsatzinhalt. */
export const BRIDGE_WIFI_PASSWORD = 'resqdocs2026'

export type BridgeWifiResult =
  | { status: 'connected' }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string }

export interface NativeJoinReply {
  status?: string
  detail?: string
}
export interface NativeWifiStatus {
  supported?: boolean
  held?: boolean
  /** Android: Build.VERSION.SDK_INT (für Bluetooth zur Bridge, ble/bleSupport.ts) */
  sdkInt?: number
}
export interface BridgeWifiNative {
  join(options: { ssidPrefix: string; passphrase: string; ssid?: string; bssid?: string; timeout?: boolean }): Promise<NativeJoinReply>
  leave(): Promise<void>
  status(): Promise<NativeWifiStatus>
  /** Nur Android (BridgeWifiPlugin.kt): WLAN im Handy speichern, Android fragt mit eigenem Fenster. */
  save?(options: { ssid: string; passphrase: string }): Promise<NativeJoinReply>
}

/** „Im Handy speichern“: Ergebnis für die Oberfläche. */
export type WifiSaveStatus = 'saved' | 'exists' | 'cancelled' | 'failed' | 'unsupported'

/** Android ab 11 (API 30) kann ein WLAN mit Rückfrage des Systems speichern; iOS speichert beim Verbinden selbst. */
export function canSaveInSystem(platform: string, sdkInt: number | null): boolean {
  return platform === 'android' && (sdkInt ?? 0) >= 30
}

/** WLAN der Bridge im Handy speichern. Gespeichert oder schon vorhanden: remember(ssid). Wirft nicht. */
export async function saveBridgeWifiWith(d: {
  platform: string
  sdkInt: number | null
  ssid: string
  native: Pick<BridgeWifiNative, 'save'>
  remember: (ssid: string) => void
}): Promise<WifiSaveStatus> {
  if (!canSaveInSystem(d.platform, d.sdkInt) || !d.native.save) return 'unsupported'
  if (!d.ssid.startsWith(BRIDGE_WIFI_PREFIX) || d.ssid.length <= BRIDGE_WIFI_PREFIX.length) return 'failed'
  let status: string | undefined
  try {
    status = (await d.native.save({ ssid: d.ssid, passphrase: BRIDGE_WIFI_PASSWORD })).status
  } catch {
    return 'failed'
  }
  const s: WifiSaveStatus = status === 'saved' || status === 'exists' || status === 'cancelled' || status === 'unsupported' ? status : 'failed'
  if (s === 'saved' || s === 'exists') d.remember(d.ssid)
  return s
}

/** Eine Bridge, mit der dieses Handy schon verbunden war: WLAN-Name und Adresse (BSSID, ab Firmware mit
 *  „bssid“ in GET /status). Kein Einsatzinhalt. */
export interface KnownBridge {
  ssid: string
  bssid: string
}
const BSSID = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/

/** Aus GET /status eine merkbare Bridge machen; null, wenn Name oder Adresse fehlen oder nicht passen. */
export function knownBridgeFrom(status: { name?: unknown; bssid?: unknown } | null | undefined): KnownBridge | null {
  const ssid = typeof status?.name === 'string' ? status.name : ''
  const bssid = typeof status?.bssid === 'string' ? status.bssid.toLowerCase() : ''
  if (!ssid.startsWith(BRIDGE_WIFI_PREFIX) || ssid.length <= BRIDGE_WIFI_PREFIX.length || !BSSID.test(bssid)) return null
  if (bssid === '00:00:00:00:00:00' || bssid === '02:00:00:00:00:00') return null
  return { ssid, bssid }
}

/**
 * Bekannte Bridges für den gezielten Beitritt, in der Reihenfolge der Kopplungsliste (zuletzt genutzte zuerst;
 * „meine Bridges“: alle verwalteten plus die zwei zuletzt als Gast genutzten, bridgePairings.ts), dahinter die zuletzt
 * verbundene ungekoppelte Bridge. Ohne gültige BSSID (z. B. ältere Firmware) kein gezieltes Ziel. Doppelte nach BSSID.
 */
export function wifiCandidates(known: { name: string; bssid?: string }[], last: KnownBridge | null): KnownBridge[] {
  const out: KnownBridge[] = []
  for (const k of [...known.map((p) => knownBridgeFrom({ name: p.name, bssid: p.bssid })), last]) {
    if (k && !out.some((o) => o.bssid === k.bssid)) out.push(k)
  }
  return out
}

/** Ist die gemerkte zuletzt verbundene Bridge diese (nach BSSID, ohne BSSID nach Name)? Für „nur im Handy entfernen“. */
export function isSameKnownBridge(known: KnownBridge | null, b: { name: string; bssid?: string }): boolean {
  if (!known) return false
  return b.bssid ? known.bssid === b.bssid.toLowerCase() : !!b.name && known.ssid === b.name
}

/** Zustimmung des Systems gilt je Name UND Adresse (Android merkt sie sich so; Umbenennen ändert den Namen). */
export function approvalKey(b: KnownBridge): string {
  return `${b.ssid}|${b.bssid}`
}

/** Android: so viele bekannte Bridges höchstens gezielt anfragen (je bis 8 s), dann die Auswahl des Systems. */
export const MAX_EXACT_ANDROID = 2

export interface JoinDeps {
  /** Capacitor.getPlatform(): 'ios' | 'android' | 'web' */
  platform: string
  native: BridgeWifiNative
  /** Bekannte Bridges, bevorzugte zuerst (wifiCandidates). Android fragt sie gezielt an und verbindet ohne
   *  Auswahlfenster, iOS fragt genau dieses Netz an (Maintainer 2026-12-08: „meine Bridges“). */
  candidates?: () => KnownBridge[] | Promise<KnownBridge[]>
  /** Nach einer Verbindung: GET /status lesen, die Bridge merken und zurückgeben (null: ältere Firmware o. Ä.). */
  remember?: () => Promise<KnownBridge | null>
  /** Hat diese App genau dieses Netz (Name + Adresse) schon einmal verbunden? Android fragt nur solche gezielt an:
   *  Für ein nie gewähltes Netz zeigt Android eine Rückfrage, die ohne Bridge in Reichweite ewig offen bliebe. */
  approved?: (b: KnownBridge) => boolean
  /** Verbunden (gezielt oder über die Auswahl des Systems): für die nächsten Male merken. */
  markApproved?: (b: KnownBridge) => void
  /** „Andere Bridge wählen“: gleich die Auswahl des Systems, keine bekannte Bridge vorziehen. */
  choose?: boolean
  /** Genau diese Bridge, ohne Zeitlimit und ohne Auswahl als Rückfall: nach dem Umbenennen in der App (neuer Name,
   *  dieselbe Adresse). Das System fragt für den neuen Namen ggf. einmal nach; die Bridge steht gerade daneben. */
  target?: KnownBridge
  /** Nur bekannte Bridges, ohne Auswahl des Systems als Rückfall (Verbinden beim Öffnen des Fensters, ohne Tipp):
   *  keine erreichbar = „cancelled“, das Fenster wartet dann auf den Knopf. */
  onlyKnown?: boolean
  /** Erreichbarkeit der Bridge prüfen (useBridgeConnection.check). */
  check: (force: boolean) => Promise<boolean>
  wait: (ms: number) => Promise<void>
  now: () => number
}

/** Nach dem Beitritt braucht das Handy einen Moment für seine Adresse: so lange wird die Bridge gefragt. */
export const JOIN_WAIT_MS = 8000
export const JOIN_CHECK_PAUSE_MS = 800

export const MSG_WIFI_OFF = 'WLAN ist aus. Bitte einschalten.'
export const MSG_NO_BRIDGE = 'Die Bridge antwortet nicht. Steckt sie im Zielgerät?'
export const MSG_FAILED = 'Hat nicht geklappt. Bitte von Hand verbinden.'
/** iOS findet kein WLAN mit dem Namensanfang und meldet dann nur „unknown“ (am Gerät beobachtet, ohne Bridge). */
export const MSG_NO_WIFI_FOUND = 'Kein Bridge-WLAN gefunden. Steckt die Bridge im Zielgerät?'

/**
 * Die bevorzugte bekannte Bridge wurde nicht verbunden (Rückfrage abgebrochen, nicht in Reichweite, antwortet nicht).
 * Der Knopf sucht danach jede Bridge in der Nähe statt noch einmal nur diese (Maintainer 2026-12-12: „Ich will ja
 * trotzdem die Flexibilität haben, im Zweifel mit allen zu können“); eine fremde Bridge koppelt man danach am Knopf.
 */
export function knownMissedMessage(name: string): string {
  const wer = name.startsWith(BRIDGE_WIFI_PREFIX) && name.length > BRIDGE_WIFI_PREFIX.length ? name : 'Deine Bridge'
  return `${wer} ist nicht verbunden. Mit einer anderen Bridge geht es auch: suchen und danach mit ihrem Knopf koppeln.`
}

export function isNativePlatform(platform: string): boolean {
  return platform === 'ios' || platform === 'android'
}

/** Capacitor meldet ein fehlendes Plugin mit dem Code UNIMPLEMENTED (ältere App-Hülle, Browser). */
function isUnimplemented(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'UNIMPLEMENTED'
}

/** Fehlertext für die Anzeige; der kurze Systemcode in Klammern hilft bei der Fehlersuche am Gerät. */
export function failedMessage(detail?: string): string {
  const code = (detail ?? '').trim().slice(0, 40)
  return code ? `${MSG_FAILED} (${code})` : MSG_FAILED
}

async function bridgeAnswers(deps: JoinDeps): Promise<boolean> {
  const start = deps.now()
  for (;;) {
    if (await deps.check(true)) return true
    if (deps.now() - start >= JOIN_WAIT_MS) return false
    await deps.wait(JOIN_CHECK_PAUSE_MS)
  }
}

/** Beitritt anstoßen und das Ergebnis zuordnen. Wirft nicht. */
export async function joinBridgeWifiWith(deps: JoinDeps): Promise<BridgeWifiResult> {
  if (!isNativePlatform(deps.platform)) return { status: 'unsupported' }
  const base = { ssidPrefix: BRIDGE_WIFI_PREFIX, passphrase: BRIDGE_WIFI_PASSWORD }
  /** Die Bridge antwortet: merken (für das nächste Mal ohne Auswahl), dann „verbunden“. */
  const connected = async (): Promise<BridgeWifiResult> => {
    try {
      const b = (await deps.remember?.()) ?? null
      if (b) deps.markApproved?.(b)
    } catch {
      /* Merken ist nur Komfort: ältere Firmware ohne „bssid“, Netzfehler */
    }
    return { status: 'connected' }
  }
  // Bekannte Bridges zuerst („meine Bridges“, zuletzt genutzte vorne), die Auswahl des Systems nur als Rückfall:
  //   Android: gezielt (Name + BSSID, mit Zeitlimit) nur Netze, die diese App schon verbunden hat; dann verbindet
  //            Android ohne Auswahlfenster. Ein nie gewähltes Netz bekäme eine Rückfrage, die ohne Bridge ewig offen
  //            bliebe: dafür gleich die Auswahl. Nicht da („notFound“): die nächste, dann die Auswahl.
  //   iOS:     genau das Netz der zuletzt genutzten Bridge (iOS fragt je Netz einmal); nicht da oder antwortet nicht:
  //            per Namensanfang.
  let reply: NativeJoinReply | null = null
  try {
    if (deps.target) {
      reply = await deps.native.join({ ...base, ssid: deps.target.ssid, ...(deps.platform === 'android' ? { bssid: deps.target.bssid } : {}) })
      // Noch nicht wieder da (Neustart dauert länger): später, ohne Auswahl des Systems.
      if (reply?.status === 'notFound') return { status: 'cancelled' }
    }
    const known = deps.target || deps.choose ? [] : ((await deps.candidates?.()) ?? [])
    if (deps.platform === 'android') {
      for (const k of known.filter((b) => deps.approved?.(b) === true).slice(0, MAX_EXACT_ANDROID)) {
        const r = await deps.native.join({ ...base, ssid: k.ssid, bssid: k.bssid, timeout: true })
        if (r?.status === 'notFound') continue
        reply = r
        break
      }
    } else if (known[0]) {
      const r = await deps.native.join({ ...base, ssid: known[0].ssid })
      if (r?.status === 'cancelled') return { status: 'cancelled' }
      if ((r?.status === 'applied' || r?.status === 'connected') && (await bridgeAnswers(deps))) return await connected()
    }
    if (!reply && (deps.onlyKnown || deps.target)) return { status: 'cancelled' }
    if (!reply) reply = await deps.native.join(base)
  } catch (error) {
    return isUnimplemented(error) ? { status: 'unsupported' } : { status: 'error', message: MSG_FAILED }
  }
  switch (reply?.status) {
    case 'unsupported':
      return { status: 'unsupported' }
    case 'cancelled':
      return { status: 'cancelled' }
    case 'wifiOff':
      return { status: 'error', message: MSG_WIFI_OFF }
    case 'connected': // Android: das Netz steht
    case 'applied': {
      // iOS: Konfiguration angenommen, das Netz steht vielleicht
      if (!(await bridgeAnswers(deps))) return { status: 'error', message: MSG_NO_BRIDGE }
      return await connected()
    }
    default:
      // iOS sucht bei einem Namensanfang erst nach einem passenden Netz. Findet es keins, kommt ohne Rückfrage
      // der Fehler „unknown“: Das ist der Normalfall „Bridge nicht eingesteckt“ und bekommt einen klaren Satz.
      if (deps.platform === 'ios' && reply?.status === 'failed' && reply.detail === 'unknown') return { status: 'error', message: MSG_NO_WIFI_FOUND }
      return { status: 'error', message: failedMessage(reply?.detail) }
  }
}

/** Kann dieses Gerät direkt beitreten, und hält die App gerade das Bridge-WLAN? Wirft nicht. */
export async function wifiStatusWith(platform: string, native: BridgeWifiNative): Promise<{ supported: boolean; held: boolean; sdkInt: number | null }> {
  if (!isNativePlatform(platform)) return { supported: false, held: false, sdkInt: null }
  try {
    const s = await native.status()
    return { supported: s?.supported === true, held: s?.held === true, sdkInt: typeof s?.sdkInt === 'number' ? s.sdkInt : null }
  } catch {
    return { supported: false, held: false, sdkInt: null }
  }
}
