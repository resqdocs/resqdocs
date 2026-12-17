// bridgeTime.ts — Zeitangaben auf der Seite Bridge (rein, testbar): „heute 20:15“, „morgen 06:10“, „08.12.2027“.
const pad = (n: number): string => String(n).padStart(2, '0')

function dayKey(d: Date): number {
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate()
}

/** Bis wann ein Gast gilt: heute/morgen mit Uhrzeit, sonst Datum mit Uhrzeit. */
export function untilTime(ms: number, now: number): string {
  const d = new Date(ms)
  const today = new Date(now)
  const tomorrow = new Date(now)
  tomorrow.setDate(today.getDate() + 1)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (dayKey(d) === dayKey(today)) return `heute ${time}`
  if (dayKey(d) === dayKey(tomorrow)) return `morgen ${time}`
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}. ${time}`
}

/** Bis wann die eigene Bridge gekoppelt ist: Datum. */
export function untilDate(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`
}

/** Name ohne „ResQDocs-“ (Zeile „Name“, Feld im Fenster Name der Bridge). */
export function shortName(name: string): string {
  return name.startsWith('ResQDocs-') ? name.slice('ResQDocs-'.length) : name
}
