// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  ResQDocs — S2-Bridge: die produktive Bridge-Firmware nach dem
  S2-API-Vertrag (docs/pico-api.md). Ersetzt das Slice-B-HTML-Formular durch
  eine reine JSON-HTTP-API; getippt wird weiter AUSSCHLIESSLICH ueber die
  geteilte Typer-Lib (hardware-verifizierter Pfad, Slice A/B bleiben als Rigs).

    GET  /health  -> 200 "ok"                                   (text/plain)
    GET  /status  -> 200 { name, fwVersion, apiVersion, ready, defaultOs,
                           otaSupported, typing, fwVariant, bridgeId, bssid, pairing }
    POST /type    { text, os?, delayMs? } -> 200 { typed } | 400 { error } | 503 { error:"busy" }
                                             (Limit 16384 je Request; laeuft ein Auftrag, wird angehaengt)
    GET  /type/status  -> 200 { state, done, total, delayMs, jobId, lastEnd }   (nur Zahlen)
    POST /type/pause | /type/resume | /type/cancel -> 200 { ...wie /type/status } | 409 { error:"no_job" }
    GET  /stored       -> 200 { present, name, chars, os, delayMs, savedAt, buttonHeld }  (kein Inhalt)
    GET  /stored/text  -> 200 text/plain (der abgelegte Text) | 403 { error:"button_required" } | 404
    POST /stored       { text, name?, os?, delayMs?, savedAt? } -> 200 { ok, chars } | 403 { error:"button_required" }
    POST /stored/clear {} -> 200 { ok } | 403 { error:"button_required" }
    POST /config  { ssidId }     -> 200 { ok, restartRequired } | 400 { error }
    POST /ota/begin  { size, sha256, sig } -> 200 { ok, chunkMax } | Fehler
    POST /ota/chunk  { offset, dataB64 }   -> 200 { received } | Fehler
    POST /ota/commit {}                    -> 200 { ok, rebooting } | Fehler
  Kopplung (ab 0.6; Pairing.h, PairingStore.h):
    GET  /auth/nonce  -> 200 { nonce }                              Sitzungs-Nonce (neu je Start)
    POST /pair        { pub, ts, label?, temp? } -> 202 { state:"pending", windowMs } | 200 (schon bestaetigt)
                                             | 409 { error:"pair_conflict"|"busy" } | 400 { error:"invalid_body"|"invalid_time" }
                      ts = Uhrzeit des Handys (Unix-Sekunden), Beginn der 365 Tage bzw. 14 h, geht in den Schluessel ein;
                      temp = 1: als Gast (14 h). Ohne temp: als Verwalter; gibt es schon einen, nur mit dessen
                      Anmeldung (X-RQ-Auth, neu koppeln), sonst 409 { error:"admin_exists" }
    GET  /pair/list   (angemeldet, nur Verwalter) -> 200 { admin, guests:[{ phoneId, label, createdTs }] } | 403
    POST /pair/remove { phoneId } (angemeldet; Verwalter: jede, Gast: nur sich selbst) -> 200 { ok } | 403 | 404
    POST /pair/poll   { pub } -> 200 { state: pending|confirmed|failed|conflict|none, phoneId?, bridgePub?, bridgeId?,
                                       createdTs?, reason? (failed: storage|admin_exists|key) }
                      Nach dem Knopfdruck ist die Bridge sofort frei; das Ergebnis bleibt 60 s fuer diesen pub abrufbar.
  Sobald ein Handy gekoppelt ist (und ueber Bluetooth immer), verlangen alle anderen Auftraege ausser
  /health, /status, /auth/nonce, /pair* die Kopfzeile "X-RQ-Auth: v2 <phoneId> <zaehler> <handyzeit> <mac>"
  (PairingStore.h); sonst 401 { error:"auth_required"|"auth_failed"|"auth_expired", nonce }.

  Wege: WLAN-AP (HTTP) und Bluetooth LE (BleLink.h, gleiche Auftraege in Rahmen). Beide laufen durch
  denselben Router route(); die Endpunkte kennen den Weg nicht.

  SSID: "ResQDocs-<id>"; Default-<id> = 6 Hex aus der Chip-ID (eindeutig ohne
  Setup), ueberschreibbar via POST /config ODER Serial (Recovery: `id NEUEID`),
  persistiert in EEPROM (ConfigStore.h). Passwort fix/oeffentlich (S2: die <id>
  dient der Unterscheidung, nicht dem Zugriffsschutz). Der Bluetooth-Name ist derselbe und wird beim
  Umbenennen sofort mit umgestellt. OTA ist signaturpflichtig (Ed25519, OtaUpdate.h):
  nur vom Maintainer signierte Firmware wird angewendet.

  Datenschutz (S2/S3): /type-Text kann Patientendaten enthalten -> nur im Body,
  wird NICHT geloggt, NICHT gespeichert; reine transiente Durchleitung zum Typer.
  Getippt wird zeichenweise (TypeJob.h): der Fortschritt ist abfragbar (nur Zahlen), das Tippen
  laeuft aber ohne Verbindung zu Ende.

  Knopf (BOOTSEL): Gesten nach Haltedauer (ButtonPress.h), Wirkung nach Pairing.h decideButton():
    kurz (<= 1,5 s)   abgelegte Vorlage tippen (StoredTemplate.h) bzw. laufendes Tippen abbrechen
    lang (3 .. 8 s)   eine angekuendigte Kopplung bestaetigen (LED leuchtet dauerhaft = jetzt loslassen)
    sehr lang (>=10 s) alle Kopplungen loeschen (LED flackert = jetzt loslassen); Vorlage bleibt. Nicht, wenn
                      waehrend des Haltens ein angemeldeter Auftrag eines gekoppelten Handys kam (route)
  Abgelegt wird nur Vorlagentext ohne Patientendaten. Ablegen, Entfernen UND Auslesen gehen nur mit
  gedruecktem Knopf.

  CORS: permissive Header, damit der Web-Dev-Browser (Vite) testen kann; die
  native App (CapacitorHttp) braucht sie nicht.

  Build: arduino-pico >= 6.5.0 (BLE-Bibliothek), Pico 2 W mit Flash-Split fuer die OTA-Staging-Partition
  und Bluetooth: FQBN rp2040:rp2040:rpipico2w:flash=4194304_1048576,ipbtstack=ipv4btcble
  (4 MB, davon 1 MB LittleFS; IPv4 + Bluetooth), DEFAULT USB-Stack (NICHT usbstack=tinyusb).
  Zusaetzlich noetig: arduino-cli lib install Crypto (rweather, Ed25519/SHA256). USB-HID zuerst,
  WLAN danach (Koexistenz-Seam wie Slice B: Web -> Puffer -> loop() tippt).
*/
#include <Keyboard.h>
#include <Typer.h>
#include <WiFi.h>
#include <WebServer.h>
#include <cyw43.h>
#include "ConfigStore.h"
#include "JsonMini.h"
#include "OtaUpdate.h"
#include "TypeJob.h"
#include "ButtonPress.h"
#include "StoredTemplate.h"
#include "StoredGuard.h"
#include "Pairing.h"
#include "PairingStore.h"
#include "BleLink.h"
#include "Router.h"  // Req/Reply: transportneutrale Auftraege

using namespace rq;

static const char* FW_VERSION  = "0.6.0";  // 0.6.0: Bluetooth, Kopplung per Knopf, Verwalter und Gäste
// Release-Stand: FW_VARIANT leer (Testbauten tragen hier ihre Kennung, zuletzt ble-test-10).
// FW_VERSION 0.6.0 setzt scripts/ota/build-sign-bridge.sh --bump zusammen mit den signierten
// Artefakten; einzeln erhöht schlägt firmwareArtifacts.test.ts an.
static const char* FW_VARIANT  = "";
static const char* API_VERSION = "0.4.0";  // 0.4.0: Kopplung + Bluetooth (additiv); 0.3.0: abgelegte Vorlage + Knopf
static const char* AP_PREFIX   = "ResQDocs-";
static const char* AP_PASS     = "resqdocs2026";  // fix/oeffentlich (S2)
static const uint32_t TYPE_MAX_CHARS = 16384;     // S2: pro Request; App chunkt

WebServer server(80);

static String ssidId;            // aktuelle <id> (EEPROM bzw. Chip-Default)
static bool   ready = false;     // USB-HID initialisiert

// Web -> Typer (Koexistenz-Seam): Handler nimmt an, loop() tippt zeichenweise (TypeJob.h).
static TypeJob typeJob;
// Knopf + abgelegte Vorlage (Angaben im RAM, Text bleibt im Dateisystem).
static ButtonPress button;
static StoredInfo storedInfo;
static uint32_t lastButtonPoll = 0;
static const uint32_t BUTTON_POLL_MS = 25;  // BOOTSEL lesen sperrt kurz die Interrupts -> nicht in jeder Runde
static bool restartAp = false;   // /config: AP nach der Antwort neu starten
static bool otaReboot = false;   // /ota/commit: Reboot nach der Antwort
static bool otaAvailable = false;  // LittleFS gemountet (Flash-Split vorhanden)

// Kopplung
static PairingStore pairs;
static PairingMachine pairMachine;
static String pairLabel;             // Name der anfragenden App (nur waehrend der Anfrage)
static bool pairTemp = false;        // voruebergehende Kopplung (Ausnahmeweg)
static uint32_t pairTs = 0;          // Handy-Zeit der Anfrage (Beginn der 365 Tage)
static uint32_t pairReplaces = 0;    // bisherige eigene Kopplung des anfragenden Handys
static uint8_t pairBridgePub[65];    // Ergebnis nach Bestaetigung
static uint32_t pairPhoneId = 0;
static String pairResultJson;        // Antwort fuer /pair/poll (gekoppelt oder gescheitert), beim Bestaetigen gebaut
// LED: kurze Rueckmeldung nach einer Knopf-Wirkung, sonst Muster aus ledPattern().
static uint32_t ledFlashUntil = 0;
static LedPattern ledFlash = LedPattern::OFF;
static int ledLast = -1;
static uint32_t lastLedUpdate = 0;

static String fullSsid() { return String(AP_PREFIX) + ssidId; }

static void startAp() {
  // AP-Gateway fest auf 10.10.10.1 (/24). Der Pico macht ein eigenes WLAN auf,
  // das Handy ist darin isoliert — Subnetz frei waehlbar, hier bewusst distinkt.
  // WICHTIG: mode(WIFI_AP) MUSS vor softAPConfig() stehen — der Core
  // speichert _apIP nur im AP-Modus (WiFiClass.h:143), sonst landet die IP im
  // Station-Pfad und beginAP() nutzt den Default 192.168.4.1.
  WiFi.mode(WIFI_AP);
  WiFi.softAPConfig(IPAddress(10, 10, 10, 1), IPAddress(10, 10, 10, 1), IPAddress(255, 255, 255, 0));
  WiFi.softAP(fullSsid().c_str(), AP_PASS);
}

// BSSID des eigenen Access Points, so wie Handys sie beim Suchen sehen. Direkt beim WLAN-Chip erfragt
// (WLC_GET_BSSID = 23 auf der AP-Schnittstelle); der Treiber kennt sonst nur die Adresse der
// Station-Schnittstelle (cyw43_wifi_get_mac ignoriert die Schnittstelle). Faellt auf
// WiFi.softAPmacAddress() zurueck, falls der Chip nichts liefert.
static String apBssid() {
  uint8_t mac[6] = {0};
  const int err = cyw43_ioctl(&cyw43_state, 23 << 1, sizeof(mac), mac, CYW43_ITF_AP);
  bool zero = true;
  for (uint8_t b : mac) if (b) zero = false;
  if (err != 0 || zero) WiFi.softAPmacAddress(mac);
  char buf[18];
  snprintf(buf, sizeof(buf), "%02x:%02x:%02x:%02x:%02x:%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  return String(buf);
}

// --- Endpunkte (S2) -------------------------------------------------------------

static Reply handleStatus(const Req& r) {
  const bool required = r.ble || pairs.countAll() > 0;
  String js = String("{\"name\":\"") + fullSsid() +
              "\",\"fwVersion\":\"" + FW_VERSION +
              "\",\"apiVersion\":\"" + API_VERSION +
              "\",\"ready\":" + (ready ? "true" : "false") +
              ",\"defaultOs\":\"win_de\",\"otaSupported\":" +
              (otaAvailable ? "true" : "false") +
              ",\"typing\":" + typeJob.json() +
              ",\"fwVariant\":\"" + FW_VARIANT +
              "\",\"bridgeId\":\"" + rp2040.getChipID() +
              "\",\"bssid\":\"" + apBssid() +
              "\",\"pairing\":{\"supported\":" + (otaAvailable ? "true" : "false") + ",\"paired\":" + String((unsigned)(pairs.hasAdmin() ? 1 : 0)) +
              ",\"admin\":" + (pairs.hasAdmin() ? "true" : "false") +
              ",\"guests\":" + String((unsigned)pairs.countGuests()) +
              ",\"required\":" + (required ? "true" : "false") + "}}";
  return json(200, js);
}

static OsMode osFromString(const String& os) {
  if (os == "mac_de") return OsMode::MAC_DE;
  if (os == "ios")    return OsMode::IOS;
  return OsMode::WIN_DE;  // S2-Fallback
}

static Reply handleType(const Req& r) {
  const String& body = r.body;
  String text;
  if (!jsonExtractString(body, "text", text)) return json(400, "{\"error\":\"invalid_body\"}");
  const uint32_t chars = utf8Length(text);
  if (chars > TYPE_MAX_CHARS) return json(400, "{\"error\":\"text_too_long\"}");
  String os;  // optional; fehlt -> win_de (S2)
  const OsMode mode = jsonExtractString(body, "os", os) ? osFromString(os) : OsMode::WIN_DE;

  // delayMs optional (Tippgeschwindigkeit, ms/Zeichen): fehlt -> 60 (abwaertskompatibel),
  // defensiv auf 5–150 begrenzt (bis 0.3.4: 20). Die Feinabstimmung macht die App; 5 ms ist nur die
  // technische Untergrenze, damit dafuer keine neue Firmware noetig ist.
  uint32_t delayMs = 60, parsedDelay = 0;
  if (jsonExtractUInt(body, "delayMs", parsedDelay)) {
    delayMs = parsedDelay < 5 ? 5 : (parsedDelay > 150 ? 150 : parsedDelay);
  }
  // KEIN Logging des Inhalts (kann Patientendaten enthalten). Laeuft schon ein Auftrag, wird der Text
  // angehaengt: so schicken auch aeltere Apps lange Texte weiter in mehreren Teilen. Kein Platz -> 503.
  if (!typeJob.accept(text, chars, (uint16_t)delayMs)) return json(503, "{\"error\":\"busy\"}");
  typerSetMode(mode);
  return json(200, String("{\"typed\":") + chars + "}");
}

// Fortschritt und Steuerung des laufenden Auftrags. Antworten enthalten nur Zahlen/Zustand.
static Reply handleTypeControl(const String& action) {
  bool ok = false;
  if (action == "pause") ok = typeJob.pause();
  else if (action == "resume") ok = typeJob.resume();
  else ok = typeJob.cancel();
  if (!ok) return json(409, "{\"error\":\"no_job\"}");
  return json(200, typeJob.json());
}

// --- Abgelegte Vorlage (StoredTemplate.h) ----------------------------------------------------

// Angaben neu lesen und den abgelegten Text pruefen (StoredGuard.h). Ein Text, der die Pruefung nicht
// besteht (z. B. von einer Firmware vor der Pruefung abgelegt), bleibt liegen, wird aber nie getippt.
static bool storedBlocked = false;
static void storedRefresh() {
  storedInfo = storedRead();
  storedBlocked = false;
  if (!storedInfo.present) return;
  const String text = storedLoad();  // KEIN Logging des Inhalts
  storedBlocked = storedGuardCheck(text.c_str(), text.length()) != GuardVerdict::OK;
}

// Text zum Bearbeiten in der App holen - nur mit gedruecktem Knopf, als text/plain (kein JSON-Escaping).
// Gedrueckter Knopf als Bestaetigung (Holen, Ablegen, Entfernen): Dieses Halten zaehlt danach nicht als Geste,
// AUCH wenn der Auftrag scheitert. Sonst wuerde ein Loslassen nach 3-8 s eine offene Kopplung bestaetigen
// oder nach >= 10 s alle Kopplungen loeschen, obwohl der Nutzer nur den Text bestaetigen wollte.
static bool buttonConfirms() {
  if (!button.held()) return false;
  button.suppress();
  return true;
}

static Reply handleStoredText() {
  if (!buttonConfirms()) return json(403, "{\"error\":\"button_required\"}");
  if (!storedInfo.present) return json(404, "{\"error\":\"not_found\"}");
  const String text = storedLoad();  // KEIN Logging des Inhalts
  return Reply{200, "text/plain; charset=utf-8", text};
}

// Ablegen. Der gedrueckte Knopf beweist, dass man den Stick in der Hand hat.
static Reply handleStoredPut(const Req& r) {
  if (!otaAvailable) return json(500, "{\"error\":\"fs_error\"}");
  if (typeJob.active()) return json(409, "{\"error\":\"busy\"}");
  if (!buttonConfirms()) return json(403, "{\"error\":\"button_required\"}");
  const String& body = r.body;
  String text;
  if (!jsonExtractString(body, "text", text) || text.length() == 0) return json(400, "{\"error\":\"invalid_body\"}");
  StoredInfo info;
  info.chars = utf8Length(text);
  if (info.chars > TYPE_MAX_CHARS) return json(400, "{\"error\":\"text_too_long\"}");
  // Kein Befehl, kein Steuerzeichen: der Knopf tippt nur Text. Antwort nennt nur die Art, nie Inhalt.
  const GuardVerdict verdict = storedGuardCheck(text.c_str(), text.length());
  if (verdict != GuardVerdict::OK) {
    return json(422, String("{\"error\":\"not_allowed\",\"reason\":\"") + guardReason(verdict) + "\"}");
  }
  String name, os;
  if (jsonExtractString(body, "name", name)) info.name = storedCleanName(name);
  if (jsonExtractString(body, "os", os) && storedOsValid(os)) info.os = os;
  uint32_t n = 0;
  if (jsonExtractUInt(body, "delayMs", n)) info.delayMs = (uint16_t)(n < 5 ? 5 : (n > 150 ? 150 : n));
  if (jsonExtractUInt(body, "savedAt", n)) info.savedAt = n;
  if (!storedSave(text, info)) {
    storedRefresh();
    return json(507, "{\"error\":\"insufficient_storage\"}");
  }
  storedRefresh();
  return json(200, String("{\"ok\":true,\"chars\":") + storedInfo.chars + "}");
}

static Reply handleStoredClear() {
  if (!otaAvailable) return json(500, "{\"error\":\"fs_error\"}");
  if (!buttonConfirms()) return json(403, "{\"error\":\"button_required\"}");
  storedClear();
  storedInfo = StoredInfo();
  storedBlocked = false;
  return json(200, "{\"ok\":true}");
}

// Kurzer Knopfdruck ohne laufendes Tippen: die abgelegte Vorlage tippen.
static void typeStoredTemplate() {
  if (!storedInfo.present || storedBlocked) return;
  const String text = storedLoad();  // KEIN Logging des Inhalts
  if (text.length() == 0) return;
  // Vor jedem Tippen erneut pruefen - nicht dem Stand vom Start vertrauen.
  if (storedGuardCheck(text.c_str(), text.length()) != GuardVerdict::OK) { storedBlocked = true; return; }
  if (!typeJob.accept(text, storedInfo.chars, storedInfo.delayMs)) return;
  typerSetMode(osFromString(storedInfo.os));
}

static Reply handleConfig(const Req& r) {
  // Der AP-Neustart wuerde einen laufenden Auftrag von der App abschneiden.
  if (typeJob.active()) return json(409, "{\"error\":\"busy\"}");
  String id;
  if (!jsonExtractString(r.body, "ssidId", id) || !ssidIdValid(id)) return json(400, "{\"error\":\"invalid_ssid_id\"}");
  if (!saveSsidId(id)) return json(500, "{\"error\":\"internal\"}");
  ssidId = id;
  restartAp = true;     // nach der Antwort (Verbindungsabbruch ist erwartbar, S2)
  return json(200, "{\"ok\":true,\"restartRequired\":true}");
}

// --- OTA (Logik in OtaUpdate.h) ---------------------------------------------------

static Reply handleOtaBegin(const Req& r) {
  // Kein Firmware-Update, waehrend getippt wird (Flash-Schreiben und Neustart mitten im Auftrag).
  if (typeJob.active()) return json(409, "{\"error\":\"busy\"}");
  if (!otaAvailable) return json(500, "{\"error\":\"fs_error\"}");
  uint32_t size = 0;
  String shaHex, sigB64;
  if (!jsonExtractUInt(r.body, "size", size) ||
      !jsonExtractString(r.body, "sha256", shaHex) ||
      !jsonExtractString(r.body, "sig", sigB64)) {
    return json(400, "{\"error\":\"invalid_body\"}");
  }
  switch (otaBegin(size, shaHex, sigB64)) {
    case OtaResult::OK:           return json(200, String("{\"ok\":true,\"chunkMax\":") + OTA_CHUNK_MAX + "}");
    case OtaResult::SIZE_INVALID: return json(400, "{\"error\":\"size_invalid\"}");
    case OtaResult::INVALID:      return json(400, "{\"error\":\"invalid_body\"}");
    case OtaResult::NO_SPACE:     return json(507, "{\"error\":\"insufficient_storage\"}");
    default:                      return json(500, "{\"error\":\"fs_error\"}");
  }
}

static Reply handleOtaChunk(const Req& r) {
  uint32_t offset = 0;
  String dataB64;
  if (!jsonExtractUInt(r.body, "offset", offset) || !jsonExtractString(r.body, "dataB64", dataB64)) {
    return json(400, "{\"error\":\"invalid_body\"}");
  }
  uint32_t received = 0;
  switch (otaChunk(offset, dataB64, received)) {
    case OtaResult::OK:              return json(200, String("{\"received\":") + received + "}");
    case OtaResult::NO_SESSION:      return json(409, "{\"error\":\"no_session\"}");
    case OtaResult::BAD_OFFSET:      return json(400, "{\"error\":\"bad_offset\"}");
    case OtaResult::BAD_BASE64:      return json(400, "{\"error\":\"bad_base64\"}");
    case OtaResult::SIZE_OVERFLOW:   return json(400, "{\"error\":\"size_overflow\"}");
    case OtaResult::CHUNK_TOO_LARGE: return json(413, "{\"error\":\"chunk_too_large\"}");
    default:                         return json(500, "{\"error\":\"fs_write_failed\"}");
  }
}

static Reply handleOtaCommit() {
  switch (otaCommit()) {
    case OtaResult::OK:
      otaReboot = true;  // nach der Antwort (loop()); Bootloader flasht beim Boot
      return json(200, "{\"ok\":true,\"rebooting\":true}");
    case OtaResult::NO_SESSION:      return json(409, "{\"error\":\"no_session\"}");
    case OtaResult::SIZE_MISMATCH:   return json(409, "{\"error\":\"size_mismatch\"}");
    case OtaResult::SHA256_MISMATCH: return json(422, "{\"error\":\"sha256_mismatch\"}");
    case OtaResult::SIG_INVALID:     return json(422, "{\"error\":\"signature_invalid\"}");
    default:                         return json(500, "{\"error\":\"ota_apply_failed\"}");
  }
}

// --- Kopplung (Pairing.h, PairingStore.h) --------------------------------------------------

static bool readPub(const String& body, uint8_t pub[65]) {
  String b64;
  if (!jsonExtractString(body, "pub", b64)) return false;
  return b64Decode(b64.c_str(), b64.length(), pub, 65) == 65 && pub[0] == 0x04;
}

static String pairConfirmedJson() {
  char id[9];
  snprintf(id, sizeof(id), "%08lx", (unsigned long)pairPhoneId);
  return String("{\"state\":\"confirmed\",\"phoneId\":\"") + id + "\",\"bridgePub\":\"" +
         b64Encode(pairBridgePub, 65, false) + "\",\"bridgeId\":\"" + rp2040.getChipID() +
         "\",\"temp\":" + (pairTemp ? "true" : "false") + ",\"createdTs\":" + String((unsigned long)pairTs) + "}";
}

static Reply handlePair(const Req& r) {
  if (!otaAvailable) return json(503, "{\"error\":\"fs_error\"}");  // ohne Dateisystem nichts zu speichern
  uint8_t pub[65];
  if (!readPub(r.body, pub)) return json(400, "{\"error\":\"invalid_body\"}");
  String label;
  uint32_t temp = 0, ts = 0;
  // Ohne plausible Handy-Uhr keine Kopplung: 365 Tage bzw. 14 h zaehlen ab dieser Zeit (Pairing.h).
  if (!jsonExtractUInt(r.body, "ts", ts) || !pairTsPlausible(ts)) return json(400, "{\"error\":\"invalid_time\"}");
  jsonExtractString(r.body, "label", label);
  jsonExtractUInt(r.body, "temp", temp);
  const bool guest = temp != 0;
  const uint32_t now = millis();
  if (pairMachine.resultFor(pub, now)) return json(200, pairResultJson);  // Antwort ging verloren: nochmal
  // Verwalter (dauerhaft): Gibt es schon einen, darf nur er selbst neu koppeln (Anfrage mit seinem
  // Schluessel angemeldet, auch wenn der nach 365 Tagen abgelaufen ist). Alle anderen koppeln als Gast.
  uint32_t replaces = 0;
  if (!guest && pairs.hasAdmin()) {
    uint32_t who = 0, top = 0;
    const AuthResult a = r.auth.length() ? pairs.check(r.auth, r.method, r.path, r.body, &top, &who) : AuthResult::MISSING;
    const bool isAdmin = (a == AuthResult::OK || a == AuthResult::EXPIRED) && pairs.isAdmin(who);
    switch (adminPairDecision(r.auth.length() > 0, a, isAdmin)) {
      case AdminPairDecision::REPAIR:
        break;
      case AdminPairDecision::AUTH_ERROR:
        // Falscher MAC (meist die Nonce von vor dem Einstecken) oder Wiederholung: 401 mit neuer Nonce, die App
        // wiederholt still. Nie „kennt dich nicht“ (PairingStore.h adminPairDecision).
        return authError(a, top);
      case AdminPairDecision::NOT_ADMIN:
        // Die Bridge kennt diese Kennung nicht (mehr) oder nicht als Verwalter.
        return json(409, "{\"error\":\"admin_exists\",\"reason\":\"not_admin\"}");
      case AdminPairDecision::ADMIN_EXISTS:
        return json(409, "{\"error\":\"admin_exists\"}");
    }
    replaces = who;
  }
  const bool busy = typeJob.active() || otaSession.active;
  switch (pairMachine.request(pub, now, busy)) {
    case PairRequestResult::STARTED:
      // Neue Anfrage: ALLE Angaben neu setzen, nie etwas von einer abgelaufenen Anfrage uebernehmen.
      pairLabel = label;
      pairTemp = guest;
      pairTs = ts;
      pairReplaces = replaces;
      return Reply{202, "application/json", String("{\"state\":\"pending\",\"windowMs\":") + PAIR_PENDING_MS + "}"};
    case PairRequestResult::PENDING:
      return Reply{202, "application/json", String("{\"state\":\"pending\",\"windowMs\":") + PAIR_PENDING_MS + "}"};
    case PairRequestResult::RESULT:   return json(200, pairResultJson);
    case PairRequestResult::CONFLICT: return json(409, "{\"error\":\"pair_conflict\"}");
    case PairRequestResult::BUSY:     break;
  }
  return json(409, "{\"error\":\"busy\"}");
}

static Reply handlePairPoll(const Req& r) {
  uint8_t pub[65];
  if (!readPub(r.body, pub)) return json(400, "{\"error\":\"invalid_body\"}");
  const uint32_t now = millis();
  if (pairMachine.resultFor(pub, now)) return json(200, pairResultJson);  // gekoppelt oder gescheitert (mit Grund)
  switch (pairMachine.state) {
    case PairState::PENDING:  if (pairMachine.samePub(pub)) return json(200, "{\"state\":\"pending\"}"); break;
    case PairState::CONFLICT: return json(200, "{\"state\":\"conflict\"}");
    case PairState::IDLE:     break;
  }
  return json(200, "{\"state\":\"none\"}");
}

static void pairFailed(const char* reason, uint32_t now) {
  pairResultJson = String("{\"state\":\"failed\",\"reason\":\"") + reason + "\"}";
  pairMachine.done(false, now);
  Serial.print("Kopplung: gescheitert, ");
  Serial.println(reason);
}

static void confirmPairing() {
  const uint32_t now = millis();
  if (!pairMachine.confirm(now)) return;
  uint8_t key[32];
  if (!pairDeriveKey(pairMachine.resultPub, pairTs, pairBridgePub, key)) { pairFailed("key", now); return; }
  pairPhoneId = 0;
  const AddResult res = pairs.add(key, pairLabel, pairTemp, pairTs, pairReplaces, &pairPhoneId);
  memset(key, 0, sizeof(key));
  if (res != AddResult::OK) {
    pairFailed(res == AddResult::ADMIN_EXISTS ? "admin_exists" : "storage", now);
    return;
  }
  pairResultJson = pairConfirmedJson();
  pairMachine.done(true, now);
  ledFlash = LedPattern::ON;
  ledFlashUntil = now + 1500;
  Serial.println(pairTemp ? "Kopplung: als Gast gekoppelt" : "Kopplung: als Verwalter gekoppelt");
}

// Verwalter: Kopplungen anzeigen (GET /pair/list) und entfernen (POST /pair/remove { phoneId }). Gaeste
// sehen keine anderen und koennen nur sich selbst entfernen; der Verwalter sich selbst = "Verwaltung abgeben".
static Reply handlePairList(uint32_t who) {
  if (!pairs.isAdmin(who)) return json(403, "{\"error\":\"admin_only\"}");
  return json(200, pairs.listJson());
}

static Reply handlePairRemove(const Req& r, uint32_t who) {
  String idHex;
  if (!jsonExtractString(r.body, "phoneId", idHex) || idHex.length() != 8) return json(400, "{\"error\":\"invalid_body\"}");
  const uint32_t id = (uint32_t)strtoul(idHex.c_str(), nullptr, 16);
  if (id != who && !pairs.isAdmin(who)) return json(403, "{\"error\":\"admin_only\"}");
  if (!pairs.removeById(id)) return json(404, "{\"error\":\"not_found\"}");
  Serial.println(id == who ? "Kopplung: eigene Kopplung entfernt" : "Kopplung: Gast entfernt");
  return json(200, "{\"ok\":true}");
}

// --- Router ------------------------------------------------------------------------------

static Reply authError(AuthResult a, uint32_t top) {
  // auth_expired: Kopplung aelter als 365 Tage (Handy-Zeit in der Anmeldung), neu koppeln.
  const char* err = a == AuthResult::MISSING ? "auth_required" : a == AuthResult::EXPIRED ? "auth_expired" : "auth_failed";
  String js = String("{\"error\":\"") + err + "\",\"nonce\":\"" + pairs.nonceB64 + "\"";
  // Zaehler schon verbraucht (App neu gestartet, Bridge lief weiter): hoechsten Zaehler nennen, die App setzt
  // dahinter fort. Nur nach gueltigem MAC (PairingStore::check), verraet also nichts an Fremde.
  if (a == AuthResult::REPLAY) js += String(",\"reason\":\"replay\",\"ctr\":") + String((unsigned long)top);
  // Kennung unbekannt (Bridge zurueckgesetzt oder Kopplung entfernt): Die App entfernt dann ihre veraltete Kopplung
  // (nach Rueckfrage) statt sich auszusperren. Verraet nichts: Die Kennung stand im Klartext in der Anfrage.
  if (a == AuthResult::UNKNOWN_PHONE) js += ",\"reason\":\"unknown_phone\"";
  return json(401, js + "}");
}

static Reply route(const Req& r) {
  const bool get = r.method == "GET", post = r.method == "POST";
  const String& p = r.path;
  // Offen: Erreichbarkeit, Status, Nonce, Kopplungsanfrage.
  if (get && p == "/health") return Reply{200, "text/plain", "ok"};
  if (get && p == "/status") return handleStatus(r);
  if (get && p == "/auth/nonce") return json(200, String("{\"nonce\":\"") + pairs.nonceB64 + "\"}");
  if (post && p == "/pair") return handlePair(r);
  if (post && p == "/pair/poll") return handlePairPoll(r);

  // Alles andere: ueber Bluetooth immer, im WLAN sobald ein Handy gekoppelt ist, nur angemeldet.
  // Kopplungen verwalten geht nur angemeldet (ohne Kopplung gibt es nichts zu verwalten).
  const bool manage = (get && p == "/pair/list") || (post && p == "/pair/remove");
  uint32_t who = 0, top = 0;
  const bool authNeeded = r.ble || manage || pairs.countAll() > 0;
  const AuthResult a = authNeeded ? pairs.check(r.auth, r.method, r.path, r.body, &top, &who) : AuthResult::OK;
  // Knopf als Bestaetigung (Text ablegen/holen/entfernen): das Halten verwerfen, BEVOR Anmeldung, busy oder
  // Dateisystem den Auftrag scheitern lassen, aber nur fuer ein gekoppeltes Handy mit frischer Anmeldung (gueltiger
  // MAC, neuer Zaehler; auch mit abgelaufenem Schluessel) oder ohne Anmeldepflicht. Ein fremdes Geraet oder ein
  // wiederholter Mitschnitt darf so nie eine Kopplung oder den Reset am Knopf verhindern (buttonSuppressAllowed).
  if (isButtonConfirmRoute(r.method, p) && button.held() && buttonSuppressAllowed(authNeeded, a)) button.suppress();
  // Jeder angemeldete Auftrag eines gekoppelten Handys waehrend des Haltens: Loslassen nach >= 10 s loescht dann
  // nicht alle Kopplungen (die App arbeitet noch, z. B. Knopf-Text mit Neuverbinden; requestBlocksReset).
  if (button.held() && requestBlocksReset(authNeeded, a)) button.blockReset();
  if (authNeeded && a != AuthResult::OK) return authError(a, top);
  if (get && p == "/pair/list") return handlePairList(who);
  if (post && p == "/pair/remove") return handlePairRemove(r, who);
  if (post && p == "/type") return handleType(r);
  if (get && p == "/type/status") return json(200, typeJob.json());
  if (post && (p == "/type/pause" || p == "/type/resume" || p == "/type/cancel")) return handleTypeControl(p.substring(6));
  if (get && p == "/stored") return json(200, storedJson(storedInfo, button.held(), storedBlocked));
  if (get && p == "/stored/text") return handleStoredText();
  if (post && p == "/stored") return handleStoredPut(r);
  if (post && p == "/stored/clear") return handleStoredClear();
  if (post && p == "/config") return handleConfig(r);
  if (post && p == "/ota/begin") return handleOtaBegin(r);
  if (post && p == "/ota/chunk") return handleOtaChunk(r);
  if (post && p == "/ota/commit") return handleOtaCommit();
  return json(404, "{\"error\":\"not_found\"}");
}

// --- HTTP (WLAN) ---------------------------------------------------------------------------

static void addCors() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, X-RQ-Auth");
}

static void serveHttp() {
  addCors();
  if (server.method() == HTTP_OPTIONS) {  // CORS-Preflight (Browser-POST mit JSON)
    server.send(204, "text/plain", "");
    return;
  }
  Req r;
  r.method = server.method() == HTTP_POST ? "POST" : (server.method() == HTTP_GET ? "GET" : "OTHER");
  r.path = server.uri();
  r.body = server.arg("plain");
  r.auth = server.header("X-RQ-Auth");
  const Reply rep = route(r);
  server.send(rep.code, rep.type, rep.body);
}

// --- Bluetooth (BleLink.h) -------------------------------------------------------------------

// Wiederholung eines Auftrags (gleiche Id, gleiche Bytes) innerhalb von 60 s: Die App hat nach einer
// Zeitueberschreitung oder Trennung nachgefragt. Die Bridge antwortet wie beim ersten Mal und fuehrt ihn NICHT
// noch einmal aus (sonst taeppe sie einen Text doppelt). Bytegleich heisst auch: gleiche Anmeldung.
struct BleReplyCache {
  bool valid = false;
  String id;
  uint8_t digest[32];
  uint32_t at = 0;
  int code = 0;
  const char* type = "";
  String body;
};
static BleReplyCache bleCache;
static const uint32_t BLE_CACHE_MS = 60000;

static void serveBle() {
  TunnelRequest t;
  bool broken = false;
  uint8_t digest[32];
  String brokenId;
  if (!blePollRequest(t, broken, digest, brokenId)) {
    // Kaputter Auftrag: mit seiner Id antworten, falls im ersten Rahmen lesbar (sonst ohne).
    if (broken) bleRespond(400, "application/json", "{\"error\":\"bad_frame\"}", brokenId);
    return;
  }
  const uint32_t now = millis();
  if (t.id.length() && bleCache.valid && bleCache.id == t.id && memcmp(bleCache.digest, digest, 32) == 0 &&
      (uint32_t)(now - bleCache.at) < BLE_CACHE_MS) {
    bleRespond(bleCache.code, bleCache.type, bleCache.body, t.id);
    return;
  }
  Req r;
  r.method = t.method;
  r.path = t.path;
  r.body = t.body;
  r.auth = t.auth;
  r.ble = true;
  const Reply rep = route(r);
  if (t.id.length()) {
    bleCache.valid = true;
    bleCache.id = t.id;
    memcpy(bleCache.digest, digest, 32);
    bleCache.at = now;
    bleCache.code = rep.code;
    bleCache.type = rep.type;
    bleCache.body = rep.body;
  }
  bleRespond(rep.code, rep.type, rep.body, t.id);
}

// --- Serial-Recovery (S2: Erst-/Recovery-Weg ohne App) ---------------------------

static void handleSerialLine(const String& line) {
  if (line == "id?") {
    Serial.print("id: ");
    Serial.println(ssidId);
  } else if (line.startsWith("id ")) {
    String id = line.substring(3);
    id.trim();
    if (!ssidIdValid(id)) {
      Serial.println("FEHLER: ungueltige id (erlaubt: [A-Za-z0-9_-]{1,23})");
      return;
    }
    if (!saveSsidId(id)) {
      Serial.println("FEHLER: persistieren fehlgeschlagen");
      return;
    }
    ssidId = id;
    restartAp = true;
    Serial.print("ok, neue SSID: ");
    Serial.println(fullSsid());
  } else if (line == "bssid?") {
    // Zum Abgleich mit einer WLAN-Suche am Handy/Mac: beide Quellen ausgeben.
    Serial.print("bssid (Chip, AP): ");
    Serial.println(apBssid());
    Serial.print("softAPmacAddress: ");
    Serial.println(WiFi.softAPmacAddress());
  } else if (line == "kopplung?") {
    Serial.print("Verwalter: ");
    Serial.print(pairs.hasAdmin() ? "ja" : "nein");
    Serial.print(", Gaeste: ");
    Serial.println(pairs.countGuests());
    pairs.printInfo(Serial);
  } else if (line == "selftest") {
    // Je Teil eine Zeile, damit ein Fehler zeigt, wo es hakt. Teil 4 beweist, dass BearSSL (Bridge) und
    // WebCrypto (App) beim Koppeln denselben Schluessel ableiten.
    const uint32_t t0 = millis();
    const uint8_t failed = cryptoSelfTest();
    const uint32_t ms = millis() - t0;
    static const char* const PARTS[4] = {"HMAC-SHA256 (RFC 4231)", "HKDF (RFC 5869)", "Anmeldung wie die App",
                                         "Kopplung ECDH P-256 + HKDF wie die App"};
    for (uint8_t i = 0; i < 4; i++) {
      Serial.print("selftest ");
      Serial.print(i + 1);
      Serial.print(": ");
      Serial.print(PARTS[i]);
      Serial.println((failed & (1 << i)) ? " FEHLER" : " ok");
    }
    Serial.print("selftest: ");
    Serial.print(failed ? "FEHLER" : "ok");
    Serial.print(" (");
    Serial.print(ms);
    Serial.println(" ms)");
    Serial.print("selftest: Dateisystem ");
    Serial.print(otaAvailable ? "ok" : "FEHLT");
    Serial.print(", Kopplungsdatei ");
    Serial.print(otaAvailable && LittleFS.exists("/kopplung.bin") ? "vorhanden" : "keine");
    Serial.print(", abgelegter Text ");
    Serial.print(storedInfo.present ? "vorhanden" : "keiner");
    Serial.print(", Firmware ");
    Serial.print(FW_VERSION);
    Serial.print(" ");
    Serial.println(FW_VARIANT);
  } else if (line == "ble?") {
    blePrintInfo(Serial);
  } else if (line.length()) {
    Serial.println("Befehle: id?  |  id NEUEID  |  bssid?  |  kopplung?  |  ble?  |  selftest");
  }
}

static void pollSerial() {
  static String line;
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      line.trim();
      handleSerialLine(line);
      line = "";
    } else if (line.length() < 64) {
      line += c;
    }
  }
}

// --- Knopf und LED -------------------------------------------------------------------------

static void onButton(ButtonEvent ev, uint32_t now) {
  pairMachine.tick(now);
  switch (decideButton(ev, typeJob.active(), otaSession.active, pairMachine.state)) {
    case ButtonAction::CANCEL_TYPING:   typeJob.cancel(); break;
    case ButtonAction::TYPE_STORED:     typeStoredTemplate(); break;
    case ButtonAction::CONFIRM_PAIRING: confirmPairing(); break;
    case ButtonAction::RESET_PAIRINGS:
      pairs.clearAll();
      ledFlash = LedPattern::BLINK_FAST;
      ledFlashUntil = now + 1500;
      Serial.println("Kopplung: alle Kopplungen geloescht");
      break;
    case ButtonAction::NOTHING: break;
  }
}

static void updateLed(uint32_t now) {
  if ((uint32_t)(now - lastLedUpdate) < 20) return;
  lastLedUpdate = now;
  const LedPattern p = (int32_t)(ledFlashUntil - now) > 0
      ? ledFlash
      : ledPattern(button.held(), button.isSuppressed(), button.heldMs(now), typeJob.active(), otaSession.active, pairMachine.state,
                   button.isResetBlocked());
  const int level = ledLevel(p, now) ? 1 : 0;
  if (level != ledLast) {  // jeder Schreibzugriff geht ueber den WLAN-Chip -> nur bei Aenderung
    digitalWrite(LED_BUILTIN, level ? HIGH : LOW);
    ledLast = level;
  }
}

// --- Setup / Loop -----------------------------------------------------------------

void setup() {
  Serial.begin(115200);

  // 1) USB-HID zuerst (known-good, Koexistenz-Risiko #2), dann erst WLAN.
  typerBegin(OsMode::WIN_DE);
  delay(1500);
  ready = true;

  // 2) Persistierte <id> laden (Default: 6 Hex aus Chip-ID) und AP starten.
  configBegin();
  ssidId = loadSsidId();
  startAp();
  pinMode(LED_BUILTIN, OUTPUT);

  // 2b) OTA-Staging vorbereiten (LittleFS mounten, Reste wegputzen).
  otaAvailable = otaSetup();
  if (!otaAvailable) {
    Serial.println("WARNUNG: LittleFS nicht verfuegbar - OTA inaktiv (Flash-Split pruefen)");
  } else {
    storedRefresh();  // abgelegte Vorlage (nur Angaben) samt Pruefung
  }
  // 2c) Kopplungen laden und Bluetooth starten. Ohne LittleFS kann die Bridge nicht koppeln (/status
  //     meldet pairing.supported=false, /pair antwortet 503 fs_error); im WLAN arbeitet sie dann wie bisher.
  pairs.begin(otaAvailable);
  bleBegin(fullSsid());

  // 3) Ein Router fuer alle Pfade (WLAN und Bluetooth gleich, route()).
  server.collectHeaders("X-RQ-Auth");
  server.onNotFound(serveHttp);
  server.begin();

  Serial.print("S2-Bridge bereit: ");
  Serial.print(fullSsid());
  Serial.print("  http://");
  Serial.print(WiFi.softAPIP());
  Serial.print("  Bluetooth an, Verwalter: ");
  Serial.print(pairs.hasAdmin() ? "ja" : "nein");
  Serial.print(", Gaeste: ");
  Serial.println(pairs.countGuests());
}

void loop() {
  server.handleClient();
  serveBle();
  pollSerial();

  if (otaReboot) {
    otaReboot = false;
    delay(300);            // Antwort sicher raus, dann uebernimmt der Bootloader
    Serial.println("OTA: verifiziert, rebooting ...");
    rp2040.reboot();
  }

  if (restartAp) {
    restartAp = false;
    delay(100);            // Antwort sicher raus
    WiFi.softAPdisconnect(true);
    delay(100);
    startAp();
    bleSetName(fullSsid());  // Bluetooth-Name gleich mit umstellen, nicht erst nach dem Ausstecken
    Serial.print("AP neu gestartet: ");
    Serial.println(fullSsid());
  }

  // Knopf abfragen (entprellt). Die Geste entscheidet, was passiert (Pairing.h decideButton()).
  const uint32_t nowMs = millis();
  if ((uint32_t)(nowMs - lastButtonPoll) >= BUTTON_POLL_MS) {
    lastButtonPoll = nowMs;
    const ButtonEvent ev = button.poll(BOOTSEL, nowMs);
    if (ev != ButtonEvent::NONE) onButton(ev, nowMs);
    pairMachine.tick(nowMs);
  }
  updateLed(nowMs);

  typeJob.tick();  // hoechstens ein Zeichen, dann wieder der Webserver
}
