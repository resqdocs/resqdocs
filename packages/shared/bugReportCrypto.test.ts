// Fehlerberichte: Rundlauf encryptReport -> decryptReport mit frisch erzeugtem Testschlüssel, Form des Umschlags
// und Ablehnung bei falschem Schlüssel oder verändertem Chiffrat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  encryptReport,
  decryptReport,
  base64ToBytes,
  bytesToBase64,
  BUG_REPORT_ALG,
  BUG_REPORT_MAX_PLAIN_BYTES,
  BugReportCryptoError,
  type BugReportEnvelope,
} from './bugReportCrypto.ts'

async function freshKeys(): Promise<{ publicB64: string; privateJwk: JsonWebKey }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { publicB64: bytesToBase64(raw), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) }
}

const REPORT = {
  description: 'Beim Öffnen der Vorlage stürzt die App ab – µ € 😀',
  app: { version: '3.0.0', build: 44 },
  platform: 'ios',
  device: 'iPhone15,2',
  log: Array.from({ length: 200 }, (_, i) => `Zeile ${i}: alles gleich`),
}

test('Rundlauf: verschlüsseln und entschlüsseln liefert das Objekt zurück', async () => {
  const { publicB64, privateJwk } = await freshKeys()
  const env = await encryptReport(REPORT, publicB64)
  assert.deepEqual(await decryptReport(env, privateJwk), REPORT)
})

test('Umschlag: Felder und Längen wie vereinbart, gzip macht ihn kleiner', async () => {
  const { publicB64 } = await freshKeys()
  const env = await encryptReport(REPORT, publicB64)
  assert.deepEqual(Object.keys(env).sort(), ['alg', 'ct', 'epk', 'iv', 'salt', 'v'])
  assert.equal(env.v, 1)
  assert.equal(env.alg, BUG_REPORT_ALG)
  assert.equal(base64ToBytes(env.epk).length, 65)
  assert.equal(base64ToBytes(env.epk)[0], 0x04)
  assert.equal(base64ToBytes(env.salt).length, 16)
  assert.equal(base64ToBytes(env.iv).length, 12)
  assert.ok(base64ToBytes(env.ct).length < JSON.stringify(REPORT).length / 2)
})

test('Jeder Bericht hat eigenen ephemeren Schlüssel, salt und iv', async () => {
  const { publicB64 } = await freshKeys()
  const a = await encryptReport(REPORT, publicB64)
  const b = await encryptReport(REPORT, publicB64)
  assert.notEqual(a.epk, b.epk)
  assert.notEqual(a.salt, b.salt)
  assert.notEqual(a.iv, b.iv)
  assert.notEqual(a.ct, b.ct)
})

test('Falscher privater Schlüssel scheitert', async () => {
  const { publicB64 } = await freshKeys()
  const other = await freshKeys()
  const env = await encryptReport(REPORT, publicB64)
  await assert.rejects(decryptReport(env, other.privateJwk), BugReportCryptoError)
})

test('Verändertes Chiffrat oder veränderter salt scheitert', async () => {
  const { publicB64, privateJwk } = await freshKeys()
  const env = await encryptReport(REPORT, publicB64)
  const ct = base64ToBytes(env.ct)
  ct[5] ^= 1
  await assert.rejects(decryptReport({ ...env, ct: bytesToBase64(ct) }, privateJwk), BugReportCryptoError)
  const salt = base64ToBytes(env.salt)
  salt[0] ^= 1
  await assert.rejects(decryptReport({ ...env, salt: bytesToBase64(salt) }, privateJwk), BugReportCryptoError)
})

test('Unbekannte Version und falsche Feldlängen werden abgelehnt', async () => {
  const { publicB64, privateJwk } = await freshKeys()
  const env = await encryptReport({ a: 1 }, publicB64)
  await assert.rejects(decryptReport({ ...env, v: 2 } as unknown as BugReportEnvelope, privateJwk), BugReportCryptoError)
  await assert.rejects(decryptReport({ ...env, iv: bytesToBase64(new Uint8Array(16)) }, privateJwk), BugReportCryptoError)
})

test('Öffentlicher Schlüssel mit falscher Länge wird abgelehnt', async () => {
  await assert.rejects(encryptReport({ a: 1 }, bytesToBase64(new Uint8Array(33))), BugReportCryptoError)
})

test('Entpacken ist gedeckelt: ein Bericht, der entpackt zu groß wird (gzip-Bombe), wird abgelehnt', async () => {
  const { publicB64, privateJwk } = await freshKeys()
  assert.equal(BUG_REPORT_MAX_PLAIN_BYTES, 5 * 1024 * 1024)
  // 6 MB gleicher Zeichen packen sich auf wenige KB, entpackt wären sie über der Grenze.
  const env = await encryptReport({ pad: 'A'.repeat(6 * 1024 * 1024) }, publicB64)
  assert.ok(base64ToBytes(env.ct).length < 64 * 1024, 'klein im Umschlag')
  await assert.rejects(decryptReport(env, privateJwk), (e: unknown) => e instanceof BugReportCryptoError && /größer als/.test((e as Error).message))
  // Eigene, kleinere Grenze; ein normaler Bericht geht weiter durch.
  const small = await encryptReport({ a: 'x'.repeat(2000) }, publicB64)
  await assert.rejects(decryptReport(small, privateJwk, 1000), BugReportCryptoError)
  assert.deepEqual(await decryptReport(small, privateJwk), { a: 'x'.repeat(2000) })
})
