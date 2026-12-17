// bleLink.ts — die Bluetooth-Verbindung zur Bridge über @capacitor-community/bluetooth-le.
//
// Die EINZIGE Stelle, die das Bluetooth-Plugin berührt. Kein Bonding im Betriebssystem (keine System-Kopplung):
// geschützt wird mit der Kopplung per Knopf an der Bridge (bridgeAuth.ts), genau wie im WLAN.
// Netz/Telemetrie: Das Plugin spricht nur mit dem Bluetooth des Handys (geprüft: kein HTTP, keine
// Google-Play-Dienste; Android nutzt android.bluetooth, iOS CoreBluetooth).
// Android 12+: nur BLUETOOTH_SCAN/CONNECT, Suche ohne Standort (androidNeverForLocation).
import { BleClient } from '@capacitor-community/bluetooth-le'
import { Capacitor } from '@capacitor/core'
import type { BleLink } from './bleHttp.ts'
import { createLinkCore, type BleDriver, type LinkCore, type LinkOptions } from './linkCore.ts'
import type { KnownFinder } from './knownDevices.ts'
import { BleSearchError, classifyBleSearchError } from './bleSearchError.ts'
import { createScanGate } from './scanGate.ts'
export { BLE_IDLE_RELEASE_MS } from './idleRelease.ts'

/** Eine Suche zur Zeit: Lauschen weicht allem anderen (scanGate.ts). Alle Suchen dieser Datei laufen hierüber. */
export const scanGate = createScanGate()

/** Muss zur Firmware passen (BleLink.h). */
export const BLE_SERVICE = '7f1a0001-5c3e-4d2a-9b6e-2f4c8d1e0a57'
export const BLE_RX = '7f1a0002-5c3e-4d2a-9b6e-2f4c8d1e0a57'
export const BLE_TX = '7f1a0003-5c3e-4d2a-9b6e-2f4c8d1e0a57'
export const BLE_NAME_PREFIX = 'ResQDocs-'

let initialized: Promise<void> | null = null
function init(): Promise<void> {
  if (!initialized) {
    initialized = BleClient.initialize({ androidNeverForLocation: true }).catch((e) => {
      initialized = null
      throw e
    })
  }
  return initialized
}

const SEARCH_PROBE_MS = 3000

/** Ist gerade irgendeine Bridge sichtbar? Kurze Suche ohne Auswahlfenster (nach einem Abbruch). */
async function anyBridgeVisible(): Promise<boolean> {
  let seen = false
  try {
    await BleClient.requestLEScan({ namePrefix: BLE_NAME_PREFIX }, () => { seen = true })
    await new Promise((r) => setTimeout(r, SEARCH_PROBE_MS))
  } catch {
    return true // Suche ging nicht: lieber „keine gewählt“ als ein falscher Hinweis
  } finally {
    await BleClient.stopLEScan().catch(() => {})
  }
  return seen
}

/** Systemauswahl einer Bridge in der Nähe (Name beginnt mit "ResQDocs-"). Wirft BleSearchError mit Grund. */
export function chooseBleBridge(): Promise<{ deviceId: string; name: string }> {
  return scanGate.exclusive(() => scanGate.scan(chooseBleBridgeNow))
}

async function chooseBleBridgeNow(): Promise<{ deviceId: string; name: string }> {
  try {
    await init()
    if (!(await BleClient.isEnabled())) throw new BleSearchError('off')
    const d = await BleClient.requestDevice({ namePrefix: BLE_NAME_PREFIX, optionalServices: [BLE_SERVICE] })
    return { deviceId: d.deviceId, name: d.name ?? '' }
  } catch (e) {
    if (e instanceof BleSearchError) throw e
    const msg = (e as Error)?.message ?? ''
    const reason = classifyBleSearchError(msg)
    // Abgebrochen: War überhaupt eine Bridge zu sehen? Sonst ist „nicht gefunden“ der ehrliche Grund.
    if (reason === 'cancelled' && !(await anyBridgeVisible())) throw new BleSearchError('notFound', msg)
    throw new BleSearchError(reason, msg)
  }
}

/** Eine Bridge aus der Suche ohne Fenster (Koppeln: „Suche Bridge in der Nähe“). rssi: Signalstärke, größer = näher. */
export interface SeenBridge {
  deviceId: string
  name: string
  rssi: number
}

/**
 * Bridges in der Nähe suchen, ohne Auswahlfenster des Systems (Koppeln, Maintainer 2026-12-08): ruft onSeen bei jeder
 * neuen oder stärker gewordenen Bridge, endet nach ms oder wenn stop kommt. Wirft BleSearchError mit Grund.
 */
export function scanBridges(ms: number, onSeen: (b: SeenBridge) => void, stop: Promise<void>): Promise<void> {
  return scanGate.exclusive(() => scanGate.scan(() => scanBridgesNow(ms, onSeen, stop)))
}

async function scanBridgesNow(ms: number, onSeen: (b: SeenBridge) => void, stop: Promise<void>): Promise<void> {
  try {
    await init()
    if (!(await BleClient.isEnabled())) throw new BleSearchError('off')
    await BleClient.requestLEScan({ namePrefix: BLE_NAME_PREFIX, allowDuplicates: true }, (r) => {
      const id = r?.device?.deviceId
      const name = r?.localName ?? r?.device?.name ?? ''
      if (id && name.startsWith(BLE_NAME_PREFIX)) onSeen({ deviceId: id, name, rssi: typeof r.rssi === 'number' ? r.rssi : -127 })
    })
  } catch (e) {
    if (e instanceof BleSearchError) throw e
    const msg = (e as Error)?.message ?? ''
    throw new BleSearchError(classifyBleSearchError(msg), msg)
  }
  try {
    await Promise.race([stop, new Promise((r) => setTimeout(r, ms))])
  } finally {
    await BleClient.stopLEScan().catch(() => {})
  }
}

/** Ohne Fenster nach bekannten Bridges suchen (knownDevices.ts). Nur Kennungen aus ids zählen. */
export const pluginFinder: KnownFinder = {
  async find(ids, ms, onSeen, stop) {
    await init()
    await BleClient.requestLEScan({ namePrefix: BLE_NAME_PREFIX }, (r) => {
      const id = r?.device?.deviceId
      if (id && ids.includes(id)) onSeen(id)
    })
    try {
      await Promise.race([stop, new Promise((r) => setTimeout(r, ms))])
    } finally {
      await BleClient.stopLEScan().catch(() => {})
    }
  },
}

/** Lauschen (bleReachability.ts, bleSend.ts): wie pluginFinder, aber „Bluetooth aus“ als eigener Grund. */
export const listenFinder: KnownFinder = {
  async find(ids, ms, onSeen, stop) {
    await init()
    if (!(await BleClient.isEnabled())) throw new BleSearchError('off')
    await pluginFinder.find(ids, ms, onSeen, stop)
  },
}

const pluginDriver: BleDriver = {
  async connect(deviceId, onDisconnect, timeoutMs) {
    await init()
    // iOS kennt ein Gerät nach dem Neustart der App erst, wenn es gesucht oder per Kennung abgerufen wurde
    // (CoreBluetooth retrievePeripherals). So verbindet die App die bekannte Bridge direkt, ohne Suche oder Auswahl.
    if (Capacitor.getPlatform() === 'ios') await BleClient.getDevices([deviceId]).catch(() => [])
    await BleClient.connect(deviceId, () => onDisconnect(), { timeout: timeoutMs ?? 10000 })
  },
  async startNotifications(deviceId, onFrame) {
    await BleClient.startNotifications(deviceId, BLE_SERVICE, BLE_TX, (v: DataView) => {
      onFrame(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice())
    })
  },
  mtu: (deviceId) => BleClient.getMtu(deviceId),
  async write(deviceId, frame) {
    await BleClient.write(deviceId, BLE_SERVICE, BLE_RX, new DataView(frame.buffer, frame.byteOffset, frame.byteLength))
  },
  async disconnect(deviceId) {
    await BleClient.disconnect(deviceId)
  },
}

/** Verbindung zu genau einem Gerät (Zustandsautomat in linkCore.ts): verbindet bei Bedarf (bekannte Bridges zuerst,
 *  opts.select), trennt nach Tippzeit + 120 s bzw. 120 s Ruhe, im Hintergrund (suspend) und beim Wechsel auf WLAN. */
export function createPluginLink(getDeviceId: () => string | null, opts: LinkOptions = {}): BleLink & LinkCore {
  return createLinkCore(pluginDriver, getDeviceId, { beforeConnect: () => scanGate.preempt(), ...opts })
}
