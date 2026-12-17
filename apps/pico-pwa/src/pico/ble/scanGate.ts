// scanGate.ts — nie zwei Bluetooth-Suchen zugleich, nie Lauschen neben Verbinden, Senden oder Koppeln (rein, testbar).
//
// Vorgabe Maintainer 2026-12-08: Die App lauscht im Einsatz und auf der Seite Bridge alle 10 s kurz auf das Werben der
// Bridge (bleReachability.ts). Dieses Lauschen ist das Unwichtigste: Alles andere, was das Funkteil braucht
// (Senden mit kurzer Suche, Koppeln, „Bridge suchen“, Verbindungsaufbau), läuft exklusiv. Es stoppt ein laufendes
// Lauschen und wartet, bis die Suche wirklich aufgehört hat (das Plugin kennt nur eine Suche zur Zeit).
//   - listen(): nur, wenn nichts Exklusives läuft und nicht schon gelauscht wird; sonst ohne Wirkung (null).
//   - preempt(): laufendes Lauschen abbrechen; dessen Ergebnis gilt nicht mehr (Generation, wie linkCore.ts).
//   - exclusive(fn): preempt, dann fn; solange fn läuft, beginnt kein Lauschen.
//   - scan(fn): eine echte Suche innerhalb von exclusive (Senden-Lauschen, Suche beim Verbindungsaufbau, Koppeln-
//     Suche). Nacheinander, nie zwei zugleich: Sonst nähme die eine der anderen den Empfänger weg und Senden meldete
//     „nicht gefunden“, obwohl die Bridge zu sehen war. Nur um die Suche selbst legen, nie um ein Verbinden (das
//     selbst sucht), sonst wartete es auf sich selbst.

export function createScanGate() {
  let exclusive = 0
  let gen = 0
  let current: { gen: number; stop: () => void; done: Promise<void> } | null = null
  let scanning: Promise<void> = Promise.resolve()

  async function preempt(): Promise<void> {
    const c = current
    if (!c) return
    gen++ // das Ergebnis dieses Lauschens gilt nicht mehr
    c.stop()
    await c.done
  }

  return {
    /** Lauschen; run bekommt ein Signal zum vorzeitigen Stoppen. null = nicht gelauscht oder abgebrochen. */
    async listen<T>(run: (stop: Promise<void>) => Promise<T>): Promise<T | null> {
      if (exclusive > 0 || current) return null
      const g = ++gen
      let stop: () => void = () => {}
      const stopped = new Promise<void>((r) => (stop = r))
      const p = run(stopped)
      const entry = { gen: g, stop, done: p.then(() => {}, () => {}) }
      current = entry
      try {
        const v = await p
        return g === gen ? v : null
      } catch (e) {
        if (g !== gen) return null
        throw e
      } finally {
        if (current === entry) current = null
      }
    },
    preempt,
    /** Exklusiv suchen oder verbinden: Lauschen vorher stoppen, währenddessen keins beginnen. */
    async exclusive<T>(fn: () => Promise<T>): Promise<T> {
      exclusive++
      try {
        await preempt()
        return await fn()
      } finally {
        exclusive--
      }
    },
    /** Eine Suche (innerhalb von exclusive): wartet eine laufende andere Suche ab, dann fn. */
    async scan<T>(fn: () => Promise<T>): Promise<T> {
      const prev = scanning
      let done: () => void = () => {}
      scanning = new Promise<void>((r) => (done = r))
      try {
        await prev
        return await fn()
      } finally {
        done()
      }
    },
    /** Läuft gerade etwas Exklusives? */
    busy(): boolean {
      return exclusive > 0
    },
    /** Wird gerade gelauscht? */
    listening(): boolean {
      return current !== null
    },
  }
}

export type ScanGate = ReturnType<typeof createScanGate>
