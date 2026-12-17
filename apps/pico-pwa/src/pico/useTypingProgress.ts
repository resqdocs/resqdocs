import { computed, ref } from 'vue'
import { App } from '@capacitor/app'
import { useStorage } from '@/storage/useStorage'
import { bleLinkConnected, bleLinkEpoch, bleLinkMissed, bridgeHttpAdapter, keepBridgeLinkUntil, onBleLinkEvent } from './bridgeTransport'
import { createPicoClient } from './picoClient'
import { checkBeforeSend, createTypingTracker, endedCleanly, shouldKeepAwake, type ProgressSnapshot, type TypingTracker } from './typingProgress'
import { createTypingKeepAlive } from './typingKeepAlive'
import { setKeepAwake } from './keepAwake'
import type { TypingControl } from './picoTypes'

/**
 * Fortschritt des Tippens auf der Bridge - geteilter Zustand (Singleton wie useBridgeConnection), damit
 * der Balken auf allen Tabs derselbe ist. Die Logik liegt in typingProgress.ts (ohne Vue testbar); hier
 * nur Zeitgeber und der Anschluss an den gekapselten picoClient. Es laufen nur Zahlen durch, kein Text.
 *
 * Die Bridge tippt unabhaengig von dieser Anzeige: schliessen oder WLAN verlassen bricht nichts ab.
 */
const snapshot = ref<ProgressSnapshot | null>(null)
const visible = ref(false)
const controlling = ref(false)

let tracker: TypingTracker | null = null
let generation = 0 // jeder Start erhoeht sie; alte Schleifen beenden sich daran
let pollTimer: ReturnType<typeof setTimeout> | null = null
let uiTimer: ReturnType<typeof setInterval> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null

// Bluetooth: Verbindung halten bis kalkulierte Tippzeit + 120 s ab Annahme (Pause verlängert), typingKeepAlive.ts.
// Über WLAN ohne Wirkung.
const keepAlive = createTypingKeepAlive((until) => keepBridgeLinkUntil(until))
/** Nächste Abfrage sofort statt nach dem Zeitgeber (zurück aus dem Hintergrund); null = kein laufender Auftrag. */
let kick: (() => void) | null = null
let resumeListening = false
let linkListening = false
/** Der letzte Auftrag wurde nicht sauber fertig gemeldet (Leitung verloren, Ende nur geschätzt): Vor dem nächsten
 *  Senden erst fragen, ob die Bridge noch tippt (checkBeforeSend). */
let unsettled = false

/**
 * Bluetooth-Leitung während des Tippens verloren (Maintainer 2026-12-08): Trennung durch die Bridge oder zweimal in
 * Folge keine Antwort auf der stehenden Leitung (Herzschlag, Fortschritt; die Firmware antwortet auch während des
 * Tippens; ein einzelner Aussetzer zählt noch nicht, linkCore.missed). Der Balken
 * bleibt beim zuletzt gemeldeten Stand stehen und sagt, am Zielgerät nachzusehen; er verschwindet nicht von selbst.
 * Eine eigene Trennung (Hintergrund) zählt nicht: Zurück im Vordergrund wird neu verbunden und weiter abgefragt.
 */
function onLinkLost(): void {
  const t = tracker
  if (!t || !t.markLost()) return
  generation++ // laufende Schleifen beenden sich
  stopTimers()
  kick = null
  keepAlive.end(Date.now())
  visible.value = true
  refresh()
}

/** Wie oft die Anzeige zwischen zwei Abfragen fortgeschrieben wird. */
const UI_REFRESH_MS = 200
/** „Fertig"/„Abgebrochen" bleibt so lange stehen, bevor die Anzeige von selbst verschwindet. */
const HIDE_AFTER_END_MS = 5000

function stopTimers(): void {
  if (pollTimer) clearTimeout(pollTimer)
  if (uiTimer) clearInterval(uiTimer)
  if (hideTimer) clearTimeout(hideTimer)
  pollTimer = uiTimer = hideTimer = null
}

function refresh(): void {
  if (tracker) snapshot.value = tracker.snapshot()
  // Bildschirm an, solange die Bridge nachweislich tippt und die Anzeige offen ist.
  setKeepAwake(shouldKeepAwake(snapshot.value, visible.value))
}

function onFinished(gen: number): void {
  if (gen !== generation) return
  if (pollTimer) clearTimeout(pollTimer)
  if (uiTimer) clearInterval(uiTimer)
  pollTimer = uiTimer = null
  kick = null
  keepAlive.end(Date.now()) // fertig oder abgebrochen: Bluetooth noch 120 s ab jetzt
  refresh()
  if (endedCleanly(snapshot.value)) unsettled = false
  hideTimer = setTimeout(() => {
    if (gen !== generation) return
    visible.value = false
    setKeepAwake(false)
  }, HIDE_AFTER_END_MS)
}

export function useTypingProgress() {
  const storage = useStorage()
  const client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
  // Zurück aus dem Hintergrund, während die Bridge noch tippt: sofort nachfragen. Über Bluetooth verbindet das neu
  // (im Hintergrund wurde freigegeben); Fortschritt, Pause und Abbrechen gehen dann wie im WLAN.
  if (!resumeListening) {
    resumeListening = true
    // Kurz danach: Die Bluetooth-Verbindung gibt ihren Hintergrund-Zustand im selben Ereignis frei (bridgeTransport).
    void App.addListener('resume', () => { setTimeout(() => kick?.(), 50) }).catch(() => {
      resumeListening = false
    })
  }
  if (!linkListening) {
    linkListening = true
    onBleLinkEvent((ev) => {
      if (ev === 'remote' && storage.settings.bridgeTransport === 'ble') onLinkLost()
    })
  }
  /** Fortschritt abfragen. Über Bluetooth: Bleibt die Antwort auf der stehenden Leitung aus (auch nach der einen
   *  Nachfrage, bleHttp.ts), zählt das als ein Aussetzer; verloren ist die Leitung erst beim zweiten in Folge, gleich
   *  ob Herzschlag oder Fortschritt (Maintainer 2026-12-08, linkCore.missed). */
  async function fetchStatus() {
    const ble = storage.settings.bridgeTransport === 'ble'
    const epoch = ble ? bleLinkEpoch() : 0
    try {
      return await client.typeStatus()
    } catch (e) {
      if (ble && (e as { uncertain?: boolean } | null)?.uncertain === true && bleLinkConnected()) bleLinkMissed(epoch)
      throw e
    }
  }

  /** Nach einem erfolgreich angenommenen Sendeauftrag aufrufen. `total` = Zeichen des gesendeten Textes.
   *  done/jobId: einen laufenden Auftrag der Bridge wieder anhängen (resumeIfStillTyping). */
  function start(input: { total: number; delayMs: number; done?: number; jobId?: number }): void {
    stopTimers()
    unsettled = true // bis die Bridge das Ende selbst meldet
    keepAlive.start(Date.now(), Math.max(0, input.total - (input.done ?? 0)), input.delayMs)
    const gen = ++generation
    const t = createTypingTracker(input, {
      now: () => Date.now(),
      fetchStatus,
      control: (action) => client.typeControl(action),
    })
    tracker = t
    visible.value = true
    refresh()
    if (t.isFinished()) {
      onFinished(gen)
      return
    }
    uiTimer = setInterval(() => {
      if (gen !== generation) return
      refresh()
      if (t.isFinished()) onFinished(gen)
    }, UI_REFRESH_MS)
    const loop = async (): Promise<void> => {
      if (gen !== generation) return
      const more = await t.poll()
      if (gen !== generation) return
      refresh()
      if (!more) {
        onFinished(gen)
        return
      }
      pollTimer = setTimeout(() => {
        pollTimer = null
        void loop()
      }, t.nextPollInMs())
    }
    // Nur zwischen zwei Abfragen vorziehen (wartet eine Abfrage noch, folgt die nächste ohnehin gleich).
    kick = () => {
      if (gen !== generation || !pollTimer) return
      clearTimeout(pollTimer)
      pollTimer = null
      void loop()
    }
    void loop()
  }

  /** Anhalten, Fortsetzen oder Abbrechen an die Bridge schicken. */
  async function control(action: TypingControl): Promise<void> {
    const t = tracker
    if (!t || controlling.value) return
    const gen = generation
    controlling.value = true
    try {
      await t.control(action)
    } finally {
      controlling.value = false
    }
    if (gen !== generation) return
    refresh()
    // Pause verlängert die Bluetooth-Frist um ihre Dauer (typingKeepAlive.ts).
    const phase = snapshot.value?.phase
    if (phase === 'paused') keepAlive.pause(Date.now())
    else if (phase === 'typing') keepAlive.resume(Date.now())
    if (t.isFinished()) onFinished(gen)
  }

  /**
   * Vor jedem neuen Auftrag aufrufen (nach dem Verbinden, vor POST /type). Wurde der vorige nicht sauber fertig
   * gemeldet (z. B. „Verbindung zur Bridge verloren“ beim Tippen) und tippt die Bridge noch oder ist angehalten:
   * Fortschritt wieder anhängen (Balken, Anhalten, Abbrechen wie gewohnt) und true, dann NICHT senden. Sonst false.
   */
  async function resumeIfStillTyping(): Promise<boolean> {
    const r = await checkBeforeSend(unsettled, () => client.typeStatus())
    if (r.kind === 'send') {
      if (r.settled) unsettled = false
      return false
    }
    const st = r.status
    start({ total: st.total, delayMs: st.delayMs, done: st.done, jobId: st.jobId })
    if (st.state === 'paused') keepAlive.pause(Date.now())
    return true
  }

  /** Nur die Anzeige schliessen. Die Bridge tippt weiter. */
  function dismiss(): void {
    visible.value = false
    setKeepAwake(false)
  }

  /** true, solange die Bridge nachweislich noch an diesem Auftrag arbeitet (tippt oder angehalten ist). */
  const busy = computed(() => {
    const s = snapshot.value
    return !!s && s.source === 'live' && (s.phase === 'typing' || s.phase === 'paused')
  })

  return { snapshot, visible, controlling, busy, start, control, dismiss, resumeIfStillTyping }
}
