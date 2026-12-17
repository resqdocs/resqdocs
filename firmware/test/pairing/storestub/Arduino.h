// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// Arduino-Ersatz fuer den Host-Test von PairingStore.h: String aus ../stub, dazu Print und rp2040.
#pragma once
#include "../stub/Arduino.h"
#include <cstdarg>
#include <cstdio>
#include <cstdlib>

class Print {
 public:
  std::string out;
  int printf(const char* fmt, ...) {
    char buf[512];
    va_list ap;
    va_start(ap, fmt);
    const int n = vsnprintf(buf, sizeof(buf), fmt, ap);
    va_end(ap);
    out += buf;
    return n;
  }
};

struct Rp2040Stub {
  uint32_t state = 12345;
  uint32_t hwrand32() { state = state * 1103515245u + 12345u; return state ^ (state >> 16); }
};
inline Rp2040Stub rp2040;
