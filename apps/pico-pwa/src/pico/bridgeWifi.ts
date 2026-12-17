// bridgeWifi.ts — „Mit Bridge-WLAN verbinden“: das Handy tritt dem WLAN der Bridge direkt aus der App bei.
//
// Eigenes Mini-Plugin ResQBridgeWifi (android/.../BridgeWifiPlugin.kt, ios/App/App/BridgeWifiPlugin.swift),
// kein Fremdpaket: Die geprüften Capacitor-Plugins verlangen alle die Standortberechtigung, dieser Weg nicht.
//   iOS:     das System fragt einmal nach und merkt sich das Netz (NEHotspotConfiguration, Präfix „ResQDocs-“).
//   Android: ab Android 10 zeigt das System die passenden Netze zur Auswahl (WifiNetworkSpecifier). Das Netz
//            gehört dann nur dieser App. Solange sie es hält, läuft ihr ganzer Netzverkehr darüber, und das
//            Bridge-WLAN hat kein Internet. „Bridge-WLAN trennen“ (leave) gibt es wieder frei, sonst das
//            Ende der App oder das Verschwinden des Netzes.
// Im Browser und auf älteren Geräten gibt es den Weg nicht: „unsupported“, die Oberfläche zeigt dann nur
// „Von Hand verbinden“. Die Zuordnung der Ergebnisse steht in bridgeWifiJoin.ts (rein, getestet).
import { computed, ref } from 'vue'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useBridgeConnection } from './useBridgeConnection'
import { useStorage } from '@/storage/useStorage'
import { capacitorHttpAdapter } from './httpAdapter'
import { createPicoClient } from './picoClient'
import { approvalKey, BRIDGE_WIFI_PREFIX, canSaveInSystem, isSameKnownBridge, joinBridgeWifiWith, knownBridgeFrom, saveBridgeWifiWith, wifiCandidates, wifiStatusWith, type BridgeWifiNative, type BridgeWifiResult, type KnownBridge, type WifiSaveStatus } from './bridgeWifiJoin'
import { bridgePairings, forgetBridgeSessions } from './bridgeTransport'

// Bekannte Bridges für den gezielten Beitritt: „meine Bridges“ aus der Kopplungsliste (alle verwalteten plus die
// zwei zuletzt als Gast genutzten, zuletzt genutzte zuerst), dahinter die zuletzt verbundene ungekoppelte Bridge
// (WLAN-Name + BSSID) aus diesem Speicher. Nur Geräte-Komfort, kein Einsatzinhalt; fehlt er, fragt die App wie bisher.
const KNOWN_KEY = 'resqdocs.bridgeWifi.known'
function readKnown(): KnownBridge | null {
  try {
    return knownBridgeFrom(JSON.parse(localStorage.getItem(KNOWN_KEY) ?? 'null') as { name?: unknown; bssid?: unknown } | null)
  } catch {
    return null
  }
}
// Netze (Name|BSSID), die diese App schon einmal verbunden hat. Android fragt nur sie gezielt (mit Zeitlimit) an; für
// ein nie gewähltes Netz zeigt Android eine Rückfrage, die ohne Bridge in Reichweite ewig offen bliebe
// (BridgeWifiPlugin.kt). Je Name UND Adresse: Nach dem Umbenennen gilt die Bridge als neu (wie bei Android).
const APPROVED_KEY = 'resqdocs.bridgeWifi.approved'
function readApproved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(APPROVED_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.includes('|')) : []
  } catch {
    return []
  }
}
function markApproved(b: KnownBridge): void {
  try {
    const key = approvalKey(b)
    const list = [key, ...readApproved().filter((k) => k !== key)].slice(0, 12)
    localStorage.setItem(APPROVED_KEY, JSON.stringify(list))
  } catch {
    /* privater Modus o. Ä.: dann eben mit Auswahlfenster */
  }
}

// Name der zuletzt per WLAN verbundenen Bridge, auch ohne BSSID (Firmware vor 0.6.0): Die Karte „Deine Bridge“ nennt sie,
// statt „Noch keine Bridge“ (Build 43). Nur Geräte-Komfort, kein Einsatzinhalt.
const LAST_NAME_KEY = 'resqdocs.bridgeWifi.lastName'
/** WLAN-Name der zuletzt verbundenen Bridge, sonst leer. */
export function lastWifiBridgeName(): string {
  try {
    const v = localStorage.getItem(LAST_NAME_KEY) ?? ''
    const name = v.startsWith(BRIDGE_WIFI_PREFIX) ? v : readKnown()?.ssid ?? ''
    return readForgotten().includes(name) ? '' : name
  } catch {
    return ''
  }
}
// Abgegebene oder entfernte Bridges (Name vorher und neuer Name): Die Karte „Deine Bridge“ nennt sie nicht mehr, auch
// nicht nach einem Neustart der App (Maintainer 2026-12-16: abgegebene Bridge stand weiter da). Vorher galt das nur für
// die Sitzung. Wer sich später bewusst wieder mit ihr verbindet (Beitritt), holt sie zurück (unforgetWifiBridgeName).
const FORGOTTEN_KEY = 'resqdocs.bridgeWifi.forgotten'
function readForgotten(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FORGOTTEN_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.startsWith(BRIDGE_WIFI_PREFIX)) : []
  } catch {
    return []
  }
}
function writeForgotten(list: string[]): void {
  try {
    localStorage.setItem(FORGOTTEN_KEY, JSON.stringify(list.slice(0, 20)))
  } catch {
    /* privater Modus o. Ä. */
  }
}
export function ignoreWifiBridgeNames(names: string[]): void {
  const add = names.filter((n) => n && n.startsWith(BRIDGE_WIFI_PREFIX))
  if (!add.length) return
  writeForgotten([...add, ...readForgotten().filter((n) => !add.includes(n))])
  try {
    const last = localStorage.getItem(LAST_NAME_KEY)
    if (last && add.includes(last)) localStorage.removeItem(LAST_NAME_KEY)
    const k = readKnown()
    if (k && add.includes(k.ssid)) localStorage.removeItem(KNOWN_KEY)
  } catch {
    /* privater Modus o. Ä. */
  }
}
/** Bewusst wieder verbunden: Die Bridge darf wieder als zuletzt verbundene gelten. */
export function unforgetWifiBridgeName(name: string): void {
  const list = readForgotten()
  if (list.includes(name)) writeForgotten(list.filter((n) => n !== name))
}

/** Antwortende WLAN-Bridge merken (Name „ResQDocs-…“). Abgegebene Bridges nicht. */
export function rememberWifiBridgeName(name: string): void {
  if (!name.startsWith(BRIDGE_WIFI_PREFIX) || name.length <= BRIDGE_WIFI_PREFIX.length) return
  if (readForgotten().includes(name)) return
  try {
    localStorage.setItem(LAST_NAME_KEY, name)
  } catch {
    /* privater Modus o. Ä.: dann eben ohne Namen */
  }
}

/**
 * Bridge in der App umbenannt (POST /config): Den neuen Namen sofort überall übernehmen, wo das Handy die Bridge kennt
 * („meine Bridges“, zuletzt verbundene Bridge), sonst sucht es weiter das alte WLAN (Maintainer 2026-12-16: Kollegin
 * benennt um, Handy verbindet sich weiter mit dem alten Namen). Die Adresse (BSSID) bleibt beim Umbenennen gleich.
 * Gibt die Bridge mit neuem Namen zurück, wenn ihre Adresse bekannt ist (für den gezielten Beitritt).
 */
export async function adoptBridgeRename(oldName: string, newName: string): Promise<KnownBridge | null> {
  if (!oldName || !newName || oldName === newName) return null
  let bssid = ''
  const pairings = bridgePairings()
  for (const p of await pairings.all().catch(() => [])) {
    if (p.name !== oldName) continue
    bssid ||= p.bssid ?? ''
    await pairings.update(p.bridgeId, { name: newName }).catch(() => {})
  }
  const k = readKnown()
  if (k && k.ssid === oldName) {
    bssid ||= k.bssid
    writeKnown({ ssid: newName, bssid: k.bssid })
  }
  try {
    if (localStorage.getItem(LAST_NAME_KEY) === oldName) localStorage.setItem(LAST_NAME_KEY, newName)
  } catch {
    /* privater Modus o. Ä. */
  }
  return knownBridgeFrom({ name: newName, bssid })
}

/** Karte „Deine Bridge“: die nur gemerkte, ungekoppelte Bridge nicht mehr anzeigen („Nicht mehr anzeigen“). */
export function forgetLastWifiBridge(): void {
  const name = lastWifiBridgeName()
  if (name) forgetKnownWifiBridge({ name, bssid: readKnown()?.ssid === name ? readKnown()?.bssid : undefined })
}

/** Bridge nur im Handy entfernt: War sie die zuletzt verbundene ungekoppelte, wird sie beim Beitritt nicht mehr vorgezogen. */
export function forgetKnownWifiBridge(b: { name: string; bssid?: string }): void {
  if (b.name) ignoreWifiBridgeNames([b.name])
  try {
    if (b.name && localStorage.getItem(LAST_NAME_KEY) === b.name) localStorage.removeItem(LAST_NAME_KEY)
    if (isSameKnownBridge(readKnown(), b)) localStorage.removeItem(KNOWN_KEY)
  } catch {
    /* privater Modus o. Ä.: nichts gemerkt */
  }
}

function writeKnown(b: KnownBridge): void {
  try {
    localStorage.setItem(KNOWN_KEY, JSON.stringify({ name: b.ssid, bssid: b.bssid }))
  } catch {
    /* privater Modus o. Ä.: dann eben mit Auswahlfenster */
  }
}

// WLAN-Namen, die diese App über „Im Handy speichern“ in Android gespeichert hat (Android meldet nur dann, ob es das Netz
// schon kennt). Nur Anzeige „Gespeichert“; nach dem Umbenennen fehlt der neue Name hier, die Zeile bietet es wieder an.
const SAVED_KEY = 'resqdocs.bridgeWifi.savedInSystem'
function readSaved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
const savedNames = ref<string[]>(readSaved())
function markSaved(ssid: string): void {
  savedNames.value = [ssid, ...savedNames.value.filter((s) => s !== ssid)].slice(0, 12)
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(savedNames.value))
  } catch {
    /* privater Modus o. Ä.: Anzeige gilt dann nur bis zum Neustart */
  }
}

interface ResQBridgeWifiPlugin extends BridgeWifiNative {
  addListener(event: 'change', listener: (state: { held: boolean }) => void): Promise<PluginListenerHandle>
}

const ResQBridgeWifi = registerPlugin<ResQBridgeWifiPlugin>('ResQBridgeWifi')
const platform = Capacitor.getPlatform()

// Modul-State (Singleton): Dialog im Einsatz und Einstellungen → Bridge zeigen denselben Stand.
/** Kann dieses Gerät direkt beitreten? null = noch nicht gefragt. */
const supported = ref<boolean | null>(null)
/** Die App hält das Bridge-WLAN (Android: gebunden, iOS: als bekanntes Netz gemerkt). */
const held = ref(false)
/** Android-Version (API), null = unbekannt/iOS. Für Bluetooth zur Bridge (ble/bleSupport.ts). */
const sdkInt = ref<number | null>(null)
const joining = ref(false)
let listening = false

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function refresh(): Promise<void> {
  const s = await wifiStatusWith(platform, ResQBridgeWifi)
  supported.value = s.supported
  held.value = s.held
  sdkInt.value = s.sdkInt
}

function listen(): void {
  if (listening || !Capacitor.isNativePlatform()) return
  listening = true
  // Android meldet, wenn die Bindung entsteht oder wegfällt (Bridge abgezogen, außer Reichweite).
  void ResQBridgeWifi.addListener('change', (state) => {
    held.value = state.held === true
  }).catch(() => {
    listening = false
  })
}

export function useBridgeWifi() {
  const { check } = useBridgeConnection()
  const storage = useStorage()
  const client = createPicoClient(capacitorHttpAdapter, () => storage.settings.picoBaseUrl)

  /** Beitritt anstoßen: bekannte Bridges zuerst, die Auswahl des Systems als Rückfall (o.choose: gleich die Auswahl,
   *  „Andere Bridge wählen“; o.onlyKnown: ohne Auswahl als Rückfall). Danach wird sofort geprüft, ob die Bridge
   *  antwortet. Wirft nicht. */
  async function joinBridgeWifi(o: { choose?: boolean; onlyKnown?: boolean; target?: KnownBridge } = {}): Promise<BridgeWifiResult> {
    if (joining.value) return { status: 'cancelled' }
    joining.value = true
    try {
      listen()
      const result = await joinBridgeWifiWith({
        platform,
        native: ResQBridgeWifi,
        check,
        wait,
        now: Date.now,
        choose: o.choose === true,
        onlyKnown: o.onlyKnown === true,
        target: o.target,
        candidates: async () => wifiCandidates(await bridgePairings().all().catch(() => []), readKnown()),
        approved: (b) => readApproved().includes(approvalKey(b)),
        markApproved,
        remember: async () => {
          const b = knownBridgeFrom(await client.status())
          if (b) {
            unforgetWifiBridgeName(b.ssid)
            writeKnown(b)
          }
          return b
        },
      })
      await refresh()
      // Unter 10.10.10.1 kann jetzt eine andere Bridge antworten: Kennung und Anmeldung neu erfragen.
      if (result.status === 'connected') forgetBridgeSessions()
      return result
    } finally {
      joining.value = false
    }
  }

  /** Bridge-WLAN wieder freigeben; die Anzeige der Verbindung zieht sofort nach. Wirft nicht. */
  async function leaveBridgeWifi(): Promise<void> {
    try {
      await ResQBridgeWifi.leave()
    } catch {
      /* nur nativ verfügbar */
    }
    await refresh()
    await check(true)
  }

  if (supported.value === null) void refresh()
  listen()

  /** Gibt es eine bekannte Bridge, die ohne Auswahlfenster verbunden werden kann (Android: schon einmal verbunden;
   *  iOS: bekannt, iOS fragt je Netz höchstens einmal)? Dann verbindet das Verbinden-Fenster beim Öffnen gleich. */
  async function knownWithoutChooser(): Promise<boolean> {
    const c = wifiCandidates(await bridgePairings().all().catch(() => []), readKnown())
    if (platform === 'android') return c.some((b) => readApproved().includes(approvalKey(b)))
    return platform === 'ios' && c.length > 0
  }

  /** WLAN-Name der Bridge, die der Beitritt zuerst versucht (bevorzugte bekannte), sonst leer. */
  async function preferredBridgeName(): Promise<string> {
    return wifiCandidates(await bridgePairings().all().catch(() => []), readKnown())[0]?.ssid ?? ''
  }

  /** Android ab 11: Bridge-WLAN im Handy speichern (Rückfrage des Systems). */
  const canSave = computed(() => canSaveInSystem(platform, sdkInt.value))
  /** Hat diese App das WLAN mit diesem Namen schon im Handy gespeichert? */
  const savedInSystem = (ssid: string): boolean => savedNames.value.includes(ssid)
  async function saveBridgeWifi(ssid: string): Promise<WifiSaveStatus> {
    if (sdkInt.value === null) await refresh().catch(() => {})
    return saveBridgeWifiWith({ platform, sdkInt: sdkInt.value, ssid, native: ResQBridgeWifi, remember: markSaved })
  }

  return { supported, held, sdkInt, joining, joinBridgeWifi, leaveBridgeWifi, knownWithoutChooser, preferredBridgeName, canSave, savedInSystem, saveBridgeWifi }
}
