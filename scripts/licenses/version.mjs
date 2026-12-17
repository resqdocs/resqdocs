// Versionen vergleichen wie Gradle (vereinfacht).

/** Gradle-Ordnung, vereinfacht: Zahlenteile numerisch; Vorabversionen (alpha, beta, rc …) vor der Freigabe. */
export function compareVersions(x, y) {
  const parts = (s) => s.split(/[.-]/).map((p) => (/^\d+$/.test(p) ? Number(p) : p))
  const qual = (p) => ({ dev: 0, alpha: 1, beta: 2, milestone: 3, rc: 4, cr: 4, snapshot: 5 })[String(p).replace(/\d+$/, '').toLowerCase()] ?? 6
  const a = parts(x)
  const b = parts(y)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const p = a[i]
    const q = b[i]
    if (p === undefined) return typeof q === 'number' ? -1 : 1
    if (q === undefined) return typeof p === 'number' ? 1 : -1
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p - q
    if (typeof p === 'number') return 1
    if (typeof q === 'number') return -1
    const d = qual(p) - qual(q)
    if (d) return d
    return String(p).localeCompare(String(q), 'en', { numeric: true })
  }
  return 0
}
