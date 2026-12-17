// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  TunnelFrame.h — Rahmen und Umschlag fuer die Bluetooth-Verbindung (reine Logik, am Rechner testbar).

  Ueber Bluetooth laufen dieselben Auftraege wie ueber WLAN (GET /status, POST /type ...). Eine
  Nachricht ist groesser als ein BLE-Paket, darum wird sie in Rahmen zerlegt:

    Byte 0   Flags: 0x01 = erster Rahmen, 0x02 = letzter Rahmen
    Byte 1   Laufnummer 0..255 (je Nachricht ab 0, faengt nach 255 wieder bei 0 an)
    [nur im ersten Rahmen] Byte 2..5  Gesamtlaenge der Nachricht, uint32 little endian
    Rest     Nutzdaten

  Umschlag (UTF-8, wie eine kleine HTTP-Nachricht):
    Auftrag:  "RQ1 <METHODE> <PFAD>\n" [ "Auth: <wert>\n" ] [ "Id: <zahl>\n" ] "\n" <Body>
    Antwort:  "RQ1 <STATUS>\n" "Type: <content-type>\n" [ "Id: <zahl>\n" ] "\n" <Body>
  Die Antwort wiederholt die Id des Auftrags. So erkennt die App eine verspaetete Antwort auf einen
  Auftrag, bei dem sie schon aufgegeben hat, und verwechselt sie nicht mit der Antwort auf den naechsten.

  Gegenstueck in der App: apps/pico-pwa/src/pico/ble/bridgeFrames.ts. Beide muessen Byte fuer Byte
  zusammenpassen (Testvektoren in beiden Tests).
*/
#pragma once
#include <Arduino.h>

namespace rq {

static const uint8_t FRAME_FIRST = 0x01;
static const uint8_t FRAME_LAST = 0x02;
static const uint32_t TUNNEL_MAX_MSG = 57344;  // 56 KB: 16384 Zeichen x 3 Byte UTF-8 + JSON-Rahmen

enum class FrameResult : uint8_t { MORE, COMPLETE, ERROR };

// Setzt eine Nachricht aus Rahmen zusammen. Puffer gehoert dem Aufrufer (kein malloc im BT-Kontext).
struct FrameAssembler {
  uint8_t* buf = nullptr;
  uint32_t cap = 0;
  uint32_t total = 0;
  uint32_t got = 0;
  uint8_t nextSeq = 0;
  bool active = false;

  void begin(uint8_t* b, uint32_t c) { buf = b; cap = c; reset(); }
  void reset() { total = 0; got = 0; nextSeq = 0; active = false; }

  FrameResult push(const uint8_t* f, uint32_t n) {
    if (n < 2) { reset(); return FrameResult::ERROR; }
    const uint8_t flags = f[0];
    const uint8_t seq = f[1];
    uint32_t off = 2;
    if (flags & FRAME_FIRST) {
      if (n < 6) { reset(); return FrameResult::ERROR; }
      total = (uint32_t)f[2] | ((uint32_t)f[3] << 8) | ((uint32_t)f[4] << 16) | ((uint32_t)f[5] << 24);
      if (total > cap || seq != 0) { reset(); return FrameResult::ERROR; }
      got = 0;
      nextSeq = 0;
      active = true;
      off = 6;
    } else if (!active || seq != nextSeq) {
      reset();
      return FrameResult::ERROR;
    }
    const uint32_t len = n - off;
    if (got + len > total) { reset(); return FrameResult::ERROR; }
    memcpy(buf + got, f + off, len);
    got += len;
    nextSeq = (uint8_t)(nextSeq + 1);
    if (flags & FRAME_LAST) {
      const bool ok = got == total;
      active = false;
      return ok ? FrameResult::COMPLETE : FrameResult::ERROR;
    }
    return FrameResult::MORE;
  }
};

// Zerlegt eine Nachricht in Rahmen der Groesse <= maxFrame (>= 8). Rahmen fuer Rahmen abrufbar.
struct FrameSplitter {
  const uint8_t* msg = nullptr;
  uint32_t len = 0;
  uint32_t off = 0;
  uint8_t seq = 0;
  bool started = false;

  void begin(const uint8_t* m, uint32_t n) { msg = m; len = n; off = 0; seq = 0; started = false; }
  bool done() const { return started && off >= len; }

  // Schreibt den naechsten Rahmen nach out, liefert seine Laenge (0 = fertig).
  uint32_t next(uint8_t* out, uint32_t maxFrame) {
    if (done() || maxFrame < 8) return 0;
    uint32_t hdr = 2;
    uint8_t flags = 0;
    if (!started) {
      flags |= FRAME_FIRST;
      hdr = 6;
      out[2] = (uint8_t)(len & 0xFF);
      out[3] = (uint8_t)((len >> 8) & 0xFF);
      out[4] = (uint8_t)((len >> 16) & 0xFF);
      out[5] = (uint8_t)((len >> 24) & 0xFF);
      started = true;
    }
    uint32_t chunk = len - off;
    if (chunk > maxFrame - hdr) chunk = maxFrame - hdr;
    if (off + chunk >= len) flags |= FRAME_LAST;
    out[0] = flags;
    out[1] = seq++;
    memcpy(out + hdr, msg + off, chunk);
    off += chunk;
    return hdr + chunk;
  }
};

struct TunnelRequest {
  String method;
  String path;
  String auth;
  String id;  // leer oder 1..10 Ziffern
  String body;
};

// Umschlag eines Auftrags lesen. false bei kaputtem Kopf.
inline bool parseTunnelRequest(const uint8_t* m, uint32_t n, TunnelRequest& out) {
  // Kopfende "\n\n" suchen (hoechstens 512 Byte Kopf).
  uint32_t headEnd = 0;
  bool found = false;
  for (uint32_t i = 0; i + 1 < n && i < 512; i++) {
    if (m[i] == '\n' && m[i + 1] == '\n') { headEnd = i; found = true; break; }
  }
  if (!found) return false;
  // Erste Zeile: "RQ1 METHODE PFAD"
  uint32_t lineEnd = 0;
  while (lineEnd < headEnd && m[lineEnd] != '\n') lineEnd++;
  String first;
  for (uint32_t i = 0; i < lineEnd; i++) first += (char)m[i];
  if (strncmp(first.c_str(), "RQ1 ", 4) != 0) return false;
  const char* s = first.c_str() + 4;
  const char* sp = strchr(s, ' ');
  if (!sp) return false;
  out.method = "";
  for (const char* p = s; p < sp; p++) out.method += *p;
  out.path = String(sp + 1);
  if (out.method != "GET" && out.method != "POST") return false;
  if (out.path.length() == 0 || out.path.c_str()[0] != '/') return false;
  // Weitere Kopfzeilen: "Auth: ..." und "Id: ..." sind bekannt, Unbekanntes wird ignoriert.
  out.auth = "";
  out.id = "";
  uint32_t i = lineEnd + 1;
  while (i < headEnd) {
    uint32_t e = i;
    while (e < headEnd && m[e] != '\n') e++;
    String line;
    for (uint32_t k = i; k < e; k++) line += (char)m[k];
    if (strncmp(line.c_str(), "Auth: ", 6) == 0) out.auth = String(line.c_str() + 6);
    if (strncmp(line.c_str(), "Id: ", 4) == 0) {
      const char* v = line.c_str() + 4;
      size_t len = strlen(v);
      bool digits = len > 0 && len <= 10;
      for (size_t k = 0; k < len && digits; k++) digits = v[k] >= '0' && v[k] <= '9';
      if (digits) out.id = String(v);
    }
    i = e + 1;
  }
  out.body = "";
  out.body.reserve(n - headEnd);  // einmal reservieren statt je Zeichen neu anzulegen
  for (uint32_t k = headEnd + 2; k < n; k++) out.body += (char)m[k];
  return true;
}

// Id aus dem Kopf eines (vielleicht unvollstaendigen) Auftrags lesen, z. B. aus dem ersten Rahmen. So kann die
// Bridge auch auf einen kaputten Auftrag mit dessen Id antworten. out: 1..10 Ziffern + 0. false = keine Id.
inline bool tunnelIdFromHead(const uint8_t* m, uint32_t n, char out[11]) {
  out[0] = 0;
  uint32_t i = 0;
  while (i < n && m[i] != '\n') i++;  // erste Zeile "RQ1 ..." ueberspringen
  while (i < n && i < 512) {
    i++;                                       // hinter '\n'
    if (i < n && m[i] == '\n') return false;   // Kopfende ohne Id
    if (i + 4 <= n && memcmp(m + i, "Id: ", 4) == 0) {
      uint32_t k = i + 4, d = 0;
      while (k < n && d < 10 && m[k] >= '0' && m[k] <= '9') out[d++] = (char)m[k++];
      if (d == 0 || k >= n || m[k] != '\n') { out[0] = 0; return false; }
      out[d] = 0;
      return true;
    }
    while (i < n && m[i] != '\n') i++;
  }
  return false;
}

// Werbedaten (31 Byte) wie die BLE-Bibliothek sie baut: Flags, dann der Name (vollstaendig, sonst gekuerzt).
// Fuer das Umbenennen zur Laufzeit (BleLink.h bleSetName). Liefert die Laenge.
inline uint8_t bleAdvData(const char* name, uint8_t out[31]) {
  uint8_t n = 0;
  out[n++] = 2;
  out[n++] = 0x01;  // Flags
  out[n++] = 0x06;  // LE General Discoverable, kein BR/EDR
  const size_t nameLen = strlen(name);
  const size_t room = 31 - n - 2;
  const bool full = nameLen <= room;
  const size_t take = full ? nameLen : room;
  out[n++] = (uint8_t)(take + 1);
  out[n++] = full ? 0x09 : 0x08;  // vollstaendiger bzw. gekuerzter Name
  memcpy(out + n, name, take);
  n += (uint8_t)take;
  return n;
}

inline String buildTunnelResponse(int code, const char* contentType, const String& body, const String& id = String()) {
  String head = String("RQ1 ") + String((unsigned long)code) + "\nType: " + contentType + "\n";
  if (id.length()) head += String("Id: ") + id + "\n";
  return head + "\n" + body;
}

}  // namespace rq
