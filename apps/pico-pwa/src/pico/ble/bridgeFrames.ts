// bridgeFrames.ts — Rahmen und Umschlag fuer die Bluetooth-Verbindung zur Bridge (rein, testbar).
//
// Gegenstueck: firmware/bridge/bridge_s2/TunnelFrame.h. Format:
//   Byte 0  Flags: 0x01 erster Rahmen, 0x02 letzter Rahmen
//   Byte 1  Laufnummer 0..255 je Nachricht
//   [nur erster Rahmen] Byte 2..5 Gesamtlaenge (uint32 little endian)
//   Rest    Nutzdaten
// Umschlag (UTF-8):
//   Auftrag  "RQ1 <METHODE> <PFAD>\n" ["Auth: <wert>\n"] ["Id: <zahl>\n"] "\n" <Body>
//   Antwort  "RQ1 <STATUS>\n" "Type: <content-type>\n" ["Id: <zahl>\n"] "\n" <Body>
// Die Bridge wiederholt die Id; so wird eine verspätete Antwort nie dem nächsten Auftrag zugeordnet.

export const FRAME_FIRST = 0x01
export const FRAME_LAST = 0x02
/** Muss zur Firmware passen (TUNNEL_MAX_MSG). */
export const TUNNEL_MAX_MSG = 57344

/** Nachricht in Rahmen zerlegen; maxFrame = nutzbare Bytes je BLE-Schreibvorgang (ATT-MTU - 3), mindestens 8. */
export function splitFrames(msg: Uint8Array, maxFrame: number): Uint8Array[] {
  if (maxFrame < 8) throw new Error('Rahmen zu klein')
  const frames: Uint8Array[] = []
  let off = 0
  let seq = 0
  let first = true
  do {
    const hdr = first ? 6 : 2
    const chunk = Math.min(msg.length - off, maxFrame - hdr)
    const f = new Uint8Array(hdr + chunk)
    let flags = first ? FRAME_FIRST : 0
    if (off + chunk >= msg.length) flags |= FRAME_LAST
    f[0] = flags
    f[1] = seq & 0xff
    if (first) {
      f[2] = msg.length & 0xff
      f[3] = (msg.length >>> 8) & 0xff
      f[4] = (msg.length >>> 16) & 0xff
      f[5] = (msg.length >>> 24) & 0xff
    }
    f.set(msg.subarray(off, off + chunk), hdr)
    frames.push(f)
    off += chunk
    seq++
    first = false
  } while (off < msg.length)
  return frames
}

/** Setzt Rahmen wieder zusammen. push() liefert die fertige Nachricht oder null; wirft bei Fehlern. */
export class FrameAssembler {
  private buf: Uint8Array | null = null
  private got = 0
  private nextSeq = 0

  reset(): void {
    this.buf = null
    this.got = 0
    this.nextSeq = 0
  }

  push(f: Uint8Array): Uint8Array | null {
    if (f.length < 2) return this.fail('Rahmen zu kurz')
    const flags = f[0]
    const seq = f[1]
    let off = 2
    if (flags & FRAME_FIRST) {
      if (f.length < 6 || seq !== 0) return this.fail('Erster Rahmen ungültig')
      const total = (f[2] | (f[3] << 8) | (f[4] << 16) | (f[5] << 24)) >>> 0
      if (total > TUNNEL_MAX_MSG) return this.fail('Nachricht zu groß')
      this.buf = new Uint8Array(total)
      this.got = 0
      this.nextSeq = 0
      off = 6
    } else if (!this.buf || seq !== this.nextSeq) {
      return this.fail('Rahmen fehlt')
    }
    const part = f.subarray(off)
    const buf = this.buf!
    if (this.got + part.length > buf.length) return this.fail('Nachricht zu lang')
    buf.set(part, this.got)
    this.got += part.length
    this.nextSeq = (this.nextSeq + 1) & 0xff
    if (flags & FRAME_LAST) {
      const done = this.got === buf.length ? buf : null
      this.reset()
      if (!done) throw new Error('Nachricht unvollständig')
      return done
    }
    return null
  }

  private fail(msg: string): never {
    this.reset()
    throw new Error(msg)
  }
}

export function encodeRequest(method: 'GET' | 'POST', path: string, body: string, auth?: string, id?: number): Uint8Array {
  if (!path.startsWith('/') || /[\s]/.test(path)) throw new Error('Ungültiger Pfad')
  if (auth !== undefined && /\n/.test(auth)) throw new Error('Ungültige Anmeldung')
  if (id !== undefined && !(Number.isInteger(id) && id > 0 && id <= 0x7fffffff)) throw new Error('Ungültige Id')
  const head = `RQ1 ${method} ${path}\n${auth ? `Auth: ${auth}\n` : ''}${id !== undefined ? `Id: ${id}\n` : ''}\n`
  return new TextEncoder().encode(head + body)
}

export interface TunnelResponse {
  status: number
  type: string
  /** Id des Auftrags, auf den die Bridge antwortet (fehlt bei unlesbaren Aufträgen und älteren Testbauten) */
  id?: number
  body: string
}

export function decodeResponse(msg: Uint8Array): TunnelResponse {
  const text = new TextDecoder().decode(msg)
  const headEnd = text.indexOf('\n\n')
  if (headEnd < 0) throw new Error('Antwort ohne Kopf')
  const lines = text.slice(0, headEnd).split('\n')
  const m = /^RQ1 (\d{3})$/.exec(lines[0] ?? '')
  if (!m) throw new Error('Antwort ungültig')
  let type = ''
  let id: number | undefined
  for (const l of lines.slice(1)) {
    if (l.startsWith('Type: ')) type = l.slice(6)
    else if (/^Id: \d{1,10}$/.test(l)) id = Number(l.slice(4))
  }
  return { status: Number(m[1]), type, ...(id !== undefined ? { id } : {}), body: text.slice(headEnd + 2) }
}
