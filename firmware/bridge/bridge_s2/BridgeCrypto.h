// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  BridgeCrypto.h — Krypto fuer die Kopplung: Zufall, SHA-256, HMAC-SHA256, HKDF, ECDH P-256.

  - SHA-256/HMAC: rweather "Crypto" (schon fuer OTA im Einsatz).
  - P-256 (ECDH): BearSSL aus dem arduino-pico-Core (br_ec_p256_m31), gleiche Kurve wie WebCrypto in
    der App (ECDH P-256 ist in WKWebView und Android-WebView ohne Zusatzbibliothek verfuegbar).
  - Zufall: rp2040.hwrand32() (RP2350: Hardware-TRNG ueber pico_rand), als Startwert fuer HMAC-DRBG.

  Schluesselableitung (MUSS zu apps/pico-pwa/src/pico/bridgeAuth.ts passen):
    shared = X-Koordinate von ECDH(bridgeEphemeral, phonePub)          (32 Byte)
    key    = HKDF-SHA256(salt = "ResQDocs-Pair-v2", ikm = shared,
                         info = phonePub(65) || bridgePub(65) || createdTs (uint32 big endian), L = 32)  (RFC 5869)
  createdTs (Handy-Zeit beim Koppeln) steckt im Schluessel: Wer sie unterwegs aendert, bekommt zwei
  verschiedene Schluessel, die Kopplung funktioniert dann nicht (Lebensdauer: Pairing.h).
*/
#pragma once
#include <Arduino.h>
#include <SHA256.h>
#include <bearssl/bearssl.h>
#include "Pairing.h"  // authCanonical, bytesToHex (Selbsttest)

namespace rq {

inline void randomBytes(uint8_t* out, size_t n) {
  for (size_t i = 0; i < n; i += 4) {
    const uint32_t r = rp2040.hwrand32();
    for (size_t k = 0; k < 4 && i + k < n; k++) out[i + k] = (uint8_t)(r >> (8 * k));
  }
}

inline void sha256(const uint8_t* data, size_t len, uint8_t out[32]) {
  SHA256 h;
  h.reset();
  h.update(data, len);
  h.finalize(out, 32);
}

inline void hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len, uint8_t out[32]) {
  SHA256 h;
  h.resetHMAC(key, keyLen);
  h.update(data, len);
  h.finalizeHMAC(key, keyLen, out, 32);
}

// HKDF-SHA256 mit L = 32 (ein Expand-Block).
inline void hkdf32(const uint8_t* salt, size_t saltLen, const uint8_t* ikm, size_t ikmLen,
                   const uint8_t* info, size_t infoLen, uint8_t out[32]) {
  uint8_t prk[32];
  hmacSha256(salt, saltLen, ikm, ikmLen, prk);
  SHA256 h;
  h.resetHMAC(prk, 32);
  h.update(info, infoLen);
  const uint8_t one = 0x01;
  h.update(&one, 1);
  h.finalizeHMAC(prk, 32, out, 32);
  memset(prk, 0, sizeof(prk));
}

// Gemeinsamen Schluessel aus dem geheimen Skalar der Bridge und dem oeffentlichen Schluessel der App
// ableiten (ECDH-X + HKDF). false bei ungueltigem phonePub (nicht unkomprimiert oder nicht auf der Kurve).
inline bool pairKeyFromScalar(const uint8_t* sk, size_t skLen, const uint8_t phonePub[65], const uint8_t bridgePub[65],
                              uint32_t createdTs, uint8_t key[32]) {
  if (phonePub[0] != 0x04) return false;
  uint8_t point[65];
  memcpy(point, phonePub, 65);
  // mul() prueft, ob der Punkt auf der Kurve liegt (1 = ok); Ergebnis ueberschreibt point.
  const uint32_t ok = br_ec_p256_m31.mul(point, 65, sk, skLen, BR_EC_secp256r1);
  if (ok != 1) { memset(point, 0, sizeof(point)); return false; }
  static const char SALT[] = "ResQDocs-Pair-v2";
  uint8_t info[134];
  memcpy(info, phonePub, 65);
  memcpy(info + 65, bridgePub, 65);
  info[130] = (uint8_t)(createdTs >> 24);
  info[131] = (uint8_t)(createdTs >> 16);
  info[132] = (uint8_t)(createdTs >> 8);
  info[133] = (uint8_t)createdTs;
  hkdf32((const uint8_t*)SALT, sizeof(SALT) - 1, point + 1, 32, info, sizeof(info), key);
  memset(point, 0, sizeof(point));
  return true;
}

// Ephemeres Schluesselpaar erzeugen und mit dem oeffentlichen Schluessel der App den gemeinsamen
// Schluessel ableiten. false bei ungueltigem phonePub.
inline bool pairDeriveKey(const uint8_t phonePub[65], uint32_t createdTs, uint8_t bridgePub[65], uint8_t key[32]) {
  const br_ec_impl* impl = &br_ec_p256_m31;
  uint8_t seed[48];
  randomBytes(seed, sizeof(seed));
  br_hmac_drbg_context rng;
  br_hmac_drbg_init(&rng, &br_sha256_vtable, seed, sizeof(seed));
  memset(seed, 0, sizeof(seed));

  br_ec_private_key sk;
  uint8_t kbuf[BR_EC_KBUF_PRIV_MAX_SIZE];
  if (br_ec_keygen(&rng.vtable, impl, &sk, kbuf, BR_EC_secp256r1) == 0) return false;
  br_ec_public_key pk;
  uint8_t pbuf[BR_EC_KBUF_PUB_MAX_SIZE];
  if (br_ec_compute_pub(impl, &pk, pbuf, &sk) != 65) { memset(kbuf, 0, sizeof(kbuf)); return false; }
  memcpy(bridgePub, pk.q, 65);
  const bool ok = pairKeyFromScalar(sk.x, sk.xlen, phonePub, bridgePub, createdTs, key);
  memset(kbuf, 0, sizeof(kbuf));
  memset(&rng, 0, sizeof(rng));
  return ok;
}

// MAC eines Auftrags: HMAC-SHA256(key, canonical), auf 16 Byte gekuerzt.
inline void authMac(const uint8_t key[32], const String& canonical, uint8_t mac16[16]) {
  uint8_t full[32];
  hmacSha256(key, 32, (const uint8_t*)canonical.c_str(), canonical.length(), full);
  memcpy(mac16, full, 16);
}

// Selbsttest, Serial-Befehl "selftest". Jeder Teil einzeln, damit ein Fehlschlag zeigt, WO es hakt.
// Bit 0: HMAC (RFC 4231), Bit 1: HKDF (RFC 5869), Bit 2: Anmeldung wie die App (bridgeAuth.test.ts),
// Bit 3: ECDH P-256 + HKDF wie die App (WebCrypto, bridgeAuth.test.ts "Kopplung: fester Vektor").
// Rueckgabe: Bitmaske der FEHLGESCHLAGENEN Teile (0 = alles ok).
inline uint8_t cryptoSelfTest() {
  uint8_t failed = 0;
  // RFC 4231, Testfall 2: key "Jefe", data "what do ya want for nothing?"
  uint8_t out[32];
  hmacSha256((const uint8_t*)"Jefe", 4, (const uint8_t*)"what do ya want for nothing?", 28, out);
  static const uint8_t H2[8] = {0x5b, 0xdc, 0xc1, 0x46, 0xbf, 0x60, 0x75, 0x4e};
  if (memcmp(out, H2, 8) != 0) failed |= 1;
  // RFC 5869, Testfall 1 (L=42; die ersten 32 Byte = unser Expand-Block)
  uint8_t ikm[22];
  memset(ikm, 0x0b, sizeof(ikm));
  const uint8_t salt[13] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12};
  const uint8_t info[10] = {0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9};
  hkdf32(salt, sizeof(salt), ikm, sizeof(ikm), info, sizeof(info), out);
  static const uint8_t OKM[8] = {0x3c, 0xb2, 0x5f, 0x25, 0xfa, 0xac, 0xd5, 0x7a};
  if (memcmp(out, OKM, 8) != 0) failed |= 2;
  // Anmeldung v2 wie die App (bridgeAuth.test.ts "Kopfzeile: fester Vektor"): key = 1..32, Nonce 0..15,
  // Zaehler 7, Handyzeit 1796688000, POST /type, Body {"text":"Hallo","os":"win_de"} -> MAC c33308f4...
  uint8_t key[32];
  for (uint8_t i = 0; i < 32; i++) key[i] = i + 1;
  static const char BODY[] = "{\"text\":\"Hallo\",\"os\":\"win_de\"}";
  uint8_t digest[32];
  sha256((const uint8_t*)BODY, sizeof(BODY) - 1, digest);
  uint8_t mac[16];
  authMac(key, authCanonical(String("AAECAwQFBgcICQoLDA0ODw=="), 7, 1796688000UL, String("POST"), String("/type"), bytesToHex(digest, 32)), mac);
  static const uint8_t MAC[8] = {0xc3, 0x33, 0x08, 0xf4, 0xe5, 0xaf, 0x2e, 0xa9};
  if (memcmp(mac, MAC, 8) != 0) failed |= 4;
  // Kopplung mit festen Schluesseln (erzeugt mit node:crypto, geprueft gegen WebCrypto in bridgeAuth.test.ts):
  // Skalar der Bridge = SHA-256("ResQDocs selftest bridge"), App = SHA-256("ResQDocs selftest phone"),
  // createdTs = 1796688000.
  static const uint8_t DB[32] = {0xb4, 0x73, 0x56, 0x4b, 0xcf, 0xa3, 0x57, 0x97, 0xf0, 0xc4, 0x2d, 0x0d, 0x86, 0xd6, 0x38, 0xdc,
                                 0x0c, 0xfd, 0x24, 0xbe, 0x3f, 0x6e, 0x5e, 0x3b, 0xd3, 0xc9, 0x42, 0x10, 0x9c, 0x56, 0xce, 0xab};
  static const uint8_t PHONE_PUB[65] = {0x04, 0x29, 0xaf, 0xf8, 0x84, 0xb5, 0x99, 0x06, 0x14, 0x84, 0x37, 0xc1, 0x36, 0xc5, 0x77, 0xb7,
                                        0x2d, 0xa9, 0x9a, 0x5f, 0xd6, 0xa9, 0x93, 0x4a, 0x01, 0x57, 0xad, 0x94, 0x09, 0xc4, 0x33, 0x03,
                                        0x0f, 0x29, 0x2d, 0x68, 0x00, 0xe5, 0xf6, 0xb2, 0xa2, 0x12, 0x2e, 0x2d, 0x23, 0x69, 0x8b, 0x01,
                                        0x0b, 0x24, 0x5e, 0xf2, 0xe7, 0x0d, 0xc5, 0xe4, 0x55, 0xb3, 0x97, 0xa7, 0x18, 0x92, 0x7a, 0x30, 0xa8};
  static const uint8_t BRIDGE_PUB[65] = {0x04, 0x16, 0xb1, 0x89, 0x4a, 0xf1, 0xd1, 0x80, 0x5d, 0xb7, 0x6e, 0x03, 0x72, 0xbf, 0xed, 0xd2,
                                         0xd7, 0xbc, 0xe3, 0x44, 0x37, 0xf8, 0xee, 0x64, 0x22, 0xc6, 0x5b, 0x0d, 0x89, 0x15, 0x14, 0xfc,
                                         0xa2, 0xcc, 0x6d, 0x68, 0x41, 0x82, 0xb0, 0x35, 0xa9, 0x7a, 0x97, 0x26, 0x89, 0x14, 0xbe, 0xdd,
                                         0xd0, 0xfd, 0xfe, 0x9c, 0x90, 0x04, 0x24, 0x73, 0xbc, 0xb2, 0x46, 0x4c, 0x76, 0x10, 0x47, 0xe9, 0x6f};
  static const uint8_t PAIR_KEY[32] = {0x7c, 0xb2, 0xbb, 0xc8, 0x72, 0xc1, 0x84, 0xcd, 0xcc, 0x27, 0xd2, 0x6f, 0x30, 0x29, 0x6c, 0x9f,
                                       0x8a, 0xfa, 0xe6, 0x58, 0x83, 0xa6, 0xfd, 0x01, 0xbf, 0x71, 0x31, 0xf1, 0x5b, 0x72, 0x19, 0xe5};
  br_ec_private_key sk;
  sk.curve = BR_EC_secp256r1;
  sk.x = (unsigned char*)DB;
  sk.xlen = sizeof(DB);
  br_ec_public_key pk;
  uint8_t pbuf[BR_EC_KBUF_PUB_MAX_SIZE];
  uint8_t pairKey[32];
  if (br_ec_compute_pub(&br_ec_p256_m31, &pk, pbuf, &sk) != 65 || memcmp(pk.q, BRIDGE_PUB, 65) != 0 ||
      !pairKeyFromScalar(DB, sizeof(DB), PHONE_PUB, BRIDGE_PUB, 1796688000UL, pairKey) || memcmp(pairKey, PAIR_KEY, 32) != 0) {
    failed |= 8;
  }
  return failed;
}

}  // namespace rq
