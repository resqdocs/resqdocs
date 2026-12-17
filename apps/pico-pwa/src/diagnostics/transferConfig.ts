// transferConfig.ts — Einstellungen des Transfer-Clients der App (Teilen und Empfangen von Vorlagen und Bausteinen).
//
// Basis-Adresse wie bisher: VITE_TRANSFER_URL des Builds, sonst der Standard-Dienst. Dazu ein fetch, das ins
// Fehlerprotokoll nur Methode, Pfad OHNE Kennung (/v1/blob, /v1/short), HTTP-Status und Dauer schreibt: nie die
// Adresse mit Kennung, nie den Schlüssel (der steht ohnehin nur im Fragment und geht nie an den Server), nie Inhalte.
import type { TransferConfig } from '@resqdocs/protocol-core/transferClient'
import { diagLog, errorCode } from './diag'

/** Pfad auf die ersten zwei Teile kürzen: /v1/blob/AbC123 -> /v1/blob. */
export function transferPathCode(url: string): string {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean).slice(0, 2)
    const path = '/' + parts.join('/')
    return /^\/[a-z0-9]{1,8}(\/[a-z]{1,16})?$/.test(path) ? path : '/other'
  } catch {
    return '/other'
  }
}

const loggingFetch: typeof fetch = async (input, init) => {
  const started = Date.now()
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = (init?.method ?? 'GET').toUpperCase().slice(0, 8)
  const path = transferPathCode(url)
  try {
    const res = await fetch(input, init)
    diagLog('transfer', 'request', { method, path, status: res.status, ms: Date.now() - started }, { lvl: res.ok ? 'info' : 'warn' })
    return res
  } catch (e) {
    diagLog('transfer', 'request', { method, path, status: 0, code: errorCode(e), ms: Date.now() - started }, { lvl: 'warn' })
    throw e
  }
}

const base = import.meta.env.VITE_TRANSFER_URL as string | undefined

/** Für useTransferShare, useShortLink, shareTransfer und openTransfer. */
export const appTransferConfig: TransferConfig = base ? { baseUrl: base, fetchImpl: loggingFetch } : { fetchImpl: loggingFetch }
