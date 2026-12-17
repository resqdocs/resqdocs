// bleSearchError.ts — Fehler von „Bridge suchen“ (Bluetooth) zuordnen (rein, testbar).
//
// Das Plugin meldet nur Texte (Android/iOS unterschiedlich). Je Grund eine eigene Meldung (terms.ts); der Hinweis
// „anderes Handy verbunden?“ nur, wenn wirklich nichts gefunden wurde. Bricht der Nutzer die Systemauswahl ab, prüft
// bleLink.ts mit einer kurzen Suche, ob überhaupt eine Bridge sichtbar war (das Auswahlfenster zeigt bei leerer
// Liste nur „Keine Geräte gefunden“, abbrechen sieht dann gleich aus wie ein bewusster Abbruch).

export type BleSearchFailure = 'notFound' | 'cancelled' | 'off' | 'permission' | 'unsupported' | 'error'

export function classifyBleSearchError(message: string): BleSearchFailure {
  const m = message.toLowerCase()
  if (/permission|unauthori[sz]ed|denied/.test(m)) return 'permission'
  if (/not enabled|powered off|disabled|is off/.test(m)) return 'off'
  if (/unsupported|not supported/.test(m)) return 'unsupported'
  if (/no device found|device not found/.test(m)) return 'notFound'
  if (/cancel/.test(m)) return 'cancelled'
  return 'error'
}

/** Fehler mit Grund, damit die Oberfläche die passende Meldung zeigt. */
export class BleSearchError extends Error {
  readonly reason: BleSearchFailure
  constructor(reason: BleSearchFailure, detail = '') {
    super(detail || reason)
    this.name = 'BleSearchError'
    this.reason = reason
  }
}

/** Meldung je Grund (Texte aus terms.ts, hier nur die Zuordnung). */
export function bleSearchMessage(
  reason: BleSearchFailure,
  t: { bleNotFound: string; bleSearchCancelled: string; bleSearchOff: string; bleSearchPermission: string; bleSearchUnsupported: string; bleSearchError: string },
): string {
  switch (reason) {
    case 'notFound': return t.bleNotFound
    case 'cancelled': return t.bleSearchCancelled
    case 'off': return t.bleSearchOff
    case 'permission': return t.bleSearchPermission
    case 'unsupported': return t.bleSearchUnsupported
    default: return t.bleSearchError
  }
}
