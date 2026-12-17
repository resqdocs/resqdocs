// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  PairingStore.h — gekoppelte Handys der Bridge und die Pruefung jedes Auftrags.

  Rollen (Vorgabe Maintainer 2026-12-08: "ein Verwalter, der hat den dauerhaften, und man kann Gaeste haben"):
  - Verwalter (dauerhaft, in der App "Meine Bridge"): genau EINER je Bridge (Platz 0). Die erste dauerhafte
    Kopplung einer Bridge ohne Verwalter macht dieses Handy zum Verwalter. Gueltig hoechstens 365 Tage ab der
    Handy-Zeit beim Koppeln, geprueft nur gegen die Zeiten dieses Handys (Pairing.h pairingExpired). Ein
    anderes Handy kann den Verwalter nicht ersetzen; nur der Verwalter selbst (neu koppeln mit Anmeldung durch
    den alten Schluessel, oder "Verwaltung abgeben" = POST /pair/remove) oder der sehr lange Knopfdruck.
  - Gaeste (Besatzung einer Fahrzeug-Bridge mit eigenen Handys, fremde/geliehene Bridge): bis GUEST_MAX,
    PAIR_GUEST_S (14 h) ab der Handy-Zeit beim Koppeln. Ist die Liste voll, ersetzt der neue Gast den
    aeltesten, nie den Verwalter. Abgelehnt nach der eigenen Handy-Zeit, geloescht, sobald irgendein
    gekoppeltes Handy eine spaetere Zeit meldet (Pairing.h tempExpiredOwn/tempPurgeDue).
  - Alles liegt in EINER Datei (/kopplung.bin), geschrieben ueber .tmp + rename (atomar), uebersteht
    Ausstecken und Firmware-Update. Abgelegter Text (/vorlage.*) und Name (EEPROM) werden nie angefasst.
  - Je Kopplung nur: zufaellige Handy-Kennung (4 Byte), Schluessel (32 Byte), kurzer Name, Handy-Zeit beim
    Koppeln, Rolle. Keine Patientendaten, keine Geraetekennungen des Handys.
  - Gelernte Zeit (KnownTime) nur aus angemeldeten Auftraegen; gespeichert hoechstens stuendlich oder beim
    Loeschen abgelaufener Gaeste (Flash-Verschleiss). Eine neue Kopplung (Knopf gedrueckt) setzt sie auf die
    Zeit des koppelnden Handys, vor- oder rueckwaerts.
  - Sitzungs-Nonce: 16 Zufallsbytes je Start. Zusammen mit dem Zaehler je Handy (ReplayWindow) ist ein
    mitgeschnittener Auftrag nach einem Neustart und innerhalb der Sitzung wertlos.
  - Loeschen: sehr langer Knopfdruck (>= 10 s) loescht Verwalter, Gaeste und die gelernte Zeit; der
    abgelegte Text und der Name bleiben.
*/
#pragma once
#include <Arduino.h>
#include <LittleFS.h>
#include "Pairing.h"
#include "BridgeCrypto.h"

namespace rq {

static const uint8_t ADMIN_SLOT = 0;
static const uint8_t GUEST_MAX = 8;
static const uint8_t PAIR_SLOTS = 1 + GUEST_MAX;
static const size_t PAIR_LABEL_MAX = 24;
static const char* PAIR_FILE = "/kopplung.bin";
static const char* PAIR_TEMP_FILE = "/kopplung.tmp";
// "RQP3": magic(4) count(1) knownTs(4), dann je Eintrag id(4) key(32) label(25) createdTs(4) guest(1).
// Fruehere Formate gab es nur in Testbauten, die nie auf Hardware liefen; sie werden nicht gelesen.
static const uint32_t PAIR_MAGIC = 0x33505152;

struct PairEntry {
  bool used = false;
  bool temp = false;  // Gast
  uint32_t phoneId = 0;
  uint8_t key[32];
  char label[PAIR_LABEL_MAX + 1];
  uint32_t createdTs = 0;  // Handy-Zeit beim Koppeln (Unix-Sekunden), steckt auch im Schluessel
  ReplayWindow replay;
};

enum class AuthResult : uint8_t { OK, MISSING, UNKNOWN_PHONE, BAD_MAC, REPLAY, EXPIRED };
enum class AddResult : uint8_t { OK, ADMIN_EXISTS, STORAGE };

// Darf ein Knopf-Bestaetigungs-Auftrag (Pairing.h isButtonConfirmRoute) das laufende Halten verwerfen? Nur ohne
// Anmeldepflicht oder wenn ein GEKOPPELTES Handy ihn frisch angemeldet hat: gueltiger MAC UND neuer Zaehler (OK oder
// Schluessel abgelaufen). Nicht bei REPLAY: Ein mitgeschnittener, signierter Auftrag (WLAN-Passwort oeffentlich,
// Bluetooth unverschluesselt) koennte sonst wiederholt werden. Ohne Anmeldung, unbekannt oder falscher MAC auch
// nicht: Sonst koennte jedes Geraet das Bestaetigen einer Kopplung oder den Reset am Knopf verhindern.
inline bool buttonSuppressAllowed(bool authNeeded, AuthResult a) {
  if (!authNeeded) return true;
  return a == AuthResult::OK || a == AuthResult::EXPIRED;
}

// Kam waehrend des Haltens ein angemeldeter Auftrag (jeder Pfad mit Anmeldung, nicht nur die Knopf-Bestaetigung)?
// Dann zaehlt das Loslassen nach >= 10 s nicht als „alle Kopplungen loeschen“ (ButtonPress::blockReset): Wer beim
// Ablegen oder Holen des Knopf-Texts haelt, waehrend die App noch arbeitet, verliert nicht alle Kopplungen. Nur ein
// gekoppeltes Handy mit frischer Anmeldung (wie buttonSuppressAllowed), damit ein Fremder oder ein Mitschnitt den
// Reset nie verhindern kann. Ohne Anmeldepflicht (keine Kopplung im WLAN) gibt es nichts zu loeschen.
inline bool requestBlocksReset(bool authNeeded, AuthResult a) {
  return authNeeded && buttonSuppressAllowed(authNeeded, a);
}

// POST /pair als Verwalter, waehrend die Bridge schon einen Verwalter hat. Nur er darf neu koppeln; er weist sich mit
// seinem bisherigen Schluessel aus. Entscheidung je Ergebnis der Anmeldung (Maintainer 2026-12-08, Use Case: Bridge
// wird mehrmals am Tag ein- und ausgesteckt):
//   - REPAIR: gueltiger MAC (auch abgelaufen) des Verwalters.
//   - NOT_ADMIN (409 admin_exists, reason not_admin): Die Bridge kennt die Kennung nicht (UNKNOWN_PHONE) oder sie ist
//     kein Verwalter. NUR dann bietet die App an, ihre veraltete Verwalter-Kopplung zu entfernen.
//   - AUTH_ERROR (401 mit neuer Nonce): falscher MAC oder Wiederholung. Typisch nach dem Einstecken: Die App rechnet
//     noch mit der Nonce von vor dem Ausstecken. Die App holt die neue Nonce still und wiederholt; das darf nie wie
//     „Die Bridge kennt dich nicht“ aussehen.
//   - ADMIN_EXISTS (409 admin_exists ohne reason): ohne Anmeldung, also ein anderes Handy.
enum class AdminPairDecision : uint8_t { REPAIR, NOT_ADMIN, AUTH_ERROR, ADMIN_EXISTS };
inline AdminPairDecision adminPairDecision(bool hasAuth, AuthResult a, bool whoIsAdmin) {
  if (!hasAuth || a == AuthResult::MISSING) return AdminPairDecision::ADMIN_EXISTS;
  if (a == AuthResult::OK || a == AuthResult::EXPIRED) return whoIsAdmin ? AdminPairDecision::REPAIR : AdminPairDecision::NOT_ADMIN;
  if (a == AuthResult::UNKNOWN_PHONE) return AdminPairDecision::NOT_ADMIN;
  return AdminPairDecision::AUTH_ERROR;  // BAD_MAC, REPLAY
}

struct PairingStore {
  PairEntry entries[PAIR_SLOTS];  // Platz 0 Verwalter, dahinter Gaeste in der Reihenfolge des Koppelns
  uint8_t nonce[16];
  String nonceB64;
  KnownTime known;
  bool fsOk = false;
  uint32_t purged = 0;  // Zaehler fuer Serial "kopplung?"

  void begin(bool fs) {
    fsOk = fs;
    randomBytes(nonce, sizeof(nonce));
    nonceB64 = b64Encode(nonce, sizeof(nonce), false);
    load();
  }

  bool hasAdmin() const { return entries[ADMIN_SLOT].used; }
  uint32_t adminId() const { return hasAdmin() ? entries[ADMIN_SLOT].phoneId : 0; }
  bool isAdmin(uint32_t id) const { return id != 0 && adminId() == id; }
  uint8_t countGuests() const {
    uint8_t n = 0;
    for (uint8_t i = 1; i < PAIR_SLOTS; i++) if (entries[i].used) n++;
    return n;
  }
  uint8_t countAll() const { return (hasAdmin() ? 1 : 0) + countGuests(); }

  // Neue Kopplung eintragen und speichern. Verwalter: nur, wenn es keinen gibt oder replaces der bisherige
  // Verwalter ist (der hat sich beim Anfragen mit seinem Schluessel ausgewiesen). Bei Fehler bleibt alles wie
  // vorher, im RAM wie in der Datei. *newId = neue Handy-Kennung.
  AddResult add(const uint8_t key[32], const String& label, bool guest, uint32_t createdTs, uint32_t replaces, uint32_t* newId) {
    if (!guest && hasAdmin() && entries[ADMIN_SLOT].phoneId != replaces) return AddResult::ADMIN_EXISTS;
    PairEntry backup[PAIR_SLOTS];
    for (uint8_t i = 0; i < PAIR_SLOTS; i++) backup[i] = entries[i];
    int slot = ADMIN_SLOT;
    if (guest) {
      slot = -1;
      for (uint8_t i = 1; i < PAIR_SLOTS; i++) if (!entries[i].used) { slot = i; break; }
      if (slot < 0) {  // voll: der aelteste Gast geht, Rest rueckt auf
        for (uint8_t i = 1; i + 1 < PAIR_SLOTS; i++) entries[i] = entries[i + 1];
        slot = PAIR_SLOTS - 1;
      }
    }
    PairEntry& e = entries[slot];
    e = PairEntry();
    e.used = true;
    e.temp = guest;
    do { randomBytes((uint8_t*)&e.phoneId, 4); } while (e.phoneId == 0 || find(e.phoneId) != &e);
    memcpy(e.key, key, 32);
    size_t n = 0;
    for (size_t i = 0; i < label.length() && n < PAIR_LABEL_MAX; i++) {
      const char c = label[i];
      e.label[n++] = ((uint8_t)c < 0x20 || (uint8_t)c >= 0x80 || c == '"' || c == '\\') ? ' ' : c;
    }
    e.label[n] = 0;
    e.createdTs = createdTs;
    const uint32_t id = e.phoneId;
    // Jemand hat eben den Knopf gedrueckt (physisch bestaetigt): Ab jetzt gilt die Zeit des koppelnden Handys,
    // in BEIDE Richtungen. Rueckwaerts: eine weit vorgestellte Uhr hatte die gelernte Zeit hochgetrieben, sonst
    // wuerde jeder neue Gast sofort wieder geloescht. Vorwaerts: nach mehr als 400 Tagen ohne Nutzung wuerde die
    // Sprunggrenze (KnownTime::learn) sonst nie wieder eine Zeit annehmen.
    const KnownTime knownBefore = known;
    if (pairTsPlausible(createdTs)) known.ts = createdTs;
    const bool ok = save();
    if (!ok) {
      for (uint8_t i = 0; i < PAIR_SLOTS; i++) entries[i] = backup[i];
      known = knownBefore;
    }
    for (auto& b : backup) memset(b.key, 0, sizeof(b.key));
    if (!ok) return AddResult::STORAGE;
    if (newId) *newId = id;
    return AddResult::OK;
  }

  // Eine Kopplung entfernen (Verwalter: jede, Gast: nur sich selbst; prueft der Aufrufer). false = unbekannt
  // oder Speichern gescheitert (dann bleibt sie).
  bool removeById(uint32_t id) {
    PairEntry* e = find(id);
    if (!e) return false;
    const PairEntry keep = *e;
    e->used = false;
    if (!save()) { *e = keep; return false; }
    wipe(*e);
    compactGuests();
    return true;
  }

  void clearAll() {
    for (auto& e : entries) wipe(e);
    known.reset();
    if (fsOk) LittleFS.remove(PAIR_FILE);
  }

  // Einen Auftrag pruefen. *who = Handy-Kennung des angemeldeten Handys (auch bei EXPIRED, denn der MAC war
  // gueltig; so kann sich ein abgelaufener Verwalter beim Neukoppeln noch ausweisen). Bei REPLAY steht in *top
  // der hoechste schon angenommene Zaehler dieses Handys (nur nach gueltigem MAC): Die App setzt damit nach
  // einem Neustart (Zaehler wieder bei 1, Bridge lief weiter) oder einem Wechsel WLAN/Bluetooth fort.
  AuthResult check(const String& header, const String& method, const String& path, const String& body, uint32_t* top = nullptr,
                   uint32_t* who = nullptr) {
    if (header.length() == 0) return AuthResult::MISSING;
    AuthHeader h;
    if (!parseAuthHeader(header, h)) return AuthResult::BAD_MAC;
    PairEntry* e = find(h.phoneId);
    if (!e) return AuthResult::UNKNOWN_PHONE;
    uint8_t digest[32];
    sha256((const uint8_t*)body.c_str(), body.length(), digest);
    uint8_t mac[16];
    authMac(e->key, authCanonical(nonceB64, h.ctr, h.ts, method, path, bytesToHex(digest, 32)), mac);
    if (!constTimeEqual(mac, h.mac, 16)) return AuthResult::BAD_MAC;
    if (!e->replay.accept(h.ctr)) {  // erst nach gueltigem MAC zaehlen
      if (top) *top = e->replay.top;
      return AuthResult::REPLAY;
    }
    // Ab hier stammt h.ts sicher vom Schluesselinhaber.
    const uint32_t id = e->phoneId;
    const bool guest = e->temp;
    const uint32_t createdTs = e->createdTs;
    if (who) *who = id;
    learnTime(h.ts);  // jede angemeldete Zeit zaehlt; kann abgelaufene Gaeste loeschen, auch diesen
    if (!find(id)) return AuthResult::EXPIRED;
    if (guest && tempExpiredOwn(createdTs, h.ts)) {
      wipe(*find(id));
      purged++;
      compactGuests();
      save();
      return AuthResult::EXPIRED;
    }
    if (!guest && pairingExpired(createdTs, h.ts)) return AuthResult::EXPIRED;
    return AuthResult::OK;
  }

  // GET /pair/list (nur Verwalter): Kennung, Name, Handy-Zeit beim Koppeln. Keine Schluessel.
  String listJson() const {
    String js = "{\"admin\":";
    js += hasAdmin() ? entryJson(entries[ADMIN_SLOT]) : String("null");
    js += ",\"guests\":[";
    bool first = true;
    for (uint8_t i = 1; i < PAIR_SLOTS; i++) {
      if (!entries[i].used) continue;
      if (!first) js += ",";
      js += entryJson(entries[i]);
      first = false;
    }
    return js + "]}";
  }

  // Serial "kopplung?": je Kopplung Kennung, Rolle, Handy-Zeit beim Koppeln, Name. Keine Schluessel.
  void printInfo(Print& out) const {
    out.printf("  gelernte Handy-Zeit: %lu (gespeichert %lu), geloeschte Gaeste: %lu\n", (unsigned long)known.ts,
               (unsigned long)known.persisted, (unsigned long)purged);
    for (uint8_t i = 0; i < PAIR_SLOTS; i++) {
      const PairEntry& e = entries[i];
      if (!e.used) continue;
      out.printf("  %08lx %s seit Handy-Zeit %lu, %s\n", (unsigned long)e.phoneId, e.temp ? "Gast" : "Verwalter",
                 (unsigned long)e.createdTs, e.label);
    }
  }

 private:
  static String entryJson(const PairEntry& e) {
    char id[9];
    snprintf(id, sizeof(id), "%08lx", (unsigned long)e.phoneId);
    return String("{\"phoneId\":\"") + id + "\",\"label\":\"" + e.label + "\",\"createdTs\":" + String((unsigned long)e.createdTs) + "}";
  }
  PairEntry* find(uint32_t id) {
    for (auto& e : entries) if (e.used && e.phoneId == id) return &e;
    return nullptr;
  }
  static void wipe(PairEntry& e) {
    memset(e.key, 0, sizeof(e.key));
    e = PairEntry();
  }
  // Gaeste nach vorn ruecken (Reihenfolge = Alter bleibt), damit "aeltester Gast" immer Platz 1 ist.
  void compactGuests() {
    uint8_t w = 1;
    for (uint8_t r = 1; r < PAIR_SLOTS; r++) {
      if (!entries[r].used) continue;
      if (w != r) { entries[w] = entries[r]; wipe(entries[r]); }
      w++;
    }
  }

  // Zeit aus einem angemeldeten Auftrag: abgelaufene Gaeste loeschen, selten speichern.
  void learnTime(uint32_t ts) {
    if (!known.learn(ts)) return;
    bool changed = false;
    for (uint8_t i = 1; i < PAIR_SLOTS; i++) {
      if (entries[i].used && tempPurgeDue(entries[i].createdTs, known.ts)) { wipe(entries[i]); purged++; changed = true; }
    }
    if (changed) compactGuests();
    if (changed || known.needsPersist()) save();
  }

  bool save() {
    if (!fsOk) return false;
    File f = LittleFS.open(PAIR_TEMP_FILE, "w");
    if (!f) return false;
    const uint8_t count = countAll();
    const uint32_t knownTs = known.ts;
    bool ok = f.write((const uint8_t*)&PAIR_MAGIC, 4) == 4 && f.write(&count, 1) == 1 && f.write((const uint8_t*)&knownTs, 4) == 4;
    for (uint8_t i = 0; i < PAIR_SLOTS && ok; i++) {
      const PairEntry& e = entries[i];
      if (!e.used) continue;
      const uint8_t guest = e.temp ? 1 : 0;
      ok = f.write((const uint8_t*)&e.phoneId, 4) == 4 && f.write(e.key, 32) == 32 &&
           f.write((const uint8_t*)e.label, PAIR_LABEL_MAX + 1) == PAIR_LABEL_MAX + 1 &&
           f.write((const uint8_t*)&e.createdTs, 4) == 4 && f.write(&guest, 1) == 1;
    }
    f.close();
    if (!ok) { LittleFS.remove(PAIR_TEMP_FILE); return false; }
    // lfs_rename ersetzt eine vorhandene Datei atomar; vorher loeschen wuerde bei Stromausfall genau in
    // diesem Moment alle Kopplungen verlieren.
    if (!LittleFS.rename(PAIR_TEMP_FILE, PAIR_FILE)) { LittleFS.remove(PAIR_TEMP_FILE); return false; }
    known.persisted = knownTs;
    return true;
  }

  void load() {
    if (!fsOk || !LittleFS.exists(PAIR_FILE)) return;
    File f = LittleFS.open(PAIR_FILE, "r");
    if (!f) return;
    uint32_t magic = 0, knownTs = 0;
    uint8_t count = 0;
    if (f.read((uint8_t*)&magic, 4) != 4 || magic != PAIR_MAGIC || f.read(&count, 1) != 1 ||
        f.read((uint8_t*)&knownTs, 4) != 4) {
      f.close();
      return;
    }
    known.ts = known.persisted = pairTsPlausible(knownTs) ? knownTs : 0;
    uint8_t nGuest = 0;
    for (uint8_t i = 0; i < count && i < PAIR_SLOTS; i++) {
      PairEntry e;
      uint8_t guest = 0;
      if (f.read((uint8_t*)&e.phoneId, 4) != 4 || f.read(e.key, 32) != 32 ||
          f.read((uint8_t*)e.label, PAIR_LABEL_MAX + 1) != PAIR_LABEL_MAX + 1 || f.read((uint8_t*)&e.createdTs, 4) != 4 ||
          f.read(&guest, 1) != 1) {
        wipe(e);
        break;
      }
      e.label[PAIR_LABEL_MAX] = 0;
      e.temp = guest != 0;
      e.used = e.phoneId != 0;
      if (e.used && e.temp && nGuest < GUEST_MAX) entries[1 + nGuest++] = e;
      else if (e.used && !e.temp && !hasAdmin()) entries[ADMIN_SLOT] = e;
      wipe(e);
    }
    f.close();
  }
};

}  // namespace rq
