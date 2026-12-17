// settingsRepository.ts — SettingsRepository über einen KeyValueAdapter.
// Speichert AUSSCHLIESSLICH die bekannten AppSettings-Felder (Sanitize) — nie
// Protokolle, Bausteine oder Patientendaten. Frei von Capacitor → pur testbar.
import { DEFAULT_SETTINGS, type AppSettings, type KeyValueAdapter, type SettingsRepository } from './types.ts'
import { SCANNER_MODES, type ScannerMode } from '../medplan/scannerMode.ts'
import { normalizeScanZoomMap } from '../medplan/scanZoom.ts'
import { normalizeHapticsLevel } from '../shell/hapticsRules.ts'

export const SETTINGS_KEY = 'app.settings'

/** Nur die bekannten Felder übernehmen — defensiv gegen Fremddaten. */
function sanitize(s: Partial<AppSettings> | null | undefined): AppSettings {
  const t = s?.theme
  const url = s?.picoBaseUrl
  return {
    defaultOs: typeof s?.defaultOs === 'string' ? s.defaultOs : DEFAULT_SETTINGS.defaultOs,
    theme: t === 'light' || t === 'dark' || t === 'system' ? t : DEFAULT_SETTINGS.theme,
    lastSelectedProtocolId: typeof s?.lastSelectedProtocolId === 'string' ? s.lastSelectedProtocolId : null,
    defaultProtocolId: typeof s?.defaultProtocolId === 'string' ? s.defaultProtocolId : null,
    privacyNoticeAccepted: s?.privacyNoticeAccepted === true,
    // nur http(s)-URLs; sonst Default (keine Patientendaten/Secrets erlaubt).
    picoBaseUrl: typeof url === 'string' && /^https?:\/\//.test(url) ? url : DEFAULT_SETTINGS.picoBaseUrl,
    // Nur „ble“ ist eine bewusste Wahl; alles andere (auch Bestandsnutzer ohne Wert) bleibt beim WLAN.
    bridgeTransport: s?.bridgeTransport === 'ble' ? 'ble' : 'wlan',
    bleDeviceId: typeof s?.bleDeviceId === 'string' && s.bleDeviceId.length <= 64 ? s.bleDeviceId : null,
    bleDeviceName: typeof s?.bleDeviceName === 'string' ? s.bleDeviceName.slice(0, 40) : '',
    // Es gibt nur noch das Design „resqdocs“. Ein gespeichertes „classic“ (frühere Auswahl, alte Sicherung)
    // wird damit beim Laden umgestellt; hell/dunkel/System bleibt, wie es gewählt war.
    themeFamily: DEFAULT_SETTINGS.themeFamily,
    dismissedHints: Array.isArray(s?.dismissedHints)
      ? s.dismissedHints.filter((x): x is string => typeof x === 'string').slice(0, 200)
      : DEFAULT_SETTINGS.dismissedHints,
    headingPattern: typeof s?.headingPattern === 'string' && s.headingPattern.includes('{titel}')
      ? s.headingPattern : DEFAULT_SETTINGS.headingPattern,
    headingFill: typeof s?.headingFill === 'string' ? s.headingFill.slice(0, 1) : DEFAULT_SETTINGS.headingFill,
    headingWidth: Number.isFinite(Number(s?.headingWidth)) && Number(s?.headingWidth) > 0
      ? Math.min(200, Math.round(Number(s?.headingWidth))) : DEFAULT_SETTINGS.headingWidth,
    pznAutoCheck: s?.pznAutoCheck === true,
    // Default an: auch Bestandsnutzer ohne gespeicherten Wert bekommen den Hinweis; nur ein
    // bewusstes Abschalten (false) bleibt erhalten.
    appUpdateCheck: s?.appUpdateCheck !== false,
    scannerMode: SCANNER_MODES.includes(s?.scannerMode as ScannerMode)
      ? (s!.scannerMode as ScannerMode) : DEFAULT_SETTINGS.scannerMode,
    scannerDiagnostics: s?.scannerDiagnostics === true,
    // Gemerkter Scanner-Zoom je Scan-Art: alte Stände ohne Feld und Unbrauchbares -> leer (Start-Zoom wie bisher).
    scannerZoom: normalizeScanZoomMap(s?.scannerZoom),
    // TTL des temporaeren Einsatzentwurfs: nur 1–5 ganze Stunden, sonst Default 3.
    caseDraftTtlHours: Number.isFinite(Number(s?.caseDraftTtlHours))
      ? Math.max(1, Math.min(5, Math.round(Number(s?.caseDraftTtlHours))))
      : DEFAULT_SETTINGS.caseDraftTtlHours,
    // Tippgeschwindigkeit (delayMs an die Bridge): nur 10–55 ms wie der Regler, sonst Standard 45.
    // Altwerte darueber (z. B. der fruehere Standard 60) werden zu 55, damit Anzeige und Gesendetes passen.
    typingDelayMs: Number.isFinite(Number(s?.typingDelayMs))
      ? Math.max(10, Math.min(55, Math.round(Number(s?.typingDelayMs))))
      : DEFAULT_SETTINGS.typingDelayMs,
    // Haptik: nur die Stufen 0 bis 3 des Reglers; fehlt der Wert (alter Speicherstand, alte Sicherung) oder ist
    // er ungültig, gilt der Standard „Normal“.
    hapticsLevel: normalizeHapticsLevel(s?.hapticsLevel),
    // Suchfeld langer Auswahllisten: nur „oben“ ist eine bewusste Abweichung, alles andere gilt als Standard „unten“.
    optionSearchPosition: s?.optionSearchPosition === 'top' ? 'top' : 'bottom',
    // Fehlerprotokoll: nur ein bewusstes true schaltet ein (alte Stände und Unbekanntes: aus). Die zweite Stufe gilt nur
    // zusammen mit der ersten. Aufbewahrung nur aus der Auswahl, sonst Standard 7 Tage.
    diagLog: s?.diagLog === true,
    diagLogExtended: s?.diagLog === true && s?.diagLogExtended === true,
    diagRetentionDays: [1, 3, 7, 30].includes(Number(s?.diagRetentionDays)) ? Number(s?.diagRetentionDays) : DEFAULT_SETTINGS.diagRetentionDays,
  }
}

export function createSettingsRepository(adapter: KeyValueAdapter): SettingsRepository {
  return {
    async loadSettings() {
      const raw = await adapter.get(SETTINGS_KEY)
      if (!raw) return { ...DEFAULT_SETTINGS }
      try {
        return sanitize(JSON.parse(raw) as Partial<AppSettings>)
      } catch {
        return { ...DEFAULT_SETTINGS }
      }
    },
    async saveSettings(settings) {
      await adapter.set(SETTINGS_KEY, JSON.stringify(sanitize(settings)))
    },
    async resetSettings() {
      await adapter.remove(SETTINGS_KEY)
    },
  }
}
