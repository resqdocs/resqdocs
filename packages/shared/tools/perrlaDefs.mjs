// perrlaDefs.mjs — die EINE Quelle fuer die Funktion „PERRLA" (Pupillen-Befund): Merkmale, Werte, Seiten,
// Vollstaendigkeit und Protokolltext. Rechenkern, Registry, Entwurf (caseDraft.ts) und Eingabeblatt
// (PerrlaSheet.vue) importieren von hier, wie bei FAST4D (fast4dDefs.mjs). Plain JS, Typen in perrlaDefs.d.mts.
//
// Aufbau nach Entscheidung des Maintainers (2026-12-07): einfache Klickstruktur wie FAST4D, keine Millimeter-
// Eingabe; was die Antworten bedeuten und wo die Millimeter-Grenzen liegen, steht im Hilfetext. Die Weite ist
// eine eigene Zeile (eng / mittelweit / weit). Die Akkommodation ist mit „nicht geprueft" vorbelegt und steht so
// im Text, damit PERRLA vollstaendig bleibt; sie zaehlt nur, wenn sie erhoben wurde. „auffaellig" wird es erst,
// wenn ein Punkt auffaellig ist (wie FAST4D positiv). KEIN Score, keine Schwelle ueber die Quellen hinaus.
// Quellen: docs/medical-sources.md (PERRLA): BTF Prehospital TBI 2023 (Anisokorie > 1 mm, lichtstarr < 1 mm),
// Spector 1990 (Normweite), S3-Leitlinie Polytrauma 2022 (Pupillenfunktion dokumentieren).

/** Weite: eng / mittelweit / weit / nicht pruefbar. */
export const PERRLA_WEITEN = Object.freeze(['eng', 'mittel', 'weit', 'na'])
/** Gleich weit (isokor) und rund: ja / nein / nicht pruefbar. */
export const PERRLA_JA_NEIN = Object.freeze(['ja', 'nein', 'na'])
/** Lichtreaktion: prompt / traege / keine (lichtstarr) / nicht pruefbar. */
export const PERRLA_LICHT = Object.freeze(['prompt', 'traege', 'keine', 'na'])
/** Akkommodation: unauffaellig / auffaellig / nicht geprueft (Vorbelegung). */
export const PERRLA_AKKO = Object.freeze(['ok', 'auff', 'ng'])
/** Groessere Pupille bei Anisokorie. */
export const PERRLA_GROESSER = Object.freeze(['re', 'li'])
/** Seite eines auffaelligen Befunds (rund, Lichtreaktion). */
export const PERRLA_SEITEN = Object.freeze(['re', 'li', 'bds'])

/** Felder der gespeicherten Zeile (PERRLARow) und des Entwurfs. */
export const PERRLA_KEYS = Object.freeze({
  weite: 'perrlaWeite',
  gleich: 'perrlaGleich',
  gleichSeite: 'perrlaGleichSeite',
  rund: 'perrlaRund',
  rundSeite: 'perrlaRundSeite',
  licht: 'perrlaLicht',
  lichtSeite: 'perrlaLichtSeite',
  akko: 'perrlaAkko',
})

const SEITE_TEXT = { re: 'rechts', li: 'links', bds: 'beidseits' }

/** Sind die vier Pflicht-Punkte (Weite, gleich weit, rund, Lichtreaktion) gewaehlt? Die Akkommodation ist
 *  vorbelegt, Seiten sind freiwillig. */
export function perrlaComplete(row) {
  return (
    !!row &&
    PERRLA_WEITEN.includes(row.perrlaWeite) &&
    PERRLA_JA_NEIN.includes(row.perrlaGleich) &&
    PERRLA_JA_NEIN.includes(row.perrlaRund) &&
    PERRLA_LICHT.includes(row.perrlaLicht)
  )
}

/** Erlaubte Werte je Feld der Zeile, fuer die Allowlist des Entwurfs (caseDraft.ts). */
export function perrlaEnumFields() {
  return {
    perrlaWeite: PERRLA_WEITEN,
    perrlaGleich: PERRLA_JA_NEIN,
    perrlaGleichSeite: PERRLA_GROESSER,
    perrlaRund: PERRLA_JA_NEIN,
    perrlaRundSeite: PERRLA_SEITEN,
    perrlaLicht: PERRLA_LICHT,
    perrlaLichtSeite: PERRLA_SEITEN,
    perrlaAkko: PERRLA_AKKO,
  }
}

const seite = (s) => (s && SEITE_TEXT[s] ? `${SEITE_TEXT[s]} ` : '')

/**
 * Ergebnis einer vollstaendigen Zeile. `body` ist der Protokolltext ohne „PERRLA"-Praefix (das liefert der Titel
 * des Funktions-Knotens), z. B.
 *   „unauffällig: Pupillen mittelweit, isokor, rund, prompt lichtreagibel. Akkommodation nicht geprüft."
 *   „auffällig: Pupillen weit, Anisokorie re > li, rund, rechts lichtstarr. Akkommodation nicht geprüft."
 *   „unauffällig: Pupillen mittelweit, isokor, prompt lichtreagibel; nicht prüfbar: Form. Akkommodation nicht geprüft."
 * `findings` = die auffaelligen Punkte, `notTestable` = nicht pruefbare Punkte (ohne Akkommodation).
 */
export function perrla(row) {
  if (!perrlaComplete(row)) throw new Error('PERRLA: Weite, gleich weit, rund und Lichtreaktion muessen gewaehlt sein')
  const parts = []
  const findings = []
  const notTestable = []

  const w = row.perrlaWeite
  if (w === 'na') notTestable.push('Weite')
  else {
    const t = w === 'eng' ? 'eng' : w === 'weit' ? 'weit' : 'mittelweit'
    parts.push(t)
    if (w !== 'mittel') findings.push(t)
  }

  const g = row.perrlaGleich
  if (g === 'na') notTestable.push('Seitengleichheit')
  else if (g === 'ja') parts.push('isokor')
  else {
    const s = row.perrlaGleichSeite
    const t = s === 're' ? 'Anisokorie re > li' : s === 'li' ? 'Anisokorie li > re' : 'Anisokorie'
    parts.push(t); findings.push(t)
  }

  const r = row.perrlaRund
  if (r === 'na') notTestable.push('Form')
  else if (r === 'ja') parts.push('rund')
  else { const t = `${seite(row.perrlaRundSeite)}entrundet`; parts.push(t); findings.push(t) }

  const l = row.perrlaLicht
  if (l === 'na') notTestable.push('Lichtreaktion')
  else if (l === 'prompt') parts.push('prompt lichtreagibel')
  else {
    const t = l === 'keine' ? `${seite(row.perrlaLichtSeite)}lichtstarr` : `${seite(row.perrlaLichtSeite)}träge lichtreagibel`
    parts.push(t); findings.push(t)
  }

  const a = PERRLA_AKKO.includes(row.perrlaAkko) ? row.perrlaAkko : 'ng'
  const akkoText = a === 'ok' ? 'Akkommodation unauffällig' : a === 'auff' ? 'Akkommodation auffällig' : 'Akkommodation nicht geprüft'
  if (a === 'auff') findings.push('Akkommodation auffällig')

  const positive = findings.length > 0
  const untestable = notTestable.length === 4 && a === 'ng'
  // Kein Pupillen-Punkt prüfbar, aber die Akkommodation (Code-Review 2026-12-08): nicht „unauffällig: nicht prüfbar“,
  // sondern sagen, was geprüft ist; „auffällig“ nur, wenn die Akkommodation auffällig ist. Wortlaut: Maintainer.
  const pupilsUntestable = notTestable.length === 4
  const pupillen = [parts.length ? `Pupillen ${parts.join(', ')}` : '', notTestable.length ? `nicht prüfbar: ${notTestable.join(', ')}` : ''].filter(Boolean).join('; ')
  const body = untestable
    ? 'nicht prüfbar.'
    : pupilsUntestable
      ? `${positive ? 'auffällig: ' : ''}Pupillen nicht prüfbar. ${akkoText}.`
      : `${positive ? 'auffällig' : 'unauffällig'}: ${pupillen}. ${akkoText}.`
  return { positive, untestable, pupilsUntestable, findings, notTestable, body, text: `PERRLA ${body}` }
}
