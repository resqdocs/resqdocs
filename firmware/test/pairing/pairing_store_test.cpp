// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// Host-Test fuer PairingStore.h: Verwalter und Gaeste, Anmeldung v2, Lebensdauer (365 Tage / 14 h),
// Aufraeumen ueber die gelernte Zeit, atomares Speichern im (nachgebildeten) LittleFS.
// Lauf: bash firmware/test/pairing/run.sh
#include <cstdio>
#include "PairingStore.h"

using namespace rq;

#define CHECK(c) do { if (!(c)) { std::printf("FEHLER Zeile %d: %s\n", __LINE__, #c); return 1; } } while (0)

static const uint32_t T0 = 1796688000u, DAY = 86400u, HOUR = 3600u;
static uint32_t ctrs[64];  // Zaehler je Schluessel-Nummer

static void keyOf(uint8_t n, uint8_t k[32]) { for (int i = 0; i < 32; i++) k[i] = (uint8_t)(n * 7 + i); }

// Kopfzeile wie die App (bridgeAuth.ts authHeader).
static String header(PairingStore& s, uint32_t id, uint8_t keyNo, uint32_t ts, const char* path, const String& body, uint32_t ctr = 0) {
  uint8_t k[32];
  keyOf(keyNo, k);
  if (!ctr) ctr = ++ctrs[keyNo];
  uint8_t d[32];
  sha256((const uint8_t*)body.c_str(), body.length(), d);
  uint8_t mac[16];
  authMac(k, authCanonical(s.nonceB64, ctr, ts, String("POST"), String(path), bytesToHex(d, 32)), mac);
  char idHex[9];
  snprintf(idHex, sizeof(idHex), "%08lx", (unsigned long)id);
  return String("v2 ") + idHex + " " + String((unsigned long)ctr) + " " + String((unsigned long)ts) + " " + b64Encode(mac, 16, true);
}

static AuthResult auth(PairingStore& s, uint32_t id, uint8_t keyNo, uint32_t ts, uint32_t* who = nullptr, uint32_t* top = nullptr, uint32_t ctr = 0) {
  const String body("{\"text\":\"a\"}");
  return s.check(header(s, id, keyNo, ts, "/type", body, ctr), String("POST"), String("/type"), body, top, who);
}

static uint32_t add(PairingStore& s, uint8_t keyNo, bool guest, uint32_t ts, uint32_t replaces = 0, AddResult* res = nullptr) {
  uint8_t k[32];
  keyOf(keyNo, k);
  uint32_t id = 0;
  const AddResult r = s.add(k, String(guest ? "Gast" : "Verwalter"), guest, ts, replaces, &id);
  if (res) *res = r;
  return r == AddResult::OK ? id : 0;
}

int main() {
  int cases = 0;
  fsMem.files["/vorlage.txt"] = {'V', 'o', 'r', 'l', 'a', 'g', 'e'};  // abgelegter Text: darf nie angefasst werden
  const auto vorlage = fsMem.files["/vorlage.txt"];
  // Selbsttest Teile 1-3 (HMAC RFC 4231, HKDF RFC 5869, Anmelde-Vektor der App) laufen auch hier: prueft das
  // SHA-256 dieses Tests und dass Pairing.h genau den signierten Text der App baut. Teil 4 (ECDH) nur am Geraet.
  CHECK((cryptoSelfTest() & 7) == 0);
  PairingStore s;
  s.begin(true);
  {  // 1) Erster dauerhafter = Verwalter; ein zweites Handy wird nicht still Verwalter.
    const uint32_t admin = add(s, 1, false, T0);
    CHECK(admin != 0 && s.hasAdmin() && s.isAdmin(admin));
    AddResult r;
    CHECK(add(s, 2, false, T0, 0, &r) == 0 && r == AddResult::ADMIN_EXISTS);
    CHECK(add(s, 2, false, T0, 0x12345678, &r) == 0 && r == AddResult::ADMIN_EXISTS);  // falsches replaces
    CHECK(s.isAdmin(admin) && s.countGuests() == 0);
    cases++;
  }
  const uint32_t admin = s.adminId();
  {  // 2) Anmeldung v2: ok, Wiederholung mit Zaehler-Hinweis, falscher Schluessel, fremde Kennung.
    uint32_t who = 0, top = 0;
    CHECK(auth(s, admin, 1, T0 + 10, &who) == AuthResult::OK && who == admin);
    CHECK(auth(s, admin, 1, T0 + 10, nullptr, &top, 1) == AuthResult::REPLAY && top == ctrs[1]);
    CHECK(auth(s, admin, 9, T0 + 10) == AuthResult::BAD_MAC);
    CHECK(auth(s, 0xdeadbeef, 1, T0 + 10) == AuthResult::UNKNOWN_PHONE);
    CHECK(s.check(String(""), String("POST"), String("/type"), String("")) == AuthResult::MISSING);
    cases++;
  }
  {  // 3) Gaeste: bis 8, der neunte ersetzt den aeltesten, nie den Verwalter.
    uint32_t g[9];
    for (uint8_t i = 0; i < 9; i++) g[i] = add(s, (uint8_t)(3 + i), true, T0 + i * 60);
    CHECK(s.countGuests() == 8 && s.isAdmin(admin));
    CHECK(auth(s, g[0], 3, T0 + 600) == AuthResult::UNKNOWN_PHONE);  // aeltester ist raus
    CHECK(auth(s, g[8], 11, T0 + 600) == AuthResult::OK);
    for (uint8_t i = 1; i < 9; i++) CHECK(s.removeById(g[i]));
    CHECK(s.countGuests() == 0);
    cases++;
  }
  {  // 4) Gast: 14 h nach eigener Uhr abgelehnt und geloescht (auch nach "Neustart" weg).
    const uint32_t g = add(s, 20, true, T0);
    CHECK(auth(s, g, 20, T0 + 14 * HOUR) == AuthResult::OK);
    CHECK(auth(s, g, 20, T0 + 14 * HOUR + 301) == AuthResult::EXPIRED);
    CHECK(s.countGuests() == 0);
    PairingStore r;
    r.begin(true);
    CHECK(r.countGuests() == 0 && r.isAdmin(admin));
    cases++;
  }
  {  // 5) Gast uebersteht Ausstecken; nach >14 h loescht ihn die Zeit eines ANDEREN Handys (Verwalter).
    const uint32_t g = add(s, 21, true, T0 + 1 * DAY);
    PairingStore r;  // Bridge ausgesteckt und wieder eingesteckt
    r.begin(true);
    CHECK(r.countGuests() == 1);
    CHECK(auth(r, g, 21, T0 + 1 * DAY + HOUR) == AuthResult::OK);
    CHECK(auth(r, admin, 1, T0 + 3 * DAY) == AuthResult::OK);  // Tage spaeter: Verwalter benutzt die Bridge
    CHECK(r.countGuests() == 0 && r.purged == 1);
    PairingStore r2;
    r2.begin(true);
    CHECK(r2.countGuests() == 0 && r2.known.ts == T0 + 3 * DAY);  // Loeschen und gelernte Zeit gespeichert
    s.begin(true);  // s auf den gespeicherten Stand bringen
    cases++;
  }
  {  // 6) Handy mit falscher Uhr: kann nur Gaeste beenden, nie den Verwalter aussperren.
    const uint32_t g1 = add(s, 22, true, T0 + 3 * DAY);
    const uint32_t g2 = add(s, 23, true, T0 + 3 * DAY);
    CHECK(auth(s, g2, 23, T0 + 3 * DAY + 300 * DAY) == AuthResult::EXPIRED);  // eigene Uhr weit vor: er selbst raus
    CHECK(auth(s, g1, 22, T0 + 3 * DAY + HOUR) == AuthResult::UNKNOWN_PHONE);  // gelernte Zeit hat g1 mit abgeraeumt
    CHECK(s.countGuests() == 0);
    CHECK(auth(s, admin, 1, T0 + 3 * DAY + 2 * HOUR) == AuthResult::OK);      // Verwalter: nur eigene Zeiten zaehlen
    // Die gelernte Zeit steht jetzt 300 Tage vor. Ein neuer Gast (Knopf gedrueckt) setzt sie zurueck und
    // bleibt, statt beim naechsten Auftrag sofort wieder geloescht zu werden.
    CHECK(s.known.ts == T0 + 303 * DAY);
    const uint32_t g3 = add(s, 24, true, T0 + 3 * DAY + 3 * HOUR);
    CHECK(s.known.ts == T0 + 3 * DAY + 3 * HOUR);
    CHECK(auth(s, admin, 1, T0 + 3 * DAY + 4 * HOUR) == AuthResult::OK);
    CHECK(auth(s, g3, 24, T0 + 3 * DAY + 4 * HOUR) == AuthResult::OK);
    CHECK(s.removeById(g3));
    cases++;
  }
  {  // 6b) Ueber 400 Tage ungenutzt: Sprunggrenze greift, die naechste Kopplung (Knopf) setzt die Zeit vorwaerts.
    const uint32_t later = T0 + 3 * DAY + 500 * DAY;
    const uint32_t before = s.known.ts;
    CHECK(auth(s, admin, 1, later) == AuthResult::EXPIRED);   // Verwalter nach eigener Uhr abgelaufen
    CHECK(s.known.ts == before);                              // Sprung > 400 Tage nicht gelernt
    const uint32_t g = add(s, 25, true, later + 60);
    CHECK(g != 0 && s.known.ts == later + 60);                // Knopf-bestaetigt: Zeit vorwaerts gesetzt
    CHECK(auth(s, g, 25, later + 2 * HOUR) == AuthResult::OK);
    CHECK(s.known.ts == later + 2 * HOUR);                    // danach wird wieder gelernt
    CHECK(s.removeById(g));
    // Zuruecksetzen fuer die folgenden Faelle (Verwalter-Zeiten ab T0)
    s.clearAll();
    CHECK(add(s, 1, false, T0) != 0);
    cases++;
  }
  const uint32_t admin2 = s.adminId();
  {  // 7) Verwalter: 365 Tage (+1 Tag Kulanz) nach eigener Uhr; abgelaufen weist er sich noch aus.
    uint32_t who = 0;
    CHECK(auth(s, admin2, 1, T0 + 366 * DAY) == AuthResult::OK);
    CHECK(auth(s, admin2, 1, T0 + 366 * DAY + 1, &who) == AuthResult::EXPIRED && who == admin2);
    cases++;
  }
  {  // 8) Neu koppeln durch den Verwalter ersetzt ihn in einem Schritt; alter Schluessel ist danach wertlos.
    const int renamesBefore = fsMem.renames;
    const uint32_t neu = add(s, 30, false, T0 + 367 * DAY, admin2);
    CHECK(neu != 0 && neu != admin2 && s.isAdmin(neu));
    CHECK(fsMem.renames == renamesBefore + 1);
    CHECK(auth(s, admin2, 1, T0 + 367 * DAY) == AuthResult::UNKNOWN_PHONE);
    CHECK(auth(s, neu, 30, T0 + 367 * DAY + 60) == AuthResult::OK);
    cases++;
  }
  {  // 9) Speichern scheitert: nichts aendert sich, weder im RAM noch in der Datei.
    const uint32_t adm = s.adminId();
    const auto before = fsMem.files["/kopplung.bin"];
    fsMem.failWrites = true;
    AddResult r;
    CHECK(add(s, 31, false, T0 + 368 * DAY, adm, &r) == 0 && r == AddResult::STORAGE);
    CHECK(add(s, 32, true, T0 + 368 * DAY, 0, &r) == 0 && r == AddResult::STORAGE);
    CHECK(!s.removeById(adm));
    fsMem.failWrites = false;
    CHECK(s.isAdmin(adm) && s.countGuests() == 0 && fsMem.files["/kopplung.bin"] == before);
    CHECK(!fsMem.files.count("/kopplung.tmp"));
    CHECK(auth(s, adm, 30, T0 + 368 * DAY) == AuthResult::OK);
    cases++;
  }
  {  // 10) Gelernte Zeit wird selten gespeichert (ab 1 h Vorsprung), nicht bei jedem Auftrag.
    const int r0 = fsMem.renames;
    const uint32_t adm = s.adminId();
    for (uint32_t m = 1; m <= 50; m++) CHECK(auth(s, adm, 30, T0 + 368 * DAY + m * 60) == AuthResult::OK);
    CHECK(fsMem.renames - r0 <= 1);
    cases++;
  }
  {  // 11) Verwaltung abgeben (eigene Kopplung entfernen): danach kann ein anderes Handy Verwalter werden.
    CHECK(s.removeById(s.adminId()) && !s.hasAdmin());
    CHECK(add(s, 40, false, T0 + 369 * DAY) != 0 && s.hasAdmin());
    cases++;
  }
  {  // 12) Alles loeschen (>= 10 s): Kopplungen und gelernte Zeit weg, abgelegter Text unberuehrt.
    add(s, 41, true, T0 + 369 * DAY);
    s.clearAll();
    CHECK(!s.hasAdmin() && s.countGuests() == 0 && s.known.ts == 0);
    CHECK(!fsMem.files.count("/kopplung.bin"));
    CHECK(fsMem.files["/vorlage.txt"] == vorlage);
    PairingStore r;
    r.begin(true);
    CHECK(r.countAll() == 0);
    cases++;
  }
  {  // 13) Liste fuer den Verwalter: ohne Schluessel.
    add(s, 50, false, T0);
    add(s, 51, true, T0 + 60);
    const std::string js = s.listJson().str();
    CHECK(js.find("\"admin\":{\"phoneId\":\"") != std::string::npos && js.find("\"label\":\"Gast\"") != std::string::npos);
    CHECK(js.find("key") == std::string::npos);
    Print p;
    s.printInfo(p);
    CHECK(p.out.find("Verwalter") != std::string::npos && p.out.find("Gast") != std::string::npos);
    cases++;
  }
  {  // 14) Knopf-Halten verwerfen nur fuer gekoppelte Handys mit gueltigem MAC (auch abgelaufen) oder ohne Anmeldepflicht.
    PairingStore t;
    fsMem.files.erase("/kopplung.bin");
    t.begin(true);
    const uint32_t adm = add(t, 60, false, T0);
    const String body("{}");
    auto chk = [&](const String& hdr) { return t.check(hdr, String("POST"), String("/stored"), body); };
    CHECK(buttonSuppressAllowed(false, AuthResult::MISSING));                          // ungekoppelte Bridge im WLAN
    CHECK(!buttonSuppressAllowed(true, chk(String(""))));                              // ohne Anmeldung
    CHECK(!buttonSuppressAllowed(true, chk(String("v2 deadbeef 1 1796688000 AAAAAAAAAAAAAAAAAAAAAA"))));  // unbekannt
    CHECK(!buttonSuppressAllowed(true, chk(String("v2 ") + [&] { char b[9]; snprintf(b, 9, "%08lx", (unsigned long)adm); return std::string(b); }().c_str() + " 1 1796688000 AAAAAAAAAAAAAAAAAAAAAA")));  // bekannte Kennung, falscher MAC
    uint8_t k[32];
    keyOf(60, k);
    auto hdr = [&](uint32_t ctr, uint32_t ts) {
      uint8_t d[32];
      sha256((const uint8_t*)body.c_str(), body.length(), d);
      uint8_t mac[16];
      authMac(k, authCanonical(t.nonceB64, ctr, ts, String("POST"), String("/stored"), bytesToHex(d, 32)), mac);
      char id[9];
      snprintf(id, sizeof(id), "%08lx", (unsigned long)adm);
      return String("v2 ") + id + " " + String((unsigned long)ctr) + " " + String((unsigned long)ts) + " " + b64Encode(mac, 16, true);
    };
    const String first = hdr(1, T0 + 60);
    CHECK(buttonSuppressAllowed(true, chk(first)));                                   // gueltig, frischer Zaehler
    CHECK(!buttonSuppressAllowed(true, chk(first)));                                  // mitgeschnitten und wiederholt
    CHECK(buttonSuppressAllowed(true, chk(hdr(2, T0 + 400 * DAY))));                 // Schluessel abgelaufen (Runde-2-Fall)
    CHECK(!buttonSuppressAllowed(true, chk(hdr(2, T0 + 400 * DAY))));                // auch der abgelaufene: keine Wiederholung
    // Angemeldeter Auftrag waehrend des Haltens verhindert „alle Kopplungen loeschen“: nur gekoppelt und frisch.
    CHECK(requestBlocksReset(true, chk(hdr(3, T0 + 60))));                            // gueltig, frischer Zaehler
    CHECK(!requestBlocksReset(true, chk(hdr(3, T0 + 60))));                           // Mitschnitt: nie
    CHECK(!requestBlocksReset(true, chk(String(""))));                                // ohne Anmeldung (Fremder): nie
    CHECK(!requestBlocksReset(true, chk(String("v2 deadbeef 1 1796688000 AAAAAAAAAAAAAAAAAAAAAA"))));  // unbekannt
    CHECK(!requestBlocksReset(false, AuthResult::MISSING));                           // ohne Kopplung: nichts zu loeschen
    cases++;
  }
  {  // Verwalter koppelt neu (POST /pair, Bridge hat einen Verwalter): Nur eine unbekannte Kennung oder ein Gast heisst
     // „nicht Verwalter“. Eine Nonce von vor dem Einstecken (falscher MAC) oder eine Wiederholung ist ein
     // Anmeldefehler (401 mit neuer Nonce), den die App still wiederholt.
    fsMem.files.erase("/kopplung.bin");
    PairingStore p;
    p.begin(true);
    const uint32_t adm = add(p, 70, false, T0);
    const uint32_t guest = add(p, 71, true, T0);
    const String body("{\"pub\":\"x\"}");
    auto pairHdr = [&](uint32_t id, uint8_t keyNo, uint32_t ctr) { return header(p, id, keyNo, T0 + 60, "/pair", body, ctr); };
    auto decide = [&](const String& hdr) {
      uint32_t who = 0, top = 0;
      const AuthResult a = hdr.length() ? p.check(hdr, String("POST"), String("/pair"), body, &top, &who) : AuthResult::MISSING;
      return adminPairDecision(hdr.length() > 0, a, (a == AuthResult::OK || a == AuthResult::EXPIRED) && p.isAdmin(who));
    };
    const String fresh = pairHdr(adm, 70, 1);
    CHECK(decide(fresh) == AdminPairDecision::REPAIR);
    CHECK(decide(fresh) == AdminPairDecision::AUTH_ERROR);  // dieselbe Anfrage nochmal (REPLAY)
    // Bridge neu eingesteckt: neue Nonce, die App signiert noch mit der alten -> falscher MAC -> Anmeldefehler.
    const String stale = pairHdr(adm, 70, 2);
    const String oldNonce = p.nonceB64;
    p.nonceB64 = "bmV1ZU5vbmNlTmFjaEVpbnN0ZWNrZW4=";
    CHECK(decide(stale) == AdminPairDecision::AUTH_ERROR);
    p.nonceB64 = oldNonce;
    CHECK(decide(pairHdr(0xdeadbeef, 70, 3)) == AdminPairDecision::NOT_ADMIN);  // Kennung unbekannt (zurueckgesetzt)
    CHECK(decide(pairHdr(guest, 71, 1)) == AdminPairDecision::NOT_ADMIN);      // Gast, nicht Verwalter
    CHECK(decide(pairHdr(adm, 70, 4)) == AdminPairDecision::REPAIR);
    CHECK(decide(String("")) == AdminPairDecision::ADMIN_EXISTS);              // anderes Handy ohne Anmeldung
    CHECK(decide(pairHdr(adm, 70, 5) + "x") != AdminPairDecision::NOT_ADMIN);  // verstuemmelt: nie „nicht Verwalter“
    cases++;
  }
  std::printf("kopplungsspeicher: %d Faelle ok\n", cases);
  return 0;
}
