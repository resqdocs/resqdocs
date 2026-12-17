import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isNear, newBridges, searchOutcome } from './pairSearch.ts'

const b = (deviceId: string, rssi: number, name = `ResQDocs-${deviceId}`) => ({ deviceId, name, rssi })

test('schon gekoppelte Bridges stehen nicht in der Liste', () => {
  const list = newBridges([b('A', -50), b('B', -60)], ['A', undefined])
  assert.deepEqual(list.map((x) => x.deviceId), ['B'])
})

test('je Gerät das stärkste Signal, die nächste zuerst', () => {
  const list = newBridges([b('A', -80), b('B', -60), b('A', -55), b('B', -90)], [])
  assert.deepEqual(list.map((x) => [x.deviceId, x.rssi]), [['A', -55], ['B', -60]])
})

test('eine neue Bridge: ohne Auswahl weiter; mehrere: Liste; keine: nichts gefunden', () => {
  assert.deepEqual(searchOutcome([]), { kind: 'none' })
  assert.equal(searchOutcome([b('A', -50)]).kind, 'one')
  const many = searchOutcome(newBridges([b('A', -70), b('B', -40)], []))
  assert.equal(many.kind, 'many')
  assert.equal(many.kind === 'many' && many.list[0].deviceId, 'B', 'die nächste oben')
})

test('„sehr nah“ nur die erste und nur mit starkem Signal', () => {
  const list = newBridges([b('A', -45), b('B', -50)], [])
  assert.equal(isNear(list, 0), true)
  assert.equal(isNear(list, 1), false)
  assert.equal(isNear(newBridges([b('C', -85)], []), 0), false)
})
