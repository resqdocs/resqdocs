// bridgeSetup.ts — Einrichtung der Bridge nach dem Update auf 3.0 (rein, testbar; Maintainer 2026-12-09, Prototyp
// „Bridge-Einrichtung 3.0“). Kopplung und Bluetooth brauchen die Firmware 0.6.0; per WLAN tippt eine ältere Bridge
// weiter wie bisher. Der Standard-Verbindungsweg bleibt WLAN.
//
//   Starthinweis:  einmal für bisherige Nutzer (kannten die App vor 3.0), eigene Kennung SETUP_HINT_ID.
//   Karte:         einmal auf der Seite Bridge beim ersten Öffnen nach dem Update (SETUP_CARD_ID).
//   Ablauf:        Verbinden (WLAN) → Firmware → Koppeln → Verbindungsweg (nur, wenn Bluetooth geht) → Fertig.
//   Erinnerung:    nach „Später“ (Hinweis gesehen, Einrichtung offen): Punkt am Tab Einstellungen, Abzeichen an der
//                  Zeile Bridge, Kasten im Verbinden-Fenster. Weg, sobald gekoppelt oder die Karte bestätigt ist.
// Gekoppelt geht nur mit 0.6.0: Eine Kopplung im Handy heißt deshalb „Firmware und Kopplung sind da“.
import { compareVersions } from '@resqdocs/protocol-core/version'

/** Ab dieser Firmware kann die Bridge koppeln und Bluetooth. */
export const PAIRING_FIRMWARE = '0.6.0'
/** Kennungen in settings.dismissedHints. */
export const SETUP_HINT_ID = 'bridge-setup-3.0'
export const SETUP_CARD_ID = 'bridge-page-3.0'
/** Version, mit der die Kopplung kam: Wer die App vorher schon nutzte, bekommt Hinweis und Karte. */
export const SETUP_SINCE = '3.0.0'
const TOUR_PREFIX = 'tab-guide-'

/** Kannte die App vor 3.0: hat eine Tour einer früheren Version gesehen (auch die alten Kennungen v2 … v6). */
export function usedBefore(hints: readonly string[]): boolean {
  return hints.some((h) => {
    if (!h.startsWith(TOUR_PREFIX)) return false
    const v = h.slice(TOUR_PREFIX.length)
    if (/^v\d+$/.test(v)) return true
    return /^\d+\.\d+\.\d+/.test(v) && compareVersions(v, SETUP_SINCE) < 0
  })
}

export type FirmwareState = 'ok' | 'old' | 'unknown'

/** Kann die Firmware koppeln? Unbekannt, solange die Bridge seit dem Start nicht geantwortet hat. */
export function firmwareState(version: string | null | undefined): FirmwareState {
  if (!version) return 'unknown'
  return compareVersions(version, PAIRING_FIRMWARE) >= 0 ? 'ok' : 'old'
}

export interface SetupFacts {
  /** Die Bridge antwortet gerade über WLAN. */
  connected: boolean
  firmware: FirmwareState
  /** Dieses Handy hat eine Kopplung (Meine Bridges). */
  paired: boolean
  /** Bluetooth zur Bridge geht auf diesem Handy (Android erst ab 12). */
  bleOk: boolean
}

export type SetupStep = 'connect' | 'firmware' | 'pair' | 'transport' | 'done'

/** Schritte der Leiste: Verbindungsweg nur, wenn Bluetooth geht; sonst endet der Ablauf mit Fertig. */
export function setupSteps(bleOk: boolean): SetupStep[] {
  return bleOk ? ['connect', 'firmware', 'pair', 'transport'] : ['connect', 'firmware', 'pair', 'done']
}

/** Erster offener Schritt (Knopf der Karte, „Jetzt einrichten“). */
export function firstOpenStep(f: SetupFacts): SetupStep {
  if (!f.connected && !f.paired) return 'connect'
  if (f.firmware === 'old' || (f.firmware === 'unknown' && !f.paired)) return f.connected ? 'firmware' : 'connect'
  if (!f.paired) return 'pair'
  return f.bleOk ? 'transport' : 'done'
}

/**
 * Wo der Ablauf beginnt, wenn ein Schritt gewünscht ist (Firmware-Zeile: „firmware“, Koppeln: „pair“). Ohne Verbindung
 * ist die Firmware unbekannt: immer erst verbinden. Koppeln mit alter Firmware: erst die Firmware. Verbinden, obwohl
 * schon verbunden: gleich weiter zur Firmware.
 */
export function startStep(f: SetupFacts, at?: SetupStep): SetupStep {
  let step = at ?? firstOpenStep(f)
  if (step === 'transport' || step === 'done') return f.bleOk ? step : 'done'
  if (!f.connected) return 'connect'
  if (step === 'connect') step = 'firmware'
  if (step === 'pair' && f.firmware !== 'ok') step = 'firmware'
  return step
}

export function nextStep(step: SetupStep, bleOk: boolean): SetupStep {
  if (step === 'connect') return 'firmware'
  if (step === 'firmware') return 'pair'
  if (step === 'pair') return bleOk ? 'transport' : 'done'
  return 'done'
}

/** Einrichtung offen = keine gültige Kopplung, die „eingerichtet“ heißt (setupPaired; gekoppelt geht nur mit 0.6.0). */
export function setupOpen(paired: boolean): boolean {
  return !paired
}

/**
 * Gilt die Bridge als eingerichtet? Nur eine gültige eigene Kopplung oder eine gültige Kopplung der zuletzt genutzten
 * Bridge (Liste nach letzter Nutzung, die erste). Eine fremde oder abgelaufene Gast-Kopplung (Fahrzeug-Bridge,
 * geliehene) zählt nicht: Die eigene Bridge kann dann noch die alte Firmware haben (Review Build 43).
 */
export function setupPaired(byRecency: readonly { temp: boolean; usable: boolean }[]): boolean {
  if (byRecency.some((p) => !p.temp && p.usable)) return true
  return byRecency[0]?.usable === true
}

/** Starthinweis fällig: bisheriger Nutzer, Hinweis noch nicht gesehen, die App tippt über eine Bridge. */
export function hintDue(o: { hints: readonly string[]; thisDevice: boolean }): boolean {
  return !o.thisDevice && usedBefore(o.hints) && !o.hints.includes(SETUP_HINT_ID)
}

/** Karte „Neu in 3.0“ auf der Seite Bridge: bisheriger Nutzer, noch nicht mit „Verstanden“ (oder Fertig) bestätigt, die
 *  App tippt über eine Bridge (nicht „Dieses Gerät“). */
export function cardDue(o: { hints: readonly string[]; thisDevice: boolean }): boolean {
  return !o.thisDevice && usedBefore(o.hints) && !o.hints.includes(SETUP_CARD_ID)
}

/** Erinnerung nach „Später“: Hinweis gesehen, Einrichtung offen, Karte nicht bestätigt, die App tippt über eine Bridge. */
export function reminderActive(o: { hints: readonly string[]; paired: boolean; thisDevice: boolean }): boolean {
  return !o.thisDevice && usedBefore(o.hints) && o.hints.includes(SETUP_HINT_ID) && setupOpen(o.paired) && !o.hints.includes(SETUP_CARD_ID)
}

/**
 * Bluetooth-Kachel: Geht Bluetooth auf dem Handy nicht, tut sie nichts. Ist die Firmware als alt bekannt, immer erklären
 * (dort gibt es kein Bluetooth, auch wenn das Handy anderswo gekoppelt ist). Eingerichtet oder Firmware 0.6.0 bekannt:
 * wie bisher umstellen (ohne Kopplung bietet das Verbinden-Fenster „Für diese Schicht koppeln“ an). Unbekannte Firmware
 * ohne Kopplung: erklären, was fehlt, statt still in einen Zustand umzustellen, in dem die App die Bridge nie findet.
 */
export function bleTileAction(o: { bleOk: boolean; paired: boolean; firmware: FirmwareState }): 'none' | 'switch' | 'explain' {
  if (!o.bleOk) return 'none'
  if (o.firmware === 'old') return 'explain'
  if (o.paired || o.firmware === 'ok') return 'switch'
  return 'explain'
}

/** Verbindungsweg im Ablauf: WLAN vorgewählt, Bluetooth nur, wenn der Ablauf über die Bluetooth-Kachel begann. */
export function preselectedTransport(o: { bleOk: boolean; wantBle: boolean }): 'wlan' | 'ble' {
  return o.bleOk && o.wantBle ? 'ble' : 'wlan'
}
