// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  Pairing.h — Kopplung Handy <-> Bridge: reine Logik ohne Hardware und ohne Krypto (am Rechner testbar).

  Ziel: Nur gekoppelte Handys duerfen die Bridge tippen lassen. Gekoppelt wird einmal je Handy mit dem
  Knopf an der Bridge (Nachweis: man hat den Stick in der Hand). Ablauf der Auftraege: docs/pico-api.md.

  Zustandsautomat einer Kopplungsanfrage (PairingMachine):

    IDLE --request(pub)--> PENDING --LONG-Druck--> IDLE (+ Ergebnis fuer genau diesen pub, 60 s abrufbar)
                              |  \--zweite, andere Anfrage--> CONFLICT --(30 s)--> IDLE
                              \--(30 s ohne Bestaetigung)--> IDLE

  - Eine Anfrage ist nur PENDING_MS (30 s) offen; die LED blinkt dabei.
  - Kommt waehrend PENDING eine Anfrage mit einem ANDEREN Schluessel, kann keine der beiden mehr
    bestaetigt werden (CONFLICT). So kann ein Fremder eine laufende Kopplung nicht unterschieben.
  - Nach der Bestaetigung ist der Automat sofort wieder frei (das naechste Handy kann koppeln, der sehr
    lange Druck loescht wieder). Das Ergebnis (gekoppelt oder gescheitert mit Grund) bleibt 60 s fuer den
    anfragenden Schluessel abrufbar, auch wenn eine Antwort unterwegs verloren ging.
  - Bestaetigt wird nur mit der LANGEN Geste (ButtonPress.h). Ein KURZER Druck behaelt immer seine
    Bedeutung (abgelegten Text tippen bzw. Tippen abbrechen) und koppelt nie.
  - Waehrend getippt wird oder ein Firmware-Update laeuft, wird nichts gekoppelt.

  Anti-Replay (ReplayWindow): je Handy ein Zaehler mit 32er-Fenster (wie IPsec, RFC 4303 Abschn. 3.4.3).
  Zusammen mit der Sitzungs-Nonce der Bridge (neu bei jedem Start) ist ein mitgeschnittener Auftrag
  nicht wiederverwendbar; es wird nichts in den Flash geschrieben.

  Lebensdauer (Vorgaben Maintainer 2026-12-08). Die Bridge hat keine Uhr; sie kennt nur Handy-Zeiten:
  - Beim Koppeln die Handy-Zeit createdTs. Sie geht in die Schluesselableitung ein (BridgeCrypto.h, HKDF
    info), ist also nachtraeglich nicht unbemerkt aenderbar: Mit falschem createdTs passt der Schluessel nicht.
  - Mit jedem angemeldeten Auftrag die aktuelle Handy-Zeit ts, vom MAC abgedeckt (Kopfzeile v2). Nur der
    Schluesselinhaber kann sie setzen. Unangemeldete Auftraege liefern nie eine Zeit.
  Rollen (Vorgabe Maintainer 2026-12-08, "ein Verwalter, der hat den dauerhaften, und man kann Gaeste haben"):
  Verwalter (dauerhaft, "Meine Bridge"): genau einer je Bridge, hoechstens 365 Tage, geprueft NUR gegen die
  eigenen Zeiten dieses Handys (pairingExpired). Ein anderes Handy mit falsch gestellter Uhr kann den
  Verwalter also nie aussperren.
  Gast (voruebergehend; Fahrzeug-Bridge der Besatzung, fremde/geliehene Bridge): PAIR_GUEST_S (14 h).
  Gespeichert wie der Verwalter (uebersteht das Ausstecken).
  Abgelehnt, sobald die eigene Handy-Zeit mehr als 14 h (+5 min) nach createdTs liegt (tempExpiredOwn);
  geloescht, sobald die Bridge von IRGENDEINEM gekoppelten Handy eine Zeit lernt, die mehr als 14 h
  (+15 min Kulanz fuer abweichende Uhren verschiedener Handys) nach createdTs liegt (tempPurgeDue).
  Restrisiko (vom Maintainer akzeptiert): Bis ein anderes Handy mit der Bridge spricht, liegt ein
  abgelaufener voruebergehender Schluessel noch auf der Bridge; benutzen kann ihn sein Handy nicht mehr.
  Gelernte Zeit (KnownTime): nur steigend, nur plausible Werte (nach dem Bau dieser Firmware, vor 2100,
  hoechstens 400 Tage Sprung), wird selten gespeichert (ab 1 h Vorsprung oder beim Loeschen). Sie dient
  NUR zum Aufraeumen voruebergehender Kopplungen. Eine weit vorgestellte Handy-Uhr kann voruebergehende
  Kopplungen vorzeitig beenden; jede neue Kopplung (Knopf) setzt die gelernte Zeit auf die Zeit des
  koppelnden Handys (auch nach mehr als 400 Tagen Pause), der sehr lange Knopfdruck (>= 10 s) loescht sie.
  Das ist Schluesselhygiene, kein Schutz gegen den Schluesselinhaber selbst (er koennte seine Uhr
  zurueckdrehen, hat aber ohnehin Zugriff).
*/
#pragma once
#include <Arduino.h>
#include "ButtonPress.h"

namespace rq {

static const uint32_t PAIR_PENDING_MS = 30000;
static const uint32_t PAIR_RESULT_MS = 60000;
static const size_t PAIR_PUB_LEN = 65;  // P-256, unkomprimiert (0x04 || X || Y)
static const uint32_t PAIR_MAX_AGE_S = 365UL * 86400UL;  // dauerhafte Kopplung: hoechstens 365 Tage
static const uint32_t PAIR_AGE_GRACE_S = 86400UL;        // Kulanz der Bridge fuer die eigene Handy-Uhr (365 Tage)
static const uint32_t PAIR_GUEST_S = 14UL * 3600UL;      // Gast: 14 h (EINE Stelle; App: GUEST_PAIRING_MS)
static const uint32_t PAIR_TEMP_GRACE_S = 300UL;         // Kulanz eigene Uhr (14 h)
static const uint32_t PAIR_PURGE_SKEW_S = 900UL;         // Kulanz, wenn ein ANDERES Handy die Zeit liefert
static const uint32_t PAIR_MIN_TS = 1796083200UL;        // 2026-12-01: frueher = Uhr falsch (vor dieser Firmware)
static const uint32_t PAIR_MAX_TS = 4102444800UL;        // 2100-01-01: spaeter = Uhr falsch
static const uint32_t PAIR_LEARN_MAX_JUMP_S = 400UL * 86400UL;  // groesserer Sprung der gelernten Zeit: nicht lernen
static const uint32_t PAIR_KNOWN_PERSIST_S = 3600UL;     // gelernte Zeit hoechstens stuendlich in den Flash

inline bool pairTsPlausible(uint32_t ts) { return ts >= PAIR_MIN_TS && ts < PAIR_MAX_TS; }

// Dauerhafte Kopplung (angelegt zur Handy-Zeit createdTs) zur Handy-Zeit ts DESSELBEN Handys abgelaufen?
// Laeuft die Handy-Uhr rueckwaerts (ts < createdTs), gilt sie nicht als abgelaufen.
inline bool pairingExpired(uint32_t createdTs, uint32_t ts) {
  return ts > createdTs && (uint32_t)(ts - createdTs) > PAIR_MAX_AGE_S + PAIR_AGE_GRACE_S;
}

// Voruebergehende Kopplung: nach der eigenen Handy-Zeit abgelaufen?
inline bool tempExpiredOwn(uint32_t createdTs, uint32_t ts) {
  return ts > createdTs && (uint32_t)(ts - createdTs) > PAIR_GUEST_S + PAIR_TEMP_GRACE_S;
}

// Voruebergehende Kopplung: nach der gelernten Zeit (irgendein gekoppeltes Handy) zu loeschen?
inline bool tempPurgeDue(uint32_t createdTs, uint32_t knownTs) {
  return knownTs > createdTs && (uint32_t)(knownTs - createdTs) > PAIR_GUEST_S + PAIR_PURGE_SKEW_S;
}

// Zuletzt bekannte Handy-Zeit, nur aus angemeldeten Auftraegen, nur steigend.
struct KnownTime {
  uint32_t ts = 0;         // 0 = noch nichts gelernt
  uint32_t persisted = 0;  // zuletzt gespeicherter Wert
  // true = Zeit ist vorgerueckt. Unplausibles oder ein zu grosser Sprung wird nicht gelernt.
  bool learn(uint32_t t) {
    if (!pairTsPlausible(t)) return false;
    if (ts != 0 && t > ts && (uint32_t)(t - ts) > PAIR_LEARN_MAX_JUMP_S) return false;
    if (t <= ts) return false;
    ts = t;
    return true;
  }
  bool needsPersist() const { return ts > persisted && (uint32_t)(ts - persisted) >= PAIR_KNOWN_PERSIST_S; }
  void reset() { ts = 0; persisted = 0; }
};

enum class PairState : uint8_t { IDLE, PENDING, CONFLICT };
// STARTED = neue Anfrage (Aufrufer setzt ALLE Angaben der Anfrage neu), PENDING = Wiederholung derselben App,
// RESULT = fuer diesen Schluessel liegt schon ein Ergebnis vor (resultOk() sagt, welches).
enum class PairRequestResult : uint8_t { STARTED, PENDING, CONFLICT, BUSY, RESULT };

struct PairingMachine {
  PairState state = PairState::IDLE;
  uint32_t since = 0;
  uint8_t pub[PAIR_PUB_LEN];  // Schluessel der anfragenden App (PENDING)
  // Ergebnis der letzten Bestaetigung, fuer genau diesen Schluessel PAIR_RESULT_MS lang abrufbar.
  bool hasResult = false;
  bool resultOk = false;
  uint32_t resultAt = 0;
  uint8_t resultPub[PAIR_PUB_LEN];

  bool samePub(const uint8_t* p) const { return memcmp(pub, p, PAIR_PUB_LEN) == 0; }

  // Abgelaufenes zuruecksetzen. In jeder Runde aufrufen.
  void tick(uint32_t now) {
    if ((state == PairState::PENDING || state == PairState::CONFLICT) && (uint32_t)(now - since) > PAIR_PENDING_MS) state = PairState::IDLE;
    if (hasResult && (uint32_t)(now - resultAt) > PAIR_RESULT_MS) hasResult = false;
  }

  // Liegt fuer diesen Schluessel ein Ergebnis vor?
  bool resultFor(const uint8_t* p, uint32_t now) {
    tick(now);
    return hasResult && memcmp(resultPub, p, PAIR_PUB_LEN) == 0;
  }

  // Neue Anfrage einer App. busy = Bridge tippt oder spielt ein Update ein.
  PairRequestResult request(const uint8_t* p, uint32_t now, bool busy) {
    tick(now);
    if (resultFor(p, now)) return PairRequestResult::RESULT;
    if (busy) return PairRequestResult::BUSY;
    switch (state) {
      case PairState::IDLE:
        memcpy(pub, p, PAIR_PUB_LEN);
        state = PairState::PENDING;
        since = now;
        return PairRequestResult::STARTED;
      case PairState::PENDING:
        if (samePub(p)) return PairRequestResult::PENDING;  // Wiederholung derselben App
        state = PairState::CONFLICT;                         // Fenster laeuft weiter, Bestaetigung gesperrt
        return PairRequestResult::CONFLICT;
      case PairState::CONFLICT:
        return PairRequestResult::CONFLICT;
    }
    return PairRequestResult::BUSY;
  }

  // Lange Geste: nur aus PENDING. true = jetzt koppeln; der Aufrufer meldet danach done(ok).
  bool confirm(uint32_t now) {
    tick(now);
    if (state != PairState::PENDING) return false;
    state = PairState::IDLE;  // sofort frei fuer das naechste Handy und den sehr langen Druck
    memcpy(resultPub, pub, PAIR_PUB_LEN);
    resultAt = now;
    hasResult = false;  // erst mit done()
    return true;
  }

  // Ergebnis der Bestaetigung festhalten (ok = gespeichert).
  void done(bool ok, uint32_t now) {
    hasResult = true;
    resultOk = ok;
    resultAt = now;
  }
};

// Was der Knopf bewirkt. Die Geste entscheidet, der Zustand kann eine Wirkung nur VERHINDERN.
enum class ButtonAction : uint8_t { NOTHING, TYPE_STORED, CANCEL_TYPING, CONFIRM_PAIRING, RESET_PAIRINGS };

inline ButtonAction decideButton(ButtonEvent ev, bool typing, bool otaActive, PairState pair) {
  switch (ev) {
    case ButtonEvent::SHORT:
      if (typing) return ButtonAction::CANCEL_TYPING;
      if (otaActive) return ButtonAction::NOTHING;
      return ButtonAction::TYPE_STORED;  // auch bei offener Kopplungsanfrage: kurz = Text, nie Kopplung
    case ButtonEvent::LONG:
      if (typing || otaActive) return ButtonAction::NOTHING;
      return pair == PairState::PENDING ? ButtonAction::CONFIRM_PAIRING : ButtonAction::NOTHING;
    case ButtonEvent::VERY_LONG:
      if (typing || otaActive) return ButtonAction::NOTHING;
      // Nicht waehrend einer Anfrage: sonst koennte ein Fremder den Reset in eine Kopplung verwandeln.
      return pair == PairState::IDLE ? ButtonAction::RESET_PAIRINGS : ButtonAction::NOTHING;
    case ButtonEvent::NONE:
      break;
  }
  return ButtonAction::NOTHING;
}

// Auftraege, fuer die der gedrueckte Knopf als Bestaetigung dient (Text ablegen, holen, entfernen). Kommt so ein
// Auftrag, zaehlt das laufende Halten nie mehr als Geste, auch wenn der Auftrag danach scheitert (Anmeldung,
// busy, Dateisystem): Sonst bestaetigte Loslassen nach 3-8 s eine offene Kopplung oder loeschte ab 10 s alles.
inline bool isButtonConfirmRoute(const String& method, const String& path) {
  return (method == "POST" && (path == "/stored" || path == "/stored/clear")) || (method == "GET" && path == "/stored/text");
}

// LED-Muster waehrend des Haltens bzw. im Ruhezustand. Die LED zeigt nur an, was ein Loslassen JETZT
// bewirken wuerde, damit man im richtigen Moment loslaesst.
enum class LedPattern : uint8_t { OFF, ON, BLINK_SLOW, BLINK_FAST, BLINK_DOUBLE };

// resetBlocked: Waehrend des Haltens kam ein angemeldeter Auftrag (ButtonPress::blockReset), Loslassen loescht nichts.
inline LedPattern ledPattern(bool buttonHeld, bool suppressed, uint32_t heldFor, bool typing, bool otaActive, PairState pair,
                             bool resetBlocked = false) {
  if (buttonHeld && !suppressed && !typing && !otaActive) {
    const ButtonEvent ev = ButtonPress::classify(heldFor);
    if (ev == ButtonEvent::LONG && pair == PairState::PENDING) return LedPattern::ON;            // loslassen = koppeln
    if (ev == ButtonEvent::VERY_LONG && pair == PairState::IDLE && !resetBlocked) return LedPattern::BLINK_FAST;  // loslassen = loeschen
    return LedPattern::OFF;
  }
  if (pair == PairState::PENDING) return LedPattern::BLINK_SLOW;  // Anfrage wartet auf den Knopf
  if (pair == PairState::CONFLICT) return LedPattern::BLINK_DOUBLE;
  return LedPattern::OFF;
}

inline bool ledLevel(LedPattern p, uint32_t now) {
  switch (p) {
    case LedPattern::ON: return true;
    case LedPattern::BLINK_SLOW: return (now / 500) % 2 == 0;
    case LedPattern::BLINK_FAST: return (now / 100) % 2 == 0;
    case LedPattern::BLINK_DOUBLE: { const uint32_t t = now % 1200; return t < 120 || (t >= 240 && t < 360); }
    case LedPattern::OFF: break;
  }
  return false;
}

// --- Anti-Replay je Handy ----------------------------------------------------------------------

struct ReplayWindow {
  uint32_t top = 0;     // hoechster angenommener Zaehler
  uint32_t bits = 0;    // Bit i = (top - i) schon gesehen
  // true = Zaehler neu, wird als gesehen markiert. Zaehler 0 ist nie gueltig.
  bool accept(uint32_t ctr) {
    if (ctr == 0) return false;
    if (ctr > top) {
      const uint32_t shift = ctr - top;
      bits = shift >= 32 ? 0 : (bits << shift);
      bits |= 1u;
      top = ctr;
      return true;
    }
    const uint32_t back = top - ctr;
    if (back >= 32) return false;
    const uint32_t mask = 1u << back;
    if (bits & mask) return false;
    bits |= mask;
    return true;
  }
  void reset() { top = 0; bits = 0; }
};

// --- Kodierung -----------------------------------------------------------------------------------

inline String bytesToHex(const uint8_t* b, size_t n) {
  static const char* H = "0123456789abcdef";
  String s;
  for (size_t i = 0; i < n; i++) { s += H[b[i] >> 4]; s += H[b[i] & 15]; }
  return s;
}

inline int pairB64Val(char c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (c == '+' || c == '-') return 62;
  if (c == '/' || c == '_') return 63;
  return -1;
}

// Base64 oder Base64url, mit oder ohne Auffuellung. Liefert die Laenge oder -1.
inline int b64Decode(const char* in, size_t inLen, uint8_t* out, size_t outMax) {
  uint32_t acc = 0;
  int bitsHeld = 0;
  size_t n = 0;
  for (size_t i = 0; i < inLen; i++) {
    const char c = in[i];
    if (c == '=') break;
    const int v = pairB64Val(c);
    if (v < 0) return -1;
    acc = (acc << 6) | (uint32_t)v;
    bitsHeld += 6;
    if (bitsHeld >= 8) {
      bitsHeld -= 8;
      if (n >= outMax) return -1;
      out[n++] = (uint8_t)((acc >> bitsHeld) & 0xFF);
    }
  }
  return (int)n;
}

inline String b64Encode(const uint8_t* b, size_t n, bool url) {
  const char* T = url ? "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
                      : "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  String s;
  size_t i = 0;
  for (; i + 2 < n; i += 3) {
    const uint32_t v = ((uint32_t)b[i] << 16) | ((uint32_t)b[i + 1] << 8) | b[i + 2];
    s += T[(v >> 18) & 63]; s += T[(v >> 12) & 63]; s += T[(v >> 6) & 63]; s += T[v & 63];
  }
  if (i < n) {
    uint32_t v = (uint32_t)b[i] << 16;
    if (i + 1 < n) v |= (uint32_t)b[i + 1] << 8;
    s += T[(v >> 18) & 63]; s += T[(v >> 12) & 63];
    if (i + 1 < n) s += T[(v >> 6) & 63]; else if (!url) s += '=';
    if (!url) s += '=';
  }
  return s;
}

// Dezimalzahl bis 2^32-1 lesen, danach muss ein Leerzeichen stehen. false bei Fehler.
inline bool parseU32Space(const char*& s, uint32_t& out) {
  uint64_t v = 0;
  int digits = 0;
  while (*s >= '0' && *s <= '9') { v = v * 10 + (uint64_t)(*s - '0'); s++; if (++digits > 10) return false; }
  if (digits == 0 || v > 0xFFFFFFFFull || *s++ != ' ') return false;
  out = (uint32_t)v;
  return true;
}

// Kopfzeile "v2 <phoneId:8 hex> <zaehler> <handyzeit:unix-sekunden> <mac:base64url, 16 Byte>" zerlegen.
// v1 (ohne Handyzeit, nur Testbau ble-test-1) wird nicht mehr angenommen.
struct AuthHeader {
  uint32_t phoneId = 0;
  uint32_t ctr = 0;
  uint32_t ts = 0;
  uint8_t mac[16];
};

inline bool parseAuthHeader(const String& h, AuthHeader& out) {
  const char* s = h.c_str();
  if (strncmp(s, "v2 ", 3) != 0) return false;
  s += 3;
  uint32_t id = 0;
  for (int i = 0; i < 8; i++) {
    const char c = s[i];
    int v = (c >= '0' && c <= '9') ? c - '0' : (c >= 'a' && c <= 'f') ? c - 'a' + 10 : (c >= 'A' && c <= 'F') ? c - 'A' + 10 : -1;
    if (v < 0) return false;
    id = (id << 4) | (uint32_t)v;
  }
  s += 8;
  if (*s++ != ' ') return false;
  uint32_t ctr = 0, ts = 0;
  if (!parseU32Space(s, ctr) || !parseU32Space(s, ts)) return false;
  const size_t macLen = strlen(s);
  if (macLen != 22) return false;
  if (b64Decode(s, macLen, out.mac, sizeof(out.mac)) != 16) return false;
  out.phoneId = id;
  out.ctr = ctr;
  out.ts = ts;
  return true;
}

// Signierter Text eines Auftrags (v2). MUSS Byte fuer Byte zu apps/pico-pwa/src/pico/bridgeAuth.ts passen.
inline String authCanonical(const String& nonceB64, uint32_t ctr, uint32_t ts, const String& method, const String& path,
                            const String& bodySha256Hex) {
  return String("RQ2\n") + nonceB64 + "\n" + String((unsigned long)ctr) + "\n" + String((unsigned long)ts) + "\n" + method +
         "\n" + path + "\n" + bodySha256Hex;
}

inline bool constTimeEqual(const uint8_t* a, const uint8_t* b, size_t n) {
  uint8_t d = 0;
  for (size_t i = 0; i < n; i++) d |= (uint8_t)(a[i] ^ b[i]);
  return d == 0;
}

}  // namespace rq
