// bridgeAuth.ts — Kopplung mit der Bridge und Anmeldung jedes Auftrags (rein, nur WebCrypto, testbar).
//
// Gegenstueck: firmware/bridge/bridge_s2/Pairing.h, BridgeCrypto.h, PairingStore.h. Beide Seiten muessen
// Byte fuer Byte gleich rechnen (gemeinsame Testvektoren in bridgeAuth.test.ts und pairing_test.cpp /
// Serial-Befehl "selftest").
//
// Kopplung: Die App erzeugt ein P-256-Schluesselpaar und schickt den oeffentlichen Schluessel an die Bridge.
// Erst wenn jemand den Knopf an der Bridge lang drueckt, antwortet sie mit ihrem oeffentlichen Schluessel.
// Beide leiten daraus denselben Schluessel ab (ECDH + HKDF); er geht nie ueber Funk.
// Anmeldung: Jeder Auftrag traegt "v2 <phoneId> <zaehler> <handyzeit> <mac>", mac = HMAC-SHA256 ueber Nonce der
// Bridge, Zaehler, Handyzeit (Unix-Sekunden), Methode, Pfad und SHA-256 des Bodys, auf 16 Byte gekuerzt.
// Die Handyzeit laesst die Bridge (ohne eigene Uhr) eine Kopplung nach 365 Tagen ablehnen (Pairing.h).
//
// Datenschutz: Der Schluessel ist ein Geheimnis der App und verlaesst das Handy nicht (nicht in der
// Sicherung, nicht in Logs). Der Body wird nur gehasht, nicht gespeichert.

export const PAIR_SALT = 'ResQDocs-Pair-v2'

const subtle = (): SubtleCrypto => globalThis.crypto.subtle

/** Kopie in einen eigenen ArrayBuffer: WebCrypto verlangt BufferSource ohne SharedArrayBuffer. */
function buf(b: Uint8Array): ArrayBuffer {
  return b.slice().buffer as ArrayBuffer
}

export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s)
}

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function b64encode(b: Uint8Array, url = false): string {
  let s = ''
  let i = 0
  for (; i + 2 < b.length; i += 3) {
    const v = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2]
    s += B64[(v >> 18) & 63] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63]
  }
  if (i < b.length) {
    const v = (b[i] << 16) | ((i + 1 < b.length ? b[i + 1] : 0) << 8)
    s += B64[(v >> 18) & 63] + B64[(v >> 12) & 63]
    s += i + 1 < b.length ? B64[(v >> 6) & 63] : '='
    s += '='
  }
  if (url) s = s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return s
}

/** Base64 oder Base64url, mit oder ohne Auffuellung. Wirft bei ungueltigen Zeichen. */
export function b64decode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')
  const out: number[] = []
  let acc = 0
  let bits = 0
  for (const c of clean) {
    const v = B64.indexOf(c)
    if (v < 0) throw new Error('Ungültiges Base64')
    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((acc >> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await subtle().digest('SHA-256', buf(data))))
}

export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await subtle().importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await subtle().sign('HMAC', k, buf(data)))
}

/** HKDF-SHA256 mit L = 32 (RFC 5869), wie BridgeCrypto.h hkdf32(). */
export async function hkdf32(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array): Promise<Uint8Array> {
  const prk = await hmacSha256(salt, ikm)
  const t = new Uint8Array(info.length + 1)
  t.set(info)
  t[info.length] = 1
  return hmacSha256(prk, t)
}

/** Signierter Text eines Auftrags (v2). MUSS zu Pairing.h authCanonical() passen. ts = Handyzeit in Unix-Sekunden. */
export function authCanonical(nonceB64: string, ctr: number, ts: number, method: string, path: string, bodySha256Hex: string): string {
  return `RQ2\n${nonceB64}\n${ctr}\n${ts}\n${method}\n${path}\n${bodySha256Hex}`
}

export async function authMac(key: Uint8Array, canonical: string): Promise<Uint8Array> {
  return (await hmacSha256(key, utf8(canonical))).slice(0, 16)
}

/** Kopfzeile X-RQ-Auth fuer einen Auftrag. phoneId: 8 Hex-Zeichen, ts: Handyzeit in Unix-Sekunden. */
export async function authHeader(
  pairing: { phoneId: string; key: Uint8Array },
  nonceB64: string,
  ctr: number,
  ts: number,
  method: 'GET' | 'POST',
  path: string,
  body: string,
): Promise<string> {
  const mac = await authMac(pairing.key, authCanonical(nonceB64, ctr, ts, method, path, await sha256Hex(utf8(body))))
  return `v2 ${pairing.phoneId} ${ctr} ${ts} ${b64encode(mac, true)}`
}

export interface PairingKeyPair {
  privateKey: CryptoKey
  /** P-256 unkomprimiert (65 Byte, 0x04 || X || Y) */
  publicRaw: Uint8Array
}

export async function createPairingKeyPair(): Promise<PairingKeyPair> {
  const kp = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair
  const publicRaw = new Uint8Array(await subtle().exportKey('raw', kp.publicKey))
  return { privateKey: kp.privateKey, publicRaw }
}

/**
 * Gemeinsamen Schluessel ableiten, wie BridgeCrypto.h pairKeyFromScalar(): info = phonePub || bridgePub ||
 * createdTs (uint32 big endian). createdTs = Handy-Zeit beim Koppeln (Unix-Sekunden); steckt sie im Schluessel,
 * kann niemand sie unterwegs aendern, ohne dass die Kopplung scheitert.
 */
export async function derivePairingKey(privateKey: CryptoKey, phonePub: Uint8Array, bridgePub: Uint8Array, createdTs: number): Promise<Uint8Array> {
  if (!Number.isInteger(createdTs) || createdTs < 0 || createdTs > 0xffffffff) throw new Error('Ungültige Zeit')
  if (bridgePub.length !== 65 || bridgePub[0] !== 0x04) throw new Error('Ungültiger Schlüssel der Bridge')
  const peer = await subtle().importKey('raw', buf(bridgePub), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: peer }, privateKey, 256))
  const info = new Uint8Array(134)
  info.set(phonePub, 0)
  info.set(bridgePub, 65)
  new DataView(info.buffer).setUint32(130, createdTs, false)
  return hkdf32(utf8(PAIR_SALT), shared, info)
}

/** Pfade, die die Bridge ohne Anmeldung beantwortet (Pairing.h / bridge_s2.ino route()). */
export function isOpenPath(method: string, path: string): boolean {
  if (method === 'GET') return path === '/health' || path === '/status' || path === '/auth/nonce'
  return path === '/pair' || path === '/pair/poll'
}
