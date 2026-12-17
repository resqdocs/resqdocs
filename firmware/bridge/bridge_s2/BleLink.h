// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  BleLink.h — Bluetooth Low Energy als zweiter Weg zwischen Handy und Bridge (GATT-Server).

  Ein eigener Dienst mit zwei Merkmalen:
    Dienst   7f1a0001-5c3e-4d2a-9b6e-2f4c8d1e0a57
    RX       7f1a0002-...  Write              Handy -> Bridge, Rahmen nach TunnelFrame.h
    TX       7f1a0003-...  Read | Notify      Bridge -> Handy, Rahmen nach TunnelFrame.h
  Werbung: nur der volle Name "ResQDocs-<id>" (wie das WLAN), damit er in die 31 Byte passt und
  mehrere Bridges unterscheidbar bleiben; die App filtert nach dem Namensanfang und prueft den Dienst
  nach dem Verbinden. Kein BLE-Bonding (keine System-Kopplung im Handy): geschuetzt wird auf
  Anwendungsebene mit der Kopplung per Knopf (PairingStore.h), genau wie im WLAN.

  Ablauf: Der Schreib-Rueckruf laeuft im Bluetooth-Kontext und haengt nur den Rahmen an den Puffer an.
  Ist eine Nachricht vollstaendig, verarbeitet loop() sie (gleicher Weg wie ein HTTP-Auftrag) und gibt
  die Antwort zurueck; die Rahmen der Antwort gehen einzeln per Notify raus, jeder erst, wenn der
  Stack wieder senden kann (can-send-now-Kette), damit nichts ueberschrieben wird.

  Nebenlaeufigkeit: Die Bluetooth-Rueckrufe laufen im Hintergrund (Interrupt-Kontext des WLAN-Chips) und
  halten dabei die Sperre des Stacks. loop() nimmt dieselbe Sperre (BluetoothLock), bevor sie die
  Antwort oder die Kette anfasst. Ein Verbindungsabbruch verwirft die Kette im Stack still; darum setzen
  die Server-Rueckrufe (Verbinden/Trennen) den Zustand selbst zurueck, sonst bliebe jede weitere
  Antwort haengen.
  Nach einem kaputten Rahmen wird bis zum naechsten ersten Rahmen alles verworfen und genau einmal
  400 bad_frame geantwortet. Nur Zaehler werden protokolliert (Serial "ble?"), nie Inhalte.

  Eine Verbindung zur Zeit (Entscheidung 2026-12-08): BTstack erlaubt eine Peripherie-Verbindung und wirbt
  waehrend sie besteht nicht. So bleibt immer klar, wem die Antwort gehoert. Damit ein anderes Handy die
  Bridge findet, trennt die App die Verbindung 120 s nach dem letzten Auftrag (nie mitten in einem), im Hintergrund und beim
  Wechsel auf WLAN (apps/pico-pwa/src/pico/ble/bleLink.ts). Verbindungszustand kommt aus eigenen
  HCI-Ereignissen mit Verbindungskennung: Eine Trennung setzt bleConn nur zurueck, wenn sie genau diese
  Verbindung betrifft (nicht etwa eine verspaetete Meldung einer frueheren).
*/
#pragma once
#include <Arduino.h>
#include <BLE.h>
#include <btstack.h>
#include <ble/att_db_util.h>
#include <BluetoothLock.h>
#include "TunnelFrame.h"
#include "BridgeCrypto.h"  // sha256 fuer die Wiederholungs-Erkennung

namespace rq {

static const char* BLE_SERVICE_UUID = "7f1a0001-5c3e-4d2a-9b6e-2f4c8d1e0a57";
static const char* BLE_RX_UUID = "7f1a0002-5c3e-4d2a-9b6e-2f4c8d1e0a57";
static const char* BLE_TX_UUID = "7f1a0003-5c3e-4d2a-9b6e-2f4c8d1e0a57";

// TX-Merkmal mit Zugriff auf Verbindung und Handle, um eine Rahmenkette selbst zu senden.
// Achtung: con_handle der Bibliothek wird beim Trennen NICHT zurueckgesetzt -> eigene bleConn unten.
class TunnelTx : public BLECharacteristic {
 public:
  TunnelTx() : BLECharacteristic(BLEUUID(BLE_TX_UUID), BLERead | BLENotify, "ResQDocs TX") {}
  uint16_t conn() const { return con_handle; }
  uint16_t valueHandle() const { return _valueHandle; }
  bool notifying() const { return _notificationEnabled; }
};

static BLEService bleService{BLEUUID(BLE_SERVICE_UUID)};
static BLECharacteristic bleRx{BLEUUID(BLE_RX_UUID), BLEWrite | BLEWriteWithoutResponse, "ResQDocs RX"};
static TunnelTx bleTx;

static uint8_t bleReqBuf[TUNNEL_MAX_MSG];
static FrameAssembler bleAssembler;
static volatile uint32_t bleReqLen = 0;        // Laenge der fertigen Nachricht in bleReqBuf
static volatile bool bleRequestReady = false;  // vollstaendige Nachricht wartet auf loop()
static volatile bool bleFrameError = false;    // kaputte Nachricht: loop() antwortet einmal 400
static volatile bool bleDiscard = false;       // nach einem Fehler: Rahmen bis zum naechsten ersten verwerfen
static volatile uint16_t bleConn = 0;          // aktuelle Verbindung (0 = keine)
static char bleCurId[11] = {0};                // Id aus dem ersten Rahmen der laufenden Nachricht (fuer 400 bad_frame)

// Antwort: liegt in einem String, die Kette liest daraus. Nur eine Antwort zur Zeit.
static String bleRespMsg;
static FrameSplitter bleSplitter;
static volatile bool bleSending = false;  // Kette laeuft (Rueckruf angemeldet oder gerade aktiv)
static uint8_t bleFrameBuf[512];
static btstack_context_callback_registration_t bleCanSend;

// Zaehler fuer die Fehlersuche am Geraet (Serial "ble?"), keine Inhalte.
struct BleStats {
  volatile uint32_t connects = 0, disconnects = 0, frames = 0, requests = 0, frameErrors = 0, replies = 0,
                    notifies = 0, notifyFails = 0, dropped = 0, staleDisconnects = 0;
};
static BleStats bleStats;

// Bluetooth-Kontext: Verbindung auf- oder abgebaut. Alles zuruecksetzen, was zur alten Verbindung gehoert.
static void bleResetLink(uint16_t conn) {
  bleConn = conn;
  bleSending = false;  // eine angemeldete Kette hat der Stack beim Trennen verworfen
  bleAssembler.reset();
  bleDiscard = false;
  bleFrameError = false;
}

// Bluetooth-Kontext: Verbinden/Trennen mit Verbindungskennung (die Server-Rueckrufe der Bibliothek kennen sie nicht).
static btstack_packet_callback_registration_t bleHciReg;
static void bleHciHandler(uint8_t type, uint16_t channel, uint8_t* packet, uint16_t size) {
  (void)channel;
  (void)size;
  if (type != HCI_EVENT_PACKET) return;
  switch (hci_event_packet_get_type(packet)) {
    case HCI_EVENT_META_GAP:
      if (hci_event_gap_meta_get_subevent_code(packet) == GAP_SUBEVENT_LE_CONNECTION_COMPLETE &&
          gap_subevent_le_connection_complete_get_status(packet) == ERROR_CODE_SUCCESS) {
        bleStats.connects++;
        bleResetLink(gap_subevent_le_connection_complete_get_connection_handle(packet));
      }
      break;
    case HCI_EVENT_DISCONNECTION_COMPLETE: {
      const uint16_t h = hci_event_disconnection_complete_get_connection_handle(packet);
      if (h == bleConn) {  // nur die aktuelle Verbindung, nie eine fruehere
        bleStats.disconnects++;
        bleResetLink(0);
      } else {
        bleStats.staleDisconnects++;
      }
      break;
    }
    default:
      break;
  }
}

static void bleOnWrite(BLECharacteristic* c) {
  // Bluetooth-Kontext: nur kopieren.
  const uint8_t* f = (const uint8_t*)c->valueData();
  const uint32_t n = (uint32_t)c->valueLen();
  bleStats.frames++;
  if (n >= 1 && (f[0] & FRAME_FIRST)) {  // neue Nachricht beginnt
    bleDiscard = false;
    if (!(n > 6 && tunnelIdFromHead(f + 6, n - 6, bleCurId))) bleCurId[0] = 0;
  }
  if (bleDiscard) return;
  if (bleRequestReady) {  // waehrend eine Nachricht verarbeitet wird, ist der Puffer belegt
    bleFrameError = true;
    bleDiscard = true;
    bleStats.frameErrors++;
    return;
  }
  const FrameResult r = bleAssembler.push(f, n);
  if (r == FrameResult::COMPLETE) {
    bleReqLen = bleAssembler.got;
    bleRequestReady = true;
    bleStats.requests++;
  } else if (r == FrameResult::ERROR) {
    bleFrameError = true;
    bleDiscard = true;
    bleStats.frameErrors++;
  }
}

static void bleSendNext(void*) {
  // Bluetooth-Kontext (can-send-now): einen Rahmen senden, ggf. den naechsten anmelden.
  const uint16_t conn = bleConn;
  if (!conn || !bleTx.notifying()) { bleSending = false; return; }
  uint16_t mtu = att_server_get_mtu(conn);
  uint32_t maxFrame = mtu > 3 ? (uint32_t)(mtu - 3) : 20;
  if (maxFrame > sizeof(bleFrameBuf)) maxFrame = sizeof(bleFrameBuf);
  const uint32_t n = bleSplitter.next(bleFrameBuf, maxFrame);
  if (n == 0) { bleSending = false; return; }
  if (att_server_notify(conn, bleTx.valueHandle(), bleFrameBuf, (uint16_t)n) == 0) bleStats.notifies++;
  else bleStats.notifyFails++;
  if (bleSplitter.done()) { bleSending = false; return; }
  att_server_register_can_send_now_callback(&bleCanSend, conn);
}

inline void bleBegin(const String& name) {
  bleAssembler.begin(bleReqBuf, sizeof(bleReqBuf));
  bleCanSend.callback = bleSendNext;
  bleCanSend.context = nullptr;
  BLE.begin(name);
  bleRx.onWrite(bleOnWrite);
  bleService.addCharacteristic(&bleRx);
  bleService.addCharacteristic(&bleTx);
  BLE.server()->addService(&bleService);
  {
    BluetoothLock lock;
    bleHciReg.callback = bleHciHandler;
    hci_add_event_handler(&bleHciReg);
  }
  BLE.startAdvertising(false);  // nur der Name (siehe oben)
}

// Neuer Name (POST /config, Serial "id"): Werbung und GAP-Name sofort umstellen, ohne den ATT-Server anzufassen
// (eine bestehende Verbindung bleibt). Waehrend ein Handy verbunden ist, wirbt die Bridge nicht; danach mit neuem Namen.
static uint8_t bleAdvBuf[31];  // BTstack haelt nur einen Zeiger auf die Werbedaten: Puffer muss bestehen bleiben
inline void bleSetName(const String& name) {
  BluetoothLock lock;
  BLE.server()->setName(name.c_str());
  const uint8_t len = bleAdvData(name.c_str(), bleAdvBuf);
  gap_advertisements_enable(0);
  gap_advertisements_set_data(len, bleAdvBuf);
  gap_advertisements_enable(1);
}

// Aus loop(): liegt ein vollstaendiger Auftrag vor? Gibt ihn als Umschlag zurueck.
// broken = kaputte Nachricht (Rahmenfehler oder unlesbarer Umschlag): einmal 400 antworten.
// digest = SHA-256 der ganzen Nachricht (fuer die Wiederholungs-Erkennung in serveBle), brokenId = Id eines
// kaputten Auftrags, falls im ersten Rahmen lesbar.
inline bool blePollRequest(TunnelRequest& req, bool& broken, uint8_t digest[32], String& brokenId) {
  broken = false;
  {
    BluetoothLock lock;
    brokenId = String(bleCurId);
  }
  if (bleFrameError) {
    bleFrameError = false;
    bleRequestReady = false;
    broken = true;
    return false;
  }
  if (!bleRequestReady) return false;
  // Solange bleRequestReady gilt, schreibt der Bluetooth-Kontext nicht in bleReqBuf (siehe bleOnWrite).
  const bool ok = parseTunnelRequest(bleReqBuf, bleReqLen, req);
  sha256(bleReqBuf, bleReqLen, digest);
  bleRequestReady = false;
  if (!ok) broken = true;
  return ok;
}

inline bool bleConnected() { return bleConn != 0; }

// Aus loop(): Antwort zurueckschicken. Laeuft noch eine Kette (die App hat aufgegeben und schon den
// naechsten Auftrag geschickt), sendet sie ab dem naechsten Rahmen die neue Antwort; die beginnt mit einem
// ersten Rahmen, die App verwirft dabei den angefangenen Rest.
inline void bleRespond(int code, const char* contentType, const String& body, const String& id = String()) {
  String msg = buildTunnelResponse(code, contentType, body, id);
  BluetoothLock lock;  // schliesst die Rueckrufe aus, solange Antwort und Kette getauscht werden
  const uint16_t conn = bleConn;
  if (!conn) { bleStats.dropped++; return; }  // keine Verbindung: Antwort verwerfen
  bleRespMsg = std::move(msg);
  bleSplitter.begin((const uint8_t*)bleRespMsg.c_str(), bleRespMsg.length());
  bleStats.replies++;
  if (bleSending) return;  // angemeldete Kette nimmt die neue Antwort mit
  bleSending = true;
  att_server_register_can_send_now_callback(&bleCanSend, conn);
}

// Serial "ble?": Zustand und Zaehler, keine Inhalte.
inline void blePrintInfo(Print& out) {
  uint16_t conn, mtu = 0;
  bool notify, sending;
  BleStats st;
  {
    BluetoothLock lock;
    conn = bleConn;
    if (conn) mtu = att_server_get_mtu(conn);
    notify = bleTx.notifying();
    sending = bleSending;
    st.connects = bleStats.connects; st.disconnects = bleStats.disconnects; st.frames = bleStats.frames;
    st.requests = bleStats.requests; st.frameErrors = bleStats.frameErrors; st.replies = bleStats.replies;
    st.notifies = bleStats.notifies; st.notifyFails = bleStats.notifyFails; st.dropped = bleStats.dropped;
    st.staleDisconnects = bleStats.staleDisconnects;
  }
  out.printf("ble: verbunden=%s conn=0x%04x mtu=%u notify=%s sendet=%s attdb=%d Byte\n", conn ? "ja" : "nein", conn, mtu,
             notify ? "an" : "aus", sending ? "ja" : "nein", att_db_util_get_size());
  out.printf("ble: verbindungen=%lu trennungen=%lu rahmen=%lu auftraege=%lu rahmenfehler=%lu antworten=%lu "
             "notify=%lu notifyfehler=%lu verworfen=%lu alte_trennungen=%lu\n",
             (unsigned long)st.connects, (unsigned long)st.disconnects, (unsigned long)st.frames, (unsigned long)st.requests,
             (unsigned long)st.frameErrors, (unsigned long)st.replies, (unsigned long)st.notifies,
             (unsigned long)st.notifyFails, (unsigned long)st.dropped, (unsigned long)st.staleDisconnects);
}

}  // namespace rq
