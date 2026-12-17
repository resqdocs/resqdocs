import { computed, ref, watch } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { activeTab } from '@/composables/useActiveTab'
import { bridgePageShown } from '@/composables/useBridgePage'
import {
  bleLinkConnected,
  bleLinkEpoch,
  bleLinkLost,
  bleLinkMissed,
  bleLinkState,
  bleListenQuietly,
  bleScanBusy,
  bleSendExclusive,
  bleStopListening,
  bridgeHttpAdapter,
  bridgePairings,
  onBleLinkEvent,
} from './bridgeTransport'
import { bleCheckStep, checkEvent, nextPresence, presenceReachable, type BlePresence, type PresenceEvent } from './ble/bleReachability'
import { bleCandidates } from './ble/knownDevices'
import { createPresenceMonitor } from './ble/presenceMonitor'
import { prepareBleSend, type SendReady } from './ble/bleSend'
import { isThisDevice } from './targetDevice'
import { backgroundCheckWanted, disconnectedPollDelay } from './bridgePolling'
import { createPicoClient } from './picoClient'
import { useFirmwareNotice } from './useFirmwareNotice'
import { diagLog } from '@/diagnostics/diag'

/**
 * Geteilter Verbindungszustand zur Pico-Bridge. Singleton-Modul-State nach
 * dem Muster von firmwareNotice — EINE Quelle der Wahrheit für Header und Einsatz-
 * Tab, statt pro Komponente ein eigenes `reachable`. Spricht ausschließlich über
 * den gekapselten picoClient (keine HTTP-Logik in Komponenten, kein Logging).
 *
 * Adaptives Polling: zügig solange (noch) nicht erreichbar, ruhig wenn verbunden,
 * pausiert im Hintergrund (App minimiert). Zusätzlich ereignisgesteuert (App-Start,
 * Einsatz-Tab, Senden, Tippen auf den Indikator); der Throttle fasst rasche
 * Mehrfach-Trigger zusammen. Singleton-Timer -> kein Doppel-Poll.
 *
 * Bluetooth (Maintainer 2026-12-08, ble/bleReachability.ts): Der Stand heißt `presence` (verbunden, bereit, nicht
 * gefunden, keine Bridge). `reachable` ist dort nur bei stehender Leitung true. Bei sichtbarer App im Einsatz und auf
 * der Seite Bridge prüft ein Herzschlag die Leitung bzw. lauscht die App auf das Werben (ble/presenceMonitor.ts).
 */

// Modul-State (Singleton) — über alle Composable-Aufrufe geteilt.
const reachable = ref<boolean | null>(null) // null = noch nicht geprüft
/** Bluetooth: verbunden, bereit, nicht gefunden, keine Bridge, unbekannt (ble/bleReachability.ts). */
const presence = ref<BlePresence>('unknown')
const checking = ref(false) // irgendeine Prüfung läuft, auch die stille im Hintergrund
// Eine ausdrücklich angeforderte Prüfung läuft (Tipp auf das Symbol, Verbinden, Nachsehen nach einem Sendefehler).
// Nur sie zeigt die Kopfzeile als Lade-Kreis; die Hintergrundprüfung alle paar Sekunden bleibt unsichtbar.
const requested = ref(false)
let lastCheck = 0
const MIN_INTERVAL_MS = 2000 // ohne force höchstens alle 2 s (Start + Tabwechsel bündeln)

// Adaptives Hintergrund-Polling (Singleton-Timer): zügig solange nicht erreichbar, danach ruhig.
const POLL_CONNECTED_MS = 25000
// Seit wann die Bridge im Hintergrund nicht erreichbar ist (wachsender Abstand, bridgePolling.ts); null = von vorn.
let missingSince: number | null = null
let wasWanted = false
let pollTimer: ReturnType<typeof setTimeout> | null = null
let polling = false
let pollGen = 0 // Generation: start/stop erhöht sie -> alte (in-flight) Schleifen-Iterationen sterben
// Bluetooth: Die letzte Prüfung über die stehende Leitung blieb ohne Antwort (erster Aussetzer): bald wieder prüfen.
let missPending = false

// Sichtbarkeit der App (im Hintergrund nie lauschen).
const pageVisible = ref(typeof document === 'undefined' || document.visibilityState === 'visible')
let visibilityListening = false

let monitor: ReturnType<typeof createPresenceMonitor> | null = null
let stopMonitorWatch: (() => void) | null = null

export function useBridgeConnection() {
  const storage = useStorage()
  // Base-URL live aus den Einstellungen (wie usePicoDevice) — gekapselte Schicht.
  const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
  const firmwareNotice = useFirmwareNotice()
  const isBle = (): boolean => storage.settings.bridgeTransport === 'ble'

  /** Bluetooth-Stand fortschreiben; über Bluetooth folgt `reachable` daraus (über WLAN bleibt es unberührt). */
  function applyPresence(ev: PresenceEvent): void {
    presence.value = nextPresence(presence.value, ev, bleLinkConnected())
    if (isBle()) reachable.value = presenceReachable(presence.value)
  }

  async function noBridgeKnown(): Promise<boolean> {
    return bleCandidates(storage.settings.bleDeviceId, await bridgePairings().all().catch(() => [])).length === 0
  }

  /** Passive Health über die stehende Leitung (Antwortfrist 3 s, verlängert die Ruhefrist nicht). */
  function heartbeat(): Promise<boolean> {
    return client.health({ passive: true })
  }

  ensureMonitor()

  /**
   * Prüft die Erreichbarkeit (GET /health). `force` umgeht den Throttle (Button,
   * Sendefehler-Diagnose). Gibt zurück, ob die Bridge erreichbar ist.
   */
  async function check(force = false): Promise<boolean> {
    // Läuft schon eine Prüfung (z. B. Hintergrund-Poll), nutzt ein Tippen auf den Indikator deren
    // Ergebnis mit — der Zustand aktualisiert sich danach korrekt (kein zweiter paralleler Request).
    if (force) missingSince = null // angeforderte Prüfung (Senden, Verbinden, Tipp): Abstand wieder von vorn
    if (checking.value) {
      if (force) requested.value = true // die laufende Prüfung gilt ab jetzt als angefordert
      return reachable.value === true
    }
    if (!force && Date.now() - lastCheck < MIN_INTERVAL_MS) return reachable.value === true
    // Bluetooth: Hintergrund- und Ereignisprüfungen bauen keine Verbindung auf und verlängern die Ruhezeit nicht.
    // Ohne Leitung gilt der Stand aus dem Lauschen (ble/bleReachability.ts); im Einsatz und auf der Seite Bridge
    // prüft der Herzschlag die Leitung ohnehin alle 5 s.
    const ble = isBle()
    const connectedBefore = ble && bleLinkConnected()
    const step = bleCheckStep({ ble, force, connected: connectedBefore })
    if (step === 'presence' || (ble && !force && monitor?.isActive())) {
      reachable.value = presenceReachable(presence.value)
      return reachable.value === true
    }
    const epoch = ble ? bleLinkEpoch() : 0
    checking.value = true
    requested.value = force
    try {
      const ok = await client.health(step === 'passive' ? { passive: true } : undefined)
      if (ble) {
        const connectedAfter = bleLinkConnected()
        const sameEpoch = bleLinkEpoch() === epoch
        let ev = checkEvent(ok, { connectedBefore, connectedAfter, sameEpoch, noBridge: !ok && !connectedAfter ? await noBridgeKnown() : false })
        // Keine Antwort auf der stehenden Leitung: verloren erst beim zweiten Aussetzer in Folge (Maintainer
        // 2026-12-08, linkCore.missed); bis dahin bleibt der Stand, die nächste Prüfung kommt nach pollDelay() (5 s in der ersten Minute).
        missPending = ev?.kind === 'lost' && !bleLinkMissed(epoch)
        if (missPending) ev = null
        if (ev) applyPresence(ev)
        else reachable.value = presenceReachable(presence.value)
      } else {
        reachable.value = ok
      }
      lastCheck = Date.now()
      // Firmware-Check huckepack auf den erfolgreichen Kontakt (gedrosselt).
      if (ok) void firmwareNotice.checkAfterContact()
      return reachable.value === true
    } finally {
      checking.value = false
      requested.value = false
    }
  }

  /** Zustand von außen setzen (z. B. erfolgreicher /type- oder /status-Kontakt). */
  function markReachable(value: boolean): void {
    if (isBle()) {
      const connected = bleLinkConnected()
      if (value && connected) applyPresence({ kind: 'connected' })
      else if (!value && !connected) applyPresence({ kind: 'connectFailed' })
    } else {
      reachable.value = value
    }
    if (value) lastCheck = Date.now()
  }

  /** Weg oder Bridge gewechselt: Der bisherige Stand gilt für die neue Bridge nicht (sonst „erreichbar“ ohne je
   *  Kontakt). Ab jetzt unbekannt; die nächste Prüfung bzw. das nächste Lauschen entscheidet. */
  function resetReachable(): void {
    reachable.value = null
    presence.value = 'unknown'
    lastCheck = 0
    monitor?.kick()
  }

  /**
   * Senden über Bluetooth vorbereiten (ble/bleSend.ts): Leitung kurz prüfen bzw. bis zu 2 s lauschen, verbinden,
   * prüfen. onConnecting: Die Stufe „Verbinde mit Bridge …“ beginnt. Über WLAN ohne Wirkung ({ ok: true }).
   * Verbinden-Fenster („Bridge suchen“): listenMs länger, onFound sobald gesehen, stop bricht ab (dann ohne neuen
   * Stand, reason 'cancelled').
   */
  async function prepareSend(onConnecting: () => void, o: { listenMs?: number; onFound?: () => void; stop?: Promise<void> } = {}): Promise<SendReady> {
    if (!isBle()) return { ok: true }
    let scanned = false
    let stopped = false
    void o.stop?.then(() => { stopped = true })
    const r = await bleSendExclusive(({ listen, connectTo }) =>
      prepareBleSend({
        connected: bleLinkConnected,
        epoch: bleLinkEpoch,
        check: heartbeat,
        lost: bleLinkLost,
        listen: (ms) => {
          scanned = true
          return listen(ms)
        },
        connect: connectTo,
        connecting: onConnecting,
      }, { listenMs: o.listenMs, found: o.onFound, cancelled: () => stopped }),
      o.stop,
    )
    if (scanned) monitor?.noteScan()
    // Fehlerprotokoll: Ergebnis der Vorbereitung (Grund als Code), ob gesucht wurde.
    diagLog('bridge', 'prepare', r.ok ? { ok: true, step: scanned ? 'scanned' : 'direct' } : { ok: false, reason: r.reason, step: scanned ? 'scanned' : 'direct' })
    if (!r.ok && r.reason === 'cancelled') return r
    if (r.ok) applyPresence({ kind: 'connected' })
    else if (r.reason === 'noBridge') applyPresence({ kind: 'connectFailed', noBridge: true })
    else applyPresence({ kind: 'connectFailed' })
    return r
  }

  function pollDelay(): number {
    if (reachable.value === true && !missPending) {
      missingSince = null
      return POLL_CONNECTED_MS
    }
    const now = Date.now()
    missingSince ??= now
    return disconnectedPollDelay(now - missingSince)
  }

  /** Adaptives Hintergrund-Polling starten (idempotent — global nur EINE Schleife). */
  function startPolling(): void {
    if (polling) return
    polling = true
    const gen = ++pollGen // diese Schleife gehört zu dieser Generation
    const loop = async (): Promise<void> => {
      if (gen !== pollGen) return
      try {
        // Im Hintergrund (App minimiert) nie, über WLAN nur im Einsatz und in den Einstellungen (Akku, bridgePolling.ts).
        const wanted = backgroundCheckWanted({ visible: document.visibilityState === 'visible', ble: isBle(), tab: activeTab.value })
        // Zurück in den Einsatz, die Einstellungen oder die App: Abstand wieder von vorn (App.vue prüft dann sofort).
        if (wanted && !wasWanted) missingSince = null
        wasWanted = wanted
        if (wanted) await check()
      } finally {
        // immer neu planen (auch falls check() je wirft) — aber nur, solange diese Generation aktiv ist.
        if (gen === pollGen) pollTimer = setTimeout(() => void loop(), pollDelay())
      }
    }
    pollTimer = setTimeout(() => void loop(), pollDelay())
    startMonitorWatch()
  }

  /** Polling stoppen (App-Unmount). */
  function stopPolling(): void {
    polling = false
    pollGen += 1 // laufende (in-flight) Schleifen-Iteration invalidieren (Stop-Race / HMR-Doppelmount)
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null }
    stopMonitorWatch?.()
    stopMonitorWatch = null
    monitor?.setActive(false)
    void bleStopListening()
  }

  /** Herzschlag und Lauschen nur über Bluetooth, bei sichtbarer App, im Einsatz oder auf der Seite Bridge, und nur,
   *  wenn das Zielgerät nicht „Dieses Gerät“ ist. Im Hintergrund wird ein laufendes Lauschen sofort gestoppt. */
  function startMonitorWatch(): void {
    if (stopMonitorWatch) return
    if (!visibilityListening && typeof document !== 'undefined') {
      visibilityListening = true
      document.addEventListener('visibilitychange', () => { pageVisible.value = document.visibilityState === 'visible' })
    }
    // Erst mit geladenen Einstellungen (gewählte Bridge), sonst hieße das erste Lauschen fälschlich „keine Bridge“.
    const wanted = computed(
      () =>
        storage.settingsLoaded.value &&
        isBle() &&
        !isThisDevice(storage.settings.defaultOs) &&
        pageVisible.value &&
        (activeTab.value === 'einsatz' || (activeTab.value === 'einstellungen' && bridgePageShown.value)),
    )
    stopMonitorWatch = watch(wanted, (on) => {
      monitor?.setActive(on)
      if (!on) void bleStopListening()
    }, { immediate: true })
  }

  function ensureMonitor(): void {
    if (monitor) return
    monitor = createPresenceMonitor({
      linkState: bleLinkState,
      epoch: bleLinkEpoch,
      busy: bleScanBusy,
      heartbeat,
      missed: bleLinkMissed,
      listen: (ms) => bleListenQuietly(ms),
      report: (ev) => applyPresence(ev),
      timers: {
        set: (fn, ms) => setTimeout(fn, ms),
        clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      },
      now: Date.now,
    })
    // Trennung: eigene (Ruhezeit, Hintergrund) heißt bis zum Lauschen „bereit“, durch die Bridge „nicht gefunden“;
    // danach gleich lauschen.
    onBleLinkEvent((ev) => {
      if (ev === 'connected') applyPresence({ kind: 'connected' })
      else applyPresence({ kind: ev === 'remote' ? 'lost' : 'released' })
      if (ev !== 'connected') monitor?.kick()
    })
  }

  return { reachable, presence, checking, requested, check, markReachable, resetReachable, prepareSend, startPolling, stopPolling }
}
