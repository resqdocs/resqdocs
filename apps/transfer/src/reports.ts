// Fehlerberichte („Fehler melden“ in der App). Die App verschlüsselt den Bericht mit dem öffentlichen Schlüssel
// des Empfängers (packages/shared/bugReportCrypto.ts); der Dienst prüft nur die FORM des Umschlags und legt ihn als
// Datei ab. Er sieht nie Klartext und hat keinen Schlüssel. Gespeichert wird je Bericht genau
// `{received, envelope}`: keine IP, kein User-Agent, keine Kopfzeilen. Es gibt keinen Lese-Endpunkt; abgeholt
// wird außerhalb des Dienstes direkt aus dem Datenverzeichnis.
import { mkdirSync, readdirSync, statSync, statfsSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { newId } from './ids.ts'

export const REPORT_ALG = 'ECDH-P256/HKDF-SHA256/AES-256-GCM'
/** Obergrenze des Anfrage-Bodys. */
export const MAX_REPORT_BODY_BYTES = 512 * 1024
/** Obergrenze des Chiffrats (dekodiert). */
export const MAX_REPORT_CT_BYTES = 480 * 1024
export const DEFAULT_REPORTS_PER_DAY = 200
export const DEFAULT_MAX_REPORT_FILES = 2000
export const DEFAULT_MAX_REPORT_BYTES = 100 * 1024 * 1024
/** Mindestens so viel muss auf dem Datenträger frei bleiben, sonst 507 (Berichte dürfen den Dienst nicht füllen). */
export const DEFAULT_REPORTS_MIN_FREE_BYTES = 1024 * 1024 * 1024
export const DEFAULT_REPORT_RETENTION_DAYS = 90

const DAY_MS = 86_400_000
const FILE = /^([A-Za-z0-9]{12})\.json$/

export interface ReportEnvelope {
  v: 1
  alg: typeof REPORT_ALG
  epk: string
  salt: string
  iv: string
  ct: string
}

/** Länge der dekodierten Bytes eines strikten base64-Strings (Standard-Alphabet, mit Auffüllung), sonst -1. */
export function base64Length(s: unknown): number {
  if (typeof s !== 'string' || s.length === 0 || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return -1
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  return (s.length / 4) * 3 - pad
}

/** Umschlag prüfen und NUR die bekannten Felder übernehmen (nichts anderes landet auf der Platte). null = ungültig. */
export function parseEnvelope(value: unknown): ReportEnvelope | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const e = value as Record<string, unknown>
  if (e.v !== 1 || e.alg !== REPORT_ALG) return null
  if (base64Length(e.epk) !== 65 || base64Length(e.salt) !== 16 || base64Length(e.iv) !== 12) return null
  // Unkomprimierter EC-Punkt beginnt mit 0x04 (base64 des ersten Bytes 0x04 beginnt mit „B“).
  if (!(e.epk as string).startsWith('B')) return null
  const ct = base64Length(e.ct)
  // Mindestens der 16-Byte-GCM-Tag plus ein Byte Inhalt.
  if (ct < 17 || ct > MAX_REPORT_CT_BYTES) return null
  return { v: 1, alg: REPORT_ALG, epk: e.epk as string, salt: e.salt as string, iv: e.iv as string, ct: e.ct as string }
}

/** Tageslimit aller Berichte erreicht (rollierend über 24 h) -> 429. */
export class ReportQuotaError extends Error {}
/** Anzahl- oder Speichergrenze erreicht oder zu wenig Platz auf dem Datenträger -> 507. */
export class ReportStoreFullError extends Error {}

export interface ReportStoreOptions {
  now?: () => number
  perDay?: number
  maxFiles?: number
  maxTotalBytes?: number
  retentionDays?: number
  /** Mindestens frei auf dem Datenträger (Standard DEFAULT_REPORTS_MIN_FREE_BYTES). */
  minFreeBytes?: number
  /** Freier Platz im Verzeichnis in Bytes (Standard: fs.statfsSync; Tests setzen eigene Werte). null = unbekannt. */
  freeBytes?: (dir: string) => number | null
}

/** Freier Platz für normale Nutzer (bavail) laut statfs; null, wenn das System es nicht liefert. */
export function statfsFreeBytes(dir: string): number | null {
  try {
    const st = statfsSync(dir)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    return null
  }
}

export function createReportStore(dir: string, opts: ReportStoreOptions = {}) {
  const now = opts.now ?? (() => Date.now())
  const perDay = opts.perDay ?? DEFAULT_REPORTS_PER_DAY
  const maxFiles = opts.maxFiles ?? DEFAULT_MAX_REPORT_FILES
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_REPORT_BYTES
  const retentionMs = (opts.retentionDays ?? DEFAULT_REPORT_RETENTION_DAYS) * DAY_MS
  const minFreeBytes = opts.minFreeBytes ?? DEFAULT_REPORTS_MIN_FREE_BYTES
  const freeBytes = opts.freeBytes ?? statfsFreeBytes
  mkdirSync(dir, { recursive: true, mode: 0o700 })

  // Verzeichnis-Index (id -> Größe, Eingang). Wird beim Start und bei jedem sweep() neu eingelesen, damit von außen
  // gelöschte Berichte (Abholen per SSH) spätestens nach einem Zyklus nicht mehr mitzählen.
  let index = new Map<string, { bytes: number; at: number }>()
  const rescan = (): void => {
    const next = new Map<string, { bytes: number; at: number }>()
    for (const name of readdirSync(dir)) {
      const m = FILE.exec(name)
      if (!m) continue
      try {
        const st = statSync(join(dir, name))
        next.set(m[1], { bytes: st.size, at: st.mtimeMs })
      } catch {
        /* inzwischen gelöscht */
      }
    }
    index = next
  }
  rescan()

  const api = {
    /** Umschlag ablegen; liefert die neue id. Wirft ReportQuotaError oder ReportStoreFullError. */
    put(envelope: ReportEnvelope): string {
      const t = now()
      let today = 0
      let total = 0
      for (const r of index.values()) {
        if (r.at > t - DAY_MS) today++
        total += r.bytes
      }
      if (today >= perDay) throw new ReportQuotaError()
      const body = JSON.stringify({ received: new Date(t).toISOString(), envelope })
      const bytes = Buffer.byteLength(body)
      if (index.size >= maxFiles || total + bytes > maxTotalBytes) throw new ReportStoreFullError()
      // Vor dem Schreiben: Datenträger mit Puffer (unbekannt = nicht blockieren, die übrigen Grenzen gelten weiter).
      const free = freeBytes(dir)
      if (free !== null && free - bytes < minFreeBytes) throw new ReportStoreFullError()
      let id = newId()
      while (index.has(id)) id = newId()
      // Erst unter Hilfsnamen schreiben, dann umbenennen: wer abholt, sieht nie eine halbe Datei.
      const tmp = join(dir, `.${id}.tmp`)
      writeFileSync(tmp, body, { mode: 0o600 })
      renameSync(tmp, join(dir, `${id}.json`))
      index.set(id, { bytes, at: t })
      return id
    },

    /** Berichte älter als die Aufbewahrungsfrist löschen, Index neu einlesen. Gibt die Zahl gelöschter zurück. */
    sweep(): number {
      rescan()
      const limit = now() - retentionMs
      let n = 0
      for (const [id, r] of index) {
        if (r.at > limit) continue
        try {
          unlinkSync(join(dir, `${id}.json`))
          n++
        } catch {
          /* schon weg */
        }
        index.delete(id)
      }
      // Liegengebliebene Hilfsdateien (Abbruch zwischen Schreiben und Umbenennen) ebenfalls entfernen.
      for (const name of readdirSync(dir)) if (name.endsWith('.tmp')) try { unlinkSync(join(dir, name)) } catch { /* egal */ }
      return n
    },

    /** Nur für Tests/Diagnose. */
    count(): number {
      return index.size
    },
  }
  return api
}

export type ReportStore = ReturnType<typeof createReportStore>
