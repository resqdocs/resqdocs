// bleSupport.ts — geht Bluetooth zur Bridge auf diesem Gerät? (rein, testbar)
//
// Android verlangt bis einschließlich Android 11 (API 30) für die Suche nach Bluetooth-Geräten die
// Standortberechtigung. ResQDocs entfernt sie bewusst (Manifest je Build-Typ, Konzept E6): Dort geht die Bridge
// nur über WLAN. Ab Android 12 (API 31) sucht die App mit BLUETOOTH_SCAN „neverForLocation“. iOS: immer.
// sdkInt kommt aus dem eigenen Plugin (ResQBridgeWifi.status); unbekannt (ältere App-Hülle) gilt als möglich.

export const BLE_MIN_ANDROID_SDK = 31

export function bleAvailable(platform: string, sdkInt: number | null | undefined): boolean {
  if (platform !== 'android') return true
  return typeof sdkInt !== 'number' || sdkInt >= BLE_MIN_ANDROID_SDK
}
