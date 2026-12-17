// scanZoom.ts - gemerkter Zoom des nativen Scanners, je Scan-Art (Profil-Kennung aus scanProfiles.ts).
//
// Hat der Nutzer im Scanner selbst gezoomt (Fingergeste oder Regler), meldet der native Teil den Zoom mit dem
// Ergebnis zurueck; die App legt ihn in settings.scannerZoom ab und gibt ihn beim naechsten Oeffnen derselben
// Scan-Art mit (Option rememberedZoom). Der Scanner setzt ihn dann sofort und laesst Start-Zoom und verzoegerten
// Start-Zoom weg. Ohne gemerkten Wert bleibt alles wie bisher.
//
// Einheit: Vielfaches der Hauptlinse (1 = Hauptkamera ohne Zoom, unter 1 = Ultraweitwinkel). Android liefert das
// direkt (CameraX zoomRatio), iOS rechnet videoZoomFactor durch den Umschaltpunkt der Weitwinkellinse. Der native
// Teil klemmt beim Setzen in den Bereich des Geraets. Keine Nutzerdaten, nur eine Zahl je Scan-Art.
import type { ScanProfileId } from './scanProfiles.ts'

/** Gemerkter Zoom je Scan-Art; fehlt eine Kennung, gilt der Start-Zoom des Scanners. */
export type ScanZoomMap = Partial<Record<ScanProfileId, number>>

export const SCAN_PROFILE_IDS: readonly ScanProfileId[] = ['packung', 'medikationsplan', 'qr']

/** Weiter als diese Grenzen geht keine Handykamera; alles ausserhalb gilt als kaputt und wird verworfen. */
const MIN_ZOOM = 0.2
const MAX_ZOOM = 100

/** Gueltiger Zoom (endlich, im groben Bereich, auf zwei Stellen gerundet) oder null. */
export function sanitizeScanZoom(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < MIN_ZOOM || value > MAX_ZOOM) return null
  return Math.round(value * 100) / 100
}

/** Gespeicherten Wert (alter Stand ohne Feld, Fremddaten) in eine saubere Map wandeln: nur bekannte Kennungen. */
export function normalizeScanZoomMap(value: unknown): ScanZoomMap {
  const out: ScanZoomMap = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  const src = value as Record<string, unknown>
  for (const id of SCAN_PROFILE_IDS) {
    const z = sanitizeScanZoom(src[id])
    if (z !== null) out[id] = z
  }
  return out
}

/** Neue Map mit dem Zoom fuer eine Scan-Art (die alte bleibt unveraendert); ungueltiger Zoom aendert nichts. */
export function withScanZoom(map: ScanZoomMap, id: ScanProfileId, zoom: number): ScanZoomMap {
  const z = sanitizeScanZoom(zoom)
  if (z === null) return { ...map }
  return { ...map, [id]: z }
}
