// Läuft mit:  node --test --experimental-strip-types
//
// Eigene Bridge nicht mehr verwalten (Gerätetest Maintainer 2026-12-08): Bridge verschenkt, auf Release-Firmware
// ohne Kopplung zurückgeflasht bzw. nicht in Reichweite. Vorher: „Nicht entfernt: Es besteht anscheinend keine
// Verbindung zum Internet.“ (roher iOS-Text), die Bridge blieb in Meine Bridges und in der Karte, und es gab keinen
// Weg, sie ohne Verbindung loszuwerden. Jetzt: „Bridge abgeben“ (auf der Bridge und im Handy) und „Nur von diesem
// Handy entfernen“ (ohne Bridge), danach ist sie überall weg.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaveAdminBridge, leaveFailureText, LeaveRefused, removeBridgeLocally } from './pairingAdmin.ts'
import { createPairingStore, type BridgePairing } from './bridgePairings.ts'
import { bleCandidates } from './ble/knownDevices.ts'
import { isSameKnownBridge, wifiCandidates } from './bridgeWifiJoin.ts'
import type { HttpAdapter, HttpResponse } from './picoTypes.ts'
import { BRIDGE_PAGE_TEXT as T } from '../../../../packages/protocol-core-ui/terms.ts'

const BASE = 'http://10.10.10.1'
const IOS_OFFLINE = 'Es besteht anscheinend keine Verbindung zum Internet.'

function memoryKv() {
  const m = new Map<string, string>()
  return { async get(k: string) { return m.get(k) ?? null }, async set(k: string, v: string) { m.set(k, v) }, async remove(k: string) { m.delete(k) } }
}

type Call = { method: string; url: string; body?: unknown }
/** Nachgebaute Bridge: handler je Auftrag; wirft der handler, ist das ein Netzfehler des Adapters. */
function fakeHttp(handler: (c: Call) => HttpResponse): HttpAdapter & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    async get(url) {
      const c = { method: 'GET', url }
      calls.push(c)
      return handler(c)
    },
    async post(url, body) {
      const c = { method: 'POST', url, body }
      calls.push(c)
      return handler(c)
    },
  }
}

const OWN: BridgePairing = { bridgeId: 'E6614103E7', phoneId: '0badf00d', keyB64: 'AAAA', name: 'ResQDocs-1359E7', bssid: '28:cd:c1:00:00:01', bleDeviceId: 'BLE-1359', temp: false, pairedAt: 1_765_000_000_000 }
const OTHER: BridgePairing = { bridgeId: 'AAAA0000BB', phoneId: '12345678', keyB64: 'BBBB', name: 'ResQDocs-RTW1', bleDeviceId: 'BLE-RTW1', temp: false, pairedAt: 1_765_000_100_000 }

/** Handy mit zwei eigenen Bridges; die verschenkte ist über Bluetooth gewählt. */
async function phone(selected: { bleDeviceId: string | null; bleDeviceName: string } = { bleDeviceId: OWN.bleDeviceId!, bleDeviceName: OWN.name }) {
  const pairings = createPairingStore(memoryKv(), () => 1_765_100_000_000)
  await pairings.save(OWN)
  await pairings.save(OTHER)
  const settings = { ...selected }
  const local = {
    forBridge: (id: string) => pairings.forBridge(id),
    remove: (id: string) => pairings.remove(id),
    settings,
    saveSettings: async (p: Partial<typeof settings>) => { Object.assign(settings, p) },
  }
  // Wie useBridgePairing.giveAway: Entfernen im Handy räumt auch die Auswahl auf.
  const store = { forBridge: local.forBridge, remove: async (id: string) => { await removeBridgeLocally(local, id) } }
  return { pairings, settings, local, store }
}

async function gone(p: Awaited<ReturnType<typeof phone>>, bridge = OWN): Promise<void> {
  const all = await p.pairings.all()
  assert.ok(!all.some((x) => x.bridgeId === bridge.bridgeId), 'nicht mehr in Meine Bridges')
  assert.ok(!bleCandidates(p.settings.bleDeviceId, all).includes(bridge.bleDeviceId!), 'Bluetooth sucht sie nicht mehr bevorzugt')
  assert.ok(!wifiCandidates(all, null).some((k) => k.ssid === bridge.name), 'WLAN zieht sie nicht mehr vor')
  assert.equal(p.settings.bleDeviceName === bridge.name, false, 'Karte zeigt sie nicht mehr (Name der gewählten Bridge)')
}

async function kept(p: Awaited<ReturnType<typeof phone>>): Promise<void> {
  assert.ok((await p.pairings.all()).some((x) => x.bridgeId === OWN.bridgeId), 'Kopplung bleibt, solange nichts entfernt ist')
  assert.equal(p.settings.bleDeviceId, OWN.bleDeviceId)
}

test('Fall 1, erreichbar und kennt das Handy: erst auf der Bridge, dann im Handy entfernt, Auswahl zurückgesetzt', async () => {
  const p = await phone()
  const http = fakeHttp((c) => (c.url.endsWith('/status') ? { status: 200, data: { name: OWN.name, bridgeId: OWN.bridgeId } } : { status: 200, data: { ok: true } }))
  assert.equal(await leaveAdminBridge(http, BASE, p.store, OWN.bridgeId), 'done')
  assert.deepEqual(http.calls.at(-1), { method: 'POST', url: `${BASE}/pair/remove`, body: { phoneId: OWN.phoneId } })
  await gone(p)
  assert.deepEqual(p.settings, { bleDeviceId: null, bleDeviceName: '' })
  assert.ok((await p.pairings.all()).some((x) => x.bridgeId === OTHER.bridgeId), 'die andere eigene Bridge bleibt')
})

test('Fall 2, nicht erreichbar: kein roher Text des Betriebssystems, nichts entfernt, Ausweg über die Oberfläche', async () => {
  for (const http of [
    fakeHttp(() => { throw new Error(IOS_OFFLINE) }),
    fakeHttp((c) => { if (c.method === 'POST') throw new Error(IOS_OFFLINE); return { status: 200, data: { bridgeId: OWN.bridgeId, name: OWN.name } } }),
    fakeHttp(() => ({ status: 200, data: { bridgeId: OTHER.bridgeId, name: OTHER.name } })), // eine andere Bridge antwortet
    fakeHttp(() => ({ status: 0, data: null })),
  ]) {
    const p = await phone()
    const r = await leaveAdminBridge(http, BASE, p.store, OWN.bridgeId)
    assert.equal(r, 'unreachable')
    assert.equal(leaveFailureText(r), 'Bridge nicht erreichbar.')
    await kept(p)
  }
  // Auch was sonst an Fehlern ankommt (Bluetooth, Hintergrund), wird nie roh gezeigt.
  assert.equal(leaveFailureText(new Error(IOS_OFFLINE)), T.leaveUnreachable)
  assert.doesNotMatch(leaveFailureText(new Error(IOS_OFFLINE)), /Internet/)
})

test('Fall 3, Firmware ohne Kopplung (zurückgeflasht): erkannt, nichts gesendet, Hinweis ohne „bleibt eingetragen“', async () => {
  const p = await phone()
  const old = fakeHttp(() => ({ status: 200, data: { name: OWN.name, fwVersion: '0.5.1', apiVersion: '0.1.0', ready: true } }))
  const r = await leaveAdminBridge(old, BASE, p.store, OWN.bridgeId)
  assert.equal(r, 'noPairing')
  assert.ok(!old.calls.some((c) => c.method === 'POST'), 'kein /pair/remove an alte Firmware')
  await kept(p)
  assert.equal(leaveFailureText(r), T.leaveNoPairing)
  assert.doesNotMatch(T.leaveNoPairing, /bleibt .*eingetragen/)
  // Alte Firmware mit anderem Namen: eine andere Bridge, nicht diese.
  const foreign = fakeHttp(() => ({ status: 200, data: { name: 'ResQDocs-FREMD', fwVersion: '0.5.1' } }))
  assert.equal(await leaveAdminBridge(foreign, BASE, p.store, OWN.bridgeId), 'unreachable')
})

test('Fall 4, Bridge kennt das Handy nicht (zurückgesetzt): im Handy entfernt („stale“), Auswahl zurückgesetzt', async () => {
  const p = await phone()
  const http = fakeHttp((c) => (c.url.endsWith('/status') ? { status: 200, data: { bridgeId: OWN.bridgeId } } : { status: 401, data: { error: 'auth_failed', reason: 'unknown_phone', nonce: 'x' } }))
  assert.equal(await leaveAdminBridge(http, BASE, p.store, OWN.bridgeId), 'stale')
  await gone(p)
})

test('Bridge lehnt ab (HTTP 500): Text der App, Kopplung bleibt', async () => {
  const p = await phone()
  const http = fakeHttp((c) => (c.url.endsWith('/status') ? { status: 200, data: { bridgeId: OWN.bridgeId } } : { status: 500, data: {} }))
  await assert.rejects(leaveAdminBridge(http, BASE, p.store, OWN.bridgeId), (e: unknown) => e instanceof LeaveRefused && leaveFailureText(e) === 'Auf der Bridge hat das nicht geklappt: Entfernen fehlgeschlagen (HTTP 500)')
  await kept(p)
})

test('Nur von diesem Handy entfernen: ohne Bridge, Kopplung, Meine Bridges und Auswahl weg; andere Auswahl bleibt', async () => {
  const p = await phone()
  const r = await removeBridgeLocally(p.local, OWN.bridgeId)
  assert.deepEqual(r, { name: OWN.name, bssid: OWN.bssid, wasSelected: true })
  await gone(p)
  // Gewählt ist eine andere Bridge: Auswahl bleibt.
  const q = await phone({ bleDeviceId: OTHER.bleDeviceId!, bleDeviceName: OTHER.name })
  assert.equal((await removeBridgeLocally(q.local, OWN.bridgeId))?.wasSelected, false)
  assert.deepEqual(q.settings, { bleDeviceId: OTHER.bleDeviceId, bleDeviceName: OTHER.name })
  // Ohne gemerkte Bluetooth-Kennung (über WLAN gekoppelt, dann im System gewählt): über den Namen.
  const s = createPairingStore(memoryKv(), () => 1_765_100_000_000)
  const { bleDeviceId: _id, ...wlanOnly } = OWN
  await s.save(wlanOnly)
  const settings = { bleDeviceId: 'SYS-PICK' as string | null, bleDeviceName: OWN.name }
  await removeBridgeLocally({ forBridge: (id) => s.forBridge(id), remove: (id) => s.remove(id), settings, saveSettings: async (x) => { Object.assign(settings, x) } }, OWN.bridgeId)
  assert.deepEqual(settings, { bleDeviceId: null, bleDeviceName: '' })
  assert.equal(await removeBridgeLocally(p.local, 'GIBTSNICHT'), null)
})

test('Gast-Bridge aus der Liste: geht ohne Verbindung (nur im Handy), Auswahl wie bei der eigenen', async () => {
  const pairings = createPairingStore(memoryKv(), () => 1_765_100_000_000)
  const guest: BridgePairing = { bridgeId: 'CAFE000011', phoneId: 'abcdef01', keyB64: 'CCCC', name: 'ResQDocs-RTW7', bleDeviceId: 'BLE-RTW7', temp: true, pairedAt: 1_765_099_000_000 }
  await pairings.save(guest)
  const settings = { bleDeviceId: 'BLE-RTW7' as string | null, bleDeviceName: guest.name }
  await removeBridgeLocally({ forBridge: (id) => pairings.forBridge(id), remove: (id) => pairings.remove(id), settings, saveSettings: async (x) => { Object.assign(settings, x) } }, guest.bridgeId)
  assert.deepEqual(await pairings.all(), [])
  assert.deepEqual(settings, { bleDeviceId: null, bleDeviceName: '' })
})

test('zuletzt verbundene WLAN-Bridge: nur diese wird vergessen (BSSID, ohne BSSID der Name)', () => {
  const known = { ssid: 'ResQDocs-1359E7', bssid: '28:cd:c1:00:00:01' }
  assert.equal(isSameKnownBridge(known, { name: 'egal', bssid: '28:CD:C1:00:00:01' }), true)
  assert.equal(isSameKnownBridge(known, { name: 'ResQDocs-1359E7', bssid: '28:cd:c1:00:00:02' }), false)
  assert.equal(isSameKnownBridge(known, { name: 'ResQDocs-1359E7' }), true)
  assert.equal(isSameKnownBridge(known, { name: '' }), false)
  assert.equal(isSameKnownBridge(null, { name: 'ResQDocs-1359E7' }), false)
})

test('Texte: Eigene Bridge statt Verwalter, Ausweg mit Knopf 10 Sekunden, nichts Rohes', () => {
  for (const [k, v] of Object.entries(T).filter(([k]) => k.startsWith('leave'))) {
    const s = typeof v === 'function' ? (v as (x: string) => string)('X') : String(v)
    assert.doesNotMatch(s, /Verwalter/, k)
  }
  assert.match(T.leaveGiveHow, /^Bridge einstecken und mit diesem Handy verbinden\. Dann wird dein Handy von der Bridge entfernt und die Bridge ist frei für jemand anderen\./)
  assert.match(T.leaveLocalHow, /^Die Bridge wird dabei nicht angesprochen\. Ist sie noch in Gebrauch und kennt dein Handy, bleibt es dort eingetragen, bis jemand den Knopf an der Bridge 10 Sekunden hält\./)
  assert.match(T.leaveFallback, /Knopf an der Bridge 10 Sekunden halten.*alle Kopplungen.*gespeicherte Text bleibt.*„Nur von diesem Handy entfernen“/)
  assert.equal(T.leaveLocal, 'Nur von diesem Handy entfernen')
  assert.equal(T.leaveUnreachable, 'Bridge nicht erreichbar.')
})
