// bridgePolling.ts — Wann die App die Bridge im Hintergrund abfragt (rein, node-testbar).
// Maintainer 2026-12-15 (Akku): Über WLAN nur im Einsatz und in den Einstellungen. Vorher lief die Abfrage in jedem Tab
// alle paar Sekunden weiter, auch wenn keine Bridge da war (Fehlerbericht LUcTHjETdS28: rund 400 Versuche in einer
// Stunde). Bluetooth regelt seine Suche selbst (startMonitorWatch: Einsatz und Bridge-Seite).

/** Läuft die Hintergrund-Abfrage gerade? Nur bei sichtbarer App; WLAN nur im Einsatz und in den Einstellungen. */
export function backgroundCheckWanted(o: { visible: boolean; ble: boolean; tab: string }): boolean {
  if (!o.visible) return false
  return o.ble || o.tab === 'einsatz' || o.tab === 'einstellungen'
}

/** Abstand der Hintergrund-Abfrage, solange die Bridge nicht erreichbar ist (Maintainer 2026-12-15, Akku): in der ersten
 *  Minute alle 5 s, bis 5 Minuten alle 15 s, danach alle 30 s. Wieder von vorn nach einer gefundenen Bridge, einer
 *  angeforderten Prüfung (Senden, Verbinden) und beim Wechsel in den Einsatz, in die Einstellungen oder zurück in die App. */
export function disconnectedPollDelay(missingForMs: number): number {
  if (missingForMs < 60_000) return 5_000
  if (missingForMs < 300_000) return 15_000
  return 30_000
}
