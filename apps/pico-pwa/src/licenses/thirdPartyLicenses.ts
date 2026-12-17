// Drittanbieter-Lizenzen: Daten laden und für die Seite aufbereiten. Die Datei entsteht beim Build
// (scripts/licenses/vite-plugin.mjs) und liegt gzip-gepackt im Bundle; geladen wird erst beim Öffnen der Seite, ohne Netz.
import { gunzipToString, isGzip } from '../utils/gzip.ts'

export const LICENSES_FILE = 'third-party-licenses.bin'

export interface LicenseEntry {
  name: string
  version: string
  /** SPDX-Ausdruck oder LicenseRef-… */
  license: string
  copyright: string[]
  /** Kennungen in `texts` des Datensatzes (gleiche Texte nur einmal abgelegt). */
  texts: string[]
  url?: string
  via?: string
  note?: string
}

export type GroupId = 'app' | 'ios' | 'android' | 'firmware'

export interface LicenseData {
  groups: Record<GroupId, LicenseEntry[]>
  texts: Record<string, string>
}

/** Gruppen in der Reihenfolge der Seite: App, die eigene Plattform (im Browser beide), Bridge-Firmware. */
export function groupsFor(platform: string): GroupId[] {
  const native: GroupId[] = platform === 'ios' ? ['ios'] : platform === 'android' ? ['android'] : ['ios', 'android']
  return ['app', ...native, 'firmware']
}

/** Lesbarer Lizenzname: SPDX-Kennungen bleiben, eigene Kennungen (LicenseRef-…) laut Liste. */
export function licenseLabel(license: string, names: Record<string, string>): string {
  return license.replace(/LicenseRef-[\w.-]+/g, (id) => names[id] ?? id)
}

/** Einträge, deren Name, Version, Lizenz oder Copyright den Suchtext enthält (ohne Groß-/Kleinschreibung). */
export function filterEntries(entries: LicenseEntry[], query: string, names: Record<string, string>): LicenseEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return entries
  return entries.filter((e) => [e.name, e.version, e.license, licenseLabel(e.license, names), ...e.copyright].some((s) => s.toLowerCase().includes(q)))
}

/** Datensatz aus dem Bundle lesen (gzip; ist er schon entpackt, wird er direkt gelesen). */
export async function loadLicenses(base: string, fetchFn: typeof fetch = fetch): Promise<LicenseData> {
  const res = await fetchFn(`${base}${LICENSES_FILE}`)
  if (!res.ok) throw new Error(`Lizenzliste nicht lesbar (${res.status})`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const text = isGzip(bytes) ? await gunzipToString(bytes) : new TextDecoder().decode(bytes)
  return JSON.parse(text) as LicenseData
}
