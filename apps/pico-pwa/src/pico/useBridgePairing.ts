import { computed, ref, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter, bridgePairings, forgetBridgeSessions, releaseBleLink } from './bridgeTransport'
import { useBridgeConnection } from './useBridgeConnection'
import { createStaleQuestion, pairingNeed, runPairing, type PairingNeed, type PairingPhase } from './pairingFlow'
import { chooseBleBridge, scanBridges, type SeenBridge } from './ble/bleLink'
import { pairingHealth, type BridgePairing, type PairingHealth } from './bridgePairings'
import { leaveAdminBridge, listBridgePairings, removeBridgeLocally, removeBridgePairing, type BridgePairingEntry, type LeaveResult } from './pairingAdmin'
import { forgetKnownWifiBridge, ignoreWifiBridgeNames, useBridgeWifi } from './bridgeWifi'
import { createPicoClient, ButtonRequiredError, BridgePairingError } from './picoClient'
import { giveAwayItems, randomSsidId, runGiveAway, type GiveAwayItem, type GiveAwayResult, type ItemPhase } from './bridgeGiveAway'
import { SEARCH_LISTEN_MS } from './ble/bleSend'
import { bleAvailable } from './ble/bleSupport'
import { BleSearchError, bleSearchMessage } from './ble/bleSearchError'
import { BRIDGE_PAIRING_TEXT } from '@resqdocs/protocol-core-ui/terms'

/**
 * Weg zur Bridge (WLAN/Bluetooth) und Kopplung dieses Handys mit Bridges (pairingFlow.ts).
 * Zwei Arten, vom Nutzer gewählt: „Als meine Bridge“ (Verwalter, 365 Tage; ein Handy kann mehrere verwalten) und
 * „Als Gast“ (14 h; Fahrzeug-Bridge, geliehene Bridge). „Meine Bridges“ (known): alle verwalteten plus die zwei
 * zuletzt als Gast genutzten, zuletzt genutzte zuerst (bridgePairings.ts). Gast-Koppeln startet auch aus dem
 * Senden heraus (BridgeConnectDialog). Hinweise zum Ablauf kommen aus pairingHealth (30 Tage vorher), nie blockierend.
 */
const phase = ref<PairingPhase>('idle')
const known = ref<BridgePairing[]>([])
const now = ref(Date.now())
// Offene Rückfrage „veraltete Kopplung entfernen?“ (Bridge sagt ausdrücklich: nicht Verwalter / unbekannt).
const staleQuestion = ref<{ name: string } | null>(null)
const stale = createStaleQuestion((q) => { staleQuestion.value = q })
/** Hinweis, wenn der Weg auf WLAN zurückgestellt wurde (Bluetooth geht auf diesem Gerät nicht). */
const transportNotice = ref<string | null>(null)
let bleGuard = false
let choosing = false

export function useBridgePairing() {
  const storage = useStorage()

  async function refresh(): Promise<void> {
    now.value = Date.now()
    known.value = await bridgePairings().all()
  }

  const wifi = useBridgeWifi()
  const platform = Capacitor.getPlatform()
  /** Bluetooth zur Bridge auf diesem Gerät möglich (Android erst ab 12, ble/bleSupport.ts). */
  const bleOk = computed(() => bleAvailable(platform, wifi.sdkInt.value))
  // Einmal je App-Start: Steht der Weg auf Bluetooth, wo es nicht geht (z. B. Sicherung von einem anderen Handy
  // eingespielt), auf WLAN zurück und das sagen.
  if (!bleGuard) {
    bleGuard = true
    watch(
      () => [bleOk.value, storage.settings.bridgeTransport] as const,
      ([ok, t]) => {
        if (!ok && t === 'ble') {
          void setTransport('wlan')
          transportNotice.value = BRIDGE_PAIRING_TEXT.bleNotAvailable
        }
      },
      { immediate: true },
    )
  }

  const admins = computed(() => known.value.filter((p) => !p.temp))
  /** Dringendster Zustand der verwalteten Bridges: abgelaufen vor bald ablaufend; null = keine. */
  const adminHealth = computed<PairingHealth | null>(() => {
    const hs = admins.value.map((p) => pairingHealth(p, now.value))
    if (!hs.length) return null
    const expired = hs.find((h) => h.state === 'expired')
    if (expired) return expired
    const soon = hs.filter((h): h is { state: 'soon'; daysLeft: number } => h.state === 'soon').sort((a, b) => a.daysLeft - b.daysLeft)[0]
    return soon ?? { state: 'ok' }
  })

  const connection = useBridgeConnection()

  async function setTransport(t: 'wlan' | 'ble'): Promise<void> {
    await storage.saveSettings({ bridgeTransport: t })
    forgetBridgeSessions()
    if (t !== 'ble') await releaseBleLink() // Bridge sofort für andere Handys frei
    connection.resetReachable() // der Stand des anderen Wegs gilt nicht
    void connection.check(true)
  }

  /** Bluetooth: Bridge in der Nähe auswählen (Systemauswahl). Fehler mit passender Meldung je Grund. */
  async function chooseBle(): Promise<{ ok: boolean; error?: string }> {
    if (choosing) return { ok: false } // Doppeltipp: eine Suche zur Zeit
    choosing = true
    try {
      // Erst die eigene Verbindung freigeben: Solange sie besteht, wirbt die Bridge nicht und wäre in der Suche
      // unsichtbar (dann stünde fälschlich „anderes Handy verbunden?“ da).
      await releaseBleLink()
      await selectBleDevice(await chooseBleBridge())
      return { ok: true }
    } catch (e) {
      const reason = e instanceof BleSearchError ? e.reason : 'error'
      return { ok: false, error: bleSearchMessage(reason, BRIDGE_PAIRING_TEXT) }
    } finally {
      choosing = false
    }
  }

  /** Diese Bluetooth-Bridge ab jetzt ansprechen (aus der Auswahl des Systems oder der Suche beim Koppeln). */
  async function selectBleDevice(d:{ deviceId: string; name: string }): Promise<void> {
    await storage.saveSettings({ bleDeviceId: d.deviceId, bleDeviceName: d.name })
    forgetBridgeSessions()
    connection.resetReachable() // neue Bridge: noch kein Kontakt
  }

  /**
   * Koppeln: Bridges in der Nähe per Bluetooth suchen, ohne Auswahlfenster (ble/pairSearch.ts entscheidet).
   * Vorher die eigene Verbindung freigeben: Solange sie besteht, wirbt die Bridge nicht. Wirft nicht; Fehler mit
   * Meldung je Grund.
   */
  async function scanNearby(ms: number, onSeen: (b: SeenBridge) => void, stop: Promise<void>): Promise<{ ok: boolean; error?: string }> {
    try {
      await releaseBleLink()
      await scanBridges(ms, onSeen, stop)
      return { ok: true }
    } catch (e) {
      const reason = e instanceof BleSearchError ? e.reason : 'error'
      return { ok: false, error: bleSearchMessage(reason, BRIDGE_PAIRING_TEXT) }
    }
  }

  /** Welche Bridge antwortet gerade (GET /status)? null = keine oder Firmware ohne Kennung. Wirft nicht. */
  async function currentBridge(): Promise<{ bridgeId: string; name: string } | null> {
    try {
      const st = await bridgeHttpAdapter().get(`${storage.settings.picoBaseUrl.replace(/\/+$/, '')}/status`, { connectTimeout: 5000, readTimeout: 5000 })
      const o = (typeof st.data === 'string' ? JSON.parse(st.data) : st.data) as Record<string, unknown> | null
      if (st.status !== 200 || !o || typeof o.bridgeId !== 'string') return null
      return { bridgeId: o.bridgeId, name: typeof o.name === 'string' ? o.name : '' }
    } catch {
      return null
    }
  }

  /** Über Bluetooth genau diese gemerkte Bridge ansprechen, falls ihre Kennung bekannt ist (mehrere eigene Bridges). */
  async function focusBridge(bridgeId: string): Promise<void> {
    const entry = known.value.find((p) => p.bridgeId === bridgeId)
    if (storage.settings.bridgeTransport === 'ble' && entry?.bleDeviceId && entry.bleDeviceId !== storage.settings.bleDeviceId) {
      await releaseBleLink()
      await storage.saveSettings({ bleDeviceId: entry.bleDeviceId, bleDeviceName: entry.name })
      forgetBridgeSessions()
    }
  }

  /** Gäste der eigenen Bridge (sie muss gerade verbunden sein). 'notConnected': eine andere oder keine Bridge antwortet. */
  async function guestsOf(bridgeId: string): Promise<BridgePairingEntry[] | 'notConnected'> {
    // Verbindet selbst (wie Abgeben), statt nur zu sagen, dass die Bridge verbunden sein muss (Maintainer 2026-12-15).
    if (!(await reach(bridgeId))) return 'notConnected'
    return (await listBridgePairings(bridgeHttpAdapter(), storage.settings.picoBaseUrl)).guests
  }

  /** Einen Gast von der eigenen Bridge entfernen (sie muss gerade verbunden sein). */
  async function removeGuest(bridgeId: string, phoneId: string): Promise<'done' | 'notConnected'> {
    if (!(await reach(bridgeId))) return 'notConnected'
    await removeBridgePairing(bridgeHttpAdapter(), storage.settings.picoBaseUrl, phoneId)
    return 'done'
  }

  /**
   * Bridge nur in diesem Handy vergessen, ohne sie anzusprechen (Gast aus der Liste; eigene Bridge „Nur von diesem
   * Handy entfernen“, z. B. neu geflasht, verloren, kaputt): aus „Meine Bridges“, als gewählte Bluetooth-Bridge und
   * als zuletzt verbundene WLAN-Bridge. Danach steht sie nirgends mehr, auch nicht in der Karte „Deine Bridge“.
   */
  async function removeLocal(bridgeId: string): Promise<void> {
    const gone = await removeBridgeLocally({
      forBridge: (id) => bridgePairings().forBridge(id),
      remove: (id) => bridgePairings().remove(id),
      settings: storage.settings,
      saveSettings: (p) => storage.saveSettings(p),
    }, bridgeId)
    if (gone) forgetKnownWifiBridge(gone)
    if (gone?.wasSelected) {
      await releaseBleLink()
      connection.resetReachable()
    }
    forgetBridgeSessions()
    await refresh()
  }

  /** Gemerkte Gast-Bridge aus „Meine Bridges“ entfernen (nur im Handy; die Bridge vergisst den Gast nach 14 h). */
  /** Nur von diesem Handy entfernen, egal ob die Bridge erreichbar ist (Maintainer 2026-12-16). Hängt das Handy gerade im
   *  WLAN genau dieser Bridge, wird es verlassen, damit sie nicht als „verbunden, nicht gekoppelt“ stehen bleibt. */
  async function forget(bridgeId: string): Promise<void> {
    await removeLocal(bridgeId)
    if (storage.settings.bridgeTransport === 'ble' || !wifi.held.value) return
    if ((await currentBridge())?.bridgeId === bridgeId) await wifi.leaveBridgeWifi().catch(() => {})
  }

  /** guest = false: „Als meine Bridge“ (Verwalter); true: „Als Gast“ (14 h). */
  async function pair(guest = false): Promise<PairingPhase> {
    // Doppeltipp: Eine laufende Kopplung nicht durch eine zweite Anfrage (neuer Schlüssel) in einen Konflikt bringen.
    if (phase.value === 'starting' || phase.value === 'waiting') return phase.value
    const result = await runPairing({
      http: bridgeHttpAdapter(),
      baseUrl: storage.settings.picoBaseUrl,
      label: `ResQDocs ${Capacitor.getPlatform()}`,
      temp: guest,
      save: (p) => bridgePairings().save(p),
      onPhase: (p) => { phase.value = p },
      bleDeviceId: storage.settings.bridgeTransport === 'ble' ? storage.settings.bleDeviceId ?? undefined : undefined,
      existing: async (bridgeId) => (await bridgePairings().forBridge(bridgeId))?.pairing ?? null,
      dropStale: async (old) => {
        const yes = await stale.ask(old.name || 'Diese Bridge')
        if (yes) await bridgePairings().remove(old.bridgeId)
        return yes
      },
    })
    forgetBridgeSessions()
    await refresh()
    return result
  }

  /** Muss dieses Handy mit der verbundenen Bridge erst koppeln (Gast für diese Schicht)? Wirft bei Netzfehlern. */
  async function guestNeed(failure?: 'required' | 'expired' | 'unknown'): Promise<{ need: PairingNeed; name: string }> {
    return pairingNeed({
      http: bridgeHttpAdapter(),
      baseUrl: storage.settings.picoBaseUrl,
      lookup: async (bridgeId) => (await bridgePairings().forBridge(bridgeId))?.pairing ?? null,
      now: Date.now(),
      ...(failure ? { failure } : {}),
    })
  }

  /** Rückfrage „alte Kopplung entfernen?“ beantworten; false auch beim Schließen des Fensters ohne Antwort. */
  function answerStaleOwn(yes: boolean): void {
    stale.answer(yes)
  }

  /**
   * „Bridge abgeben“ (eigene Bridge, z. B. verschenkt): erst genau diese Bridge erreichen, wie im Verbinden-Fenster
   * (Bluetooth: bekannte Bridges suchen, diese zuerst, über scanGate; WLAN: antwortet keine Bridge, der bekannten
   * beitreten), dann auf der Bridge und im Handy entfernen (pairingAdmin.leaveAdminBridge). Nicht erreicht: 'unreachable',
   * nichts entfernt. stop bricht die Suche ab (Fenster geschlossen). Wirft nur bei einer Antwort der Bridge.
   */
  async function giveAway(bridgeId: string, o: { onStage?: (s: 'searching' | 'removing') => void; stop?: Promise<void> } = {}): Promise<LeaveResult> {
    let stopped = false
    void o.stop?.then(() => { stopped = true })
    await focusBridge(bridgeId)
    o.onStage?.('searching')
    if (storage.settings.bridgeTransport === 'ble') {
      const ready = await connection.prepareSend(() => {}, { listenMs: SEARCH_LISTEN_MS, ...(o.stop ? { stop: o.stop } : {}) })
      if (!ready.ok) return 'unreachable'
    } else if (!(await connection.check(true))) {
      if ((await wifi.joinBridgeWifi({ onlyKnown: true })).status !== 'connected') return 'unreachable'
    }
    // Fenster inzwischen geschlossen: nichts mehr ohne Zusehen entfernen.
    if (stopped) return 'unreachable'
    o.onStage?.('removing')
    const store = { forBridge: (id: string) => bridgePairings().forBridge(id), remove: (id: string) => removeLocal(id) }
    try {
      return await leaveAdminBridge(bridgeHttpAdapter(), storage.settings.picoBaseUrl, store, bridgeId)
    } finally {
      forgetBridgeSessions()
      await refresh()
    }
  }

  /** Genau diese Bridge erreichen, wie im Verbinden-Fenster (Bluetooth: bekannte zuerst; WLAN: der bekannten beitreten). */
  async function reach(bridgeId: string, stop?: Promise<void>): Promise<boolean> {
    await focusBridge(bridgeId)
    if (storage.settings.bridgeTransport === 'ble') {
      const ready = await connection.prepareSend(() => {}, { listenMs: SEARCH_LISTEN_MS, ...(stop ? { stop } : {}) })
      if (!ready.ok) return false
    } else if (!(await connection.check(true))) {
      if ((await wifi.joinBridgeWifi({ onlyKnown: true })).status !== 'connected') return false
    }
    return (await currentBridge())?.bridgeId === bridgeId
  }

  /**
   * „Bridge abgeben“ als geführter Ablauf (bridgeGiveAway.ts, Maintainer 2026-12-15): die Bridge ganz frei machen und
   * danach im Handy vergessen und ihr WLAN verlassen. Ergebnis für die Oberfläche, nie ein Fehlertext:
   *   done          frei und hier entfernt         stale        die Bridge kannte dieses Handy nicht mehr: hier entfernt
   *   unreachable   gerade nicht erreichbar        stopped      abgebrochen, bevor dieses Handy entfernt war
   *   holdTimeout   Knopf nicht gehalten           needsReset   die Bridge lässt es nicht zu: Weg über den Knopf (10 s)
   */
  async function giveAwayFully(
    bridgeId: string,
    o: { onConnected?: (items: GiveAwayItem[], newName: string) => void; onItem?: (item: GiveAwayItem, phase: ItemPhase) => void; stop?: Promise<void> } = {},
  ): Promise<GiveAwayResult | 'unreachable' | 'stale' | 'needsReset'> {
    let stopped = false
    void o.stop?.then(() => { stopped = true })
    const entry = (await bridgePairings().forBridge(bridgeId))?.pairing
    if (!entry || entry.temp || !entry.phoneId) {
      await removeLocal(bridgeId)
      return 'stale'
    }
    if (!(await reach(bridgeId, o.stop))) return stopped ? 'stopped' : 'unreachable'
    const base = storage.settings.picoBaseUrl
    const http = bridgeHttpAdapter()
    const client = createPicoClient(http, () => base)
    const ble = storage.settings.bridgeTransport === 'ble'
    let oldName = entry.name ?? ''
    let newId = ''
    try {
      const st = await client.status()
      oldName = st.name || oldName
      const list = await listBridgePairings(http, base)
      const stored = await client.storedInfo().catch(() => null)
      newId = randomSsidId()
      const state = { guests: list.guests.map((g) => g.phoneId), hasText: !!stored, newSsidId: newId, ble }
      const items = giveAwayItems(state)
      o.onConnected?.(items, `ResQDocs-${newId}`)
      const r = await runGiveAway(items, state, {
        selfPhoneId: entry.phoneId,
        removePairing: (id) => removeBridgePairing(http, base, id),
        setSsidId: async (id) => { await client.setConfig({ ssidId: id }) },
        clearStored: () => client.clearStored(),
        isButtonRequired: (e) => e instanceof ButtonRequiredError,
        wait: (ms) => new Promise((res) => setTimeout(res, ms)),
      }, { onItem: (i, p) => o.onItem?.(i, p), stopped: () => stopped })
      if (r !== 'done') return r
    } catch (e) {
      if (e instanceof BridgePairingError && e.kind === 'unknown') {
        await removeLocal(bridgeId)
        return 'stale'
      }
      return 'needsReset'
    } finally {
      forgetBridgeSessions()
    }
    ignoreWifiBridgeNames([oldName, `ResQDocs-${newId}`])
    await removeLocal(bridgeId)
    if (!ble) await wifi.leaveBridgeWifi()
    return 'done'
  }

  /**
   * Als Gast abmelden: auf der Bridge die eigene Kopplung entfernen, wenn sie gerade antwortet, sonst nur hier (die
   * Gast-Kopplung endet dort nach 14 Stunden von selbst). 'bridge' = auch die Bridge weiß es, 'local' = nur hier.
   */
  async function leaveAsGuest(bridgeId: string, stop?: Promise<void>): Promise<'bridge' | 'local'> {
    const entry = (await bridgePairings().forBridge(bridgeId))?.pairing
    let where: 'bridge' | 'local' = 'local'
    let reached = false
    try {
      if (entry?.phoneId && (reached = await reach(bridgeId, stop))) {
        await removeBridgePairing(bridgeHttpAdapter(), storage.settings.picoBaseUrl, entry.phoneId)
        where = 'bridge'
      }
    } catch {
      where = 'local'
    }
    await removeLocal(bridgeId)
    // Über WLAN: Nur wenn das Handy tatsächlich mit DIESER Bridge verbunden war (reach), ihr WLAN wieder verlassen. Sonst
    // hinge es ohne Internet im WLAN einer Bridge, die es nicht mehr nutzt (Review Build 52). Antwortete eine andere
    // Bridge (die eigene), bleibt deren Verbindung stehen (Review Build 53).
    if (reached && storage.settings.bridgeTransport !== 'ble') await wifi.leaveBridgeWifi().catch(() => {})
    return where
  }

  return {
    phase, known, admins, adminHealth, staleQuestion, bleOk, transportNotice, refresh, setTransport, chooseBle, selectBleDevice, scanNearby,
    currentBridge, focusBridge, guestsOf, removeGuest, forget, removeLocal, pair, guestNeed, answerStaleOwn, giveAway, giveAwayFully, leaveAsGuest,
  }
}
