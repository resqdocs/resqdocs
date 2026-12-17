// node --test --experimental-strip-types
// Wächter für „Fehler melden“ (Maintainer 2026-12-11): Käfer wie der Buch-Knopf, Blatt sendet nur auf „Bericht senden“,
// Einstellungen mit Rückfrage beim Ausschalten, Verdrahtung ohne Inhalte, kein Netz außer dem Senden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const read = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')
const app = read('../App.vue')
const header = app.slice(app.indexOf('<header'), app.indexOf('</header>'))
const sheet = read('../components/BugReportSheet.vue')
const section = read('../components/settings/DiagnosticsSection.vue')
const terms = read('../../../../packages/protocol-core-ui/terms.ts')

function button(attr: string): string {
  const at = header.indexOf(attr)
  return header.slice(header.lastIndexOf('<button', at), header.indexOf('</button>', at))
}

test('Käfer links neben dem Buch, im selben getönten Kreis, 44-px-Tippfläche, Name für den Screenreader', () => {
  const bug = button('data-header-bug')
  const book = button('data-header-guide')
  assert.ok(header.indexOf('data-header-bug') < header.indexOf('data-header-guide'), 'links vom Buch')
  for (const cls of ['grid', 'min-h-11', 'min-w-11', 'shrink-0', 'cursor-pointer', 'place-items-center', 'rounded-full']) {
    assert.match(bug, new RegExp(`class="[^"]*\\b${cls}\\b`), cls)
    assert.match(book, new RegExp(`class="[^"]*\\b${cls}\\b`), cls)
  }
  const circle = /<span class="grid size-8 place-items-center rounded-full bg-primary\/15 text-primary" aria-hidden="true">/
  assert.match(bug, circle)
  assert.match(book, circle)
  assert.match(bug, /stroke-width="1\.8" class="size-\[22px\]"/, 'Strichstärke und Größe wie das Buch')
  assert.match(bug, /:aria-label="diagRecording \? BUG_REPORT_TEXT\.buttonRecording : BUG_REPORT_TEXT\.button"/)
  assert.match(bug, /@click="openBugReport\(\)"/)
  assert.match(terms, /button: 'Fehler melden',/)
  assert.equal(bug.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').trim(), '', 'kein sichtbarer Text')
})

test('Punkt am Käfer nur, solange aufgezeichnet wird; Stil wie die Erinnerung am Tab Einstellungen', () => {
  const bug = button('data-header-bug')
  assert.match(bug, /<span v-if="diagRecording" class="absolute [^"]*h-2 w-2 rounded-full bg-primary" aria-hidden="true" data-header-bug-dot>/)
  assert.match(app, /class="absolute left-\[calc\(50%\+0\.5rem\)\] top-1\.5 h-2 w-2 rounded-full bg-primary"/, 'Vorbild am Tab Einstellungen')
})

test('das Blatt hängt einmal an der Wurzel und öffnet sich auf openBugReport', () => {
  assert.equal((app.match(/<BugReportSheet \/>/g) ?? []).length, 1)
  assert.match(sheet, /watch\(bugReportRequest, \(\) => \{[\s\S]*?sheet\.value\?\.open\(\)/)
  assert.match(section, /@click="openBugReport\(\)"/, 'auch aus den Einstellungen')
})

test('Blatt: Einordnung, Hinweis zum Datenschutz, Auswahl, Kommentar mit Hinweis, Vorschau, Senden und Abbrechen', () => {
  for (const key of ['T.scope', 'T.privacy', 'T.kindQuestion', 'T.commentLabel', 'T.commentHint', 'T.preview', 'T.send', 'T.cancel']) assert.ok(sheet.includes(key), key)
  assert.match(terms, /scope: 'Für Abstürze und Funktionen, die nicht wie erwartet arbeiten\.'/)
  assert.match(terms, /kinds: \{ closed: 'Die App hat sich geschlossen', broken: 'Eine Funktion geht nicht', other: 'Etwas anderes' \}/)
  assert.match(terms, /commentLabel: 'Beschreib kurz, was du gemacht hast und was passiert ist'/)
  assert.match(terms, /commentHint: 'Bitte keine Patientendaten\.'/)
  assert.match(terms, /Daraus lassen sich Rückschlüsse auf dich ziehen\. Er hilft uns, Fehler zu finden und die App zu verbessern\. Protokolltexte und Patientendaten sind darin nicht vorgesehen und werden herausgefiltert\. Schreib bitte auch im Kommentar keine Patientendaten\./)
  assert.match(sheet, /:maxlength="DESCRIPTION_MAX"/)
  // Auswahl im Stil der vorhandenen Kacheln (gewählt: Rand in Textfarbe, nie btn-primary)
  assert.match(sheet, /:class="kind === k \? 'border-2 border-base-content bg-base-200' : 'border border-base-300 bg-base-100'"/)
  assert.match(sheet, /role="radio"[\s\S]*?:aria-checked="kind === k"/)
})

test('gesendet wird nur auf „Bericht senden“; Abbrechen und Schließen schicken nichts', () => {
  const script = sheet.slice(0, sheet.indexOf('</script>'))
  assert.equal((script.match(/sendReport\(/g) ?? []).length, 1)
  const send = script.slice(script.indexOf('async function send()'), script.indexOf('async function copyId'))
  assert.match(send, /sendReport\(/)
  assert.equal((sheet.match(/@click="send"/g) ?? []).length, 1)
  assert.match(sheet, /data-bug-report-send @click="send"/)
  assert.match(sheet, /data-bug-report-cancel @click="cancel"/)
  assert.match(sheet, /function cancel\(\): void \{\s*if \(busy\.value\) abortSend\(\)\s*else sheet\.value\?\.close\(\)/)
  assert.doesNotMatch(script, /onClose|@close="send/)
  // Systemangaben erst für die Vorschau oder beim Senden
  assert.equal((script.match(/collectNative\(/g) ?? []).length, 1)
  assert.match(script, /async function readNative\(\)/)
  const callers = (script.match(/readNative\(\)/g) ?? []).length
  assert.equal(callers, 3, 'Definition, Vorschau, Senden')
})

test('ohne Aufzeichnung: Weg zum Einschalten und Hinweis auf das, was das System selbst festhält', () => {
  assert.match(sheet, /data-bug-report-enable @click="enableForFuture"/)
  assert.match(sheet, /storage\.saveSettings\(\{ diagLog: true \}\)/)
  assert.match(sheet, /T\.systemNote\(platform\)/)
  assert.match(terms, /Auch ohne Fehlerprotokoll merkt sich Android selbst, warum die App zuletzt beendet wurde\. ResQDocs liest das nur, wenn du einen Bericht ansiehst oder sendest\./)
  assert.match(terms, /Auch ohne Fehlerprotokoll sammelt iOS selbst Absturzberichte der App\./)
  // Plattformnamen nur, wo sie passen
  assert.match(sheet, /v-if="platform !== 'web'"/)
})

test('Einstellungen: Standard aus, Stufe und Zeitraum nur wenn an, Ausschalten und Löschen mit Rückfrage', () => {
  assert.match(section, /:checked="storage\.settings\.diagLog" data-diag-record @change="onRecord"/)
  assert.match(section, /<template v-if="storage\.settings\.diagLog">[\s\S]*data-diag-extended[\s\S]*data-diag-retention[\s\S]*data-diag-clear[\s\S]*<\/template>/)
  assert.match(section, /input\.checked = true\s*confirm\.value = 'off'/)
  assert.match(section, /input\.checked = true\s*confirm\.value = 'extendedOff'/)
  assert.match(section, /<ConfirmDialog\s+v-if="confirm"/)
  assert.match(section, /<InfoTip :info="INFO\.diagLog" \/>/)
  assert.match(section, /<InfoTip :info="INFO\.diagLogExtended" \/>/)
  assert.match(read('../components/settings/SettingsTab.vue'), /<span v-if="diagRecording"[^>]*data-diag-title-status>/, 'Stand schon im Titel')
})

test('Verdrahtung: das Fehlerprotokoll wird erst nach dem Laden der Einstellungen angebunden', () => {
  const mounted = app.slice(app.indexOf('onMounted(async () => {'), app.indexOf('// Buch-Symbol'))
  assert.ok(mounted.indexOf('await storage.loadSettings()') < mounted.indexOf('connectDiagSettings('))
  assert.match(read('../main.ts'), /installDiagnostics\(app\)\napp\.mount\('#app'\)/)
})

// Alle Aufrufe des Fehlerprotokolls außerhalb von diagnostics/: keine Bezeichner, die nach Inhalt klingen.
const SRC = fileURLToPath(new URL('..', import.meta.url))
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'diagnostics' ? [] : files(p)
    return /\.(ts|vue)$/.test(n) && !n.includes('.test.') ? [p] : []
  })
}
function calls(src: string): string[] {
  const out: string[] = []
  const re = /\bdiag(?:Log|\.log|\.logError)\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    let depth = 0
    let i = m.index + m[0].length - 1
    for (; i < src.length; i++) {
      if (src[i] === '(') depth++
      else if (src[i] === ')' && --depth === 0) break
    }
    out.push(src.slice(m.index, i + 1))
  }
  return out
}

test('Aufrufe in der App übergeben keine Inhalte (Text, Werte, Namen, Adressen, Scan-Inhalt)', () => {
  const found: string[] = []
  let total = 0
  for (const f of files(SRC)) {
    for (const c of calls(readFileSync(f, 'utf8'))) {
      total++
      const args = c
        .replace(/\b[\w.]+\??\.length\b/g, 'N') // Längen sind Zahlen, kein Inhalt
        .replace(/\b(bridgePath|errorCode)\([^)]*\)/g, 'C') // Pfad als Code bzw. Fehlerkennung ohne Text
      if (/\b(text|sent|raw|title|label|name|value|url|link|key|pzn|message|body|description)\b/.test(args)) found.push(`${f.replace(SRC, '')}: ${c}`)
    }
  }
  assert.ok(total >= 6, `Aufrufe gefunden: ${total}`)
  assert.deepEqual(found, [])
})

test('Netz nur beim Senden: in diagnostics/ ruft nur report.ts (Bericht) und transferConfig.ts (Weiterreichen) fetch', () => {
  const dir = fileURLToPath(new URL('.', import.meta.url))
  for (const n of readdirSync(dir).filter((x) => /\.ts$/.test(x) && !x.includes('.test.'))) {
    const src = readFileSync(join(dir, n), 'utf8').replace(/\/\/.*$/gm, '')
    if (n === 'report.ts' || n === 'transferConfig.ts') continue
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, n)
  }
  assert.doesNotMatch(read('./diag.ts'), /sendReport|fetch\(/)
})

test('Senden abbrechen: Abbrechen und Schließen brechen ein laufendes Senden ab, Eingaben gesperrt, solange es läuft', () => {
  const script = sheet.slice(0, sheet.indexOf('</script>'))
  assert.match(sheet, /<BridgeSheet ref="sheet" :title="T\.title" @close="abortSend">/)
  assert.match(script, /const ctrl = new AbortController\(\)\s*sending = ctrl/)
  assert.match(script, /sendReport\(r, \{ baseUrl: [^}]*signal: ctrl\.signal \}\)/)
  assert.match(script, /function abortSend\(\): void \{\s*sending\?\.abort\(\)/)
  assert.match(sheet, /\{\{ busy \? T\.cancelSending : T\.cancel \}\}/)
  assert.match(sheet, /:disabled="busy"\s+:data-bug-report-kind="k"/)
  assert.match(sheet, /:maxlength="DESCRIPTION_MAX" :disabled="busy"/)
  assert.match(terms, /cancelSending: 'Senden abbrechen'/)
  assert.match(terms, /aborted: 'Senden abgebrochen\. Deine Angaben bleiben hier\.'/)
  assert.match(terms, /timeout: 'Der Dienst hat nicht rechtzeitig geantwortet\./)
})

test('keine absoluten Aussagen zum Inhalt: „nicht vorgesehen und herausgefiltert“ statt „nie“ bzw. „keine“', () => {
  const info = terms.slice(terms.indexOf('  diagLog: {'), terms.indexOf('  diagLogExtended: {'))
  assert.match(info, /Patientendaten sind darin nicht vorgesehen und werden herausgefiltert\./)
  assert.doesNotMatch(info, /Nie dabei/)
  assert.doesNotMatch(terms, /Er enthält keine Protokolltexte und keine Patientendaten/)
  const notes = read('../../../../release-notes/de/3.0.0.md')
  assert.match(notes, /Protokolltexte und Patientendaten sind darin nicht vorgesehen und werden herausgefiltert/)
  assert.doesNotMatch(notes, /aber keine Protokolltexte und keine Patientendaten/)
})

test('Ausführlich nur bei Erweitert: die Texte sagen, was bei normal und erweitert mitgeht', () => {
  assert.match(terms, /term: 'Absturz', text: 'Stürzt die App ab, notiert sie Art und Zeit für den nächsten Start; mit dem Bericht gehen Art, Grund, Zeit und eine Kurzbeschreibung'/)
  assert.match(terms, /term: 'Bericht', text: 'beim Senden zusätzlich die ausführlichen Absturz-Verläufe:/)
  assert.match(terms, /Mitgesendet werden daraus Grund und Zeit, die ausführlichen Spuren nur mit dem erweiterten Fehlerprotokoll\./)
  assert.match(terms, /Mitgesendet werden daraus Art, Grund und Zeit, die vollständigen Berichte nur mit dem erweiterten Fehlerprotokoll\./)
})

test('„Fehlerprotokoll löschen“ auch, wenn nur native Notizen da sind; danach neu gezählt', () => {
  assert.match(section, /:disabled="diagCount === 0 && nativeNotes === 0" data-diag-clear/)
  assert.match(section, /onMounted\(async \(\) => \{\s*nativeNotes\.value = await nativeNoteCount\(\)/)
  assert.match(section, /await diag\.clear\(\)\s*await clearNative\(\)\s*nativeNotes\.value = await nativeNoteCount\(\)/)
})

test('Start mit ausgeschalteter Aufzeichnung löscht die nativen Notizen; Aufbewahrung geht an den nativen Teil', () => {
  const d = read('./diag.ts')
  assert.match(d, /if \(!enabled && \(first \|\| wasOn === true\)\) void clearNative\(\)/)
  assert.match(d, /void configureNative\(enabled, extended, days\)/)
  assert.match(sheet, /collectNative\(storage\.settings\.diagLog && storage\.settings\.diagLogExtended, storage\.settings\.diagRetentionDays\)/)
})

test('Bridge-Aufträge werden nur gemessen, wenn das erweiterte Fehlerprotokoll läuft', () => {
  const t = read('../pico/bridgeTransport.ts')
  const fn = t.slice(t.indexOf('function withDiag('), t.indexOf('/** HttpAdapter für alle Aufträge'))
  assert.match(fn, /const logging = \(\): boolean => diag\.recording\(\) && diag\.settings\(\)\?\.extended === true/)
  assert.match(fn, /get: \(url, opts\) => \(logging\(\) \? [\s\S]*?: inner\(\)\.get\(url, opts\)\)/)
  // Ohne Aufzeichnung kein Kodieren des Protokolltexts: die Prüfung steht vor dem TextEncoder.
  const post = fn.slice(fn.indexOf('post: (url, body, opts) => {'))
  assert.ok(post.indexOf('if (!logging()) return inner().post(url, body, opts)') < post.indexOf('new TextEncoder()'))
})

test('Doku passt zum Verhalten: Store-Angaben, Sicherheit und Datenfluss nennen den optionalen, verschlüsselten Bericht', () => {
  const doc = (f: string): string => read(`../../../../${f}`)
  const play = doc('docs/android-release.md')
  // Kategorien mit Googles Namen; Zweck „Analysen“ gehört laut Google zur Fehlerbehebung dazu.
  for (const t of ['App-Informationen und -Leistung > Absturzprotokolle', 'App-Informationen und -Leistung > Diagnose', 'App-Aktivitäten > App-Interaktionen', 'Sonstige von Nutzern erstellte Inhalte', '**Analysen**', '**nicht geteilt**', '**verschlüsselt**', '**optional**']) assert.ok(play.includes(t), t)
  assert.doesNotMatch(play, /„keine Daten erhoben\/geteilt" deklarieren/)
  const security = doc('SECURITY.md')
  assert.match(security, /7\. \*\*Fehler melden\*\* \(ab 3\.0\.0\): nur auf „Bericht senden“, nie automatisch\./)
  assert.match(security, /keine automatischen Crash-Reporter/)
  const flow = doc('docs/data-flow.md')
  assert.match(flow, /Patientendaten \(Namen, Diagnosen, Scans, Freitexte\) sind in Logs und Fehlerberichten nicht vorgesehen/)
  assert.match(flow, /von Systemsicherungen ausgenommen/)
})
