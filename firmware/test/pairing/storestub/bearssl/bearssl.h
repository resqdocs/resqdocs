// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// Nur Typen fuer den Host-Test von PairingStore.h: ECDH wird dort nicht aufgerufen (Schluessel kommen fertig
// herein); geprueft wird ECDH am Geraet (Serial selftest) und in bridgeAuth.test.ts.
#pragma once
#include <cstddef>
#include <cstdint>
#define BR_EC_secp256r1 23
#define BR_EC_KBUF_PRIV_MAX_SIZE 72
#define BR_EC_KBUF_PUB_MAX_SIZE 145
struct br_ec_impl { uint32_t (*mul)(unsigned char*, size_t, const unsigned char*, size_t, int); };
inline uint32_t br_stub_mul(unsigned char*, size_t, const unsigned char*, size_t, int) { return 0; }
inline const br_ec_impl br_ec_p256_m31 = {br_stub_mul};
struct br_prng_class;
struct br_hmac_drbg_context { const br_prng_class* vtable; };
struct br_hash_class {};
inline const br_hash_class br_sha256_vtable = {};
inline void br_hmac_drbg_init(br_hmac_drbg_context*, const br_hash_class*, const void*, size_t) {}
struct br_ec_private_key { int curve; unsigned char* x; size_t xlen; };
struct br_ec_public_key { int curve; unsigned char* q; size_t qlen; };
inline size_t br_ec_keygen(const br_prng_class**, const br_ec_impl*, br_ec_private_key*, void*, int) { return 0; }
inline size_t br_ec_compute_pub(const br_ec_impl*, br_ec_public_key*, void*, const br_ec_private_key*) { return 0; }
