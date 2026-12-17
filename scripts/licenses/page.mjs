// Seite „Drittanbieter-Lizenzen“ auf resqdocs.app (apps/landing-page/public/lizenz/drittanbieter/index.html) aus denselben
// Daten wie die Seite in der App (lib.mjs) und den Listen der Webangebote (web.mjs): App (npm, iOS, Android),
// Bridge-Firmware, Online-Editor, KI-Seite und Webseite, jeweils mit Version, Lizenz, Copyright und vollständigem
// Lizenztext. licenses.test.mjs prüft, dass die Datei aktuell ist.
//
//   node scripts/licenses/page.mjs           Abweichung melden (Ende-Code 1), nichts schreiben
//   node scripts/licenses/page.mjs --write   Seite schreiben
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { APP, ROOT, buildDataset, loadLists, productionTree, readJson } from './lib.mjs'
import { WEB_APPS, webDataset } from './web.mjs'

export const PAGE = path.join(ROOT, 'apps/landing-page/public/lizenz/drittanbieter/index.html')

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** npm-Paketordner der App laut Lockfile, ohne die als „nicht im Bundle“ geführten (wie der Build sie prüft). */
function appDirs() {
  const skip = new Set(loadLists().notInBundle.map((e) => `${e.name}@${e.version}`))
  return productionTree()
    .filter((p) => !skip.has(`${p.name}@${p.version}`))
    .map((p) => path.join(APP, p.key))
    .sort()
}

/** Alle Gruppen in Seitenreihenfolge, Lizenztexte gemeinsam (gleiche Texte nur einmal). */
export function pageData() {
  const app = buildDataset(appDirs())
  const store = { texts: { ...app.texts } }
  const groups = [
    { id: 'app', title: 'App: Bestandteile der Oberfläche', note: 'In der App unter Einstellungen → „Info & Rechtliches“ → „Open Source“ → „Drittanbieter-Lizenzen“.', entries: app.groups.app },
    { id: 'ios', title: 'App unter iOS: native Bibliotheken', entries: app.groups.ios },
    { id: 'android', title: 'App unter Android: native Bibliotheken', entries: app.groups.android },
    { id: 'firmware', title: 'Bridge-Firmware', note: 'Mit der App als Update ausgeliefert und als Datei auf dieser Webseite.', entries: app.groups.firmware },
  ]
  for (const [key, w] of Object.entries(WEB_APPS)) {
    groups.push({ id: key, title: `${w.title} (${w.host})`, entries: webDatasetInto(key, store) })
  }
  return { groups, texts: store.texts }
}

/** Datensatz eines Webangebots, Texte im gemeinsamen Speicher ablegen. */
function webDatasetInto(key, shared) {
  return webDataset(key, {
    add(text) {
      const id = TEXT_ID(text)
      if (!shared.texts[id]) shared.texts[id] = norm(text)
      return id
    },
  })
}
// Gleiche Normalisierung und Kennung wie TextStore in lib.mjs, damit gleiche Texte aus App und Web zusammenfallen.
const norm = (text) => String(text).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim() + '\n'
const TEXT_ID = (text) => createHash('sha256').update(norm(text).replace(/\s+/g, ' ')).digest('hex').slice(0, 12)

function entryHtml(e) {
  const name = e.url ? `<a href="${esc(e.url)}" rel="noopener">${esc(e.name)}</a>` : esc(e.name)
  const copy = e.copyright?.length ? `<br /><span class="dt-copy">${e.copyright.map(esc).join('<br />')}</span>` : ''
  const texts = (e.texts ?? []).map((t, i) => `<a href="#t-${t}">${e.texts.length > 1 ? `Lizenztext ${i + 1}` : 'Lizenztext'}</a>`).join(' · ')
  const via = e.via ? ` · über ${esc(e.via)}` : ''
  return `<li><strong>${name}</strong> ${esc(e.version)} · <code>${esc(e.license)}</code>${via}${texts ? ` · ${texts}` : ''}${copy}</li>`
}

export function renderPage(data = pageData()) {
  const version = readJson(path.join(APP, 'package.json')).version
  const used = new Map()
  for (const g of data.groups) for (const e of g.entries) for (const t of e.texts ?? []) used.set(t, (used.get(t) ?? 0) + 1)
  const textIds = [...used.keys()].sort()
  const count = data.groups.reduce((n, g) => n + g.entries.length, 0)
  const toc = data.groups.map((g) => `<li><a href="#${g.id}">${esc(g.title)}</a> (${g.entries.length})</li>`).join('\n          ')
  const sections = data.groups
    .map((g) => `
        <h2 id="${g.id}">${esc(g.title)}</h2>${g.note ? `\n        <p>${esc(g.note)}</p>` : ''}
        <ul class="dt-list">
          ${g.entries.map(entryHtml).join('\n          ')}
        </ul>`)
    .join('\n')
  const texts = textIds
    .map((id) => `<details id="t-${id}"><summary>Lizenztext ${id} <span class="dt-copy">(${used.get(id)} ${used.get(id) === 1 ? 'Bestandteil' : 'Bestandteile'})</span></summary><pre>${esc(data.texts[id])}</pre></details>`)
    .join('\n        ')
  const desc = 'Alle quelloffenen Bestandteile von ResQDocs (App, Bridge-Firmware, Online-Editor, KI-Seite und Webseite) mit Version, Lizenz, Copyright und vollständigem Lizenztext.'
  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="only light" />
    <meta name="robots" content="index,follow" />
    <title>Drittanbieter-Lizenzen – ResQDocs</title>
    <meta name="description" content="${esc(desc)}" />
    <link rel="canonical" href="https://resqdocs.app/lizenz/drittanbieter/" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="ResQDocs" />
    <meta property="og:locale" content="de_DE" />
    <meta property="og:url" content="https://resqdocs.app/lizenz/drittanbieter/" />
    <meta property="og:title" content="Drittanbieter-Lizenzen – ResQDocs" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:image" content="https://resqdocs.app/og.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/signet.svg" />
    <link rel="stylesheet" href="/site.css" />
    <link rel="stylesheet" href="/legal.css" />
    <style>
      .dt-list { list-style: none; padding: 0; margin: 0 0 1.5rem; }
      .dt-list li { padding: .5rem 0; border-bottom: 1px solid #e2e7f2; overflow-wrap: anywhere; }
      .dt-copy { color: #5b6684; font-size: .9em; }
      .dt-toc { margin: 0 0 1.5rem; padding-left: 1.2em; }
      details { border-bottom: 1px solid #e2e7f2; padding: .5rem 0; }
      details pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: .8rem; line-height: 1.4; max-height: 60vh; overflow: auto; }
      code { overflow-wrap: anywhere; }
    </style>
  </head>
  <body>
    <a class="rq-skip" href="#inhalt">Zum Inhalt springen</a>
    <header class="rq-top">
      <div class="rq-wrap rq-bar">
        <a class="rq-brand" href="/" aria-label="ResQDocs Startseite">
          <img src="/img/logo-kopf.png" alt="Logo von ResQDocs" width="26" height="30" />
          <span>Res<span class="rq-q">Q</span>Docs</span>
        </a>
        <nav class="rq-nav" aria-label="Hauptnavigation">
          <a href="/#ablauf">So funktioniert es</a>
          <a href="/#funktionen">Funktionen</a>
          <a href="/#bridge">Bridge bauen</a>
          <a href="/#vorlagen">Vorlagen</a>
          <a href="/#datenschutz">Datenschutz</a>
          <a href="/#fragen">Fragen</a>
          <a href="/anleitung/">Anleitung</a>
        </nav>
        <a class="rq-btn" href="/#laden">App laden</a>
      </div>
      <div class="rq-wrap rq-pagehead">
        <p class="rq-mark"><span aria-hidden="true"># </span><span class="mark-text">Lizenz</span><span class="mark-fill" aria-hidden="true"> ================================================================================</span></p>
        <h1>Drittanbieter-Lizenzen</h1>
        <p class="rq-lead">Quelloffene Bestandteile von ResQDocs ${esc(version)}, mit Copyright-Hinweisen und vollständigen Lizenztexten.</p>
      </div>
    </header>

    <main id="inhalt">
      <article class="card">
        <p>
          ResQDocs selbst steht unter der GPL-3.0-or-later (siehe <a href="/lizenz/">Lizenz</a>). Die folgenden ${count}
          Bestandteile stammen von anderen Projekten und stehen unter ihren eigenen Lizenzen. Wir danken allen, die sie
          entwickeln und pflegen. Diese Liste wird aus denselben Daten erzeugt wie die Liste in der App.
        </p>
        <ul class="dt-toc">
          ${toc}
          <li><a href="#texte">Lizenztexte</a> (${textIds.length})</li>
        </ul>
${sections}

        <h2 id="texte">Lizenztexte</h2>
        <p>Jeder Text steht hier nur einmal, auch wenn mehrere Bestandteile ihn verwenden.</p>
        ${texts}

        <p class="stand">Stand: ResQDocs ${esc(version)}</p>
      </article>
    </main>

    <footer class="rq-foot">
      <div class="rq-wrap rq-foot-in">
        <span>© 2026 ResQDocs</span>
        <nav aria-label="Rechtliches und Hilfe">
          <a href="/">Startseite</a>
          <a href="/anleitung/">Anleitung</a>
          <a href="/impressum/">Impressum</a>
          <a href="/datenschutz/">Datenschutz</a>
          <a href="/lizenz/">Lizenz</a>
        </nav>
      </div>
    </footer>
  </body>
</html>
`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const html = renderPage()
  if (process.argv.includes('--write')) {
    mkdirSync(path.dirname(PAGE), { recursive: true })
    writeFileSync(PAGE, html)
    console.log(`geschrieben: ${path.relative(ROOT, PAGE)} (${html.length} Zeichen)`)
  } else {
    const same = existsSync(PAGE) && readFileSync(PAGE, 'utf8') === html
    console.log(same ? 'Drittanbieter-Seite aktuell' : 'Drittanbieter-Seite veraltet: node scripts/licenses/page.mjs --write')
    process.exit(same ? 0 : 1)
  }
}
