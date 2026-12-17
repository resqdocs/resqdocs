// Läuft mit:  node --test --experimental-strip-types
//
// Kopplung und Anmeldung bei der Bridge (bridgeAuth.ts) und die Rahmen der Bluetooth-Verbindung
// (ble/bridgeFrames.ts). Die festen Vektoren stehen gleich in firmware/test/pairing/pairing_test.cpp
// bzw. im Serial-Selbsttest der Firmware (BridgeCrypto.h): App und Bridge muessen Byte fuer Byte gleich rechnen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createHmac, hkdfSync } from 'node:crypto'
import {
  authCanonical, authHeader, b64decode, b64encode, createPairingKeyPair, derivePairingKey, hkdf32, isOpenPath,
  sha256Hex, toHex, utf8,
} from './bridgeAuth.ts'
import { FrameAssembler, decodeResponse, encodeRequest, splitFrames } from './ble/bridgeFrames.ts'

const KEY = new Uint8Array(Array.from({ length: 32 }, (_, i) => i + 1))
const NONCE = 'AAECAwQFBgcICQoLDA0ODw=='

const TS = 1796688000 // Handyzeit im Vektor (Unix-Sekunden)

test('Signierter Text v2: gleicher Vektor wie die Firmware (pairing_test.cpp Fall 14)', () => {
  assert.equal(
    authCanonical(NONCE, 7, TS, 'POST', '/type', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
    'RQ2\nAAECAwQFBgcICQoLDA0ODw==\n7\n1796688000\nPOST\n/type\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  )
})

test('Kopfzeile: fester Vektor, unabhaengig mit node:crypto nachgerechnet', async () => {
  const body = JSON.stringify({ text: 'Hallo', os: 'win_de' })
  const h = await authHeader({ phoneId: '0a1b2c3d', key: KEY }, NONCE, 7, TS, 'POST', '/type', body)
  // Gleicher MAC im Serial-Selbsttest der Firmware (BridgeCrypto.h, Teil 3: c33308f4...)
  assert.equal(h, 'v2 0a1b2c3d 7 1796688000 wzMI9OWvLql48TTfzGuwAQ')
  const canonical = authCanonical(NONCE, 7, TS, 'POST', '/type', createHash('sha256').update(body).digest('hex'))
  const ref = createHmac('sha256', Buffer.from(KEY)).update(canonical).digest().subarray(0, 16).toString('base64url')
  assert.equal(h.split(' ')[4], ref)
})

test('HKDF wie RFC 5869 (node:crypto als Referenz)', async () => {
  const ikm = new Uint8Array(32).fill(7)
  const info = new Uint8Array(130).fill(9)
  const okm = await hkdf32(utf8('ResQDocs-Pair-v1'), ikm, info)
  assert.equal(toHex(okm), Buffer.from(hkdfSync('sha256', ikm, utf8('ResQDocs-Pair-v1'), info, 32)).toString('hex'))
  assert.equal(toHex(okm), '5d2c02af0131a69ce82f63878c915dec7d93685d328c7eba8bb4172ab6e95642')
})

test('Kopplung: beide Seiten leiten denselben Schluessel ab, ein Dritter nicht', async () => {
  const phone = await createPairingKeyPair()
  const bridge = await createPairingKeyPair()
  const other = await createPairingKeyPair()
  assert.equal(phone.publicRaw.length, 65)
  assert.equal(phone.publicRaw[0], 0x04)
  const kPhone = await derivePairingKey(phone.privateKey, phone.publicRaw, bridge.publicRaw, TS)
  // Sicht der Bridge (BridgeCrypto.h pairDeriveKey): ECDH mit dem Schluessel der App, info = phonePub || bridgePub || ts.
  const subtle = globalThis.crypto.subtle
  const phonePubKey = await subtle.importKey('raw', phone.publicRaw.slice().buffer as ArrayBuffer, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: phonePubKey }, bridge.privateKey, 256))
  const info = new Uint8Array(134)
  info.set(phone.publicRaw, 0)
  info.set(bridge.publicRaw, 65)
  info.set([0x6b, 0x17, 0x48, 0x80], 130) // 1796688000 big endian
  const kBridge = await hkdf32(utf8('ResQDocs-Pair-v2'), shared, info)
  assert.equal(kPhone.length, 32)
  assert.equal(toHex(kPhone), toHex(kBridge))
  // Ein Dritter, der nur die oeffentlichen Schluessel mitgehoert hat, kommt nicht auf denselben Schluessel.
  const kOther = await derivePairingKey(other.privateKey, phone.publicRaw, bridge.publicRaw, TS)
  // Andere Kopplungszeit (unterwegs geaendert) ergibt einen anderen Schluessel: die Kopplung scheitert.
  assert.notEqual(toHex(await derivePairingKey(phone.privateKey, phone.publicRaw, bridge.publicRaw, TS + 1)), toHex(kPhone))
  assert.notEqual(toHex(kOther), toHex(kPhone))
  await assert.rejects(derivePairingKey(phone.privateKey, phone.publicRaw, new Uint8Array(64), TS))
})

test('Kopplung: fester Vektor wie der Serial-Selbsttest der Firmware (BridgeCrypto.h, Teil 4)', async () => {
  // Skalare = SHA-256("ResQDocs selftest phone" | "ResQDocs selftest bridge"). Die Firmware rechnet denselben
  // Schluessel mit BearSSL aus dem Skalar der Bridge; stimmt "selftest" am Stick, rechnen App und Bridge gleich.
  const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)))
  const phonePub = fromHex('0429aff884b59906148437c136c577b72da99a5fd6a9934a0157ad9409c433030f292d6800e5f6b2a2122e2d23698b010b245ef2e70dc5e455b397a718927a30a8')
  const bridgePub = fromHex('0416b1894af1d1805db76e0372bfedd2d7bce34437f8ee6422c65b0d891514fca2cc6d684182b035a97a97268914beddd0fdfe9c90042473bcb2464c761047e96f')
  const dPhone = createHash('sha256').update('ResQDocs selftest phone').digest()
  assert.equal(toHex(dPhone), '3575b41e4e2286a99961d53514720c75e848d8db7f6f0c0c439beb53d3776e5d')
  const jwk = { kty: 'EC', crv: 'P-256', d: b64encode(dPhone, true), x: b64encode(phonePub.slice(1, 33), true), y: b64encode(phonePub.slice(33), true), ext: true }
  const priv = await globalThis.crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  const key = await derivePairingKey(priv, phonePub, bridgePub, TS)
  assert.equal(toHex(key), '7cb2bbc872c184cdcc27d26f30296c9f8afae65883a6fd01bf7131f15b7219e5')
})

test('Base64 und Base64url hin und zurueck (wie pairing_test.cpp Fall 13)', () => {
  const b = new Uint8Array([0xfb, 0xff, 0x00, 0x10, 0x20])
  assert.equal(b64encode(b), '+/8AECA=')
  assert.equal(b64encode(b, true), '-_8AECA')
  assert.deepEqual(b64decode('+/8AECA='), b)
  assert.deepEqual(b64decode('-_8AECA'), b)
  assert.throws(() => b64decode('**'))
})

test('SHA-256 des leeren Bodys (GET)', async () => {
  assert.equal(await sha256Hex(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('Offene Pfade wie in der Firmware, alles andere verlangt Anmeldung', () => {
  for (const [m, p] of [['GET', '/health'], ['GET', '/status'], ['GET', '/auth/nonce'], ['POST', '/pair'], ['POST', '/pair/poll']]) {
    assert.ok(isOpenPath(m, p), `${m} ${p}`)
  }
  for (const [m, p] of [['POST', '/type'], ['GET', '/stored/text'], ['POST', '/config'], ['POST', '/ota/commit'], ['POST', '/status']]) {
    assert.ok(!isOpenPath(m, p), `${m} ${p}`)
  }
})

test('Rahmen: Testvektor wie pairing_test.cpp Fall 15', () => {
  const frames = splitFrames(encodeRequest('GET', '/status', ''), 12).map((f) => Buffer.from(f).toString('hex'))
  assert.deepEqual(frames, ['010011000000525131204745', '000154202f7374617475730a', '02020a'])
})

test('Rahmen: Rundlauf fuer langen Text mit Umlauten, Laufnummer ueber 255', () => {
  const body = JSON.stringify({ text: 'Bewusstsein klar, Pupillen isokor, äöüß §'.repeat(300) })
  const msg = encodeRequest('POST', '/type', body, 'v2 0a1b2c3d 7 1796688000 wzMI9OWvLql48TTfzGuwAQ')
  const frames = splitFrames(msg, 20)
  assert.ok(frames.length > 256)
  const a = new FrameAssembler()
  let out: Uint8Array | null = null
  for (const f of frames) out = a.push(f)
  assert.deepEqual(out, msg)
})

test('Rahmen: Luecke, verwaister Rahmen und zu grosse Nachricht werden abgelehnt', () => {
  const a = new FrameAssembler()
  const [f0, , f2] = splitFrames(encodeRequest('GET', '/status', ''), 12)
  a.push(f0)
  assert.throws(() => a.push(f2))
  assert.throws(() => a.push(new Uint8Array([0x02, 0x00, 0x41])))
  assert.throws(() => a.push(new Uint8Array([0x03, 0x00, 0xff, 0xff, 0xff, 0x00])))
  assert.deepEqual(a.push(new Uint8Array([0x03, 0x00, 0x02, 0, 0, 0, 0x6f, 0x6b])), new Uint8Array([0x6f, 0x6b]))
})

test('Umschlag: Antwort lesen, Fehlerformen erkennen', () => {
  const r = decodeResponse(utf8('RQ1 401\nType: application/json\n\n{"error":"auth_required","nonce":"x"}'))
  assert.equal(r.status, 401)
  assert.equal(r.type, 'application/json')
  assert.equal(r.body, '{"error":"auth_required","nonce":"x"}')
  assert.equal(decodeResponse(utf8('RQ1 200\nType: text/plain; charset=utf-8\n\nZeile 1\n\nZeile 3')).body, 'Zeile 1\n\nZeile 3')
  assert.throws(() => decodeResponse(utf8('HTTP 200\n\n')))
  assert.throws(() => decodeResponse(utf8('RQ1 200')))
  assert.throws(() => encodeRequest('GET', '/a b', ''))
  assert.throws(() => encodeRequest('GET', '/x', '', 'a\nb'))
})
