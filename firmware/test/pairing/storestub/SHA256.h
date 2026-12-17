// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// SHA-256/HMAC mit der Schnittstelle von rweather "Crypto" (nur was BridgeCrypto.h nutzt), fuer den Host-Test
// von PairingStore.h. Geprueft ueber die Vektoren im Test (RFC 4231) und die MACs der App (bridgeAuth.test.ts).
#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>

class SHA256 {
 public:
  void reset() {
    static const uint32_t H0[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
    memcpy(h_, H0, sizeof(h_));
    len_ = 0;
    fill_ = 0;
  }
  void update(const void* data, size_t n) {
    const uint8_t* p = (const uint8_t*)data;
    len_ += n;
    while (n--) {
      buf_[fill_++] = *p++;
      if (fill_ == 64) { block(buf_); fill_ = 0; }
    }
  }
  void finalize(void* out, size_t outLen) {
    const uint64_t bits = len_ * 8;
    const uint8_t one = 0x80, zero = 0;
    update(&one, 1);
    while (fill_ != 56) update(&zero, 1);
    uint8_t lenBe[8];
    for (int i = 0; i < 8; i++) lenBe[i] = (uint8_t)(bits >> (56 - 8 * i));
    update(lenBe, 8);
    uint8_t digest[32];
    for (int i = 0; i < 8; i++) for (int k = 0; k < 4; k++) digest[4 * i + k] = (uint8_t)(h_[i] >> (24 - 8 * k));
    memcpy(out, digest, outLen < 32 ? outLen : 32);
  }
  void resetHMAC(const void* key, size_t keyLen) { pad(key, keyLen, 0x36); }
  void finalizeHMAC(const void* key, size_t keyLen, void* out, size_t outLen) {
    uint8_t inner[32];
    finalize(inner, 32);
    pad(key, keyLen, 0x5c);
    update(inner, 32);
    finalize(out, outLen);
  }

 private:
  uint32_t h_[8];
  uint8_t buf_[64];
  uint64_t len_ = 0;
  size_t fill_ = 0;
  void pad(const void* key, size_t keyLen, uint8_t x) {
    uint8_t k[64] = {0};
    if (keyLen > 64) { SHA256 t; t.reset(); t.update(key, keyLen); t.finalize(k, 32); } else memcpy(k, key, keyLen);
    for (auto& b : k) b ^= x;
    reset();
    update(k, 64);
  }
  static uint32_t ror(uint32_t v, int r) { return (v >> r) | (v << (32 - r)); }
  void block(const uint8_t* b) {
    static const uint32_t K[64] = {
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
        0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
        0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
        0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
        0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
    uint32_t w[64];
    for (int i = 0; i < 16; i++) w[i] = (uint32_t)b[4 * i] << 24 | (uint32_t)b[4 * i + 1] << 16 | (uint32_t)b[4 * i + 2] << 8 | b[4 * i + 3];
    for (int i = 16; i < 64; i++) {
      const uint32_t s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >> 3);
      const uint32_t s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = h_[0], bb = h_[1], c = h_[2], d = h_[3], e = h_[4], f = h_[5], g = h_[6], h = h_[7];
    for (int i = 0; i < 64; i++) {
      const uint32_t t1 = h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i];
      const uint32_t t2 = (ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c));
      h = g; g = f; f = e; e = d + t1; d = c; c = bb; bb = a; a = t1 + t2;
    }
    h_[0] += a; h_[1] += bb; h_[2] += c; h_[3] += d; h_[4] += e; h_[5] += f; h_[6] += g; h_[7] += h;
  }
};
