// bridgePairings.ts — „Meine Bridges“: die Bridges, die dieses Handy kennt (rein über KeyValueAdapter, testbar).
//
// Ein Eintrag je Bridge (bridgeId = Chip-Kennung aus GET /status, ändert sich beim Umbenennen nicht).
// Rollen wie auf der Bridge (Vorgabe Maintainer 2026-12-08: ein Verwalter je Bridge, dazu Gäste):
//   - Verwalter (temp = false): Ein Handy kann MEHRERE Bridges verwalten; eine neue eigene Kopplung ersetzt keine
//     andere. Gilt PAIRING_MAX_AGE_MS (365 Tage) ab dem Koppeln; neu koppeln ersetzt den Schlüssel dieser Bridge
//     (auf der Bridge ausgewiesen mit dem alten). Ab PAIRING_WARN_MS vor dem Ablauf weist die App darauf hin;
//     abgelaufen wird der Schlüssel nicht mehr benutzt. Bleibt, bis „Verwaltung abgeben“.
//   - Gast (temp = true; Fahrzeug-Bridge, fremde oder geliehene Bridge): Schlüssel gilt GUEST_PAIRING_MS (14 h) nach
//     dem Koppeln. Danach wird nur der Schlüssel verworfen, die Kennung (Name, BSSID, Bluetooth-Kennung, bridgeId)
//     bleibt für die ZWEI zuletzt als Gast genutzten Bridges gemerkt (KNOWN_GUESTS), damit die App sie beim
//     Verbinden vorzieht und das Gast-Koppeln der nächsten Schicht direkt anbieten kann.
// Reihenfolge („zuletzt genutzt zuerst“): lastUsedAt (erfolgreicher angemeldeter Auftrag) bzw. pairedAt.
// Diese Liste ist die eine Quelle für das bevorzugte Verbinden über WLAN und Bluetooth (bridgeWifi.ts, bridgeTransport.ts).
//
// Datenschutz: Eigener Speicherschlüssel, NICHT Teil der App-Einstellungen und nicht in der Sicherung der App
// (backup/backup.ts sichert nur Vorlagen-Material). Die Schlüssel liegen aber in Preferences (preferencesAdapter.ts)
// und damit in den Sicherungen des Systems: iOS sichert die UserDefaults mit (iCloud-/Computer-Backup), Android mit
// android:allowBackup="true" (AndroidManifest.xml) die SharedPreferences (Auto Backup, Gerätewechsel). Nach dem
// Wiederherstellen auf einem anderen Handy kann der Schlüssel also dort wieder auftauchen. Keine Patientendaten.
import type { KeyValueAdapter } from '../storage/types.ts'
import { b64decode } from './bridgeAuth.ts'

export const PAIRINGS_KEY = 'bridge.pairings'
/** Gast: 14 h (eine Schicht mit Überstunden; Vorgabe Maintainer 2026-12-08). EINE Stelle, Firmware: PAIR_GUEST_S. */
export const GUEST_PAIRING_MS = 14 * 60 * 60 * 1000
/** Verwalter: höchstens 365 Tage, dann neu koppeln (Schlüsselhygiene, Firmware Pairing.h). */
export const PAIRING_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000
/** Ab 30 Tage vor dem Ablauf: Hinweis in Einstellungen > Bridge und beim Senden. */
export const PAIRING_WARN_MS = 30 * 24 * 60 * 60 * 1000
/** So viele zuletzt als Gast genutzte Bridges bleiben gemerkt, auch nach Ablauf ihres Schlüssels. */
export const KNOWN_GUESTS = 2
/** Zuletzt genutzt nur so oft speichern (jeder angemeldete Auftrag meldet sich). */
const TOUCH_MIN_MS = 60_000

export type PairingHealth = { state: 'ok' } | { state: 'soon'; daysLeft: number } | { state: 'expired' }

/** Ablaufzeitpunkt (ms) einer Kopplung: Gast expiresAt, Verwalter pairedAt + 365 Tage. */
export function pairingExpiresAt(p: Pick<BridgePairing, 'temp' | 'pairedAt' | 'expiresAt'>): number {
  return p.temp ? (p.expiresAt ?? p.pairedAt + GUEST_PAIRING_MS) : p.pairedAt + PAIRING_MAX_AGE_MS
}

/** Zustand einer Kopplung für Hinweise; Gäste melden nur ok/expired. */
export function pairingHealth(p: Pick<BridgePairing, 'temp' | 'pairedAt' | 'expiresAt'>, now: number): PairingHealth {
  const left = pairingExpiresAt(p) - now
  if (left <= 0) return { state: 'expired' }
  if (!p.temp && left <= PAIRING_WARN_MS) return { state: 'soon', daysLeft: Math.max(1, Math.ceil(left / 86_400_000)) }
  return { state: 'ok' }
}

export interface BridgePairing {
  bridgeId: string
  /** 8 Hex-Zeichen, von der Bridge vergeben; fehlt bei einem Gast, dessen Schlüssel abgelaufen ist */
  phoneId?: string
  /** 32 Byte, Base64; fehlt bei einem Gast, dessen Schlüssel abgelaufen ist (nur die Kennung bleibt gemerkt) */
  keyB64?: string
  /** Name der Bridge (= WLAN-Name), z. B. "ResQDocs-RTW-1"; folgt dem Umbenennen über GET /status */
  name: string
  bssid?: string
  bleDeviceId?: string
  temp: boolean
  // pairedAt: Handyzeit beim Koppeln in ms, auf ganze Sekunden (= createdTs der Bridge × 1000).
  pairedAt: number
  expiresAt?: number
  /** Zuletzt erfolgreich benutzt (ms); bestimmt die Reihenfolge beim Verbinden. */
  lastUsedAt?: number
}

/** Hat der Eintrag einen benutzbaren Schlüssel (vorhanden und nicht abgelaufen)? */
export function hasUsableKey(p: BridgePairing, now: number): boolean {
  return !!p.keyB64 && !!p.phoneId && pairingHealth(p, now).state !== 'expired'
}

export const recency = (p: BridgePairing): number => p.lastUsedAt ?? p.pairedAt

function valid(p: unknown): p is BridgePairing {
  if (!p || typeof p !== 'object') return false
  const r = p as Record<string, unknown>
  if (typeof r.bridgeId !== 'string' || r.bridgeId.length === 0 || typeof r.name !== 'string' || typeof r.temp !== 'boolean' || typeof r.pairedAt !== 'number') return false
  const keyed = typeof r.phoneId === 'string' && /^[0-9a-f]{8}$/.test(r.phoneId) && typeof r.keyB64 === 'string'
  // Ein Verwalter hat immer einen Schlüssel; ein Gast darf ohne (nur gemerkte Kennung).
  if (!r.temp && !keyed) return false
  if (r.phoneId !== undefined || r.keyB64 !== undefined) return keyed
  return true
}

/**
 * Was gemerkt bleibt: alle verwalteten Bridges; Gäste mit gültigem Schlüssel; abgelaufene Gäste nur ohne Schlüssel
 * und nur, solange sie zu den KNOWN_GUESTS zuletzt genutzten Gast-Bridges gehören. Sortiert: zuletzt genutzt zuerst.
 */
export function normalizePairings(list: BridgePairing[], now: number): BridgePairing[] {
  const sorted = [...list].sort((a, b) => recency(b) - recency(a))
  let guestRank = 0
  const out: BridgePairing[] = []
  for (const p of sorted) {
    if (!p.temp) {
      out.push(p)
      continue
    }
    const rank = guestRank++
    const expired = (p.expiresAt ?? p.pairedAt + GUEST_PAIRING_MS) <= now
    if (!expired && p.keyB64) {
      out.push(p)
      continue
    }
    if (rank >= KNOWN_GUESTS) continue
    const { phoneId: _phoneId, keyB64: _keyB64, ...identity } = p
    out.push(identity)
  }
  return out
}

export function createPairingStore(kv: KeyValueAdapter, now: () => number = Date.now) {
  let cache: BridgePairing[] | null = null
  // Schreibvorgänge nacheinander: Jeder liest den Stand des vorigen (sonst verliert ein gleichzeitiges
  // update() nach einem /status eine eben gespeicherte Kopplung).
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn)
    queue = run.catch(() => {})
    return run
  }

  async function raw(): Promise<BridgePairing[]> {
    if (!cache) {
      let list: unknown = []
      try {
        list = JSON.parse((await kv.get(PAIRINGS_KEY)) ?? '[]')
      } catch {
        list = []
      }
      cache = Array.isArray(list) ? list.filter(valid) : []
    }
    return normalizePairings(cache, now())
  }

  async function write(list: BridgePairing[]): Promise<void> {
    const kept = normalizePairings(list, now())
    await kv.set(PAIRINGS_KEY, JSON.stringify(kept))
    cache = kept
  }

  return {
    /** „Meine Bridges“: alle verwalteten und die gemerkten Gast-Bridges, zuletzt genutzt zuerst. */
    all: raw,
    /** Nur die verwalteten Bridges (auch abgelaufene, für den Hinweis), zuletzt genutzt zuerst. */
    async admins(): Promise<BridgePairing[]> {
      return (await raw()).filter((p) => !p.temp)
    },
    /**
     * Eintrag für diese Bridge (auch abgelaufen oder ohne Schlüssel; der Aufrufer prüft hasUsableKey und benutzt
     * einen abgelaufenen Schlüssel nicht, kann aber „abgelaufen“ melden). key = null: kein Schlüssel gemerkt.
     */
    async forBridge(bridgeId: string): Promise<{ pairing: BridgePairing; key: Uint8Array | null } | null> {
      const p = (await raw()).find((x) => x.bridgeId === bridgeId)
      if (!p) return null
      return { pairing: p, key: p.keyB64 ? b64decode(p.keyB64) : null }
    },
    /**
     * Neue Kopplung speichern; ersetzt den Eintrag derselben Bridge, nie eine andere (auch keine andere verwaltete).
     * Ein Gast überschreibt nie die Verwalter-Kopplung derselben Bridge: Der Verwalter-Schlüssel ginge verloren,
     * die Bridge führte das Handy weiter als Verwalter.
     */
    save(p: BridgePairing): Promise<void> {
      return serial(async () => {
        const list = await raw()
        if (p.temp && list.some((x) => x.bridgeId === p.bridgeId && !x.temp)) throw new Error('Das ist die eigene Bridge dieses Handys')
        const old = list.find((x) => x.bridgeId === p.bridgeId)
        const rest = list.filter((x) => x.bridgeId !== p.bridgeId)
        // Gast: 14 h ab der Handy-Zeit beim Koppeln (wie die Bridge), nicht ab dem Speichern.
        const entry: BridgePairing = {
          ...p,
          // Kennungen einer schon gemerkten Bridge übernehmen, wenn die neue Kopplung sie (noch) nicht kennt.
          bssid: p.bssid ?? old?.bssid,
          bleDeviceId: p.bleDeviceId ?? old?.bleDeviceId,
          expiresAt: p.temp ? (p.expiresAt ?? p.pairedAt + GUEST_PAIRING_MS) : undefined,
          lastUsedAt: Math.max(p.lastUsedAt ?? 0, p.pairedAt, now()),
        }
        if (entry.bssid === undefined) delete entry.bssid
        if (entry.bleDeviceId === undefined) delete entry.bleDeviceId
        if (entry.expiresAt === undefined) delete entry.expiresAt
        await write([...rest, entry])
      })
    },
    /** Kennungen nachtragen (Name nach Umbenennen, BSSID, Bluetooth-Kennung). Schreibt nur bei Änderung. */
    update(bridgeId: string, patch: Partial<Pick<BridgePairing, 'name' | 'bssid' | 'bleDeviceId'>>): Promise<void> {
      return serial(async () => {
        const list = await raw()
        const j = list.findIndex((x) => x.bridgeId === bridgeId)
        if (j < 0) return
        const cur = list[j]
        const changed = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => patch[k] !== undefined && cur[k] !== patch[k])
        if (!changed) return
        const next = [...list]
        const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
        next[j] = { ...cur, ...clean }
        await write(next)
      })
    },
    /** Erfolgreich benutzt: nach vorne in der Reihenfolge (höchstens einmal je Minute gespeichert). */
    touch(bridgeId: string): Promise<void> {
      return serial(async () => {
        const list = await raw()
        const j = list.findIndex((x) => x.bridgeId === bridgeId)
        const t = now()
        if (j < 0 || t - recency(list[j]) < TOUCH_MIN_MS) return
        const next = [...list]
        next[j] = { ...list[j], lastUsedAt: t }
        await write(next)
      })
    },
    remove(bridgeId: string): Promise<void> {
      return serial(async () => write((await raw()).filter((x) => x.bridgeId !== bridgeId)))
    },
  }
}

export type PairingStore = ReturnType<typeof createPairingStore>
