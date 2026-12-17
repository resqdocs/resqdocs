# Security Policy

## Sicherheitsprobleme melden

Bitte melde Sicherheitslücken **nicht** über öffentliche Issues, sondern vertraulich an den
Maintainer (Kontakt siehe Projektseite / `PUBLIC_CONTACT_EMAIL`). Beschreibe das Problem, die
betroffene Komponente und – wenn möglich – einen Reproduktionsweg. Wir bemühen uns um eine zeitnahe
Rückmeldung; feste Reaktionszeiten können nicht garantiert werden (Open-Source-Projekt ohne Gewähr).

## Grundsätze

- Keine echten Secrets, Tokens, Schlüssel oder privaten Zugangsdaten im Repository.
- Sichere Voreinstellungen; Datenminimierung; keine sensiblen Daten in Logs, URLs oder Caches.
- Updates und Wartung sollen unkompliziert möglich bleiben.

## Netzwerk-Policy der App (bindend, 2026-06-10)

Die App telefoniert **nirgendwo** hin: kein Tracking, keine Telemetrie. Die einzigen erlaubten
Remote-Verbindungen:

1. **Lokale Pico-Bridge** (LAN, `http://10.10.10.1` bzw. konfigurierte Base-URL).
2. **PZN-Wörterbuch-Abruf**: Versions-/Manifest-Check + Download des
   CC0-Artefakts - nur neutrale Referenzdaten, keine Patientendaten.
   - **Standard: kein automatischer Abruf.** Die Aktualisierung ist
     **nutzerinitiiert** - der Download der PZN-Datendatei geschieht ausschließlich
     auf „Jetzt aktualisieren".
   - **Optionaler Opt-in-Hinweis (Default aus):** Auf Wunsch prüft die App im
     Hintergrund **nur die `manifest.json`** (kleine Versionsangabe), um auf eine
     neue Datenbank-Version hinzuweisen. Sie lädt dabei **nicht** automatisch die
     Datendatei; die eigentliche Aktualisierung bleibt nutzerinitiiert. Fehler
     dieses Checks werden still behandelt (keine Fehlermeldung).
3. **App-Versions-Hinweis** (Maintainer-Entscheid 2026-10-10/11): bei jedem Öffnen der App
   (Start oder Rückkehr in den Vordergrund) ein Abruf der statischen Datei `https://resqdocs.app/app-version.json`
   (`{"ios": "x.y.z", "android": "x.y.z"}`), um auf eine neue Version im Store
   hinzuweisen. Ohne Kennung, ohne Query-Parameter, ohne Nutzdaten.
   - **Standard: an**, in den App-Einstellungen abschaltbar (dann kein Abruf).
   - Die Datei wird erst angehoben, wenn die Version im jeweiligen Store live ist.
   - Fehler werden still behandelt; ein Fehlschlag löst keinen erneuten Abruf vor
     Ablauf des Tages aus.
4. **Teilen per Link** (`transfer.resqdocs.app`): nur auf Knopfdruck. Inhalt wird im
   Gerät mit AES-256-GCM verschlüsselt, der Schlüssel steht nur im URL-Fragment; der
   Server speichert nur Chiffrat + Ablauf (höchstens 7 Tage, „1× lesen" = Löschen beim
   ersten Abruf), keine IP-Adressen, keine Logs.
5. **Cloud-Sicherung** (Default aus, Einwilligungsdialog): Protokollvorlagen, Protokollbausteine,
   Textvorlagen, PZN-Bibliothek ins eigene Konto des Nutzers - Android Google Drive
   (`drive.appdata`, Google-Anmeldung), iOS iCloud Drive. Nie Einsatzeingaben oder
   Einstellungen. Kein eigener Server beteiligt.
6. **Eigene PZN-Bibliothek von einer Adresse laden**: nur auf Knopfdruck, Adresse gibt der
   Nutzer selbst ein (nur `https://`, keine Zugangsdaten in der Adresse, der Teil hinter `#`
   wird nicht gesendet), sie wird nicht gespeichert. Ein GET mit festen Werten
   `User-Agent: ResQDocs` und `Accept-Language: de`, ohne Kennung; Cookies des Servers werden
   danach gelöscht. Weiterleitungen folgt die App. Download als Datei in den App-Cache,
   `.json` oder `.json.gz`, höchstens 96 MB, danach gelöscht. Gedacht nur für die selbst
   gesammelte Bibliothek; kein voreingestelltes Ziel, kein eigener Server beteiligt.
7. **Fehler melden** (ab 3.0.0): nur auf „Bericht senden“, nie automatisch. Der Bericht wird im
   Gerät verschlüsselt (ECDH P-256, AES-256-GCM, öffentlicher Schlüssel in der App), der Dienst
   (`transfer.resqdocs.app`, `POST /v1/report`) speichert nur den Umschlag; lesen kann ihn nur der
   Entwickler. Inhalt: Geräteangaben (Modell, System, App-Version), technische Schalter, optional Auswahl
   und Kommentar, bei eingeschaltetem Fehlerprotokoll dessen technische Ereignisse, dazu Absturzangaben
   des Systems (Android: Grund des letzten App-Endes, iOS: MetricKit). Bei normal/aus nur Art, Grund,
   Zeit und Kurzbeschreibung, Aufruflisten und vollständige Systemberichte nur mit dem erweiterten
   Fehlerprotokoll. Ohne Konto, nicht mit einer Person verknüpft, kein Tracking. Das Fehlerprotokoll ist
   standardmäßig aus, bleibt bis zum Senden auf dem Gerät und ist von Systemsicherungen ausgenommen.
   Protokolltexte und Patientendaten sind nicht vorgesehen und werden herausgefiltert (feste
   Ereignisnamen, kurze Codes, entschärfte Fehlertexte).

Server-Seite: Container-nginx ohne Zugriffslogs; IP-Adressen sieht nur der vorgelagerte
Reverse Proxy (Logs höchstens 7 Tage). Beschrieben in resqdocs.app/datenschutz.

**Keine Analytics, keine Telemetrie, keine automatischen Crash-Reporter, keine SDK-Heimsender, keine
CDNs/Web-Fonts.** Absturzangaben verlassen das Gerät nur mit einem Bericht, den der Nutzer selbst über
„Fehler melden“ sendet (Punkt 7); ein Absturz-SDK gibt es nicht. Jede neue Dependency wird vor Aufnahme auf Telemetrie-Verhalten geprüft
(Konsequenz umgesetzt: Google ML Kit entfernt, Scanner ist reines lokales JS).
Ein Test (`useMedplanScan.test.ts`, "NETZWERK-POLICY") wacht über die Dependency-Liste.

## Pico-Access-Point: öffentlicher Standard-Zugang (bewusste Entscheidung)

Die Bridge ist ein WLAN-Access-Point mit **festem, öffentlichem Standard-Passwort** (WPA2), damit das
Gerät out-of-the-box von jedem Anwender nutzbar ist. Das Passwort ist **bewusst nicht änderbar** — kein
geheimer Schlüssel, sondern ein dokumentierter Default zugunsten der Einfachheit/Usability.

Die **SSID** lautet `ResQDocs-<id>`; die `<id>` ist **konfigurierbar** (Default: 6-stelliges Hex aus der
Board-ID, überschreibbar). Sie dient der **Unterscheidung mehrerer Geräte** am selben Ort — **nicht** dem
Zugriffsschutz. Details: [`docs/pico-api.md`](docs/pico-api.md).

**Sicherheits-Einordnung (ehrlich):** Ein bekanntes, festes Passwort macht den AP praktisch offen. Da die
Bridge als **Tastatur** wirkt, kann jede Person in WLAN-Reichweite, die den (öffentlichen) Default kennt,
Text an das Zielsystem senden. Es gibt **keine App-Authentifizierung** auf den API-Endpunkten. Dieses
Rest-Risiko wird **bewusst akzeptiert** (nur Tippen, physische Nähe, der Dokumentierende prüft die Ausgabe).
Der Betrieb in einem konkreten Kontext ist durch die verantwortliche Stelle zu bewerten.

## OTA-Firmware-Updates: signiert (Ed25519)

Die Bridge akzeptiert Firmware-Updates über WLAN (`/ota/*`, ab fw 0.3.0) **nur mit gültiger
Signatur**: Der Maintainer signiert den SHA-256-Digest jedes Firmware-Binaries lokal mit einem
**Ed25519-Schlüssel** (`scripts/ota/sign.mjs`); der zugehörige Public Key ist in die Firmware
einkompiliert (`OtaPublicKey.h`). Die Bridge verifiziert **vollständig vor dem Anwenden** — bei
ungültiger Signatur oder falschem Hash bleibt die alte Firmware aktiv.

- Der **private Schlüssel liegt nie im Repository** (Standardablage `~/.resqdocs/`, vom
  Generator-Skript erzwungen). Im Repo steht nur der Public Key.
- Da nur signierte Images angewendet werden, brauchen die `/ota/*`-Endpunkte **kein
  zusätzliches API-Auth**. Restrisiko im offenen AP: Dritte in WLAN-Reichweite können
  sinnlose Uploads starten (DoS auf die Session) — bewusst akzeptiert, analog zur
  `/type`-Einordnung oben.
- **Kein A/B-Rollback:** Die Verifikation passiert komplett vor dem Reboot; das Restrisiko
  „Stromausfall exakt während des Flash-Schreibens" wird akzeptiert. Fallback ist immer der
  manuelle BOOTSEL-Flash (`firmware/bridge/README.md`).

## Keine falsche Sicherheit

Dieses Projekt macht keine Zusagen wie „100 % sicher", „rechtlich geprüft" oder „garantiert
datenschutzkonform". Betreiber müssen eigene Sicherheits- und Datenschutzpflichten prüfen.
