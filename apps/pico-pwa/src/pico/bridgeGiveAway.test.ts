// node --test --experimental-strip-types
// „Bridge abgeben“ als geführter Ablauf (Maintainer 2026-12-15): Die Bridge wird ganz frei, in einer Reihenfolge, die über
// WLAN und Bluetooth funktioniert (Bluetooth verlangt immer eine Anmeldung, ein neuer Name startet das WLAN neu).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { giveAwayItems, randomSsidId, runGiveAway, HOLD_POLL_MS, type GiveAwayItem, type GiveAwayState } from './bridgeGiveAway.ts'

const base: GiveAwayState = { guests: ['a1b2c3d4', 'e5f6a7b8'], hasText: true, newSsidId: 'K7Q2ZP', ble: false }

test('neuer zufälliger Name: 6 Zeichen, gültig für die Bridge, ohne 0/O/1/I, jedes Mal anders', () => {
  assert.match(randomSsidId(), /^[A-HJ-NP-Z2-9]{6}$/)
  assert.equal(randomSsidId(() => new Uint8Array([0, 1, 2, 3, 4, 31])), 'ABCDE9')
  assert.ok(new Set(Array.from({ length: 20 }, () => randomSsidId())).size > 1)
})

test('Reihenfolge: WLAN Name zuletzt (WLAN startet neu), Bluetooth Name vor dem eigenen Handy (Anmeldung nötig)', () => {
  assert.deepEqual(giveAwayItems(base), ['guests', 'text', 'self', 'name'])
  assert.deepEqual(giveAwayItems({ ...base, ble: true }), ['guests', 'name', 'text', 'self'])
  assert.deepEqual(giveAwayItems({ ...base, guests: [], hasText: false }), ['self', 'name'])
})

function deps(o: { buttonAfter?: number; failOn?: string } = {}) {
  const calls: string[] = []
  let clearTries = 0
  return {
    calls,
    d: {
      selfPhoneId: 'ffff0000',
      removePairing: async (id: string) => { calls.push(`remove ${id}`); if (o.failOn === id) throw new Error('403') },
      setSsidId: async (id: string) => void calls.push(`name ${id}`),
      clearStored: async () => {
        clearTries++
        if (clearTries <= (o.buttonAfter ?? 0)) { const e = new Error('btn'); (e as Error & { btn: boolean }).btn = true; throw e }
        calls.push('clear')
      },
      isButtonRequired: (e: unknown) => !!(e as { btn?: boolean }).btn,
      wait: async () => {},
    },
  }
}

test('ganzer Lauf über WLAN: Gäste, Text (mit Knopf), eigenes Handy, dann Name; Phasen für die Anzeige', async () => {
  const { calls, d } = deps({ buttonAfter: 3 })
  const phases: string[] = []
  const r = await runGiveAway(giveAwayItems(base), base, d, { onItem: (i, p) => phases.push(`${i}:${p}`), stopped: () => false })
  assert.equal(r, 'done')
  assert.deepEqual(calls, ['remove a1b2c3d4', 'remove e5f6a7b8', 'clear', 'remove ffff0000', 'name K7Q2ZP'])
  assert.deepEqual(phases, ['guests:busy', 'guests:done', 'text:busy', 'text:hold', 'text:done', 'self:busy', 'self:done', 'name:busy', 'name:done'])
})

test('Abbrechen geht bis vor dem eigenen Handy, danach läuft der Rest durch', async () => {
  const { calls, d } = deps({ buttonAfter: 1000 })
  let stop = false
  const r = await runGiveAway(giveAwayItems(base), base, d, { onItem: (i: GiveAwayItem, p) => { if (i === 'text' && p === 'hold') stop = true }, stopped: () => stop })
  assert.equal(r, 'stopped')
  assert.ok(!calls.includes('remove ffff0000'), 'eigenes Handy bleibt, wenn vorher abgebrochen')
  const second = deps()
  let selfSeen = false
  const r2 = await runGiveAway(['self', 'name'], base, second.d, { onItem: (i, p) => { if (i === 'self' && p === 'done') selfSeen = true }, stopped: () => selfSeen })
  assert.equal(r2, 'done')
  assert.deepEqual(second.calls, ['remove ffff0000', 'name K7Q2ZP'])
})

test('Knopf nicht gehalten: nach der Wartezeit holdTimeout, nichts weiter entfernt', async () => {
  const { calls, d } = deps({ buttonAfter: 1_000_000 })
  const r = await runGiveAway(giveAwayItems({ ...base, guests: [] }), { ...base, guests: [] }, d, { onItem: () => {}, stopped: () => false })
  assert.equal(r, 'holdTimeout')
  assert.deepEqual(calls, [])
  assert.ok(HOLD_POLL_MS > 0)
})

test('andere Antwort der Bridge wirft (die Oberfläche führt dann weiter, keine Fehlermeldung)', async () => {
  const { d } = deps({ failOn: 'a1b2c3d4' })
  await assert.rejects(runGiveAway(giveAwayItems(base), base, d, { onItem: () => {}, stopped: () => false }))
})
