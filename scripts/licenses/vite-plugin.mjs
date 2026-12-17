// Vite-Plugin: legt beim Build die Liste der Drittanbieter-Lizenzen als dist/third-party-licenses.bin ab (JSON,
// gzip-gepackt; ein Viertel der Größe, die App entpackt mit DecompressionStream).
// Die npm-Pakete stammen aus dem fertigen Bundle (nur was wirklich ausgeliefert wird, auch nachgeladene Teile),
// dazu Tailwind und daisyUI (deren CSS steckt im Stylesheet), die nativen Bibliotheken von iOS und Android und
// die Bestandteile der Bridge-Firmware aus den gepflegten Listen. Die App lädt die Datei erst beim Öffnen der
// Seite, ohne Netz. Der Build schlägt fehl, wenn eine Lizenz fehlt oder nicht erlaubt ist oder wenn das Bundle
// nicht zum Lockfile und den gepflegten Listen passt.
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { APP, buildDataset, CSS_PACKAGES, datasetProblems, expectedBundled, loadLists, productionTree } from './lib.mjs'

// Gleicher Name wie in apps/pico-pwa/src/licenses/thirdPartyLicenses.ts. Endung .bin: kein Server soll die Datei als
// gzip-Übertragung deuten und unterwegs entpacken (die App liest beides).
export const LICENSES_FILE = 'third-party-licenses.bin'

/** Paketordner (…/node_modules/<name>) zu einer Modul-Kennung, sonst null (eigener Code, virtuelle Module). */
export function packageDirOf(id) {
  const clean = id.replace(/^\0/, '').split('?')[0].replace(/\\/g, '/')
  const at = clean.lastIndexOf('/node_modules/')
  if (at < 0) return null
  const rest = clean.slice(at + '/node_modules/'.length).split('/')
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]
  return clean.slice(0, at) + '/node_modules/' + name
}

function keyOf(dir) {
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
  return `${pkg.name}@${pkg.version}`
}

/** Abweichungen zwischen Bundle und Erwartung als lesbare Meldungen. */
export function bundleMismatch(actual, expected) {
  const a = new Set(actual)
  const e = new Set(expected)
  const msgs = []
  for (const k of actual) if (!e.has(k)) msgs.push(`${k} steckt im Bundle, steht aber in apps/pico-pwa/licenses/npm-not-in-bundle.json oder fehlt im Lockfile`)
  for (const k of expected) if (!a.has(k)) msgs.push(`${k} gehört laut Lockfile zur App, steckt aber nicht im Bundle: in apps/pico-pwa/licenses/npm-not-in-bundle.json mit Grund eintragen`)
  return msgs
}

/** Paketordner laut Lockfile (Entwicklungsserver: kein Bundle vorhanden). */
function dirsFromLock() {
  const skip = new Set(loadLists().notInBundle.map((e) => `${e.name}@${e.version}`))
  return productionTree()
    .filter((p) => !skip.has(`${p.name}@${p.version}`))
    .map((p) => path.join(APP, p.key))
}

export function thirdPartyLicensesPlugin() {
  return {
    name: 'resqdocs-third-party-licenses',
    configureServer(server) {
      server.middlewares.use(`/${LICENSES_FILE}`, (_req, res) => {
        res.setHeader('Content-Type', 'application/octet-stream')
        res.end(gzipSync(JSON.stringify(buildDataset(dirsFromLock()))))
      })
    },
    generateBundle(_options, bundle) {
      const dirs = new Set()
      let css = ''
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          for (const id of item.moduleIds ?? Object.keys(item.modules ?? {})) {
            const dir = packageDirOf(id)
            if (dir) dirs.add(dir)
          }
        } else if (item.fileName.endsWith('.css')) css += String(item.source)
      }
      // Tailwind und daisyUI kommen als CSS, nicht als Module. Fehlt ihr Anteil, stimmt die feste Ergänzung nicht mehr.
      if (!css.includes('tailwindcss v') || !css.includes('daisyui')) {
        this.error(`Lizenzen: Stylesheet ohne Tailwind/daisyUI, die feste Ergänzung (${CSS_PACKAGES.join(', ')}) prüfen`)
      }
      const actual = [...new Set([...dirs].map(keyOf).concat(CSS_PACKAGES.map((n) => keyOf(path.join(APP, 'node_modules', n)))))].sort()
      const mismatch = bundleMismatch(actual, expectedBundled())
      if (mismatch.length) this.error(`Lizenzen: Bundle und Lockfile passen nicht zusammen:\n- ${mismatch.join('\n- ')}`)
      const data = buildDataset([...dirs].sort())
      const problems = datasetProblems(data)
      if (problems.length) this.error(`Lizenzen:\n- ${problems.join('\n- ')}`)
      this.emitFile({ type: 'asset', fileName: LICENSES_FILE, source: gzipSync(JSON.stringify(data), { level: 9 }) })
    },
  }
}
