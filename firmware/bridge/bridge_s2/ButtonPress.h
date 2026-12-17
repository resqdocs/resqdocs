// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 The ResQDocs project contributors
/*
  ButtonPress.h — den Knopf der Bridge (BOOTSEL) als einfachen Taster auswerten.

  Reine Logik ohne Hardware-Zugriff (der Aufrufer reicht den gelesenen Zustand herein), damit sie
  am Rechner testbar ist. Ausgewertet wird beim LOSLASSEN, nach der Haltedauer (entprellt):

    KURZ       <= SHORT_MAX_MS (1,5 s)        abgelegten Text tippen bzw. laufendes Tippen abbrechen
    (Luecke)   1,5 s .. 3 s                   nichts - trennt kurz und lang eindeutig
    LANG       LONG_MIN_MS .. LONG_MAX_MS     eine angekuendigte Kopplung bestaetigen (3 s .. 8 s)
    (Luecke)   8 s .. 10 s                    nichts
    SEHR LANG  >= RESET_MIN_MS (10 s)         alle Kopplungen loeschen (abgelegter Text bleibt)

  Die Luecken sorgen dafuer, dass ein unsicherer Druck NICHTS ausloest statt das Falsche. Was eine
  Geste bewirkt, entscheidet allein die Haltedauer, nicht ein Zustand, den man der Bridge nicht
  ansieht (Kopplungsautomat in Pairing.h). Ein ausdruecklich verworfener Druck (suppress, z. B. das
  Gedrueckthalten als Bestaetigung beim Ablegen einer Vorlage) loest gar nichts aus.

  Kam waehrend des Haltens ein angemeldeter Auftrag eines gekoppelten Handys (blockReset, bridge_s2.ino route),
  zaehlt SEHR LANG nicht: Wer beim Ablegen oder Holen des Knopf-Texts weiter haelt, weil die App noch arbeitet,
  loescht beim Loslassen nach >= 10 s nicht alle Kopplungen (auch die eigene).
*/
#pragma once
#include <Arduino.h>

namespace rq {

enum class ButtonEvent : uint8_t { NONE, SHORT, LONG, VERY_LONG };

struct ButtonPress {
  static const uint32_t DEBOUNCE_MS = 40;
  static const uint32_t MAX_PRESS_MS = 1500;   // laengster KURZER Druck (Name aus 0.5.0 beibehalten)
  static const uint32_t SHORT_MAX_MS = MAX_PRESS_MS;
  static const uint32_t LONG_MIN_MS = 3000;
  static const uint32_t LONG_MAX_MS = 8000;
  static const uint32_t RESET_MIN_MS = 10000;

  bool stable = false;      // entprellter Zustand: gedrueckt?
  bool lastRaw = false;     // zuletzt gelesener Rohzustand
  uint32_t rawSince = 0;    // seit wann der Rohzustand unveraendert ist
  uint32_t pressedAt = 0;   // Beginn des laufenden Drucks
  bool suppressed = false;  // laufender Druck zaehlt nicht
  bool resetBlocked = false;  // laufender Druck zaehlt nicht als SEHR LANG (Auftrag waehrend des Haltens)

  bool held() const { return stable; }
  bool isSuppressed() const { return suppressed; }
  bool isResetBlocked() const { return resetBlocked; }

  // Waehrend des laufenden Drucks kam ein angemeldeter Auftrag: Loslassen nach >= 10 s loescht nichts.
  void blockReset() { if (stable) resetBlocked = true; }

  // Wie lange der Knopf (entprellt) schon gehalten wird; 0, wenn er nicht gedrueckt ist.
  uint32_t heldMs(uint32_t now) const { return stable ? (uint32_t)(now - pressedAt) : 0; }

  // Den gerade gehaltenen Druck verwerfen (z. B. weil er als Bestaetigung fuers Ablegen diente).
  void suppress() { if (stable) suppressed = true; }

  // Haltedauer -> Geste (ohne Unterdrueckung). Rein, fuer Tests und LED-Rueckmeldung.
  static ButtonEvent classify(uint32_t heldFor) {
    if (heldFor <= SHORT_MAX_MS) return ButtonEvent::SHORT;
    if (heldFor >= LONG_MIN_MS && heldFor <= LONG_MAX_MS) return ButtonEvent::LONG;
    if (heldFor >= RESET_MIN_MS) return ButtonEvent::VERY_LONG;
    return ButtonEvent::NONE;
  }

  // Regelmaessig aufrufen. Liefert genau einmal die Geste, wenn der Knopf losgelassen wurde.
  ButtonEvent poll(bool raw, uint32_t now) {
    if (raw != lastRaw) {
      lastRaw = raw;
      rawSince = now;
    }
    if (raw == stable || (uint32_t)(now - rawSince) < DEBOUNCE_MS) return ButtonEvent::NONE;
    stable = raw;
    if (stable) {            // gerade gedrueckt
      pressedAt = now;
      suppressed = false;
      resetBlocked = false;
      return ButtonEvent::NONE;
    }
    const bool wasSuppressed = suppressed;
    const bool noReset = resetBlocked;
    suppressed = false;
    resetBlocked = false;
    if (wasSuppressed) return ButtonEvent::NONE;
    const ButtonEvent ev = classify((uint32_t)(now - pressedAt));
    if (ev == ButtonEvent::VERY_LONG && noReset) return ButtonEvent::NONE;
    return ev;
  }

  // Kompatibel zu 0.5.x: true genau bei einem kurzen Druck.
  bool tick(bool raw, uint32_t now) { return poll(raw, now) == ButtonEvent::SHORT; }
};

}  // namespace rq
