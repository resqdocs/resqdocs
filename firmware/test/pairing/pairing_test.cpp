// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
// Host-Test fuer Knopfgesten, Kopplungsautomat, Anti-Replay und BLE-Rahmen
// (firmware/bridge/bridge_s2/ButtonPress.h, Pairing.h, TunnelFrame.h).
// Lauf: bash firmware/test/pairing/run.sh
#include <cstdio>
#include <vector>
#include "Pairing.h"
#include "TunnelFrame.h"

using namespace rq;

#define CHECK(c) do { if (!(c)) { std::printf("FEHLER Zeile %d: %s\n", __LINE__, #c); return 1; } } while (0)

// Haelt den Rohzustand fuer `ms` (Abfrage alle 25 ms wie in loop()); liefert die letzte Geste != NONE.
static uint32_t now_ = 1000;
static ButtonEvent hold(ButtonPress& b, bool raw, uint32_t ms) {
  ButtonEvent last = ButtonEvent::NONE;
  for (uint32_t t = 0; t < ms; t += 25) { now_ += 25; ButtonEvent e = b.poll(raw, now_); if (e != ButtonEvent::NONE) last = e; }
  return last;
}
static ButtonEvent press(uint32_t ms) {
  ButtonPress b;
  hold(b, false, 100);
  hold(b, true, ms);
  return hold(b, false, 100);
}

static std::string hex(const uint8_t* b, size_t n) { return bytesToHex(b, n).str(); }

int main() {
  int cases = 0;
  {  // 1) Gesten nach Haltedauer, mit Luecken, in denen nichts passiert.
    CHECK(press(200) == ButtonEvent::SHORT);
    CHECK(press(1400) == ButtonEvent::SHORT);
    CHECK(press(2000) == ButtonEvent::NONE);   // Luecke kurz/lang
    CHECK(press(3500) == ButtonEvent::LONG);
    CHECK(press(7500) == ButtonEvent::LONG);
    CHECK(press(9000) == ButtonEvent::NONE);   // Luecke lang/sehr lang
    CHECK(press(11000) == ButtonEvent::VERY_LONG);
    cases++;
  }
  {  // 2) Verworfener Druck (Bestaetigung beim Ablegen) loest keine Geste aus, auch nicht lang.
    ButtonPress b;
    hold(b, true, 500); b.suppress(); hold(b, true, 3000);
    CHECK(hold(b, false, 100) == ButtonEvent::NONE);
    ButtonPress c;
    hold(c, true, 500); c.suppress(); hold(c, true, 11000);
    CHECK(hold(c, false, 100) == ButtonEvent::NONE);
    cases++;
  }
  {  // 3) Kurzer Druck koppelt NIE, auch bei offener Anfrage; tippt weiter den abgelegten Text.
    CHECK(decideButton(ButtonEvent::SHORT, false, false, PairState::PENDING) == ButtonAction::TYPE_STORED);
    CHECK(decideButton(ButtonEvent::SHORT, true, false, PairState::PENDING) == ButtonAction::CANCEL_TYPING);
    CHECK(decideButton(ButtonEvent::SHORT, false, true, PairState::IDLE) == ButtonAction::NOTHING);
    cases++;
  }
  {  // 4) Lange Geste koppelt nur bei offener Anfrage und nie waehrend Tippen/Update; tippt nie.
    CHECK(decideButton(ButtonEvent::LONG, false, false, PairState::PENDING) == ButtonAction::CONFIRM_PAIRING);
    CHECK(decideButton(ButtonEvent::LONG, false, false, PairState::IDLE) == ButtonAction::NOTHING);
    CHECK(decideButton(ButtonEvent::LONG, false, false, PairState::CONFLICT) == ButtonAction::NOTHING);
    CHECK(decideButton(ButtonEvent::LONG, true, false, PairState::PENDING) == ButtonAction::NOTHING);
    CHECK(decideButton(ButtonEvent::LONG, false, true, PairState::PENDING) == ButtonAction::NOTHING);
    cases++;
  }
  {  // 5) Sehr lange Geste loescht Kopplungen nur ohne offene Anfrage.
    CHECK(decideButton(ButtonEvent::VERY_LONG, false, false, PairState::IDLE) == ButtonAction::RESET_PAIRINGS);
    CHECK(decideButton(ButtonEvent::VERY_LONG, false, false, PairState::PENDING) == ButtonAction::NOTHING);
    CHECK(decideButton(ButtonEvent::VERY_LONG, true, false, PairState::IDLE) == ButtonAction::NOTHING);
    CHECK(decideButton(ButtonEvent::NONE, false, false, PairState::PENDING) == ButtonAction::NOTHING);
    cases++;
  }
  uint8_t a[PAIR_PUB_LEN], b2[PAIR_PUB_LEN];
  memset(a, 0x04, sizeof(a)); memset(b2, 0x05, sizeof(b2));
  {  // 6) Anfrage -> bestaetigt: Automat sofort frei, Ergebnis 60 s fuer genau diesen Schluessel abrufbar.
    PairingMachine m;
    CHECK(m.request(a, 0, false) == PairRequestResult::STARTED);
    CHECK(m.request(a, 1000, false) == PairRequestResult::PENDING);  // Wiederholung: nichts neu setzen
    CHECK(m.confirm(5000));
    CHECK(m.state == PairState::IDLE);                                // naechstes Handy / Reset sofort moeglich
    CHECK(decideButton(ButtonEvent::VERY_LONG, false, false, m.state) == ButtonAction::RESET_PAIRINGS);
    m.done(true, 5100);
    CHECK(m.resultFor(a, 6000) && m.resultOk);
    CHECK(m.request(a, 6000, false) == PairRequestResult::RESULT);   // verlorene Antwort: nochmal abholen
    CHECK(m.request(b2, 7000, false) == PairRequestResult::STARTED); // anderes Handy kann gleich koppeln
    CHECK(m.resultFor(a, 8000));                                      // Ergebnis von a bleibt abrufbar
    CHECK(!m.resultFor(a, 5100 + PAIR_RESULT_MS + 1));                // nach 60 s weg
    cases++;
  }
  {  // 6b) Abgelaufene Anfrage (noch nicht getickt) + neue Anfrage: zaehlt als NEU (Aufrufer setzt alles neu).
    PairingMachine m;
    CHECK(m.request(a, 0, false) == PairRequestResult::STARTED);
    CHECK(m.request(a, PAIR_PENDING_MS + 1, false) == PairRequestResult::STARTED);
    CHECK(m.request(b2, 2 * PAIR_PENDING_MS + 10, false) == PairRequestResult::STARTED);
    // Gescheiterte Bestaetigung wird mit Grund gemeldet, nicht als "nicht rechtzeitig".
    CHECK(m.confirm(2 * PAIR_PENDING_MS + 20));
    m.done(false, 2 * PAIR_PENDING_MS + 30);
    CHECK(m.resultFor(b2, 2 * PAIR_PENDING_MS + 40) && !m.resultOk);
    cases++;
  }
  {  // 7) Zweite, fremde Anfrage im Fenster: Konflikt, keine Bestaetigung moeglich.
    PairingMachine m;
    CHECK(m.request(a, 0, false) == PairRequestResult::STARTED);
    CHECK(m.request(b2, 100, false) == PairRequestResult::CONFLICT);
    CHECK(!m.confirm(200));
    CHECK(m.request(a, 300, false) == PairRequestResult::CONFLICT);  // auch die erste App nicht mehr
    m.tick(100 + PAIR_PENDING_MS + 1);
    CHECK(m.state == PairState::IDLE);
    cases++;
  }
  {  // 8) Ablauf nach 30 s; danach koppelt ein langer Druck nichts mehr.
    PairingMachine m;
    m.request(a, 0, false);
    CHECK(!m.confirm(PAIR_PENDING_MS + 1));
    CHECK(m.state == PairState::IDLE);
    cases++;
  }
  {  // 9) Waehrend die Bridge tippt: keine Anfrage.
    PairingMachine m;
    CHECK(m.request(a, 0, true) == PairRequestResult::BUSY);
    CHECK(m.state == PairState::IDLE);
    cases++;
  }
  {  // 10) LED zeigt nur, was ein Loslassen JETZT bewirkt.
    CHECK(ledPattern(true, false, 3500, false, false, PairState::PENDING) == LedPattern::ON);
    CHECK(ledPattern(true, false, 3500, false, false, PairState::IDLE) == LedPattern::OFF);
    CHECK(ledPattern(true, false, 2000, false, false, PairState::PENDING) == LedPattern::OFF);
    CHECK(ledPattern(true, false, 10500, false, false, PairState::IDLE) == LedPattern::BLINK_FAST);
    // Verworfener Druck (Bestaetigung beim Ablegen): kein "jetzt loslassen", nur die wartende Anfrage.
    CHECK(ledPattern(true, true, 3500, false, false, PairState::PENDING) == LedPattern::BLINK_SLOW);
    CHECK(ledPattern(true, true, 3500, false, false, PairState::IDLE) == LedPattern::OFF);
    CHECK(ledPattern(false, false, 0, false, false, PairState::PENDING) == LedPattern::BLINK_SLOW);
    CHECK(ledPattern(false, false, 0, false, false, PairState::CONFLICT) == LedPattern::BLINK_DOUBLE);
    // Auftrag waehrend des Haltens: kein „jetzt loslassen = loeschen“; lang (Kopplung) bleibt angezeigt.
    CHECK(ledPattern(true, false, 10500, false, false, PairState::IDLE, true) == LedPattern::OFF);
    CHECK(ledPattern(true, false, 3500, false, false, PairState::PENDING, true) == LedPattern::ON);
    cases++;
  }
  {  // 10b) Knopf-Text: Auftrag kam waehrend des Haltens, gehalten bis ueber 10 s -> keine Geste, nichts geloescht.
    ButtonPress b;
    hold(b, true, 1500); b.blockReset(); hold(b, true, 10000);
    CHECK(hold(b, false, 200) == ButtonEvent::NONE);
    CHECK(decideButton(ButtonEvent::NONE, false, false, PairState::IDLE) == ButtonAction::NOTHING);
    cases++;
  }
  {  // 11) Anti-Replay: Wiederholung und zu alte Zaehler abgelehnt, Vertauschung im Fenster erlaubt.
    ReplayWindow w;
    CHECK(!w.accept(0));
    CHECK(w.accept(1));
    CHECK(!w.accept(1));
    CHECK(w.accept(3));
    CHECK(w.accept(2));      // kam spaeter an, ist aber neu
    CHECK(!w.accept(2));
    CHECK(w.accept(100));
    CHECK(!w.accept(68));    // ausserhalb des Fensters
    CHECK(w.accept(69));     // gerade noch drin
    CHECK(!w.accept(100));
    cases++;
  }
  {  // 12) Kopfzeile der Anmeldung (v2 mit Handy-Zeit; v1 aus ble-test-1 wird abgelehnt).
    AuthHeader h;
    CHECK(parseAuthHeader(String("v2 0a1B2c3D 42 1796688000 AAECAwQFBgcICQoLDA0ODw"), h));
    CHECK(h.phoneId == 0x0a1b2c3d && h.ctr == 42 && h.ts == 1796688000u && h.mac[0] == 0 && h.mac[15] == 15);
    CHECK(!parseAuthHeader(String("v1 0a1b2c3d 42 AAECAwQFBgcICQoLDA0ODw"), h));
    CHECK(!parseAuthHeader(String("v2 0a1b2c3d 42 AAECAwQFBgcICQoLDA0ODw"), h));  // Zeit fehlt
    CHECK(!parseAuthHeader(String("v2 0a1b2c3d  1796688000 AAECAwQFBgcICQoLDA0ODw"), h));
    CHECK(!parseAuthHeader(String("v2 0a1b2c3d 99999999999 1796688000 AAECAwQFBgcICQoLDA0ODw"), h));
    CHECK(!parseAuthHeader(String("v2 0a1b2c3d 1 4294967296 AAECAwQFBgcICQoLDA0ODw"), h));
    CHECK(!parseAuthHeader(String("v2 0a1b2c3d 1 1796688000 AAECAwQFBgcICQoLDA0OD"), h));
    cases++;
  }
  {  // 13) Base64 hin und zurueck, Standard und url.
    uint8_t in[5] = {0xfb, 0xff, 0x00, 0x10, 0x20}, out[8];
    CHECK(b64Encode(in, 5, false).str() == "+/8AECA=");
    CHECK(b64Encode(in, 5, true).str() == "-_8AECA");
    CHECK(b64Decode("+/8AECA=", 8, out, sizeof(out)) == 5 && memcmp(in, out, 5) == 0);
    CHECK(b64Decode("-_8AECA", 7, out, sizeof(out)) == 5 && memcmp(in, out, 5) == 0);
    CHECK(b64Decode("**", 2, out, sizeof(out)) == -1);
    cases++;
  }
  {  // 14) Signierter Text v2 (gleicher Vektor wie bridgeAuth.test.ts).
    const String c = authCanonical(String("AAECAwQFBgcICQoLDA0ODw=="), 7, 1796688000u, String("POST"), String("/type"),
                                   String("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    CHECK(c.str() == "RQ2\nAAECAwQFBgcICQoLDA0ODw==\n7\n1796688000\nPOST\n/type\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    cases++;
  }
  {  // 14b) Lebensdauer einer dauerhaften Kopplung: 365 Tage + 1 Tag Kulanz, Uhr rueckwaerts laeuft nicht ab.
    const uint32_t t0 = 1796688000u, day = 86400u;
    CHECK(!pairingExpired(t0, t0));
    CHECK(!pairingExpired(t0, t0 + 365 * day));
    CHECK(!pairingExpired(t0, t0 + 366 * day));        // Kulanz
    CHECK(pairingExpired(t0, t0 + 366 * day + 1));
    CHECK(!pairingExpired(t0, t0 - 10 * day));         // Handy-Uhr zurueckgestellt
    cases++;
  }
  {  // 14c) Voruebergehend: 14 h nach eigener Uhr (+5 min), Aufraeumen nach fremder Uhr (+15 min).
    const uint32_t t0 = 1796688000u, h = 3600u;
    CHECK(!tempExpiredOwn(t0, t0 + 14 * h));
    CHECK(!tempExpiredOwn(t0, t0 + 14 * h + 300));
    CHECK(tempExpiredOwn(t0, t0 + 14 * h + 301));
    CHECK(!tempPurgeDue(t0, t0 + 14 * h + 900));
    CHECK(tempPurgeDue(t0, t0 + 14 * h + 901));
    CHECK(!tempPurgeDue(t0, 0));                       // noch keine Zeit gelernt
    CHECK(!tempPurgeDue(t0, t0 - 5 * h));              // gelernte Zeit vor dem Koppeln
    cases++;
  }
  {  // 14d) Gelernte Zeit: nur plausibel, nur steigend, kein Riesensprung, selten speichern.
    KnownTime k;
    CHECK(!k.learn(1700000000u));                      // vor dem Bau dieser Firmware
    CHECK(!k.learn(4200000000u));                      // nach 2100
    CHECK(k.learn(1796688000u) && k.ts == 1796688000u);
    CHECK(!k.learn(1796688000u - 60));                 // rueckwaerts: bleibt
    CHECK(k.ts == 1796688000u);
    CHECK(k.needsPersist());                           // noch nie gespeichert
    k.persisted = k.ts;
    CHECK(k.learn(1796688000u + 1800) && !k.needsPersist());
    CHECK(k.learn(1796688000u + 3600) && k.needsPersist());
    CHECK(!k.learn(1796688000u + 401u * 86400u));      // Sprung > 400 Tage: Uhr eines Handys falsch
    CHECK(k.learn(1796688000u + 399u * 86400u));
    k.reset();
    CHECK(k.ts == 0 && k.learn(1796688000u));
    cases++;
  }
  {  // 15) Rahmen: Testvektor (gleich in bridgeFrames.test.ts) und Rundlauf.
    const char* msg = "RQ1 GET /status\n\n";
    FrameSplitter s; s.begin((const uint8_t*)msg, strlen(msg));
    uint8_t f[12]; std::vector<std::string> frames;
    for (uint32_t n; (n = s.next(f, sizeof(f))) > 0;) frames.push_back(hex(f, n));
    CHECK(frames.size() == 3);
    CHECK(frames[0] == "010011000000525131204745");
    CHECK(frames[1] == "000154202f7374617475730a");
    CHECK(frames[2] == "02020a");
    uint8_t buf[64]; FrameAssembler as; as.begin(buf, sizeof(buf));
    s.begin((const uint8_t*)msg, strlen(msg));
    FrameResult r = FrameResult::MORE;
    for (uint32_t n; (n = s.next(f, sizeof(f))) > 0;) r = as.push(f, n);
    CHECK(r == FrameResult::COMPLETE && as.got == strlen(msg) && memcmp(buf, msg, as.got) == 0);
    cases++;
  }
  {  // 16) Rahmen: Luecke, zu gross, falscher Anfang -> Fehler; Ein-Rahmen-Nachricht.
    uint8_t buf[16]; FrameAssembler as; as.begin(buf, sizeof(buf));
    const uint8_t first[] = {0x01, 0x00, 0x04, 0, 0, 0, 'a', 'b'};
    const uint8_t skip[] = {0x02, 0x02, 'c', 'd'};
    CHECK(as.push(first, sizeof(first)) == FrameResult::MORE);
    CHECK(as.push(skip, sizeof(skip)) == FrameResult::ERROR);
    const uint8_t big[] = {0x03, 0x00, 0xFF, 0xFF, 0, 0, 'x'};
    CHECK(as.push(big, sizeof(big)) == FrameResult::ERROR);
    const uint8_t orphan[] = {0x02, 0x00, 'x'};
    CHECK(as.push(orphan, sizeof(orphan)) == FrameResult::ERROR);
    const uint8_t one[] = {0x03, 0x00, 0x02, 0, 0, 0, 'o', 'k'};
    CHECK(as.push(one, sizeof(one)) == FrameResult::COMPLETE && as.got == 2);
    const uint8_t shortLast[] = {0x03, 0x00, 0x03, 0, 0, 0, 'o', 'k'};
    CHECK(as.push(shortLast, sizeof(shortLast)) == FrameResult::ERROR);
    cases++;
  }
  {  // 17) Umschlag lesen.
    const char* m = "RQ1 POST /type\nAuth: v2 00000001 5 1796688000 AAECAwQFBgcICQoLDA0ODw\nX-Unbekannt: 1\n\n{\"text\":\"a\\nb\"}";
    TunnelRequest r;
    CHECK(parseTunnelRequest((const uint8_t*)m, strlen(m), r));
    CHECK(r.method == "POST" && r.path == "/type");
    CHECK(r.auth == "v2 00000001 5 1796688000 AAECAwQFBgcICQoLDA0ODw");
    CHECK(r.body == "{\"text\":\"a\\nb\"}");
    const char* g = "RQ1 GET /status\n\n";
    CHECK(parseTunnelRequest((const uint8_t*)g, strlen(g), r) && r.method == "GET" && r.body == "" && r.auth == "");
    const char* bad = "RQ1 DELETE /x\n\n";
    CHECK(!parseTunnelRequest((const uint8_t*)bad, strlen(bad), r));
    const char* noHead = "RQ1 GET /status\n";
    CHECK(!parseTunnelRequest((const uint8_t*)noHead, strlen(noHead), r));
    CHECK(buildTunnelResponse(200, "application/json", String("{}")).str() == "RQ1 200\nType: application/json\n\n{}");
    cases++;
  }
  {  // 18) Id des Auftrags: gelesen, in der Antwort wiederholt (gleicher Vektor wie bridgeFrames/bleHttp-Test).
    const char* m = "RQ1 GET /status\nId: 42\n\n";
    TunnelRequest r;
    CHECK(parseTunnelRequest((const uint8_t*)m, strlen(m), r) && r.id == "42" && r.auth == "");
    CHECK(buildTunnelResponse(200, "application/json", String("{}"), r.id).str() == "RQ1 200\nType: application/json\nId: 42\n\n{}");
    const char* bad = "RQ1 GET /status\nId: 4x2\n\n";  // keine Zahl: ignoriert, Antwort ohne Id
    CHECK(parseTunnelRequest((const uint8_t*)bad, strlen(bad), r) && r.id == "");
    const char* tooLong = "RQ1 GET /status\nId: 12345678901\n\n";
    CHECK(parseTunnelRequest((const uint8_t*)tooLong, strlen(tooLong), r) && r.id == "");
    cases++;
  }
  {  // 19) Anti-Replay: nach einer Ablehnung kennt die Bridge den hoechsten Zaehler (Hinweis an die App).
    ReplayWindow w;
    CHECK(w.accept(57));
    CHECK(!w.accept(1) && w.top == 57);  // App neu gestartet, faengt bei 1 an: abgelehnt, top = 57
    CHECK(w.accept(w.top + 1));          // App setzt hinter top fort
    cases++;
  }
  {  // 20) Knopf-Bestaetigungs-Auftraege: das Halten wird vor busy/Dateisystem verworfen, bei Anmeldepflicht nur fuer
     //     gekoppelte Handys mit gueltigem MAC (pairing_store_test Fall 14, bridge_s2.ino route).
    CHECK(isButtonConfirmRoute(String("POST"), String("/stored")));
    CHECK(isButtonConfirmRoute(String("POST"), String("/stored/clear")));
    CHECK(isButtonConfirmRoute(String("GET"), String("/stored/text")));
    CHECK(!isButtonConfirmRoute(String("GET"), String("/stored")));  // Statusabfrage: kurzer Druck tippt weiter
    CHECK(!isButtonConfirmRoute(String("POST"), String("/type")));
    // Ablauf wie in route(): Halten 4 s, Auftrag kommt (scheitert danach z. B. an der Anmeldung), Loslassen
    // bewirkt nichts, auch nicht bei offener Kopplungsanfrage; ohne den Auftrag waere es LONG.
    ButtonPress b;
    hold(b, true, 2000);
    if (isButtonConfirmRoute(String("POST"), String("/stored")) && b.held()) b.suppress();
    hold(b, true, 2000);
    CHECK(hold(b, false, 100) == ButtonEvent::NONE);
    ButtonPress c;
    hold(c, true, 4000);
    CHECK(hold(c, false, 100) == ButtonEvent::LONG);
    cases++;
  }
  {  // 21) Id aus dem ersten Rahmen lesen (fuer 400 bad_frame mit Id).
    char id[11];
    const char* full = "RQ1 POST /type\nAuth: v2 x\nId: 4711\n\n{\"text\":\"a\"}";
    CHECK(tunnelIdFromHead((const uint8_t*)full, strlen(full), id) && std::string(id) == "4711");
    const char* cut = "RQ1 POST /type\nId: 12";  // Rahmen endet mitten in der Id: nicht sicher, keine Id
    CHECK(!tunnelIdFromHead((const uint8_t*)cut, strlen(cut), id) && id[0] == 0);
    const char* none = "RQ1 GET /status\n\nId: 5\n";  // steht im Body, nicht im Kopf
    CHECK(!tunnelIdFromHead((const uint8_t*)none, strlen(none), id));
    const char* bad = "RQ1 GET /status\nId: 5x\n\n";
    CHECK(!tunnelIdFromHead((const uint8_t*)bad, strlen(bad), id));
    cases++;
  }
  {  // 22) Werbedaten beim Umbenennen: Flags + Name, zu langer Name gekuerzt, nie ueber 31 Byte.
    uint8_t adv[31];
    uint8_t n = bleAdvData("ResQDocs-RTW1", adv);
    CHECK(n == 3 + 2 + 13 && adv[0] == 2 && adv[1] == 0x01 && adv[2] == 0x06 && adv[3] == 14 && adv[4] == 0x09);
    CHECK(memcmp(adv + 5, "ResQDocs-RTW1", 13) == 0);
    n = bleAdvData("ResQDocs-abcdefghijklmnopqrstuvw", adv);  // 32 Zeichen
    CHECK(n == 31 && adv[4] == 0x08 && adv[3] == 27);
    cases++;
  }
  std::printf("kopplung: %d Faelle ok\n", cases);
  return 0;
}
