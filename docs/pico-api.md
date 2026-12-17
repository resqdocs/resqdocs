# Pico-Bridge — HTTP-API & AP-Identität (S2)

> Vertrag zwischen App (`apps/pico-pwa`, `usePicoApi`) und Bridge-Firmware (`firmware/bridge`).
> Status: **Entwurf, in Entwicklung (0.x)** — MVP/`1.0` deklariert der Maintainer.
> Der Pico bleibt ein **einfacher lokaler HTTP-Endpunkt** (kein UI-Hosting, kleine Payloads).

## AP-Identität (WLAN)

- **SSID:** `ResQDocs-<id>`. Präfix `ResQDocs-` **fix**, nur `<id>` editierbar.
- **Default-`<id>`:** **6 Zeichen Hex aus der RP2350-Board-Seriennummer**, z. B. `ResQDocs-7F3A91`
  ⇒ **out-of-the-box eindeutig, ohne Setup** (löst „mehrere identische WLANs am selben Ort").
- **`<id>` überschreibbar** (Klarname), **im Flash persistiert**. Validierung serverseitig:
  `^[A-Za-z0-9_-]{1,23}$` — keine Umlaute/Nicht-ASCII, Leerzeichen, Zeilenumbrüche, Steuerzeichen; nicht leer;
  SSID `ResQDocs-<id>` bleibt ≤ **32 Byte**. Ungültig → abgelehnt, bisherige `<id>` bleibt.
- **Passwort:** **fix, öffentlicher Standard, NICHT änderbar** (WPA2). Die `<id>` dient der **Unterscheidung**
  mehrerer Geräte — **nicht** dem Zugriffsschutz.
- **IP:** `10.10.10.1` (AP-only-Default, explizit gesetzt).

## Authentifizierung — kein Auth im MVP

- **`/type`, `/health`, `/status`, `/config` ohne Auth.** Begründung: Zugriff via WLAN (physische Nähe); die
  Bridge **tippt nur** (liest/exfiltriert nichts); Umbenennen via `/config` ist harmlos (kein Zugriffsschutz,
  keine Patientendaten). Rest-Risiko bewusst als **minimal** akzeptiert (siehe `SECURITY.md`).
- **OTA-Firmware-Updates** (`/ota/*`) sind **signaturpflichtig**: die Bridge wendet nur Firmware an,
  deren SHA-256-Digest eine gültige **Ed25519-Signatur** des Maintainers trägt (Public Key in der Firmware).
  Die Signierungspflicht aus `SECURITY.md` ist damit erfüllt — ein zusätzliches API-Auth ist nicht nötig
  (Fremd-Uploads scheitern an der Verifikation; DoS durch sinnlose Uploads = akzeptiertes Restrisiko).
- **Seam:** Token-Option später in `usePicoApi` nachrüstbar, falls ein Deployment sie braucht.

## Kopplung und Anmeldung (ab Firmware 0.6 / API 0.4.0, Testbau ble-test-8)

Ein Handy wird einmal mit der Bridge gekoppelt; danach meldet es jeden Auftrag an. Gilt für WLAN und Bluetooth.

- **Rollen:** Je Bridge genau **ein Verwalter** (dauerhaft, in der App „Als meine Bridge“, 365 Tage) und bis zu
  **8 Gäste** (14 h; Besatzung einer Fahrzeug-Bridge mit eigenen Handys, geliehene Bridge). Die erste dauerhafte
  Kopplung einer Bridge ohne Verwalter macht dieses Handy zum Verwalter. Ist die Gästeliste voll, ersetzt der neue
  Gast den ältesten, nie den Verwalter. Alles liegt in `/kopplung.bin` (LittleFS, atomar über `.tmp` + rename) und
  übersteht Ausstecken und Firmware-Update; abgelegter Text und Name werden nie angefasst.
- **Koppeln:** App erzeugt ein P-256-Schlüsselpaar und sendet `POST /pair { pub, ts, label?, temp? }` (`pub` = 65 Byte
  Base64, `ts` = Handy-Zeit in Unix-Sekunden, `temp: 1` = als Gast). Ohne plausible Zeit (vor 2026-12-01 oder ab 2100)
  `400 invalid_time`. Als Verwalter bei schon vorhandenem Verwalter: nur mit dessen Anmeldung (`X-RQ-Auth` mit dem
  bisherigen Schlüssel, auch nach Ablauf der 365 Tage), sonst `409 admin_exists`. Die Bridge antwortet
  `202 { state:"pending", windowMs:30000 }` und lässt die LED blinken. Erst ein **langer Knopfdruck (3–8 s, LED leuchtet
  dauerhaft = loslassen)** bestätigt. Die App fragt `POST /pair/poll { pub }` ab, bis
  `{ state:"confirmed", phoneId, bridgePub, bridgeId, temp, createdTs }` kommt. Schlüssel auf beiden Seiten:
  `HKDF-SHA256(salt="ResQDocs-Pair-v2", ikm=ECDH-X, info=phonePub‖bridgePub‖createdTs(uint32 BE), L=32)`. Die Zeit
  steckt im Schlüssel: Wird sie unterwegs geändert, passen die Schlüssel nicht. Eine zweite, andere Anfrage im Fenster
  sperrt die Bestätigung (`409 pair_conflict` bzw. `state:"conflict"`). Nach dem Knopfdruck ist die Bridge sofort frei
  für die nächste Kopplung und den Reset; das Ergebnis bleibt 60 s für genau diesen `pub` abrufbar, auch als
  `{ state:"failed", reason:"storage"|"admin_exists"|"key" }`. Ohne LittleFS: `pairing.supported=false`, `/pair` → `503 fs_error`.
- **Knopf:** kurz (≤ 1,5 s) tippt wie bisher den abgelegten Text bzw. bricht das Tippen ab und koppelt nie;
  lang (3–8 s) bestätigt nur eine offene Anfrage; sehr lang (≥ 10 s) ohne offene Anfrage löscht alle Kopplungen und
  die gelernte Zeit (abgelegter Text und Name bleiben). Dazwischen liegende Haltedauern bewirken nichts. Ein Halten,
  das als Bestätigung beim Ablegen/Holen/Entfernen des Textes dient, zählt nie als Geste.
- **Anmeldung (v2):** Kopfzeile `X-RQ-Auth: v2 <phoneId> <zähler> <ts> <mac>` mit
  `mac = HMAC-SHA256(key, "RQ2\n" + nonce + "\n" + zähler + "\n" + ts + "\n" + METHODE + "\n" + PFAD + "\n" + hex(SHA-256(body)))`,
  gekürzt auf 16 Byte, Base64url. `nonce` von `GET /auth/nonce` (neu bei jedem Start der Bridge), Zähler je Handy
  aufsteigend (Fenster 32), `ts` = aktuelle Handy-Zeit. Ohne gültige Anmeldung:
  `401 { error:"auth_required"|"auth_failed"|"auth_expired", nonce }`; bei schon verbrauchtem Zähler zusätzlich
  `reason:"replay", ctr:<höchster>` (nur nach gültigem MAC), die App setzt dahinter fort; bei unbekannter Kennung
  `reason:"unknown_phone"` (Bridge zurückgesetzt: die App entfernt ihre veraltete Kopplung nach Rückfrage). Eine
  angemeldete Verwalter-Anfrage (`POST /pair` ohne `temp`) eines Handys, dessen Kennung die Bridge nicht kennt oder das
  hier nur Gast ist: `409 admin_exists, reason:"not_admin"` (nur dann bietet die App an, ihre Verwalter-Kopplung zu
  entfernen). Ab ble-test-9: Falscher MAC (typisch die Nonce von vor dem Einstecken) oder ein schon verbrauchter
  Zähler ergibt dort `401 auth_failed` mit neuer Nonce (bzw. `reason:"replay"`), die App wiederholt still; bis
  ble-test-8 kam dafür fälschlich `not_admin`. v1 (ble-test-1) wird nicht mehr angenommen.
- **Lebensdauer:** Die Bridge hat keine Uhr. Verwalter: abgelehnt (`auth_expired`), wenn seine eigene `ts` mehr als
  365 Tage + 1 Tag nach `createdTs` liegt; nur seine eigenen Zeiten zählen. Gast: abgelehnt, wenn seine eigene `ts` mehr
  als 14 h + 5 min nach `createdTs` liegt; gelöscht, sobald irgendein gekoppeltes Handy eine Zeit meldet, die mehr als
  14 h + 15 min danach liegt. Gelernte Zeit nur aus angemeldeten Aufträgen, nur steigend, höchstens 400 Tage Sprung,
  gespeichert höchstens stündlich; eine neue Kopplung (Knopf) setzt sie auf die Zeit des koppelnden Handys zurück.
- **Verwalten (angemeldet):** `GET /pair/list` (nur Verwalter) → `{ admin, guests:[{ phoneId, label, createdTs }] }`,
  sonst `403 admin_only`. `POST /pair/remove { phoneId }`: Verwalter jede Kopplung, Gast nur die eigene; die eigene
  Kopplung des Verwalters entfernen = Verwaltung abgeben. Keine Schlüssel in Antworten.
- **Wann nötig:** über Bluetooth immer; im WLAN, sobald mindestens ein Handy gekoppelt ist. Ohne Kopplung arbeitet
  die Bridge im WLAN wie bisher. Offen bleiben `/health`, `/status`, `/auth/nonce`, `/pair`, `/pair/poll`.
- **`GET /status`** meldet zusätzlich `bridgeId` (Chip-Kennung, bleibt beim Umbenennen), `bssid` (BSSID des
  Bridge-WLANs, `aa:bb:cc:dd:ee:ff`), `fwVariant` und `pairing { supported, paired, admin, guests, required }`.
- **Serial (Fehlersuche, keine Inhalte):** `selftest` (Krypto in 4 Teilen inkl. Kopplungsvektor der App),
  `kopplung?` (Rollen, Zeiten, gelernte Zeit), `ble?` (Verbindung, MTU, Zähler), `bssid?`.

## Bluetooth LE (ab Firmware 0.6, Testbau)

Gleiche Aufträge wie über HTTP, in einem eigenen GATT-Dienst `7f1a0001-5c3e-4d2a-9b6e-2f4c8d1e0a57`:
RX `…0002` (Write, Handy → Bridge), TX `…0003` (Notify, Bridge → Handy). Werbung nur mit dem Namen
`ResQDocs-<id>` (ab 18 Zeichen nach `ResQDocs-` gekürzt, 31-Byte-Grenze). Nachrichten in Rahmen: Byte 0 Flags (0x01
erster, 0x02 letzter), Byte 1 Laufnummer, im ersten Rahmen Byte 2–5 Gesamtlänge (uint32 LE), höchstens 57344 Byte.
Umschlag: Auftrag `RQ1 <METHODE> <PFAD>\n[Auth: …\n][Id: <zahl>\n]\n<Body>`, Antwort
`RQ1 <STATUS>\nType: <content-type>\n[Id: <zahl>\n]\n<Body>`; die Antwort wiederholt die Id, die App verwirft fremde
(verspätete) Antworten; nach der ersten Antwort mit Id auch Antworten ohne Id. Ein kaputter Auftrag bekommt
`400 bad_frame` mit seiner Id, wenn sie im ersten Rahmen lesbar war. Wiederholt die App einen Auftrag mit derselben Id
und denselben Bytes innerhalb von 60 s (keine Antwort bekommen), antwortet die Bridge wie beim ersten Mal und führt
ihn nicht erneut aus. Nach einem kaputten Rahmen verwirft die Bridge bis zum nächsten ersten Rahmen und antwortet
einmal `400 bad_frame`. Nur eine Verbindung zur Zeit (BTstack: eine Peripherie-Verbindung; solange ein Handy verbunden
ist, wirbt die Bridge nicht); die App trennt 120 s nach dem letzten Auftrag (nie mitten in einem), im Hintergrund und beim Wechsel auf WLAN. Kein Bonding im Betriebssystem; geschützt wird über die Kopplung oben. Firmware:
`BleLink.h`, `TunnelFrame.h`; App: `src/pico/ble/`.

## Einstellungen (eigener Settings-Bereich)

- **App-Einstellungen** (lokal, `@capacitor/preferences`): **Default-`os`**, UI-Präferenzen. Die App sendet das
  gespeicherte `os` bei jedem `POST /type`.
- **Geräte-/WLAN-Einstellungen** (Pico-Flash): die SSID-`<id>`. **Setz-Weg: `POST /config` (primär) + Serial
  (Erst-/Recovery-Weg).**

## Endpunkte

### `GET /health`
```
200  "ok"   (text/plain)
```

### `GET /status`
```
200  { "name":"ResQDocs-7F3A91", "fwVersion":"0.3.0", "apiVersion":"0.1.0",
       "ready":true, "defaultOs":"win_de", "otaSupported":true }
```
`name` = aktuelle SSID-`<id>` · `ready` = USB-HID bereit · `defaultOs` = Firmware-Fallback (kein persistenter
Modus; `os` kommt App-seitig) · `otaSupported` = LittleFS gemountet, `/ota/*` nutzbar (ab fw 0.3.0; ältere
Firmware liefert das Feld nicht → App zeigt den BOOTSEL-Hinweis).

### `POST /type`
Text als USB-HID-Tastatur ins fokussierte Feld tippen.
```
Request:  application/json  { "text":"…", "os":"win_de"|"mac_de"|"ios", "delayMs":<int>? }
200  { "typed": <int Zeichen> }          (angenommen; getippt wird danach)
400  { "error":"invalid_body" | "text_too_long" }
503  { "error":"busy" }                  (ab 0.4.0: Warteschlange voll, später erneut senden)
5xx  { "error":"internal" }
```
- `os` **optional**; fehlt es, nutzt die Firmware den Fallback `win_de`. (Die App sendet es i. d. R. aus den
  App-Einstellungen.)
- **Max. Textlänge: 16384 Zeichen** pro Request (passt ein volles Protokoll inkl. Anamnese; für RP2350 winzig).
  **Überlauf:** Die App **chunkt** längere Texte in mehrere `/type`-Requests → **Gesamtlänge unbegrenzt**,
  der Pico behält eine feste Puffergrenze. `> 16384` → `400 text_too_long`.
- `delayMs` **optional** (ab 0.3.4): Verzögerung pro Zeichen = Tippgeschwindigkeit. Fehlt es, gilt 60 ms.
  Die Firmware begrenzt nur technisch auf **5–150 ms** (vor 0.4.0: 20–150; kleinere Werte werden dort auf 20
  angehoben). Die eigentliche Auswahl trifft die App: 10–55 ms in 5-ms-Schritten, Standard 45 ms. Eine andere
  Spanne in der App braucht keine neue Firmware.
- Tippen dauert (Per-Char-Delay) → App nutzt großzügigen `readTimeout`.
- **Die Antwort kommt sofort, getippt wird danach** – und unabhängig von der Verbindung: Ein angenommener
  Auftrag läuft zu Ende, auch wenn das Handy das WLAN verlässt.
- **Ab 0.4.0** tippt die Bridge zeichenweise und beantwortet dazwischen weiter Anfragen. Kommt währenddessen
  ein weiteres `POST /type`, wird der Text **hinten angehängt** (so schicken auch ältere Apps lange Texte in
  mehreren Teilen). Passt er nicht mehr in die Warteschlange (65536 Bytes Rest plus neuer Teil), antwortet
  die Bridge `503 busy`; die App wartet und schickt denselben Teil erneut.

### `GET /type/status` (ab 0.4.0)
Fortschritt des laufenden bzw. letzten Tipp-Auftrags. **Nur Zahlen und Zustand, nie Text.**
```
200  { "state":"idle"|"typing"|"paused", "done":<int>, "total":<int>, "delayMs":<int>,
       "jobId":<int>, "lastEnd":"none"|"done"|"cancelled" }
```
- `done`/`total` in Zeichen. `total` wächst, wenn ein weiterer Teil angehängt wird.
- `jobId` zählt je **neuem** Auftrag hoch (angehängte Teile behalten die Nummer).
- `lastEnd` sagt, wie der letzte Auftrag endete; nach dem Ende bleiben `done`/`total` stehen.
- Dasselbe Objekt steht als `typing` in `GET /status`. Firmware vor 0.4.0 kennt den Endpunkt nicht
  (`404`) und liefert kein `typing`; die App schätzt den Fortschritt dann aus Zeichenzahl und Tempo.

### `POST /type/pause` · `POST /type/resume` · `POST /type/cancel` (ab 0.4.0)
Laufenden Auftrag anhalten, fortsetzen oder abbrechen. Body leer (`{}`).
```
200  { …wie GET /type/status }
409  { "error":"no_job" }                (kein laufender Auftrag)
```
- Angehalten wird **zwischen zwei Zeichen**; es bleibt keine Taste gedrückt.
- `cancel` verwirft den restlichen Text sofort. Bereits Getipptes bleibt im Zielfeld stehen.
- Ein angehaltener Auftrag wird nach **5 Minuten** von selbst verworfen, damit der Text nicht unbegrenzt
  im Speicher der Bridge liegt.
- Solange ein Auftrag läuft oder angehalten ist, antworten `POST /config` und `POST /ota/begin` mit
  `409 { "error":"busy" }`.

### Text für den Knopf: `GET /stored` · `GET /stored/text` · `POST /stored` · `POST /stored/clear` (ab 0.5.0)
Die Bridge kann **einen** Text speichern und ihn auf Knopfdruck ohne Handy tippen. Ein kurzer Druck auf
ihren Knopf (BOOTSEL) startet das Tippen, ein weiterer Druck bricht es ab; ein laufender Auftrag aus der App
wird durch den Knopf ebenfalls abgebrochen.
```
GET  /stored        200  { "present":bool, "name":"…", "chars":<int>, "os":"win_de"|"mac_de"|"ios",
                           "delayMs":<int>, "savedAt":<unix s>, "buttonHeld":bool, "blocked":bool }   (kein Inhalt)
GET  /stored/text   200  text/plain; charset=utf-8  (der gespeicherte Text)
                    403  { "error":"button_required" }   404  { "error":"not_found" }
POST /stored        Request: { "text":"…", "name":"…"?, "os":"…"?, "delayMs":<int>?, "savedAt":<unix s>? }
                    200  { "ok":true, "chars":<int> }
                    400  { "error":"invalid_body" | "text_too_long" }   403  { "error":"button_required" }
                    409  { "error":"busy" }   507  { "error":"insufficient_storage" }
                    422  { "error":"not_allowed", "reason":"control" | "command" }
POST /stored/clear  200  { "ok":true }   403  { "error":"button_required" }
```
- **Knopf als Nachweis:** Speichern, Entfernen **und Auslesen** gehen nur, während der Knopf an der Bridge
  gedrückt ist. Das WLAN-Passwort ist öffentlich dokumentiert; so kann nur ändern oder lesen, wer die Bridge
  in der Hand hat. Ohne Knopf gibt `GET /stored` nur Länge und Zeitpunkt aus.
- **Nur Text, keine Befehle:** Die Bridge prüft den Text beim Speichern und vor jedem Tippen per Knopf
  (`StoredGuard.h`). Abgelehnt werden Steuerzeichen außer dem Zeilenumbruch (`reason:"control"`, also auch
  Tabulator) sowie Programmaufrufe, Shell-Verkettungen und Internetadressen (`reason:"command"`). Die
  Antwort nennt nur die Art, nie den Inhalt. Ein gespeicherter Text, der die Prüfung nicht besteht, meldet
  `"blocked":true` und wird nicht getippt. Unabhängig davon tippt die Bridge ausschließlich Schriftzeichen
  mit Umschalt/AltGr; Windows-/Befehlstaste, Strg, Alt und Funktionstasten kann sie nicht drücken. Die
  Musterliste ist eine Sperrliste und nicht vollständig.
- **Kein Platz für Patientendaten:** Der Text ist als Gerüst gedacht (z. B. eine Vorlage mit Standardwerten).
  Er liegt dauerhaft im Dateisystem der Bridge, bis er ersetzt oder entfernt wird, und übersteht ein
  Firmware-Update. Höchstens 16384 Zeichen.
- Getippt wird mit der beim Speichern mitgegebenen Tastatur (`os`) und Tippgeschwindigkeit (`delayMs`).
- Das Gedrückthalten zum Speichern oder Laden löst beim Loslassen **kein** Tippen aus. Ein Druck zählt nur,
  wenn er höchstens 1,5 Sekunden dauert.
- Firmware vor 0.5.0 kennt die Endpunkte nicht (`404`); die App blendet die Funktion dann aus.

### `POST /config`
Geräte-Konfiguration setzen (aktuell: SSID-`<id>`).
```
Request:  application/json  { "ssidId":"RTW1" }
200  { "ok": true, "restartRequired": true }
400  { "error":"invalid_ssid_id" }
```
- Validierung `^[A-Za-z0-9_-]{1,23}$`; persistiert im Flash; **AP-Neustart** zum Übernehmen (Verbindung bricht
  erwartbar ab). Alternativer Setz-Weg: **Serial** (Erst-/Recovery-Konfiguration ohne App).

### OTA-Update (`/ota/begin` → `/ota/chunk`* → `/ota/commit`)

Signiertes Firmware-Update über WLAN (ab fw 0.3.0). Ablauf: die App (oder `scripts/ota/upload.mjs`)
öffnet eine Session mit den Manifest-Daten, lädt das Binary in sequenziellen Base64-Chunks hoch und
stößt die Verifikation an. Die Bridge prüft **komplett vor dem Anwenden** (erst SHA-256 streamend über
die hochgeladene Datei, dann Ed25519 über den Digest gegen den eingebauten Public Key) und übergibt
erst danach an das eingebaute arduino-pico-OTA (Reboot, Bootloader flasht). Bei jedem
Verifikationsfehler bleibt die **alte Firmware aktiv**.

#### `POST /ota/begin`
```
Request:  { "size": 430152, "sha256": "<64 hex>", "sig": "<Base64, 64 Byte Ed25519>" }
200  { "ok": true, "chunkMax": 8192 }
400  { "error": "invalid_body" | "size_invalid" }      (Hard-Cap 960 KB)
507  { "error": "insufficient_storage" }               (LittleFS-Freiplatz < size)
500  { "error": "fs_error" }
```
Ersetzt implizit jede offene Alt-Session. `sha256`/`sig` stammen aus dem Manifest von `scripts/ota/sign.mjs`.

#### `POST /ota/chunk`
```
Request:  { "offset": 0, "dataB64": "..." }            (max. chunkMax Bytes dekodiert)
200  { "received": <Gesamtbytes nach diesem Chunk> }
400  { "error": "invalid_body" | "bad_base64" | "bad_offset" | "size_overflow" }
409  { "error": "no_session" }
413  { "error": "chunk_too_large" }
500  { "error": "fs_write_failed" }
```
Strikt **sequenziell**: `offset` muss der Zahl bereits empfangener Bytes entsprechen.

#### `POST /ota/commit`
```
Request:  {}
200  { "ok": true, "rebooting": true }                 (Reboot ~300 ms nach der Antwort)
409  { "error": "no_session" | "size_mismatch" }
422  { "error": "sha256_mismatch" | "signature_invalid" }   (Session verworfen, Datei gelöscht)
500  { "error": "ota_apply_failed" }
```
Nach dem Reboot pollt der Client `GET /health` (App: alle 2 s, Budget 90 s) und bestätigt den Erfolg
über `GET /status` → `fwVersion` == Manifest-Version. **Henne-Ei:** Firmware ≤ 0.2.0 hat kein OTA —
das erste Update auf 0.3.0 erfolgt einmalig manuell per BOOTSEL (siehe `firmware/bridge/README.md`).

## Kompatibilität zwischen App und Bridge

App und Bridge bleiben **mindestens 6 Monate rückwärtskompatibel**, in beide Richtungen:

- **Neue App, ältere Bridge:** Eine App spricht jede Bridge-Firmware, die in den letzten 6 Monaten
  ausgeliefert wurde. Neue Felder in Requests sind optional und werden nur mitgeschickt, wenn sie gesetzt
  sind (Beispiel `delayMs` in `POST /type` seit 0.3.4; ältere Firmware ignoriert unbekannte Felder und
  tippt mit ihrem Standard).
- **Ältere App, neue Bridge:** Eine neue Firmware nimmt alle Requests der App-Versionen der letzten
  6 Monate an. Endpunkte, Pflichtfelder, Antwortfelder und Fehlercodes werden in dieser Zeit weder entfernt
  noch umgedeutet; neue Antwortfelder kommen nur hinzu.
- **OTA:** Das Update-Protokoll (`/ota/begin|chunk|commit`), das Flash-Layout und die Lage der
  Einstellungen (EEPROM) bleiben gleich, damit jede Firmware der letzten 6 Monate die nächste per WLAN
  annehmen kann. Eine App bietet nie ein Downgrade an: Ist die Bridge neuer als die mitgelieferte Firmware,
  gilt sie als aktuell.
- Eine Änderung, die das brechen würde, braucht eine neue `apiVersion` und einen Übergang, in dem beide
  Varianten angenommen werden.

## API-Verträge (Übersicht)
```http
GET  /health     -> 200 "ok"
GET  /status     -> 200 { name, fwVersion, apiVersion, ready, defaultOs, otaSupported, typing? }
GET  /type/status                  -> 200 { state, done, total, delayMs, jobId, lastEnd }      (ab 0.4.0)
POST /type/pause|resume|cancel {}  -> 200 { …wie /type/status } | 409 { error }                (ab 0.4.0)
POST /type       { text, os?, delayMs? } -> 200 { typed } | 400 { error } | 503 { error } | 5xx { error }   (Limit 16384, App chunkt)
GET  /stored | GET /stored/text | POST /stored | POST /stored/clear   (Text für den Knopf, ab 0.5.0)
POST /config     { ssidId }        -> 200 { ok, restartRequired } | 400 { error }
POST /ota/begin  { size, sha256, sig } -> 200 { ok, chunkMax } | 400/507/500 { error }
POST /ota/chunk  { offset, dataB64 }   -> 200 { received } | 400/409/413/500 { error }
POST /ota/commit {}                    -> 200 { ok, rebooting } | 409/422/500 { error }
```

## Fehler-, Timeout- & Reconnect-Semantik (App-Seite)

- `connectTimeout` ~5 s, `readTimeout` ~20 s (Tippen dauert). **Retry mit Exponential-Backoff** bei Netzfehlern.
- Verbindungszustand über `GET /health` sichtbar; „keine Bridge" verständlich anzeigen.
- `POST /config` → App weist auf nötigen **AP-Neustart** hin (Verbindungsabbruch ist erwartbar).
- Kommunikation **gekapselt** in `usePicoApi()` (keine direkten HTTP-Aufrufe in UI-Komponenten); via **CapacitorHttp**.

## Datenschutz

- Der `POST /type`-Body kann **Patientendaten** enthalten (zu tippender Text) → **nur im Body** (nie URL/Query),
  **kein** Logging/Cache, transient. Siehe `docs/data-flow.md`.

## Firmware-Aufgabe (Folge dieser Spec)

`firmware/bridge` (aktuell `ResQDocs-Bridge` + HTML-Formular): SSID → `ResQDocs-<id>` (6-Hex-Default aus Board-UID,
überschreibbar + Validierung + Flash-Persistenz); `POST /type` als **JSON-Body** (Limit 16384); `GET /status` +
`POST /config` ergänzen; HTML-Formular entfällt. Als eigenes Firmware-Issue geführt.

## App-Anbindung

Die App spricht die Bridge über eine **gekapselte Schicht** `apps/pico-pwa/src/pico/` an:
`picoClient` (reine HTTP-Logik gegen einen `HttpAdapter`) + `capacitorHttpAdapter` (einzige
`CapacitorHttp`-Stelle) + `usePicoDevice` (Composable für den Gerät/Pico-Bereich). UI-Komponenten
enthalten **keine** HTTP-Logik.

- **Umgesetzt:** `GET /health` (→ true/false), `GET /status` (→ `{name,fwVersion,apiVersion,ready,defaultOs,
  otaSupported}`, validiert), `POST /type` `{ text, os }` (→ `{ typed }`), `POST /config` sowie das
  **OTA-Update**: `picoClient` (otaBegin/otaChunk/otaCommit) + `firmwareUpdate.ts` (pure
  Orchestrierung: Chunking, Progress, Reboot-Polling) + `firmwareAsset.ts` (gebündelte signierte Firmware
  als App-Asset, kein Internet-Download) + `useFirmwareUpdate` (Composable für den Gerät/Pico-Bereich).
- **Base-URL:** App-Einstellung `picoBaseUrl` (Default **`http://10.10.10.1`**, S2), im Gerät/Pico-Bereich
  editierbar; auch der Einsatz-Send (`usePicoApi`) nutzt diese eine Quelle.
- **Datenschutz:** Text nur im **Body** von `/type` (nie in URL), **kein** Payload-Logging, Fehler nur als
  HTTP-Status normalisiert; Testtext im Gerät/Pico-Bereich lebt nur im RAM (nicht persistiert).
- **Web vs. nativ:** nativ via CapacitorHttp (vermeidet CORS/Mixed-Content); im Web-Browser kann es
  CORS-/Mixed-Content-Einschränkungen geben. Cleartext-HTTP zur lokalen Bridge erfordert nativ
  Android-`network_security_config` bzw. iOS-ATS-Ausnahmen — eingerichtet **beim Hinzufügen der nativen
  Plattformen** (`npx cap add …`); solange `ios/`/`android/` fehlen, nur Doku (siehe `docs/native-smoke.md`).
