// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  Router.h — ein Auftrag und seine Antwort, unabhaengig vom Weg (WLAN/HTTP oder Bluetooth).

  Eigene Datei, weil die Arduino-Vorverarbeitung Funktionsprototypen an den Anfang der .ino setzt:
  Typen, die in Signaturen vorkommen, muessen deshalb vor der .ino bekannt sein.
*/
#pragma once
#include <Arduino.h>

namespace rq {

struct Req {
  String method;   // "GET" | "POST"
  String path;
  String body;
  String auth;     // Kopfzeile X-RQ-Auth bzw. "Auth:" im Bluetooth-Umschlag
  bool ble = false;
};

struct Reply {
  int code;
  const char* type;
  String body;
};

inline Reply json(int code, const String& body) { return Reply{code, "application/json", body}; }

}  // namespace rq
