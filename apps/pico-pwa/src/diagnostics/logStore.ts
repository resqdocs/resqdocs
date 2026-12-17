// logStore.ts — Datei des Fehlerprotokolls (@capacitor/filesystem, schon Abhängigkeit der App).
//
// Warum eine Datei mit Anhängen und nicht Preferences: Preferences speichert einen Schlüssel als Ganzes. Bei bis zu
// 3000 Einträgen hieße das, jede Sekunde einige hundert KB neu zu schreiben (Android: die ganze XML-Datei der
// SharedPreferences). Anhängen schreibt nur die neuen Zeilen; die Datei wird beim Schreiben jedes Mal geschlossen, liegt
// danach also im Dateisystem und übersteht einen Absturz des App-Prozesses oder der WebView. Verloren gehen höchstens
// die Einträge der letzten Sekunde, die noch im Arbeitsspeicher warten (Fehler werden sofort geschrieben).
//
// Ort wie die Sicherung (backup/backupFs.ts): app-privat, Android Directory.Data, iOS Directory.Library. Im Browser
// legt das Plugin die Datei in IndexedDB ab (nur Entwicklung).
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import type { LogStore } from './logCore'

const PATH = 'diagnostics/fehlerprotokoll.jsonl'

function dir(): Directory {
  return Capacitor.getPlatform() === 'ios' ? Directory.Library : Directory.Data
}

export const fileLogStore: LogStore = {
  async read() {
    try {
      const r = await Filesystem.readFile({ path: PATH, directory: dir(), encoding: Encoding.UTF8 })
      return typeof r.data === 'string' ? r.data : ''
    } catch {
      return '' // noch keine Datei
    }
  },
  async append(text) {
    try {
      await Filesystem.appendFile({ path: PATH, directory: dir(), data: text, encoding: Encoding.UTF8 })
    } catch {
      // Datei oder Ordner fehlt noch: neu anlegen.
      await Filesystem.writeFile({ path: PATH, directory: dir(), data: text, encoding: Encoding.UTF8, recursive: true })
    }
  },
  async write(text) {
    await Filesystem.writeFile({ path: PATH, directory: dir(), data: text, encoding: Encoding.UTF8, recursive: true })
  },
  async remove() {
    await Filesystem.deleteFile({ path: PATH, directory: dir() }).catch(() => {})
  },
}
