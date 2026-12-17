// Drittanbieter der Webangebote (Online-Editor, KI-Seite, Webseite): welche npm-Pakete ihre Bundles ausliefern, und
// eine Prüfung im Build, dass die Liste stimmt. Die Seite resqdocs.app/lizenz/drittanbieter/ (page.mjs) nennt sie
// zusammen mit der App und der Bridge-Firmware.
//
// Erwartet wird je Angebot: Produktionsbaum des eigenen Lockfiles (ohne eigene Pakete @resqdocs/*), dazu CSS-Pakete,
// deren Stylesheet im Build landet (Tailwind, daisyUI), und fest benannte Entwicklungs-Abhängigkeiten, die trotzdem
// ins Bundle kommen (hls.js auf der Webseite). Der Build schlägt fehl, wenn das Bundle davon abweicht.
import path from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { ROOT, TextStore, lockEntry, productionTree, readNpmPackage, readTextFile, datasetProblems } from './lib.mjs'
import { packageDirOf } from './vite-plugin.mjs'

/** Abhängigkeiten von Vue, die nur beim Bauen laufen (Vorlagen-Compiler und seine Werkzeuge) und nie im Bundle stehen.
 *  Nach Namen, nicht nach Version: Ein Update ändert daran nichts. */
const VUE_BUILD_ONLY = [
  '@babel/helper-string-parser', '@babel/helper-validator-identifier', '@babel/parser', '@babel/types',
  '@jridgewell/sourcemap-codec', '@vue/compiler-core', '@vue/compiler-dom', '@vue/compiler-sfc', '@vue/compiler-ssr',
  '@vue/server-renderer', 'csstype', 'entities', 'estree-walker', 'magic-string', 'nanoid', 'picocolors', 'postcss',
  'source-map-js',
]
/** Sammelpakete, deren Code über ihre Teilpakete im Bundle steckt (vue -> @vue/runtime-*): bleiben genannt, auch wenn
 *  das Bundle sie nicht als eigenes Modul führt. */
const UMBRELLA = new Set(['vue'])

export const WEB_APPS = {
  editor: { title: 'Online-Editor', host: 'editor.resqdocs.app', dir: 'apps/protocol-editor', css: ['tailwindcss', 'daisyui'], extra: [], notInBundle: [...VUE_BUILD_ONLY, '@zxing/text-encoding'] },
  ki: { title: 'KI-Seite', host: 'ai.resqdocs.app', dir: 'apps/ai-page', css: ['tailwindcss'], extra: [], notInBundle: VUE_BUILD_ONLY },
  web: { title: 'Webseite', host: 'resqdocs.app', dir: 'apps/landing-page', css: [], extra: ['hls.js'], notInBundle: [] },
}

const own = (name) => name.startsWith('@resqdocs/')

/** Erwartete Pakete eines Angebots als { key: name@version, dir }. */
export function webExpected(appKey) {
  const app = WEB_APPS[appKey]
  const appDir = path.join(ROOT, app.dir)
  const out = new Map()
  const skip = new Set(app.notInBundle)
  for (const p of productionTree(appDir)) {
    if (own(p.name) || skip.has(p.name)) continue
    out.set(`${p.name}@${p.version}`, path.join(appDir, p.key))
  }
  for (const name of [...app.css, ...app.extra]) {
    const v = lockEntry(name, appDir)
    if (!v) throw new Error(`${app.dir}: ${name} fehlt im Lockfile`)
    out.set(`${name}@${v.version}`, path.join(appDir, 'node_modules', name))
  }
  return [...out].map(([key, dir]) => ({ key, dir })).sort((a, b) => a.key.localeCompare(b.key))
}

/** Datensatz eines Angebots (gleiche Form wie die Gruppen der App). */
export function webDataset(appKey, store = new TextStore()) {
  return webExpected(appKey).map(({ dir }) => {
    const { dir: _d, ...p } = readNpmPackage(dir, store)
    if (!p.texts.length && p.license) p.texts.push(store.add(readTextFile(`${p.license}.txt`)))
    return p
  })
}

/** Vite-Plugin für Editor, KI-Seite und Webseite: Bundle gegen die Erwartung prüfen, Lizenzen prüfen. */
export function webLicensesGuard(appKey) {
  const app = WEB_APPS[appKey]
  return {
    name: 'resqdocs-web-licenses',
    apply: 'build',
    generateBundle(_options, bundle) {
      const keys = new Set()
      let css = ''
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          for (const id of item.moduleIds ?? Object.keys(item.modules ?? {})) {
            const dir = packageDirOf(id)
            if (!dir || !existsSync(path.join(dir, 'package.json'))) continue
            const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
            if (!own(pkg.name)) keys.add(`${pkg.name}@${pkg.version}`)
          }
        } else if (item.fileName.endsWith('.css')) css += String(item.source)
      }
      const marks = { tailwindcss: 'tailwindcss v', daisyui: 'daisyui' }
      for (const name of app.css) {
        if (!css.includes(marks[name])) this.error(`Lizenzen (${app.title}): Stylesheet ohne ${name}, WEB_APPS in scripts/licenses/web.mjs prüfen`)
        keys.add(`${name}@${lockEntry(name, path.join(ROOT, app.dir)).version}`)
      }
      const expected = new Set(webExpected(appKey).map((e) => e.key))
      const mismatch = [
        ...[...keys].filter((k) => !expected.has(k)).map((k) => `${k} steckt im Bundle, fehlt aber in der Erwartung`),
        ...[...expected].filter((k) => !keys.has(k) && !UMBRELLA.has(k.slice(0, k.lastIndexOf('@')))).map((k) => `${k} wird erwartet, steckt aber nicht im Bundle (sonst unter notInBundle eintragen)`),
      ]
      if (mismatch.length) this.error(`Lizenzen (${app.title}): Bundle und Erwartung passen nicht zusammen, WEB_APPS in scripts/licenses/web.mjs anpassen und die Seite neu erzeugen (node scripts/licenses/page.mjs --write):\n- ${mismatch.join('\n- ')}`)
      const store = new TextStore()
      const problems = datasetProblems({ groups: { [appKey]: webDataset(appKey, store) }, texts: store.texts })
      if (problems.length) this.error(`Lizenzen (${app.title}):\n- ${problems.join('\n- ')}`)
    },
  }
}
