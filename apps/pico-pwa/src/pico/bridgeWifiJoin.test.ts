// „Mit Bridge-WLAN verbinden“: Zuordnung der Systemantwort zum Ergebnis für die Oberfläche (rein, ohne Gerät).
// Verbunden heißt erst, wenn die Bridge antwortet. Ohne nativen Weg (Browser, ältere App-Hülle, Android vor 10)
// lautet das Ergebnis „unsupported“, damit die Oberfläche auf „Von Hand verbinden“ zurückfällt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BRIDGE_WIFI_PASSWORD,
  BRIDGE_WIFI_PREFIX,
  JOIN_CHECK_PAUSE_MS,
  JOIN_WAIT_MS,
  MSG_FAILED,
  MSG_NO_BRIDGE,
  MSG_NO_WIFI_FOUND,
  MSG_WIFI_OFF,
  failedMessage,
  joinBridgeWifiWith,
  wifiStatusWith,
  type BridgeWifiNative,
  type JoinDeps,
  type NativeJoinReply,
} from './bridgeWifiJoin.ts'

interface Rig {
  deps: JoinDeps
  joins: { ssidPrefix: string; passphrase: string }[]
  checks: boolean[]
  waits: number[]
}

/** `answers`: Antworten der Bridge-Prüfung der Reihe nach; danach bleibt es bei „nicht erreichbar“. */
function rig(platform: string, reply: NativeJoinReply | Error, answers: boolean[] = []): Rig {
  const r: Rig = { joins: [], checks: [], waits: [], deps: undefined as unknown as JoinDeps }
  let clock = 0
  const native: BridgeWifiNative = {
    async join(options) {
      r.joins.push(options)
      if (reply instanceof Error) throw reply
      return reply
    },
    async leave() {},
    async status() {
      return { supported: true, held: false }
    },
  }
  r.deps = {
    platform,
    native,
    async check(force) {
      r.checks.push(force)
      return answers[r.checks.length - 1] ?? false
    },
    async wait(ms) {
      r.waits.push(ms)
      clock += ms
    },
    now: () => clock,
  }
  return r
}

test('Zugangsdaten: Präfix und das öffentliche Passwort der Bridge', () => {
  assert.equal(BRIDGE_WIFI_PREFIX, 'ResQDocs-')
  assert.equal(BRIDGE_WIFI_PASSWORD, 'resqdocs2026')
})

test('Browser: nicht unterstützt, das Plugin wird gar nicht gefragt', async () => {
  const r = rig('web', { status: 'connected' }, [true])
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'unsupported' })
  assert.equal(r.joins.length, 0)
  assert.equal(r.checks.length, 0)
})

test('Beitritt fragt mit Präfix und Passwort; verbunden erst, wenn die Bridge antwortet', async () => {
  for (const [platform, status] of [['android', 'connected'], ['ios', 'applied']] as const) {
    const r = rig(platform, { status }, [false, false, true])
    assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'connected' })
    assert.deepEqual(r.joins, [{ ssidPrefix: 'ResQDocs-', passphrase: 'resqdocs2026' }])
    assert.deepEqual(r.checks, [true, true, true], 'jede Prüfung umgeht die Drossel')
    assert.deepEqual(r.waits, [JOIN_CHECK_PAUSE_MS, JOIN_CHECK_PAUSE_MS])
  }
})

test('System meldet Erfolg, die Bridge antwortet aber nicht: Fehler mit kurzem Text, nach begrenzter Zeit', async () => {
  const r = rig('ios', { status: 'applied' })
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'error', message: MSG_NO_BRIDGE })
  const waited = r.waits.reduce((a, b) => a + b, 0)
  assert.ok(waited >= JOIN_WAIT_MS && waited < JOIN_WAIT_MS + 2 * JOIN_CHECK_PAUSE_MS, `gewartet: ${waited} ms`)
  assert.equal(r.checks.length, r.waits.length + 1)
})

test('Abgebrochen bzw. abgelehnt: kein Fehler, keine Prüfung der Bridge', async () => {
  const r = rig('android', { status: 'cancelled' })
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'cancelled' })
  assert.equal(r.checks.length, 0)
})

test('Rückfall: Android vor 10 und fehlendes Plugin gelten als nicht unterstützt', async () => {
  assert.deepEqual(await joinBridgeWifiWith(rig('android', { status: 'unsupported' }).deps), { status: 'unsupported' })
  const missing = Object.assign(new Error('"ResQBridgeWifi" plugin is not implemented on android'), { code: 'UNIMPLEMENTED' })
  assert.deepEqual(await joinBridgeWifiWith(rig('android', missing).deps), { status: 'unsupported' })
})

test('Fehler bekommen einen kurzen Text', async () => {
  assert.deepEqual(await joinBridgeWifiWith(rig('android', { status: 'wifiOff' }).deps), { status: 'error', message: MSG_WIFI_OFF })
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', { status: 'failed', detail: 'internal' }).deps), {
    status: 'error',
    message: `${MSG_FAILED} (internal)`,
  })
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', { status: 'failed' }).deps), { status: 'error', message: MSG_FAILED })
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', {}).deps), { status: 'error', message: MSG_FAILED }, 'unbekannte Antwort')
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', new Error('kaputt')).deps), { status: 'error', message: MSG_FAILED })
  assert.ok(failedMessage('x'.repeat(200)).length < 100, 'Systemcode wird gekürzt')
  for (const m of [MSG_WIFI_OFF, MSG_NO_BRIDGE, MSG_NO_WIFI_FOUND, MSG_FAILED]) assert.ok(m.length <= 60, m)
})

test('Status: im Browser nie unterstützt; ein Fehler des Plugins heißt nicht unterstützt', async () => {
  const native = rig('web', {}).deps.native
  assert.deepEqual(await wifiStatusWith('web', native), { supported: false, held: false, sdkInt: null })
  assert.deepEqual(await wifiStatusWith('android', native), { supported: true, held: false, sdkInt: null })
  const broken: BridgeWifiNative = { ...native, status: async () => { throw new Error('fehlt') } }
  assert.deepEqual(await wifiStatusWith('ios', broken), { supported: false, held: false, sdkInt: null })
  const old: BridgeWifiNative = { ...native, status: async () => ({ supported: false, held: false }) }
  assert.deepEqual(await wifiStatusWith('android', old), { supported: false, held: false, sdkInt: null })
})

test('iOS ohne Bridge in Reichweite: „unknown“ wird zu einem klaren Satz, andere Fehler behalten ihren Code', async () => {
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', { status: 'failed', detail: 'unknown' }).deps), { status: 'error', message: MSG_NO_WIFI_FOUND })
  assert.doesNotMatch(MSG_NO_WIFI_FOUND, /unknown|\(/, 'kein Systemcode im Text')
  // Nur iOS und nur dieser Fehler: alles andere bleibt bei der allgemeinen Meldung mit Code.
  assert.deepEqual(await joinBridgeWifiWith(rig('android', { status: 'failed', detail: 'unknown' }).deps), { status: 'error', message: `${MSG_FAILED} (unknown)` })
  assert.deepEqual(await joinBridgeWifiWith(rig('ios', { status: 'failed', detail: 'internal' }).deps), { status: 'error', message: `${MSG_FAILED} (internal)` })
})

// --- Bekannte Bridges zuerst („meine Bridges“), die Auswahl des Systems nur als Rückfall ---------------------
import { knownBridgeFrom, wifiCandidates, approvalKey, MAX_EXACT_ANDROID, knownMissedMessage } from './bridgeWifiJoin.ts'

const KNOWN = { ssid: 'ResQDocs-a1b2', bssid: '28:cd:c1:00:11:22' }
const OTHER = { ssid: 'ResQDocs-RTW2', bssid: '28:cd:c1:00:11:33' }
const THIRD = { ssid: 'ResQDocs-RTW3', bssid: '28:cd:c1:00:11:44' }
const PREFIX = { ssidPrefix: BRIDGE_WIFI_PREFIX, passphrase: BRIDGE_WIFI_PASSWORD }

/** Wie rig, aber mit einer Antwortfolge des Systems je Anfrage, bekannten Bridges und gemerkten Zustimmungen. */
function rigSeq(platform: string, replies: NativeJoinReply[], answers: boolean[], known: (typeof KNOWN)[], approved: (typeof KNOWN)[] = known) {
  const r = rig(platform, { status: 'connected' }, answers) as Rig & { remembered: number; marked: string[] }
  r.remembered = 0
  r.marked = []
  r.deps.native.join = async (options) => {
    r.joins.push(options)
    return replies[r.joins.length - 1] ?? { status: 'failed' }
  }
  r.deps.candidates = async () => known
  r.deps.approved = (b) => approved.some((a) => approvalKey(a) === approvalKey(b))
  r.deps.markApproved = (b) => { r.marked.push(approvalKey(b)) }
  r.deps.remember = async () => {
    r.remembered++
    return KNOWN // die Bridge, die jetzt antwortet (GET /status)
  }
  return r
}

test('Android, bekannte und schon einmal verbundene Bridge: genau dieses Netz mit Zeitlimit, ohne Auswahlfenster', async () => {
  const r = rigSeq('android', [{ status: 'connected' }], [true], [KNOWN])
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'connected' })
  assert.deepEqual(r.joins, [{ ...PREFIX, ...KNOWN, timeout: true }])
  assert.equal(r.remembered, 1)
  assert.deepEqual(r.marked, [approvalKey(KNOWN)])
})

test('Android, bekannte Bridge nie über WLAN verbunden (z. B. über Bluetooth gekoppelt): gleich die Auswahl des Systems', async () => {
  // Eine gezielte Anfrage ohne frühere Zustimmung zeigt eine Rückfrage, die ohne Bridge ewig offen bliebe (Fall i).
  const r = rigSeq('android', [{ status: 'connected' }], [true], [KNOWN], [])
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'connected' })
  assert.deepEqual(r.joins, [PREFIX])
  assert.deepEqual(r.marked, [approvalKey(KNOWN)], 'nach der Auswahl gemerkt: nächstes Mal ohne Auswahlfenster')
})

test('Android, mehrere bekannte Bridges: zuletzt genutzte zuerst, nicht da -> die nächste, höchstens zwei, dann die Auswahl', async () => {
  const two = rigSeq('android', [{ status: 'notFound' }, { status: 'connected' }], [true], [KNOWN, OTHER])
  assert.deepEqual(await joinBridgeWifiWith(two.deps), { status: 'connected' })
  assert.deepEqual(two.joins.map((j) => j.ssid), [KNOWN.ssid, OTHER.ssid])
  assert.equal(MAX_EXACT_ANDROID, 2)
  const none = rigSeq('android', [{ status: 'notFound' }, { status: 'notFound' }, { status: 'connected' }], [true], [KNOWN, OTHER, THIRD])
  assert.deepEqual(await joinBridgeWifiWith(none.deps), { status: 'connected' })
  assert.deepEqual(none.joins.map((j) => j.ssid ?? 'Auswahl'), [KNOWN.ssid, OTHER.ssid, 'Auswahl'])
})

test('Android: Rückfrage des Systems abgebrochen -> „Nicht verbunden“, kein zweites Auswahlfenster', async () => {
  const r = rigSeq('android', [{ status: 'cancelled' }], [], [KNOWN, OTHER])
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'cancelled' })
  assert.equal(r.joins.length, 1)
})

test('Zustimmung gilt je Name und Adresse: umbenannte Bridge gilt als neu (Fall ii)', async () => {
  const renamed = { ssid: 'ResQDocs-neu', bssid: KNOWN.bssid }
  const r = rigSeq('android', [{ status: 'connected' }], [true], [renamed], [KNOWN])
  await joinBridgeWifiWith(r.deps)
  assert.deepEqual(r.joins, [PREFIX], 'alte Zustimmung (alter Name) zählt nicht')
  assert.notEqual(approvalKey(renamed), approvalKey(KNOWN))
})

test('„Andere Bridge wählen“: gleich die Auswahl, keine bekannte vorziehen', async () => {
  for (const platform of ['android', 'ios']) {
    const r = rigSeq(platform, [{ status: platform === 'ios' ? 'applied' : 'connected' }], [true], [KNOWN])
    r.deps.choose = true
    assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'connected' })
    assert.deepEqual(r.joins, [PREFIX], platform)
  }
})

test('iOS: genau das Netz der zuletzt genutzten Bridge zuerst; nicht da oder antwortet nicht -> per Namensanfang', async () => {
  const ok = rigSeq('ios', [{ status: 'applied' }], [true], [KNOWN, OTHER])
  assert.deepEqual(await joinBridgeWifiWith(ok.deps), { status: 'connected' })
  assert.deepEqual(ok.joins, [{ ...PREFIX, ssid: KNOWN.ssid }])
  assert.equal(ok.remembered, 1)
  const missing = rigSeq('ios', [{ status: 'failed', detail: 'internal' }, { status: 'applied' }], [true], [KNOWN])
  assert.deepEqual(await joinBridgeWifiWith(missing.deps), { status: 'connected' })
  assert.deepEqual(missing.joins, [{ ...PREFIX, ssid: KNOWN.ssid }, PREFIX])
  const silent = rigSeq('ios', [{ status: 'applied' }, { status: 'applied' }], [...Array(11).fill(false), true], [KNOWN]) // 8 s keine Antwort, dann per Namensanfang
  assert.deepEqual(await joinBridgeWifiWith(silent.deps), { status: 'connected' })
  assert.deepEqual(silent.joins, [{ ...PREFIX, ssid: KNOWN.ssid }, PREFIX])
  const denied = rigSeq('ios', [{ status: 'cancelled' }], [], [KNOWN])
  assert.deepEqual(await joinBridgeWifiWith(denied.deps), { status: 'cancelled' })
  assert.equal(denied.joins.length, 1)
  const fresh = rigSeq('ios', [{ status: 'applied' }], [true], [])
  await joinBridgeWifiWith(fresh.deps)
  assert.deepEqual(fresh.joins, [PREFIX], 'ohne bekannte Bridge wie bisher')
})

test('Merken scheitert (ältere Firmware, Netzfehler): Verbindung bleibt trotzdem „verbunden“', async () => {
  const r = rigSeq('android', [{ status: 'connected' }], [true], [])
  r.deps.remember = async () => {
    throw new Error('Status fehlgeschlagen')
  }
  assert.deepEqual(await joinBridgeWifiWith(r.deps), { status: 'connected' })
})

test('knownBridgeFrom: nur ResQDocs-Netz mit gültiger, echter Adresse', () => {
  assert.deepEqual(knownBridgeFrom({ name: 'ResQDocs-a1b2', bssid: '28:CD:C1:00:11:22' }), KNOWN)
  assert.equal(knownBridgeFrom({ name: 'ResQDocs-a1b2' }), null, 'ältere Firmware ohne bssid')
  assert.equal(knownBridgeFrom({ name: 'Fremdes-WLAN', bssid: KNOWN.bssid }), null)
  assert.equal(knownBridgeFrom({ name: 'ResQDocs-', bssid: KNOWN.bssid }), null)
  assert.equal(knownBridgeFrom({ name: 'ResQDocs-a1b2', bssid: '02:00:00:00:00:00' }), null, 'von Android verdeckte Adresse')
  assert.equal(knownBridgeFrom({ name: 'ResQDocs-a1b2', bssid: '28cdc1001122' }), null)
  assert.equal(knownBridgeFrom(null), null)
})

test('wifiCandidates: Kopplungen in ihrer Reihenfolge (verwaltete und Gast-Bridges), dahinter die zuletzt verbundene', () => {
  const pairings = [
    { name: 'ResQDocs-RTW2', bssid: '28:CD:C1:00:11:33' }, // Gast, zuletzt genutzt
    { name: 'ResQDocs-eigen' }, // über Bluetooth gekoppelt, noch keine BSSID: kein gezieltes Ziel
    { name: 'ResQDocs-a1b2', bssid: '28:cd:c1:00:11:22' }, // eigene
  ]
  assert.deepEqual(wifiCandidates(pairings, THIRD), [OTHER, KNOWN, THIRD])
  assert.deepEqual(wifiCandidates(pairings, KNOWN), [OTHER, KNOWN], 'keine doppelten')
  assert.deepEqual(wifiCandidates([], null), [])
})

test('Bluetooth zur Bridge: Android erst ab 12 (API 31), iOS immer, unbekannte Version gilt als möglich', async () => {
  const { bleAvailable, BLE_MIN_ANDROID_SDK } = await import('./ble/bleSupport.ts')
  assert.equal(BLE_MIN_ANDROID_SDK, 31)
  assert.equal(bleAvailable('android', 30), false)
  assert.equal(bleAvailable('android', 29), false)
  assert.equal(bleAvailable('android', 31), true)
  assert.equal(bleAvailable('android', null), true)
  assert.equal(bleAvailable('ios', null), true)
  const { wifiStatusWith } = await import('./bridgeWifiJoin.ts')
  const native = { join: async () => ({}), leave: async () => {}, status: async () => ({ supported: true, held: false, sdkInt: 30 }) }
  assert.deepEqual(await wifiStatusWith('android', native), { supported: true, held: false, sdkInt: 30 })
  assert.deepEqual(await wifiStatusWith('web', native), { supported: false, held: false, sdkInt: null })
})

test('Verbinden beim Öffnen des Fensters (ohne Tipp): nur bekannte Bridges, nie die Auswahl des Systems', async () => {
  const miss = rigSeq('android', [{ status: 'notFound' }], [], [KNOWN])
  miss.deps.onlyKnown = true
  assert.deepEqual(await joinBridgeWifiWith(miss.deps), { status: 'cancelled' })
  assert.deepEqual(miss.joins.map((j) => j.ssid), [KNOWN.ssid], 'keine Auswahl hinterher')
  const neverJoined = rigSeq('android', [], [], [KNOWN], [])
  neverJoined.deps.onlyKnown = true
  assert.deepEqual(await joinBridgeWifiWith(neverJoined.deps), { status: 'cancelled' })
  assert.equal(neverJoined.joins.length, 0)
  const hit = rigSeq('android', [{ status: 'connected' }], [true], [KNOWN])
  hit.deps.onlyKnown = true
  assert.deepEqual(await joinBridgeWifiWith(hit.deps), { status: 'connected' })
  const ios = rigSeq('ios', [{ status: 'failed', detail: 'internal' }], [], [KNOWN])
  ios.deps.onlyKnown = true
  assert.deepEqual(await joinBridgeWifiWith(ios.deps), { status: 'cancelled' })
  assert.equal(ios.joins.length, 1)
})

test('bekannte Bridge nicht verbunden: der Satz nennt sie und den Weg zu einer anderen Bridge', () => {
  assert.equal(knownMissedMessage('ResQDocs-DF50FA'), 'ResQDocs-DF50FA ist nicht verbunden. Mit einer anderen Bridge geht es auch: suchen und danach mit ihrem Knopf koppeln.')
  // Ohne brauchbaren Namen (nichts gemerkt, fremder Text) steht „Deine Bridge“ da, nie ein leerer Satzanfang.
  for (const n of ['', 'ResQDocs-', 'Heimnetz']) assert.match(knownMissedMessage(n), /^Deine Bridge ist nicht verbunden\. /)
})

test('nach dem Umbenennen: genau die Bridge mit neuem Namen, ohne Zeitlimit und ohne Auswahl als Rückfall', async () => {
  const target = { ssid: 'ResQDocs-RTW1', bssid: 'aa:bb:cc:dd:ee:ff' }
  const a = rig('android', { status: 'connected' }, [true])
  a.deps.target = target
  a.deps.candidates = () => [{ ssid: 'ResQDocs-ALT', bssid: 'aa:bb:cc:dd:ee:ff' }]
  assert.deepEqual(await joinBridgeWifiWith(a.deps), { status: 'connected' })
  assert.deepEqual(a.joins, [{ ssidPrefix: BRIDGE_WIFI_PREFIX, passphrase: BRIDGE_WIFI_PASSWORD, ssid: 'ResQDocs-RTW1', bssid: 'aa:bb:cc:dd:ee:ff' }], 'Android gezielt mit Adresse, kein timeout')
  const i = rig('ios', { status: 'applied' }, [true])
  i.deps.target = target
  assert.deepEqual(await joinBridgeWifiWith(i.deps), { status: 'connected' })
  assert.deepEqual(i.joins, [{ ssidPrefix: BRIDGE_WIFI_PREFIX, passphrase: BRIDGE_WIFI_PASSWORD, ssid: 'ResQDocs-RTW1' }])
  const n = rig('android', { status: 'notFound' })
  n.deps.target = target
  assert.deepEqual(await joinBridgeWifiWith(n.deps), { status: 'cancelled' }, 'nicht da: keine Auswahl des Systems hinterher')
  assert.equal(n.joins.length, 1)
})
