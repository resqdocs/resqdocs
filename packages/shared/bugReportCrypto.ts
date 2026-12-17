// bugReportCrypto.ts — Verschlüsselung der Fehlerberichte („Fehler melden“). Die App verschlüsselt den Bericht
// mit dem öffentlichen Schlüssel des Empfängers; der Dienst sieht und speichert nur den Umschlag. Entschlüsseln
// kann nur, wer den privaten Schlüssel hat.
//
// Verfahren (fest, Version 1):
//   ECDH P-256 (ephemerer Schlüssel je Bericht) -> 256 Bit gemeinsames Geheimnis
//   -> HKDF-SHA256 (salt 16 Byte zufällig, info "resqdocs-bericht-v1") -> AES-256-GCM-Schlüssel
//   -> AES-GCM (iv 12 Byte zufällig, AAD = UTF-8 von "resqdocs-bericht-v1") über gzip(UTF-8-JSON des Berichts).
// Umschlag: { v: 1, alg, epk, salt, iv, ct }, alle Bytefelder base64 (Standard-Alphabet mit Auffüllung);
// epk ist der ephemere öffentliche Schlüssel roh (65 Byte, unkomprimiert), ct enthält den GCM-Tag.
//
// Nur WebCrypto + CompressionStream (WKWebView, Android-WebView, Browser, Node 20+), keine Abhängigkeit.

export const BUG_REPORT_VERSION = 1
export const BUG_REPORT_ALG = 'ECDH-P256/HKDF-SHA256/AES-256-GCM'
export const BUG_REPORT_INFO = 'resqdocs-bericht-v1'
export const BUG_REPORT_EPK_BYTES = 65
export const BUG_REPORT_SALT_BYTES = 16
export const BUG_REPORT_IV_BYTES = 12
/** Obergrenze für den entpackten Bericht. Die App schickt höchstens etwa 400 KB; mehr ist kein Bericht der App
 *  (gzip-Bombe), darum bricht das Entpacken vorher ab. */
export const BUG_REPORT_MAX_PLAIN_BYTES = 5 * 1024 * 1024

export interface BugReportEnvelope {
  v: 1
  alg: typeof BUG_REPORT_ALG
  /** Ephemerer öffentlicher Schlüssel, roh (65 Byte), base64. */
  epk: string
  salt: string
  iv: string
  /** Chiffrat inklusive GCM-Tag, base64. */
  ct: string
}

export class BugReportCryptoError extends Error {}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const INFO = encoder.encode(BUG_REPORT_INFO)
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const

/** Bytes -> base64 (Standard-Alphabet, mit Auffüllung). */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** base64 (Standard-Alphabet) -> Bytes. Wirft bei ungültiger Eingabe. */
export function base64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) {
    throw new BugReportCryptoError('Ungültiges base64.')
  }
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function pipeBytes(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const writer = stream.writable.getWriter()
  void writer.write(bytes).catch(() => {})
  void writer.close().catch(() => {})
  return new Uint8Array(await new Response(stream.readable).arrayBuffer())
}

/** Entpacken mit Obergrenze: liest stückweise und bricht ab, sobald mehr als max Bytes herauskämen. */
async function gunzipLimited(bytes: Uint8Array<ArrayBuffer>, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new DecompressionStream('gzip')
  const writer = stream.writable.getWriter()
  void writer.write(bytes).catch(() => {})
  void writer.close().catch(() => {})
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      void reader.cancel().catch(() => {})
      throw new BugReportCryptoError(`Entpackter Bericht größer als ${max} Byte.`)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

async function aesKey(shared: ArrayBuffer, salt: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: INFO }, ikm, { name: 'AES-GCM', length: 256 }, false, [usage])
}

/** Bericht (beliebiges JSON-fähiges Objekt) für den Empfänger verschlüsseln. publicKeyB64 = roher öffentlicher
 *  P-256-Schlüssel (65 Byte) als base64. */
export async function encryptReport(plainObj: unknown, publicKeyB64: string): Promise<BugReportEnvelope> {
  const pubRaw = base64ToBytes(publicKeyB64.trim())
  if (pubRaw.length !== BUG_REPORT_EPK_BYTES) throw new BugReportCryptoError('Öffentlicher Schlüssel hat nicht 65 Byte.')
  const recipient = await crypto.subtle.importKey('raw', pubRaw, EC, false, [])
  const eph = (await crypto.subtle.generateKey(EC, true, ['deriveBits'])) as CryptoKeyPair
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipient }, eph.privateKey, 256)
  const salt = crypto.getRandomValues(new Uint8Array(BUG_REPORT_SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(BUG_REPORT_IV_BYTES))
  const key = await aesKey(shared, salt, 'encrypt')
  const json = JSON.stringify(plainObj)
  if (json === undefined) throw new BugReportCryptoError('Bericht ist nicht als JSON darstellbar.')
  const gz = await pipeBytes(encoder.encode(json), new CompressionStream('gzip'))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: INFO }, key, gz)
  const epk = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey))
  return {
    v: BUG_REPORT_VERSION,
    alg: BUG_REPORT_ALG,
    epk: bytesToBase64(epk),
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ct)),
  }
}

/** Umschlag mit dem privaten Schlüssel (JWK, P-256, deriveBits) öffnen; liefert das Berichtsobjekt. Wirft
 *  BugReportCryptoError bei falscher Form, falschem Schlüssel, verändertem Chiffrat oder zu großem Inhalt
 *  (entpackt mehr als maxPlainBytes, Standard BUG_REPORT_MAX_PLAIN_BYTES). */
export async function decryptReport(envelope: BugReportEnvelope, privateJwk: JsonWebKey, maxPlainBytes = BUG_REPORT_MAX_PLAIN_BYTES): Promise<unknown> {
  if (!envelope || envelope.v !== BUG_REPORT_VERSION || envelope.alg !== BUG_REPORT_ALG) {
    throw new BugReportCryptoError('Unbekannte Umschlag-Version.')
  }
  const epk = base64ToBytes(envelope.epk)
  const salt = base64ToBytes(envelope.salt)
  const iv = base64ToBytes(envelope.iv)
  const ct = base64ToBytes(envelope.ct)
  if (epk.length !== BUG_REPORT_EPK_BYTES || salt.length !== BUG_REPORT_SALT_BYTES || iv.length !== BUG_REPORT_IV_BYTES || ct.length < 16) {
    throw new BugReportCryptoError('Umschlag hat falsche Feldlängen.')
  }
  const priv = await crypto.subtle.importKey('jwk', privateJwk, EC, false, ['deriveBits'])
  const ephPub = await crypto.subtle.importKey('raw', epk, EC, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, priv, 256)
  const key = await aesKey(shared, salt, 'decrypt')
  let gz: ArrayBuffer
  try {
    gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: INFO }, key, ct)
  } catch {
    throw new BugReportCryptoError('Entschlüsseln fehlgeschlagen (falscher Schlüssel oder verändertes Chiffrat).')
  }
  let plain: Uint8Array
  try {
    plain = await gunzipLimited(new Uint8Array(gz), maxPlainBytes)
  } catch (e) {
    throw e instanceof BugReportCryptoError ? e : new BugReportCryptoError('Entpacken fehlgeschlagen.')
  }
  return JSON.parse(decoder.decode(plain))
}
