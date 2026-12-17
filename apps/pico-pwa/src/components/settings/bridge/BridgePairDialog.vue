<script setup lang="ts">
/**
 * „Bridge koppeln“ (Prototyp Maintainer 2026-12-08): Suchen → Art wählen → Knopf halten → Fertig.
 *   Suchen:  startet von selbst. Bluetooth: die App sucht ohne Auswahlfenster (ble/pairSearch.ts); genau eine neue
 *            Bridge geht ohne Auswahl weiter, mehrere stehen als Liste (die nächste oben). WLAN: Antwortet schon eine
 *            ungekoppelte Bridge, ist sie gefunden; sonst zeigt Android beim ersten Mal unvermeidlich seine Auswahl
 *            (iOS tritt dem Netz „ResQDocs-…“ bei). Schon gekoppelte Bridges stehen nicht in der Liste.
 *   Art:     „Für diese Schicht“ (Gast, 14 h) oder „Eigene Bridge“ (ein Jahr).
 *   Knopf:   Kopplung wie bisher (useBridgePairing.pair, pairingFlow.ts) mit Restzeit; ein kurzer Druck koppelt nie.
 *   Fertig:  bis wann, und dass die App diese Bridge ab jetzt selbst verbindet.
 * „Jetzt neu koppeln“ aus Meine Bridges beginnt gleich bei „Knopf halten“, mit der Art der gemerkten Kopplung.
 * Die Rückfrage „Alte Kopplung entfernen?“ steht hier im Fenster selbst: Ein zweites Fenster läge unter diesem.
 *
 * „Bridge einrichten“ (Build 43, Prototyp „Bridge-Einrichtung 3.0“, Maintainer 2026-12-09): dasselbe Fenster mit der
 * Leiste Verbinden → Firmware → Koppeln → Verbindungsweg (nur, wenn Bluetooth geht) und Fertig (pico/bridgeSetup.ts).
 *   Verbinden:  immer per WLAN (Firmware-Update und Erkennen der Firmware gehen nur darüber), wie im Verbinden-Fenster
 *               (joinBridgeWifi: bekannte Bridge ohne Auswahl, sonst die Auswahl des Systems auf Tipp).
 *   Firmware:   Update wie im Fenster „Firmware“ (useFirmwareUpdate, gemeinsamer Stand). Bei alter Firmware der Kasten
 *               „Update nötig für Kopplung und Bluetooth“. Nach dem Neustart tritt die App dem Bridge-WLAN wieder bei;
 *               klappt das nicht von selbst, „Mit Bridge-WLAN verbinden“; meldet sie sich gar nicht, prüft die App die
 *               Version nach dem Verbinden (das Update kann trotzdem angekommen sein).
 *   Koppeln:    ab „Art wählen“ wie oben (die verbundene Bridge ist gefunden), Hinweis „nur noch gekoppelte Handys“.
 *   Weg:        WLAN vorgewählt, Bluetooth nur, wenn der Ablauf über die Bluetooth-Kachel begann.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import TermText from '@/components/TermText.vue'
import BridgeSheet from './BridgeSheet.vue'
import BridgeSteps from './BridgeSteps.vue'
import BridgeStick from './BridgeStick.vue'
import BridgeSearching from './BridgeSearching.vue'
import { stepState, type Step } from './steps'
import { untilDate, untilTime } from './bridgeTime'
import { useStorage } from '@/storage/useStorage'
import { useBridgePairing } from '@/pico/useBridgePairing'
import { useBridgeConnection } from '@/pico/useBridgeConnection'
import { useBridgeWifi } from '@/pico/bridgeWifi'
import { isNear, newBridges, searchOutcome, PAIR_SEARCH_MS, PAIR_SEARCH_SETTLE_MS } from '@/pico/ble/pairSearch'
import type { SeenBridge } from '@/pico/ble/bleLink'
import { PAIR_WAIT_MS } from '@/pico/pairingFlow'
import { pairingExpiresAt, type BridgePairing } from '@/pico/bridgePairings'
import { usePicoDevice } from '@/pico/usePicoDevice'
import { useFirmwareNotice } from '@/pico/useFirmwareNotice'
import { useFirmwareUpdate } from '@/pico/useFirmwareUpdate'
import { firmwareState, nextStep, preselectedTransport, setupSteps, startStep, type SetupStep } from '@/pico/bridgeSetup'
import { useBridgeSetup, type SetupRequest } from '@/composables/useBridgeSetup'
import { BRIDGE_PAGE_TEXT as T, BRIDGE_PAIRING_TEXT, BRIDGE_SETUP_TEXT as S, INFO, pairPhaseMessage } from '@resqdocs/protocol-core-ui/terms'

const emit = defineEmits<{ (e: 'closed'): void; (e: 'olderBridge'): void }>()
/** Bluetooth zuerst (BridgeBleSheet): Weg vorher, um ihn bei Abbruch wiederherzustellen; null = nicht in diesem Ablauf. */
const viaBle = ref<'wlan' | 'ble' | null>(null)
/** Die Bluetooth-Suche selbst ging nicht (aus, keine Erlaubnis, nicht vorhanden): searchMsg sagt, was zu tun ist. */
const bleProblem = ref(false)
const sheet = ref<InstanceType<typeof BridgeSheet> | null>(null)
const storage = useStorage()
const pairing = useBridgePairing()
const { check, reachable } = useBridgeConnection()
const { joinBridgeWifi, knownWithoutChooser, supported: wifiSupported, held: wifiHeld, leaveBridgeWifi } = useBridgeWifi()
const { status, busy: deviceBusy, fetchStatus } = usePicoDevice()
const fw = useFirmwareUpdate()
const setupState = useBridgeSetup()
const notice = useFirmwareNotice()

/** search … done: Koppeln; connect, firmware, transport, finished: nur im Ablauf „Bridge einrichten“. */
type StepName = 'search' | 'kind' | 'hold' | 'done' | 'connect' | 'firmware' | 'transport' | 'finished'
const step = ref<StepName>('search')
const searchState = ref<'scanning' | 'wifi' | 'many' | 'none'>('scanning')
const searchMsg = ref('')
const searchHint = ref('')
const list = ref<SeenBridge[]>([])
const found = ref<{ name: string; bridgeId?: string } | null>(null)
const kind = ref<'guest' | 'own'>('guest')
const target = ref<BridgePairing | null>(null)
const holdMsg = ref('')
const holding = ref(false)
const secondsLeft = ref(Math.round(PAIR_WAIT_MS / 1000))
const doneText = ref('')
/** Die gefundene Bridge war schon gekoppelt (Ablauf „Bridge einrichten“): kein „Bis dahin verbindet …“. */
const doneAlready = ref(false)

// --- Ablauf „Bridge einrichten“ (null: normales Koppeln) ---
const setup = ref<{ wantBle: boolean; restoreBle: boolean } | null>(null)
const connectState = ref<'idle' | 'joining' | 'connected' | 'failed'>('idle')
const connectMsg = ref('')
/** Ergebnis im Schritt Firmware (fertig oder Fehler); leer, solange nichts gelaufen ist. */
const fwMsg = ref<{ ok: boolean; text: string } | null>(null)
const fwRejoining = ref(false)
/** Ein Schritt wird gerade vorbereitet (Bridge fragen): Weiter nicht doppelt. */
const stepBusy = ref(false)
const way = ref<'wlan' | 'ble'>('wlan')
const fwState = computed(() => fw.updateFor(status.value))
/** Alte Firmware ohne Kopplung (vor 0.6.0): Kasten „Update nötig für Kopplung und Bluetooth“. */
const fwTooOld = computed(() => firmwareState(status.value?.fwVersion) === 'old')
const fwPhaseText = computed(() => {
  switch (fw.phase.value) {
    case 'uploading': return T.fwUploading(Math.round(fw.progress.value * 100))
    case 'verifying': return T.fwVerifying
    case 'rebooting': return T.fwRebooting
    default: return ''
  }
})
/** Schritt der Leiste „Bridge einrichten“ zum laufenden Schritt. */
const setupAt = computed<SetupStep>(() => {
  const s = step.value
  if (s === 'connect' || s === 'firmware' || s === 'transport') return s
  return s === 'finished' ? 'done' : 'pair'
})
const setupBar = computed<Step[]>(() => {
  const list = setupSteps(pairing.bleOk.value)
  const at = setupAt.value === 'done' ? list.length : list.indexOf(setupAt.value)
  const version = status.value?.fwVersion || notice.bridgeVersion.value
  const fwDone = version && firmwareState(version) === 'ok' ? version : S.stepFirmware
  return list.map((name, i): Step => {
    const state = stepState(i, at)
    if (name === 'connect') return { label: i < at ? T.stepConnected : S.stepConnect, icon: 'link', state }
    if (name === 'firmware') return { label: i < at ? fwDone : S.stepFirmware, icon: 'stick', state }
    if (name === 'pair') return { label: i < at ? (kind.value === 'guest' ? T.stepGuestDone : T.stepOwnDone) : T.stepPair, icon: 'hold', state }
    if (name === 'transport') return { label: S.stepTransport, icon: i < at && way.value === 'ble' ? 'ble' : 'wifi', state }
    return { label: T.stepDone, icon: 'check', state }
  })
})
/** Eintrag der Kopplung zur eingerichteten Bridge (Zusammenfassung). */
const pairedEntry = computed(() => pairing.known.value.find((p) => p.bridgeId === found.value?.bridgeId) ?? pairing.known.value[0] ?? null)
const finishedPairLine = computed(() => {
  const p = pairedEntry.value
  if (!p) return ''
  return p.temp ? S.finishedGuest(untilTime(pairingExpiresAt(p), Date.now())) : S.finishedOwn(untilDate(pairingExpiresAt(p)))
})
/** Je Öffnen neu: Ergebnisse einer alten Suche oder Kopplung zählen nach dem Schließen nicht mehr. */
let generation = 0
let stopScan: (() => void) | null = null
let ticker: ReturnType<typeof setInterval> | null = null

const isBle = computed(() => storage.settings.bridgeTransport === 'ble')
const pairRunning = computed(() => pairing.phase.value === 'starting' || pairing.phase.value === 'waiting')
const order: StepName[] = ['search', 'kind', 'hold', 'done']
const steps = computed<Step[]>(() => {
  if (setup.value) return setupBar.value
  const at = step.value === 'done' ? 4 : order.indexOf(step.value)
  return [
    { label: at > 0 ? T.stepFound : T.stepSearch, icon: 'search', state: stepState(0, at) },
    { label: at > 1 ? (kind.value === 'guest' ? T.stepGuestDone : T.stepOwnDone) : T.stepKind, icon: at > 1 && kind.value === 'own' ? 'key' : 'clock', state: stepState(1, at) },
    { label: at > 2 ? T.stepHeld : T.stepHold, icon: 'hold', state: stepState(2, at) },
    { label: at > 3 ? T.stepPaired : T.stepDone, icon: 'check', state: stepState(3, at) },
  ]
})
const holdStatus = computed(() => (pairing.phase.value === 'waiting' ? T.holdWaiting(secondsLeft.value) : T.holdConnecting))

function knownIds(): (string | undefined)[] {
  return pairing.known.value.map((p) => p.bleDeviceId)
}
function isKnown(bridgeId: string): boolean {
  return pairing.known.value.some((p) => p.bridgeId === bridgeId)
}

/** Öffnen: ohne Ziel mit der Suche, mit Ziel (Jetzt neu koppeln) gleich bei „Knopf halten“. */
async function start(o: { target?: BridgePairing; setup?: SetupRequest; viaBle?: boolean } = {}): Promise<void> {
  generation++
  cleanup()
  viaBle.value = null
  if (o.viaBle) {
    // Über Bluetooth suchen und koppeln, ohne WLAN: der Weg muss dafür schon Bluetooth sein (Aufträge gehen darüber).
    viaBle.value = storage.settings.bridgeTransport
    if (viaBle.value !== 'ble') await pairing.setTransport('ble')
  }
  target.value = o.target ?? null
  found.value = o.target ? { name: o.target.name, bridgeId: o.target.bridgeId } : null
  kind.value = o.target && !o.target.temp ? 'own' : o.setup?.kind ?? 'guest'
  list.value = []
  searchMsg.value = ''
  searchHint.value = ''
  holdMsg.value = ''
  doneText.value = ''
  doneAlready.value = false
  setup.value = o.setup ? { wantBle: o.setup.wantBle === true, restoreBle: o.setup.restoreBle === true } : null
  if (o.setup) {
    connectState.value = 'idle'
    connectMsg.value = ''
    fwMsg.value = null
    if (!fw.running.value) fw.reset()
    // Ohne Verbindung ist die Firmware unbekannt: erst verbinden (über WLAN, die Seite Bridge stellt das sicher).
    const facts = { connected: reachable.value === true && !isBle.value, firmware: setupState.firmware.value, paired: setupState.paired.value, bleOk: pairing.bleOk.value }
    const at = fw.running.value ? 'firmware' : startStep(facts, o.setup.at)
    step.value = at === 'pair' ? 'kind' : at === 'done' ? 'finished' : at
    // Koppeln: „Weiter“ erst, wenn die verbundene Bridge gelesen ist (setupPair).
    stepBusy.value = at === 'pair'
    sheet.value?.open()
    const gen = generation
    await pairing.refresh()
    if (gen !== generation) return // inzwischen geschlossen: nichts mehr verbinden
    // Schon gekoppelt (Ablauf ab Verbindungsweg): die Leiste nennt die Art der gemerkten Kopplung.
    const known = pairing.known.value[0]
    if ((at === 'transport' || at === 'done') && known) kind.value = known.temp ? 'guest' : 'own'
    void goSetup(at, { autoStart: o.setup.autoStart === true })
    return
  }
  step.value = o.target ? 'hold' : 'search'
  sheet.value?.open()
  await pairing.refresh()
  if (o.target) {
    await pairing.focusBridge(o.target.bridgeId)
    void startHold()
  } else {
    void search()
  }
}
defineExpose({ start })

async function search(): Promise<void> {
  const gen = generation
  step.value = 'search'
  searchMsg.value = ''
  searchHint.value = ''
  bleProblem.value = false
  list.value = []
  if (isBle.value) {
    await searchBle(gen)
    return
  }
  await searchWifi(gen)
}

async function searchBle(gen: number): Promise<void> {
  searchState.value = 'scanning'
  const seen: SeenBridge[] = []
  let decided = false
  let settle: ReturnType<typeof setTimeout> | null = null
  let done: () => void = () => {}
  const stop = new Promise<void>((r) => (done = r))
  stopScan = done
  const decide = (): void => {
    if (decided || gen !== generation) return
    decided = true
    if (settle) clearTimeout(settle)
    done()
    const outcome = searchOutcome(newBridges(seen, knownIds()))
    if (outcome.kind === 'one') void choose(outcome.bridge)
    else if (outcome.kind === 'many') {
      list.value = outcome.list
      searchState.value = 'many'
    } else {
      searchState.value = 'none'
      searchMsg.value = T.notFound
      searchHint.value = T.notFoundHint
    }
  }
  const r = await pairing.scanNearby(PAIR_SEARCH_MS, (b) => {
    seen.push(b)
    if (!settle && newBridges(seen, knownIds()).length > 0) settle = setTimeout(decide, PAIR_SEARCH_SETTLE_MS)
  }, stop)
  if (gen !== generation) return
  if (!r.ok) {
    decided = true
    if (settle) clearTimeout(settle)
    searchState.value = 'none'
    searchMsg.value = r.error ?? T.notFound
    // Bluetooth aus, nicht erlaubt oder nicht vorhanden: das sagen, nicht „steckt nicht / ältere Bridge“ (Review Build 52).
    bleProblem.value = true
    return
  }
  decide()
}

async function searchWifi(gen: number): Promise<void> {
  searchState.value = 'scanning'
  // Antwortet schon eine ungekoppelte Bridge (von Hand verbunden, iOS), ist sie gefunden.
  const now = (await check(true)) ? await pairing.currentBridge() : null
  if (gen !== generation) return
  if (now && !isKnown(now.bridgeId)) {
    found.value = now
    step.value = 'kind'
    return
  }
  searchState.value = 'wifi'
  const r = await joinBridgeWifi({ choose: true })
  if (gen !== generation) return
  if (r.status === 'connected') {
    const cur = await pairing.currentBridge()
    if (gen !== generation) return
    if (!cur) return failSearch(pairPhaseMessage('unsupported') ?? T.notFound)
    if (isKnown(cur.bridgeId)) return failSearch(T.alreadyPaired(cur.name || 'dieser Bridge'))
    found.value = cur
    step.value = 'kind'
    return
  }
  if (r.status === 'unsupported') return failSearch(T.manualWifi)
  failSearch(r.status === 'cancelled' ? BRIDGE_PAIRING_TEXT.bleSearchCancelled : r.message)
}

/** Ältere Bridge: dieses Fenster schließen (Weg zurück auf den vorigen), die Seite startet „Bridge einrichten“ über WLAN
 *  mit Bluetooth am Ende (runSetup({ wantBle: true })). */
async function olderBridge(): Promise<void> {
  // Weg zuerst zurückstellen, dann schließen: Das close-Ereignis des Fensters kommt später, die Einrichtung über WLAN
  // läse sonst noch „Bluetooth“ und stellte nach einem Abbruch auf Bluetooth (Review Build 52).
  if (viaBle.value === 'wlan') await pairing.setTransport('wlan')
  viaBle.value = null
  sheet.value?.close()
  emit('olderBridge')
}

function failSearch(msg: string): void {
  searchState.value = 'none'
  searchMsg.value = msg
}

async function choose(b: SeenBridge): Promise<void> {
  await pairing.selectBleDevice(b)
  found.value = { name: b.name }
  step.value = 'kind'
}

async function startHold(): Promise<void> {
  const gen = generation
  step.value = 'hold'
  holdMsg.value = ''
  holding.value = true
  try {
    const cur = await pairing.currentBridge()
    if (gen !== generation) return
    const wanted = target.value
    if (wanted && cur && cur.bridgeId !== wanted.bridgeId) {
      holdMsg.value = T.holdWrongBridge(cur.name || 'eine andere Bridge', wanted.name || 'dieser Bridge')
      return
    }
    if (cur) found.value = cur
    const result = await pairing.pair(kind.value === 'guest')
    if (gen !== generation) return
    if (result !== 'paired') {
      holdMsg.value = pairPhaseMessage(result) ?? ''
      return
    }
    const entry = pairing.known.value.find((p) => p.bridgeId === cur?.bridgeId) ?? pairing.known.value[0]
    const name = entry?.name || found.value?.name || 'Die Bridge'
    const until = entry ? pairingExpiresAt(entry) : Date.now()
    doneText.value = kind.value === 'guest' ? T.pairedGuest(name, untilTime(until, Date.now())) : T.pairedOwn(name, untilDate(until))
    step.value = 'done'
  } finally {
    if (gen === generation) holding.value = false
  }
}

// --- Ablauf „Bridge einrichten“ ---
/** Zum Schritt s wechseln und ihn vorbereiten (Bridge fragen, Firmware lesen). */
async function goSetup(s: SetupStep, o: { autoStart?: boolean } = {}): Promise<void> {
  const gen = generation
  if (s === 'connect') {
    step.value = 'connect'
    connectState.value = 'idle'
    connectMsg.value = ''
    // Bekannte Bridge ohne Auswahl des Systems erreichbar: gleich verbinden (wie das Verbinden-Fenster).
    if (wifiSupported.value !== false && (await knownWithoutChooser().catch(() => false)) && gen === generation) await joinSetup({ onlyKnown: true })
    return
  }
  if (s === 'firmware') {
    step.value = 'firmware'
    // Läuft das Update schon (anderswo gestartet oder Fenster neu geöffnet): Ergebnis kommt über den Wächter auf fw.phase.
    if (fw.running.value) return
    fwMsg.value = null
    await fetchStatus()
    if (gen !== generation) return
    // Bridge antwortet nicht mehr: zurück zum Verbinden.
    if (!status.value) return goSetup('connect')
    if (o.autoStart && fwState.value === 'available') void updateFirmware()
    return
  }
  if (s === 'pair') return setupPair(gen)
  if (s === 'transport') {
    way.value = preselectedTransport({ bleOk: pairing.bleOk.value, wantBle: setup.value?.wantBle === true })
    step.value = 'transport'
    return
  }
  step.value = 'finished'
  // Fertig eingerichtet: Die Karte „Neu in 3.0“ auf der Seite Bridge gilt als gelesen.
  setupState.confirmCard()
}

function setupNext(): void {
  void goSetup(nextStep(setupAt.value, pairing.bleOk.value))
}

/** Schritt Verbinden: dem Bridge-WLAN beitreten (o.onlyKnown: ohne Auswahl des Systems, beim Öffnen). */
async function joinSetup(o: { onlyKnown?: boolean } = {}): Promise<void> {
  const gen = generation
  if (connectState.value === 'joining') return
  connectState.value = 'joining'
  connectMsg.value = ''
  // Antwortet schon eine Bridge (z. B. von Hand verbunden), gilt sie.
  if (!(await check(true))) {
    if (gen !== generation) return
    const r = await joinBridgeWifi(o.onlyKnown ? { onlyKnown: true } : {})
    if (gen !== generation) return
    if (r.status !== 'connected') {
      if (o.onlyKnown) {
        connectState.value = 'idle'
        return
      }
      connectState.value = 'failed'
      connectMsg.value = r.status === 'unsupported' ? S.connectManual : r.status === 'cancelled' ? S.connectCancelled : r.status === 'error' ? r.message : S.connectFailed
      return
    }
  }
  if (gen !== generation) return
  connectState.value = 'connected'
  await fetchStatus()
  if (gen !== generation) return
  if (!status.value) {
    connectState.value = 'failed'
    connectMsg.value = S.connectFailed
    return
  }
  // Kurz „Verbunden“ zeigen, dann weiter zur Firmware.
  await new Promise((r) => setTimeout(r, 900))
  if (gen !== generation) return
  void goSetup('firmware')
}

/** Firmware aktualisieren (gemeinsamer Ablauf useFirmwareUpdate). Das Ergebnis setzt der Wächter auf fw.phase, auch
 *  wenn das Fenster erst während des Updates geöffnet wurde. */
async function updateFirmware(): Promise<void> {
  fwMsg.value = null
  await fw.start()
}

/** Ergebnis des (gemeinsamen) Updates im Schritt Firmware: Version neu lesen, Meldung aus phase/error/lost. */
async function applyFirmwareResult(): Promise<void> {
  if (!setup.value || step.value !== 'firmware') return
  const p = fw.phase.value
  if (p === 'done') {
    fwMsg.value = { ok: true, text: T.fwDone(fw.manifest?.version ?? '') }
    await fetchStatus()
  } else if (p === 'error' && !fw.lost.value) {
    fwMsg.value = { ok: false, text: T.fwFailed(fw.error.value ?? '') }
    await fetchStatus()
  }
}
watch(() => fw.phase.value, () => { void applyFirmwareResult() })

/** Während des Neustarts von Hand wieder dem Bridge-WLAN beitreten (Android: Auswahl des Systems). Ein laufendes
 *  automatisches Wiederverbinden wird abgewartet. Das Update fragt die Bridge weiter und meldet sich, sobald sie antwortet. */
async function rejoinDuringUpdate(): Promise<void> {
  if (fwRejoining.value) return
  fwRejoining.value = true
  try {
    await fw.rejoin()
  } finally {
    fwRejoining.value = false
  }
}

/** Die Bridge hat sich nach dem Neustart nicht gemeldet: verbinden und die Version lesen. */
async function verifyAfterReboot(): Promise<void> {
  if (fwRejoining.value) return
  fwRejoining.value = true
  try {
    const r = await fw.verify()
    fwMsg.value = r.ok ? { ok: true, text: T.fwDone(r.version ?? '') } : { ok: false, text: r.version ? T.fwFailed(r.error ?? '') : r.error ?? S.connectFailed }
    await fetchStatus()
  } finally {
    fwRejoining.value = false
  }
}

/** Schritt Koppeln: Die verbundene Bridge ist gefunden; schon gekoppelt: gleich weiter. */
async function setupPair(gen: number): Promise<void> {
  stepBusy.value = true
  try {
    const cur = await pairing.currentBridge()
    if (gen !== generation) return
    if (!cur) {
      // Keine Antwort: erst verbinden. Antwort ohne Kennung: Diese Firmware kann nicht koppeln.
      if (!(await check(true))) return void goSetup('connect')
      if (gen !== generation) return
      await goSetup('firmware')
      if (gen === generation && !fw.running.value) fwMsg.value = { ok: false, text: S.pairNotReady }
      return
    }
    found.value = cur
    const entry = pairing.known.value.find((p) => p.bridgeId === cur.bridgeId)
    if (entry) {
      kind.value = entry.temp ? 'guest' : 'own'
      doneText.value = T.alreadyPaired(cur.name || 'dieser Bridge')
      doneAlready.value = true
      step.value = 'done'
      return
    }
    step.value = 'kind'
  } finally {
    if (gen === generation) stepBusy.value = false
  }
}

/** Schritt Verbindungsweg: Bluetooth gewählt, dann das Handy aus dem Bridge-WLAN zurück ins eigene Netz. */
async function applyTransport(): Promise<void> {
  if (stepBusy.value) return
  stepBusy.value = true
  try {
    if (way.value === 'ble' && pairing.bleOk.value && storage.settings.bridgeTransport !== 'ble') {
      if (wifiHeld.value) await leaveBridgeWifi()
      await pairing.setTransport('ble')
    }
    await goSetup('done')
  } finally {
    stepBusy.value = false
  }
}

// Restzeit, solange die Bridge auf den Knopf wartet (35 s ab der Anfrage, pairingFlow.PAIR_WAIT_MS).
watch(() => pairing.phase.value, (p) => {
  if (ticker) clearInterval(ticker)
  ticker = null
  if (p !== 'waiting') return
  const started = Date.now()
  secondsLeft.value = Math.round(PAIR_WAIT_MS / 1000)
  ticker = setInterval(() => {
    secondsLeft.value = Math.max(0, Math.round((PAIR_WAIT_MS - (Date.now() - started)) / 1000))
  }, 1000)
})

function cleanup(): void {
  stopScan?.()
  stopScan = null
  if (ticker) clearInterval(ticker)
  ticker = null
  // Rückfrage „alte Kopplung entfernen?“ offen und das Fenster geht zu (✕, Abbrechen, Zurück): als „behalten“
  // beantworten, sonst bliebe die Kopplung hängen und jedes weitere Koppeln täte nichts.
  pairing.answerStaleOwn(false)
}
function onClose(): void {
  generation++
  cleanup()
  // Der Ablauf hatte für sich von Bluetooth auf WLAN gestellt und wurde abgebrochen: den vorigen Weg wiederherstellen
  // (nie während eines Updates, das läuft über WLAN; mit gewähltem Verbindungsweg ist der Ablauf fertig).
  if (setup.value?.restoreBle && step.value !== 'finished' && !fw.running.value && storage.settings.bridgeTransport === 'wlan') void pairing.setTransport('ble')
  // Bluetooth zuerst, aber nicht gekoppelt: den Weg von vorher wiederherstellen.
  if (viaBle.value === 'wlan' && step.value !== 'done') void pairing.setTransport('wlan')
  viaBle.value = null
  emit('closed')
}
onBeforeUnmount(cleanup)
</script>

<template>
  <BridgeSheet ref="sheet" :title="setup ? S.title : T.pairTitle" @close="onClose">
    <div class="space-y-5" data-pair-flow :data-setup-flow="setup ? '' : undefined">
      <BridgeSteps :steps="steps" />

      <!-- Bridge einrichten, 1 Verbinden (immer WLAN) -->
      <template v-if="step === 'connect'">
        <BridgeSearching v-if="connectState === 'joining'" :title="S.connectSearching" :hint="S.connectSearchingHint" data-setup-joining />
        <div v-else-if="connectState === 'connected'" class="space-y-2 py-2 text-center" role="status" data-setup-connected>
          <BridgeStick size="small" :lit="true" class="mx-auto" />
          <p class="text-lg font-bold">{{ status?.name || 'Bridge' }}</p>
          <p class="flex items-center justify-center gap-1.5 text-[15px] text-success"><span class="inline-block size-[9px] shrink-0 rounded-full bg-success" aria-hidden="true"></span>{{ T.connectedVia('wlan') }}</p>
          <p class="text-[15px] text-base-content/75">{{ T.checking }}</p>
        </div>
        <template v-else>
          <div class="space-y-1 pt-1 text-center">
            <BridgeStick size="small" class="mx-auto" />
            <p class="pt-2 text-[17px] font-bold">{{ S.connectTitle }}</p>
            <p class="mx-auto max-w-[300px] text-[15px] leading-snug text-base-content/75">{{ S.connectHint }}</p>
          </div>
          <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
            <span>{{ T.noInternet }}</span>
          </div>
          <p v-if="wifiSupported === false && !connectMsg" class="text-center text-sm text-base-content/75" data-setup-connect-manual>{{ S.connectManual }}</p>
          <p v-if="connectMsg" class="text-center text-sm" :class="connectState === 'failed' && connectMsg !== S.connectCancelled ? 'text-error' : 'text-base-content/75'" role="status" data-setup-connect-msg>{{ connectMsg }}</p>
          <button v-if="wifiSupported !== false" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-setup-join @click="joinSetup()">{{ T.connectWlan }}</button>
          <button v-else type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-setup-recheck @click="joinSetup()">{{ T.advCheck }}</button>
        </template>
      </template>

      <!-- Bridge einrichten, 2 Firmware (Update wie im Fenster „Firmware“) -->
      <template v-else-if="step === 'firmware'">
        <div class="grid grid-cols-2 gap-2.5">
          <div class="space-y-1 rounded-2xl border border-base-300 px-3.5 py-3">
            <span class="block text-[13px] text-base-content/75">{{ T.fwOnBridge }}</span>
            <span class="block text-xl font-bold" data-setup-fw-bridge>{{ status?.fwVersion || notice.bridgeVersion.value || T.fwUnknown }}</span>
          </div>
          <div class="space-y-1 rounded-2xl px-3.5 py-3" :class="fwState === 'available' && !fwMsg?.ok ? 'border-2 border-base-content bg-base-200' : 'border border-base-300'">
            <span class="block text-[13px] text-base-content/75">{{ T.fwInApp }}</span>
            <span class="block text-xl font-bold">{{ fw.manifest?.version || T.fwUnknown }}</span>
          </div>
        </div>
        <template v-if="fw.running.value">
          <div class="space-y-2.5" role="status" data-setup-fw-progress>
            <span class="block text-base font-semibold">{{ fwPhaseText }}</span>
            <progress class="progress progress-secondary h-2.5 w-full" :value="fw.progress.value" max="1" />
            <span v-if="fw.phase.value !== 'rebooting'" class="block text-sm text-base-content/75">{{ T.fwRunningNote }}</span>
          </div>
          <!-- Neustart: Android ohne bekannte Bridge-Adresse braucht einen Tipp (gleich), sonst erst nach längerem Warten. -->
          <template v-if="fw.phase.value === 'rebooting' && (fw.needsTap.value || fw.waiting.value)">
            <p class="text-[15px] leading-snug" data-setup-fw-waiting>{{ fw.needsTap.value ? S.fwRejoinTap : S.fwWaiting }}</p>
            <button type="button" class="btn btn-outline min-h-12 w-full rounded-xl" :disabled="fwRejoining" data-setup-fw-rejoin @click="rejoinDuringUpdate">
              <span v-if="fwRejoining" class="loading loading-spinner loading-sm"></span>{{ T.connectWlan }}
            </button>
          </template>
        </template>
        <template v-else-if="fw.lost.value">
          <p class="text-[15px] leading-snug" role="status" data-setup-fw-lost>{{ S.fwLost }}</p>
          <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="fwRejoining" data-setup-fw-verify @click="verifyAfterReboot">
            <span v-if="fwRejoining" class="loading loading-spinner loading-sm"></span>{{ T.connectWlan }}
          </button>
        </template>
        <template v-else-if="fwMsg?.ok">
          <p class="text-[15px] text-success" role="status" data-setup-fw-done>{{ fwMsg.text }}</p>
          <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="stepBusy" data-setup-next @click="setupNext">{{ T.next }}</button>
        </template>
        <p v-else-if="deviceBusy || !status" class="flex min-h-11 items-center gap-2 text-sm text-base-content/75" role="status"><span class="loading loading-spinner loading-sm"></span></p>
        <template v-else>
          <p v-if="fwMsg" class="text-sm text-error" role="status" data-setup-fw-error>{{ fwMsg.text }}</p>
          <template v-if="fwState === 'available'">
            <section v-if="fwTooOld" class="space-y-1 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4" :aria-label="S.fwNeededTitle" data-setup-fw-needed>
              <p class="text-base font-bold">{{ S.fwNeededTitle }}</p>
              <p class="text-[15px] leading-snug">{{ S.fwNeeded(status?.fwVersion ?? '') }}</p>
            </section>
            <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
              <span>{{ T.fwKeepPlugged }}</span>
            </div>
            <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-setup-fw-start @click="updateFirmware">{{ fwMsg ? T.tryAgain : T.fwStart }}</button>
            <button v-if="fwTooOld" type="button" class="btn btn-ghost min-h-12 w-full rounded-xl" data-setup-later @click="sheet?.close()">{{ S.later }}</button>
            <button v-else type="button" class="btn btn-outline min-h-12 w-full rounded-xl" :disabled="stepBusy" data-setup-next @click="setupNext">{{ T.next }}</button>
          </template>
          <template v-else-if="fwState === 'up-to-date'">
            <p class="text-[15px] text-success">{{ T.fwUpToDate }}</p>
            <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="stepBusy" data-setup-next @click="setupNext">{{ T.next }}</button>
          </template>
          <template v-else>
            <p v-if="fwState === 'unsupported'" class="text-[15px]">{{ T.fwUnsupported(status?.fwVersion ?? '') }}</p>
            <p v-else class="text-[15px]">{{ T.fwNoBundle }}</p>
            <button type="button" class="btn btn-outline min-h-12 w-full rounded-xl" @click="sheet?.close()">{{ T.close }}</button>
          </template>
        </template>
      </template>

      <!-- Bridge einrichten, 4 Verbindungsweg (nur, wenn Bluetooth geht) -->
      <template v-else-if="step === 'transport'">
        <h4 class="text-[17px] font-bold">{{ S.transportQuestion }}</h4>
        <div class="grid grid-cols-2 gap-2.5" role="group" :aria-label="T.transport">
          <button
            v-for="t in (['wlan', 'ble'] as const)"
            :key="t"
            type="button"
            class="flex min-h-[124px] flex-col items-start space-y-1.5 rounded-2xl p-3.5 text-left"
            :class="way === t ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"
            :aria-pressed="way === t"
            :data-setup-transport="t"
            @click="way = t"
          >
            <svg v-if="t === 'wlan'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class="size-[30px]" aria-hidden="true"><path d="M8.3 15a5.2 5.2 0 0 1 7.4 0M5.1 11.9a9.7 9.7 0 0 1 13.8 0M1.9 8.7a14.2 14.2 0 0 1 20.2 0" /><circle cx="12" cy="18.6" r="1" fill="currentColor" /></svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-[30px]" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg>
            <span class="text-base font-bold">{{ t === 'wlan' ? 'WLAN' : 'Bluetooth' }}</span>
            <span class="text-[13px] leading-snug text-base-content/75">{{ t === 'wlan' ? T.wlanTileHint : T.bleTileHint }}</span>
          </button>
        </div>
        <div class="space-y-1.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <p v-for="i in INFO.bridgeTransport.items" :key="i.term"><strong>{{ i.term }}:</strong> {{ i.text }}</p>
          <p>{{ INFO.bridgeTransport.text }} <TermText :text="S.transportChange" /></p>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="stepBusy" data-setup-transport-next @click="applyTransport">{{ T.next }}</button>
      </template>

      <!-- Bridge einrichten: Fertig -->
      <template v-else-if="step === 'finished'">
        <div class="space-y-2.5 py-2 text-center" role="status" data-setup-finished>
          <span class="mx-auto grid size-[72px] place-items-center rounded-full bg-success/15 text-success" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="size-10"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <p class="text-xl font-bold">{{ S.finishedTitle }}</p>
        </div>
        <ul class="space-y-1 text-[15px]">
          <li v-for="line in [S.finishedFirmware(status?.fwVersion || notice.bridgeVersion.value || fw.manifest?.version || ''), finishedPairLine, S.finishedWay(storage.settings.bridgeTransport === 'ble' ? 'ble' : 'wlan')].filter(Boolean)" :key="line" class="flex items-start gap-2.5 py-1">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            <span>{{ line }}</span>
          </li>
        </ul>
        <div v-if="!pairing.bleOk.value" class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ S.finishedNoBle }}</span>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-setup-finish @click="sheet?.close()">{{ T.done }}</button>
      </template>

      <!-- 1 Suchen -->
      <template v-else-if="step === 'search'">
        <BridgeSearching v-if="searchState === 'scanning' || searchState === 'wifi'" :title="T.searching" :hint="searchState === 'wifi' ? T.searchingWifi : T.searchingHint" data-pair-searching />
        <div v-else-if="searchState === 'many'" class="space-y-2.5" data-pair-list>
          <p class="text-[17px] font-bold">{{ T.foundMany(list.length) }}</p>
          <p class="text-sm text-base-content/75">{{ T.foundManyHint }}</p>
          <button
            v-for="(b, i) in list"
            :key="b.deviceId"
            type="button"
            class="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left"
            :class="i === 0 ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"
            data-pair-choice
            @click="choose(b)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-6 shrink-0" aria-hidden="true"><path d="M7 7l10 10-5 5V2l5 5L7 17" /></svg>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base" :class="i === 0 ? 'font-bold' : 'font-semibold'">{{ b.name }}</span>
              <span class="block text-[13px]" :class="isNear(list, i) ? 'text-success' : 'text-base-content/75'">{{ isNear(list, i) ? T.near : T.far }}</span>
            </span>
            <span class="text-xl text-base-content/75" aria-hidden="true">›</span>
          </button>
          <p class="text-[13px] text-base-content/75">{{ T.alreadyListed }}</p>
        </div>
        <!-- Bluetooth zuerst: keine Fehlermeldung, sondern zwei mögliche Gründe zum Antippen (Entwurf „Bluetooth einrichten 3.0“). -->
        <div v-else-if="viaBle && !bleProblem" class="space-y-3" data-pair-none-ble-first>
          <p class="text-base" role="status">{{ S.bleFirstNone }}</p>
          <button v-for="w in (['away', 'old'] as const)" :key="w" type="button" class="flex min-h-[76px] w-full items-start gap-3.5 rounded-2xl border border-base-300 bg-base-100 p-3.5 text-left" :data-ble-first-why="w" @click="w === 'away' ? search() : olderBridge()">
            <span class="min-w-0">
              <span class="block text-base font-bold">{{ w === 'away' ? S.bleFirstAway : S.bleFirstOld }}</span>
              <span class="block text-sm leading-snug text-base-content/75">{{ w === 'away' ? S.bleFirstAwaySub : S.bleFirstOldSub }}</span>
            </span>
          </button>
        </div>
        <div v-else class="space-y-3 text-center" data-pair-none>
          <p class="font-semibold" role="status">{{ searchMsg }}</p>
          <p v-if="searchHint" class="text-sm text-base-content/75">{{ searchHint }}</p>
          <button type="button" class="btn btn-outline min-h-12 w-full rounded-xl text-base" data-pair-search-again @click="search">{{ T.searchAgain }}</button>
        </div>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ T.recognize }}</span>
        </div>
      </template>

      <!-- 2 Art wählen -->
      <template v-else-if="step === 'kind'">
        <div class="space-y-2.5" role="radiogroup" :aria-label="T.stepKind">
          <h4 class="text-[17px] font-bold">{{ T.kindQuestion(found?.name || 'die Bridge') }}</h4>
          <button
            v-for="k in (['guest', 'own'] as const)"
            :key="k"
            type="button"
            role="radio"
            class="flex min-h-[76px] w-full items-start gap-3.5 rounded-2xl p-3.5 text-left"
            :class="kind === k ? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"
            :aria-checked="kind === k"
            :data-pair-kind="k"
            @click="kind = k"
          >
            <span class="grid size-11 shrink-0 place-items-center rounded-xl" :class="k === 'guest' ? 'bg-primary/15 text-primary' : 'bg-secondary text-secondary-content'" aria-hidden="true">
              <svg v-if="k === 'guest'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" class="size-6"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="size-6"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3M14 9l2 2" /></svg>
            </span>
            <span class="min-w-0">
              <span class="block text-base font-bold">{{ k === 'guest' ? T.kindGuest : T.kindOwn }}</span>
              <span class="block text-sm leading-snug text-base-content/75">{{ k === 'guest' ? T.kindGuestHint : T.kindOwnHint }}</span>
            </span>
          </button>
        </div>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ T.why }}</span>
        </div>
        <!-- Einrichten nach dem Update: Danach nimmt die Bridge nur noch gekoppelte Handys mit 3.0 an. -->
        <div v-if="setup" class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug" data-setup-only-paired>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ S.pairOnlyPaired }}</span>
        </div>
        <button type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" :disabled="stepBusy" data-pair-next @click="startHold">{{ T.next }}</button>
      </template>

      <!-- 3 Knopf halten -->
      <template v-else-if="step === 'hold'">
        <div class="space-y-3.5 pt-2 text-center">
          <BridgeStick size="large" class="mx-auto" />
          <p class="mx-auto max-w-[300px] text-lg font-bold leading-snug">{{ T.holdTitle }}</p>
          <p v-if="holding && !holdMsg" class="flex min-h-6 items-center justify-center gap-2 text-[15px] text-base-content/75" role="status" data-pair-countdown>
            <span class="inline-block size-4 animate-spin rounded-full border-2 border-base-300 border-t-primary" aria-hidden="true"></span>{{ holdStatus }}
          </p>
          <p v-else-if="holdMsg" class="text-[15px] text-error" role="status" data-pair-error>{{ holdMsg }}</p>
        </div>
        <!-- Rückfrage aus dem Ablauf (pairingFlow dropStale): hier im Fenster, nicht als zweites Fenster. -->
        <div v-if="pairing.staleQuestion.value" class="space-y-3 rounded-2xl border-2 border-error/40 bg-error/5 p-4" role="alertdialog" :aria-label="T.staleTitle" data-pair-stale>
          <p class="font-semibold">{{ T.staleTitle }}</p>
          <p class="text-sm">{{ BRIDGE_PAIRING_TEXT.staleQuestion(pairing.staleQuestion.value.name) }}</p>
          <div class="grid grid-cols-2 gap-2.5">
            <button type="button" class="btn btn-ghost min-h-12" @click="pairing.answerStaleOwn(false)">{{ T.staleKeep }}</button>
            <button type="button" class="btn btn-error min-h-12" @click="pairing.answerStaleOwn(true)">{{ T.staleRemove }}</button>
          </div>
        </div>
        <div class="flex items-start gap-2.5 rounded-2xl bg-base-200 p-3 text-sm leading-snug">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="mt-px size-[22px] shrink-0 text-base-content/75" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.6" r="0.6" fill="currentColor" /></svg>
          <span>{{ T.holdShortPress }}</span>
        </div>
        <button v-if="holdMsg && !pairRunning" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-pair-retry @click="startHold">{{ T.retry }}</button>
        <button type="button" class="btn btn-outline min-h-13 w-full rounded-xl text-base" data-pair-cancel @click="sheet?.close()">{{ T.cancel }}</button>
      </template>

      <!-- 4 Fertig -->
      <template v-else>
        <div class="space-y-2.5 py-2 text-center" role="status" data-pair-done>
          <span class="mx-auto grid size-[72px] place-items-center rounded-full bg-success/15 text-success" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="size-10"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <p class="text-xl font-bold">{{ T.stepPaired }}</p>
          <p class="mx-auto max-w-[300px] text-base leading-snug">{{ doneText }}</p>
          <p v-if="!doneAlready" class="mx-auto max-w-[300px] text-sm text-base-content/75">{{ T.pairedAuto }}</p>
        </div>
        <button v-if="setup" type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-setup-next @click="setupNext">{{ T.next }}</button>
        <button v-else type="button" class="btn btn-primary min-h-13 w-full rounded-xl text-[17px]" data-pair-finish @click="sheet?.close()">{{ T.done }}</button>
      </template>
    </div>
  </BridgeSheet>
</template>
