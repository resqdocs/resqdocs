// dataRev.ts — Datenstand-Zähler (SQLite-Migration v13): steigt bei jeder Änderung an Vorlagen, Bausteinen,
// Textvorlagen und PZN-Bibliothek. Sicherung und Cloud-Abgleich vergleichen ihn, statt alles zu laden.
import type { SqlClient } from './sqlClient.ts'

/** Aktueller Stand, null wenn nicht lesbar (alte Datenbank, Fehler): dann wie bisher alles laden. */
export async function readDataRev(client: SqlClient): Promise<number | null> {
  try {
    const rows = await client.query('SELECT rev FROM data_rev WHERE id = 1')
    const n = Number(rows[0]?.rev)
    return rows.length && Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}
