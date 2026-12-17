// authedAdapter.ts — meldet Aufträge an die Bridge an, wenn dieses Handy mit ihr gekoppelt ist (rein, testbar).
//
// Legt sich um einen beliebigen HttpAdapter (WLAN über CapacitorHttp, Bluetooth über bleAdapter):
//   - Offene Pfade (/health, /status, /auth/nonce, /pair*) gehen unverändert durch; mit opts.sign wird auch ein
//     offener Pfad angemeldet (Verwalter koppelt neu und weist sich mit dem alten Schlüssel aus, auch abgelaufen).
//   - Sonst: Bridge erkennen (bridgeId aus GET /status), Kopplung nachschlagen, Nonce holen und den Auftrag mit
//     X-RQ-Auth signieren. Der Body geht dafür als genau der Text raus, der signiert wurde (text/plain, JSON).
//   - Ohne Kopplung (oder bei Firmware ohne Kopplung) geht der Auftrag unverändert durch: Bestandsbridges im
//     WLAN arbeiten wie bisher. Verlangt die Bridge eine Anmeldung, antwortet sie 401; das reicht der Adapter
//     durch (die Oberfläche sagt dann „mit der Bridge koppeln“).
//   - 401 mit neuer Nonce (Bridge neu gestartet oder getauscht): Sitzung neu aufbauen, einmal wiederholen.
//   - 401 "replay" mit gleicher Nonce (App neu gestartet oder Weg gewechselt, die Bridge lief weiter und kennt
//     schon höhere Zähler): hinter dem genannten Zähler fortsetzen, einmal wiederholen. Ohne diesen Schritt
//     wäre das Handy bis zum nächsten Ausstecken der Bridge ausgesperrt.
//   - Abgelaufene Kopplung (Verwalter 365 Tage, Gast 14 h) oder gemerkte Gast-Bridge ohne Schlüssel
//     (bridgePairings.ts): Der Schlüssel wird nicht benutzt; verlangt die Bridge eine Anmeldung, endet der Auftrag
//     ohne Funkkontakt mit 401 { error: "pairing_expired" } (Oberfläche: als Gast neu koppeln bzw. Einstellungen).
//     Verlangt sie keine (ungekoppelte Bestandsbridge), geht er unverändert durch.
//   - Erfolgreich angemeldet: Bridge in „meine Bridges“ nach vorne (touch), Kennungen aus /status nachtragen.
// Kein Logging von Body oder Schlüssel.
import type { HttpAdapter, HttpRequestOptions, HttpResponse } from './picoTypes'
import { authHeader, isOpenPath } from './bridgeAuth.ts'
import { pairingHealth, type PairingStore } from './bridgePairings.ts'

interface Session {
  bridgeId?: string | null // null = Firmware ohne Kopplung
  /** Verlangt die Bridge eine Anmeldung (GET /status pairing.required)? Unbekannt = ja. */
  required?: boolean
  nonce?: string
  ctr: number
}

function parseObj(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'string') {
    try {
      const o = JSON.parse(data)
      return o && typeof o === 'object' ? (o as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
}

/** "http://10.10.10.1/type" -> { base: "http://10.10.10.1", path: "/type" }; auch "ble://<id>/type". */
export function splitUrl(url: string): { base: string; path: string } {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/]*)(\/[^?#]*)?/i.exec(url)
  if (!m) throw new Error('Ungültige Adresse')
  return { base: m[1], path: m[2] || '/' }
}

export interface AuthedOptions {
  /** Kennung des Weges zur Bridge, die /status nicht kennt (Bluetooth: das verbundene Gerät). */
  identity?: () => { bleDeviceId?: string | null }
}

export function createAuthedAdapter(
  inner: HttpAdapter,
  pairings: Pick<PairingStore, 'forBridge' | 'update'> & Partial<Pick<PairingStore, 'touch'>>,
  now: () => number = Date.now,
  o: AuthedOptions = {},
) {
  const sessions = new Map<string, Session>()
  const session = (base: string): Session => {
    let s = sessions.get(base)
    if (!s) sessions.set(base, (s = { ctr: 0 }))
    return s
  }

  function noteStatus(base: string, data: unknown): void {
    const st = parseObj(data)
    if (!st) return
    const s = session(base)
    const id = typeof st.bridgeId === 'string' && st.bridgeId ? st.bridgeId : null
    if (s.bridgeId !== id) { s.nonce = undefined; s.ctr = 0 }
    s.bridgeId = id
    s.required = parseObj(st.pairing)?.required !== false
    // Kennungen der gemerkten Bridge aktuell halten („meine Bridges“: Name nach Umbenennen, BSSID, Bluetooth-Kennung).
    // /status meldet die Adresse des Bridge-WLANs, egal auf welchem Weg gefragt wird.
    if (!id) return
    const ble = o.identity?.().bleDeviceId ?? undefined
    const patch = {
      ...(typeof st.bssid === 'string' && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(st.bssid) ? { bssid: st.bssid } : {}),
      ...(typeof st.name === 'string' && st.name ? { name: st.name } : {}),
      ...(ble ? { bleDeviceId: ble } : {}),
    }
    if (Object.keys(patch).length) void pairings.update(id, patch).catch(() => {})
  }

  async function ensureBridge(base: string, opts: HttpRequestOptions): Promise<Session> {
    const s = session(base)
    if (s.bridgeId === undefined) {
      // passive (ohne Nutzeraktion) gilt auch für diese Hilfsanfragen: über Bluetooth nie verbinden oder wachhalten.
      const res = await inner.get(`${base}/status`, { connectTimeout: opts.connectTimeout, readTimeout: opts.readTimeout, ...(opts.passive ? { passive: true } : {}) })
      if (res.status >= 200 && res.status < 300) noteStatus(base, res.data)
      else s.bridgeId = null
    }
    return s
  }

  async function ensureNonce(base: string, s: Session, opts: HttpRequestOptions): Promise<void> {
    if (s.nonce) return
    const res = await inner.get(`${base}/auth/nonce`, { connectTimeout: opts.connectTimeout, readTimeout: opts.readTimeout, ...(opts.passive ? { passive: true } : {}) })
    const n = parseObj(res.data)?.nonce
    if (typeof n !== 'string' || !n) throw new Error('Bridge liefert keine Anmeldung')
    // Zwei Aufträge können gleichzeitig hier warten: Den Zähler nur bei einer NEUEN Nonce zurücksetzen,
    // sonst bekämen beide denselben Zähler und der zweite würde als Wiederholung abgelehnt.
    if (s.nonce !== n) {
      s.nonce = n
      s.ctr = 0
    }
  }

  async function send(method: 'GET' | 'POST', url: string, body: unknown, opts: HttpRequestOptions = {}): Promise<HttpResponse> {
    const { base, path } = splitUrl(url)
    const plain = (): Promise<HttpResponse> => (method === 'GET' ? inner.get(url, opts) : inner.post(url, body, opts))
    const sign = opts.sign === true
    if (isOpenPath(method, path) && !sign) {
      const res = await plain()
      if (method === 'GET' && path === '/status' && res.status >= 200 && res.status < 300) noteStatus(base, res.data)
      return res
    }
    try {
      for (let attempt = 0; ; attempt++) {
        const s = await ensureBridge(base, opts)
        const entry = s.bridgeId ? await pairings.forBridge(s.bridgeId) : null
        // Ein gemerkter Eintrag ohne benutzbaren Schlüssel (abgelaufen, Gast nur noch mit Kennung) zählt wie keine
        // Kopplung, wenn die Bridge keine Anmeldung verlangt; sonst „abgelaufen“ ohne Funkkontakt (unten).
        const usable = !!entry?.key && !!entry.pairing.phoneId && (sign || pairingHealth(entry.pairing, now()).state !== 'expired')
        if (entry && !usable && s.required !== false) return { status: 401, data: { error: 'pairing_expired' } }
        const pairing = usable ? { phoneId: entry!.pairing.phoneId!, key: entry!.key!, bridgeId: entry!.pairing.bridgeId } : null
        if (!pairing) {
          const res = await plain()
          // Ohne Anmeldung abgelehnt: Unter derselben Adresse (10.10.10.1) antwortet vielleicht eine andere Bridge
          // als die gemerkte (Bridge getauscht, anderes WLAN). Kennung einmal neu erfragen und wiederholen.
          if (res.status === 401 && attempt === 0) {
            s.bridgeId = undefined
            s.nonce = undefined
            s.ctr = 0
            continue
          }
          return res
        }
        await ensureNonce(base, s, opts)
        const text = method === 'GET' ? '' : typeof body === 'string' ? body : JSON.stringify(body ?? {})
        const ctr = ++s.ctr
        const header = await authHeader(pairing, s.nonce!, ctr, Math.floor(now() / 1000), method, path, text)
        const headers = { ...opts.headers, 'X-RQ-Auth': header }
        const res = method === 'GET'
          ? await inner.get(url, { ...opts, headers })
          : await inner.post(url, text, { ...opts, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } })
        // Angemeldet angenommen: diese Bridge ist „zuletzt genutzt“ (Reihenfolge beim Verbinden).
        if (res.status >= 200 && res.status < 300 && !opts.passive) void pairings.touch?.(pairing.bridgeId).catch(() => {})
        if (res.status !== 401 || attempt > 0) return res
        const err = parseObj(res.data)
        const nonce = typeof err?.nonce === 'string' && err.nonce ? err.nonce : undefined
        const top = Number(err?.ctr)
        if (nonce && nonce === s.nonce) {
          // Gleiche Sitzung der Bridge: nur ein schon verbrauchter Zähler lohnt eine Wiederholung (Hinweis "ctr").
          // Alles andere (abgelaufen, unbekannt, falscher Schlüssel) geht sofort durch, damit die Meldung stimmt.
          if (err?.reason !== 'replay' || !Number.isSafeInteger(top) || top < 0) return res
          s.ctr = Math.max(s.ctr, top)
          continue
        }
        // Bridge neu gestartet (neue Nonce) oder eine andere Bridge unter derselben Adresse: neu aufbauen.
        s.bridgeId = undefined
        s.nonce = nonce
        s.ctr = 0
      }
    } catch (e) {
      sessions.delete(base) // Netzfehler: beim nächsten Mal alles neu erfragen
      throw e
    }
  }

  return {
    get: (url: string, opts?: HttpRequestOptions) => send('GET', url, undefined, opts),
    post: (url: string, body: unknown, opts?: HttpRequestOptions) => send('POST', url, body, opts),
    /** Sitzungen vergessen (z. B. nach dem Koppeln oder Wechsel des Wegs). */
    forget: () => sessions.clear(),
  } satisfies HttpAdapter & { forget(): void }
}
