// Renderer - Rework. Rein, deterministisch, node-testbar. Baut aus (Definition, Werten) Klartext.
// Definition = Container/Field-Baum; Werte = Record<id, FieldFill> (Einsatz). Der Default eines
// Felds wird HIER zur Render-Zeit aufgeloest (fillValue) - nie in den Werte-Store geschrieben.
// Layout: block (Default) = neue Zeile, inline = an die laufende Zeile (relativ zum vorherigen Element).
// Feld-Trenner: zwischen benachbarten INLINE-Elementen (vererbt von der Wurzel, pro Container
// ueberschreibbar); NICHT nach einem Inline-Titel (Suffix uebernimmt) und nicht bei noSeparatorBefore.

import type { Container, Field, FunctionNode, Heading, Node, FieldFill } from './model.ts'
import { DEFAULT_HEADING, DEFAULT_SEPARATOR } from './model.ts'
import { fillValue, defaultFill, functionStatus } from './fill.ts'
import { FUNCTION_REGISTRY } from './functions/registry.ts'
import { clozeOf, clozeLeftovers, joinCloze } from './cloze.ts'
import { clozeOwnOf, ownGapNodes, ownTextOn } from './clozeOwn.ts'
import type { Cloze } from './model.ts'
import { normalizeForTyping } from './typeable.ts'

type Values = Record<string, FieldFill>

/** Ergebnis eines Knoten-Renders: der Text UND ob seine Ausgabe einen Absatz DAVOR verlangt
 *  („Absatz davor" auf einem Banner - direkt, ODER von einem titel-losen Wrapper aus dem ersten Kind
 *  hochgereicht). So faellt die Absatz-Entscheidung EINPASSIG (jeder Knoten wird genau einmal gerendert,
 *  kein Neu-Rendern) und trotzdem ueber Container-Grenzen hinweg korrekt. */
interface Rendered {
  text: string
  leadsPara: boolean
  /** Zeilen, die als eigene Zeilen VOR bzw. NACH der ganzen Ausgabe stehen und nie in einen Satz gehören (Zusatz
   *  des Medikationsplans, Maintainer 2026-12-08). Sie wandern nach oben, bis eine Ebene sie setzen kann, ohne eine
   *  Zeile zu zerreißen: vor einen Titel in der Zeile, nie hinter einen Feld-Trenner. '' / fehlt = keine. */
  before?: string
  after?: string
}

/** Ausgabe samt Zeilen davor und danach, je als eigene Zeile. */
function withLines(r: { text: string; before?: string; after?: string }): string {
  return [r.before, r.text, r.after].filter((x) => !!x).join('\n')
}

/** Zugriff auf Elemente an anderer Stelle der Vorlage - für Lücken, die ihren Wert von dort übernehmen.
 *  Der Index entsteht erst beim ersten Zugriff; Vorlagen ohne solche Lücken zahlen nichts. */
interface Ctx {
  root: Container | null
  index?: Map<string, { node: Node; hidden: boolean }>
}

/** Feld/Funktion an anderer Stelle der Vorlage. null, wenn es fehlt oder in einem Abschnitt liegt, der
 *  „nicht erhoben" ist (dann steht sein Wert auch dort nicht in der Ausgabe). */
function elsewhere(ctx: Ctx, values: Values, id: string): Field | FunctionNode | null {
  if (!ctx.root) return null
  if (!ctx.index) {
    const index = new Map<string, { node: Node; hidden: boolean }>()
    const walk = (node: Node, hidden: boolean): void => {
      index.set(node.id, { node, hidden })
      if (node.type !== 'container') return
      const inner = hidden || (!!node.excludable && (values[node.id] ?? defaultFill(node)).state === 'excluded')
      // Lücken eines Lückentexts mit eigenem Text ruhen: ihr Wert steht auch dort nicht in der Ausgabe.
      const resting = ownTextOn(node, values) ? new Set(ownGapNodes(node).map((n) => n.id)) : null
      for (const child of node.children) walk(child, inner || !!resting?.has(child.id))
    }
    walk(ctx.root, false)
    ctx.index = index
  }
  const hit = ctx.index.get(id)
  return hit && !hit.hidden && hit.node.type !== 'container' ? hit.node : null
}

/** Eine Ueberschrift bauen: prefix + Titel + suffix, dann Fuellzeichen je Bezug.
 *  - inclusive: width = Gesamtbreite inkl. Titel -> Zeile konstant breit.
 *  - exclusive: width = feste Anzahl Fuellzeichen nach dem Titel -> Gesamtbreite variiert. */
export function renderHeading(title: string, heading: Heading = DEFAULT_HEADING): string {
  // Schon hier in der getippten Form: Die Breite der Zeile zählt die Zeichen, die am Zielgerät ankommen
  // (aus einem Auslassungszeichen werden drei Punkte, ein Emoji entfällt).
  const head = normalizeForTyping(`${heading.prefix}${title}${heading.suffix}`)
  const fill = heading.fill ? normalizeForTyping(heading.fill)[0] ?? '' : ''
  if (!fill || heading.width <= 0) return head
  if (heading.fillMode === 'exclusive') return head + fill.repeat(heading.width)
  return head + fill.repeat(Math.max(0, heading.width - head.length))
}

/** Banner-/Trenner-Feld: Titel auf eigener Zeile (head\nvalue) -> strukturell ein BLOCK; darf NIE
 *  inline gejoint werden (sonst klebt der \n-haltige Banner hinter den Trenner). */
function isBannerField(node: Node): boolean {
  return (
    node.type === 'field' &&
    !!node.title &&
    !!node.showTitle &&
    (node.titleInline === false || (node.titleInline === undefined && !!node.multiline))
  )
}

/** Banner-Element (Titel auf eigener Zeile) - fuer die Block-/Absatz-Logik. Funktion UND Container:
 *  Banner = Titel + showTitle + nicht titleInline (der Titel steht ueber dem Inhalt) -> strukturell Block.
 *  Feld hat seine eigene Default-Logik (isBannerField). Kein Banner -> mit `inline` an die laufende Zeile. */
function isBannerNode(node: Node): boolean {
  if (node.type === 'field') return isBannerField(node)
  return !!node.title && !!node.showTitle && node.titleInline !== true
}

/** Ein Feld zu Text (+ leadsPara). Wert je Fuellzustand, optional Titel davor.
 *  - „Trenner-Funktion" (titleInline===false, oder mehrzeilig per Default): VOLLER Banner auf eigener
 *    Zeile, Wert in der naechsten Zeile.  - sonst inline: prefix+title+suffix+value.
 *  null = excluded ODER leer -> der Eltern-Join laesst es weg. */
function renderFieldR(field: Field, values: Values): Rendered | null {
  const raw = fillValue(field, values[field.id])
  if (raw === null) return null // excluded
  // In der getippten Form: Ein Wert, der nur aus Emojis oder unsichtbaren Zeichen besteht, ist leer.
  const value = normalizeForTyping(raw)
  let text: string
  if (field.title && field.showTitle) {
    const h = field.heading ?? DEFAULT_HEADING
    // Titel auf eigener Zeile: explizit (titleInline===false) ODER mehrzeilig ohne explizites Inline.
    const ownLine = field.titleInline === false || (field.titleInline === undefined && !!field.multiline)
    if (ownLine) {
      const head = renderHeading(field.title, h)
      text = value ? `${head}\n${value}` : head
    } else {
      text = `${h.prefix}${field.title}${h.suffix}${value}`
    }
  } else if (value === '') {
    return null
  } else {
    text = value
  }
  if (text === '') return null
  return { text, leadsPara: field.blankLineBefore === true && isBannerField(field) }
}

/** Funktions-Knoten zu Text (+ leadsPara): Body aus der Registry + optional Titel/Banner darueber.
 *  Leere Funktion ohne Titel -> null (entfaellt, wie excluded). Das Geschwister-Layout macht der Eltern-Join. */
function functionBody(node: FunctionNode, fill: FieldFill | undefined): string | null {
  return functionOut(node, fill)?.body ?? null
}

/** Body der Funktion und die Zeile, die nie in einen Satz gehört (FunctionDef.renderParts), getrennt. */
function functionOut(node: FunctionNode, fill: FieldFill | undefined): { body: string; line: string; after: boolean } | null {
  const def = FUNCTION_REGISTRY[node.functionKind]
  const custom = fill?.state === 'function' && fill.status === 'custom'
  // Unbekannte Funktion (Versions-Skew/Fremd-Import): keine Registry-Zeilen. Sie entfaellt wie bisher
  // KOMPLETT (auch mit Titel) - AUSSER es gibt Freitext (✎) oder einen Standardtext; die duerfen nicht
  // still verloren gehen (sonst widerspraeche die Ausgabe der „erfuellt"/Pflicht-Anzeige).
  if (!def && !custom && !(node.default && node.default.trim() !== '')) return null
  // Nicht erhoben (grau −): Funktion inkl. Titel entfaellt komplett (analog Container excluded).
  // AUSNAHME: eine Pflicht-Funktion darf nicht still verschwinden (required) -> faellt auf
  // Ergebnis/Standardtext zurueck statt zu entfallen (deckt sich mit isFunctionFilled/Pflicht-Anzeige).
  // functionStatus loest auch den Ausgangszustand auf (UNO Reverse: ohne Eintrag „nicht erhoben").
  if (functionStatus(node, fill) === 'excluded' && !node.required) return null
  // Freitext (✎ custom) ueberschreibt Zeilen/Standardtext; sonst die Zeilen aus der Registry (unbekannt:
  // keine), sonst der Standardtext-Fallback (node.default).
  // config steuert das Zeilen-Layout
  if (custom) return { body: fill.text ?? '', line: '', after: false }
  const parts = def?.renderParts ? def.renderParts(fill, node.config) : { body: def?.renderBody(fill, node.config) ?? '', line: '', after: false }
  return parts.body ? parts : { body: node.default ?? '', line: '', after: false }
}

/** Reiner Text eines Feldes oder einer Funktion OHNE Titel - das, was in einer Lücke eines Lückentexts
 *  steht. '' = leer oder nicht erhoben. Ohne die Zusatz-Zeile einer Funktion: die steht vor bzw. nach dem
 *  ganzen Lückentext (gapLine). */
export function gapText(node: Field | FunctionNode, fill: FieldFill | undefined): string {
  return (node.type === 'field' ? fillValue(node, fill) : functionBody(node, fill)) ?? ''
}

/** Die Zeile einer Funktion in einer Lücke, die als eigene Zeile vor oder nach dem Lückentext steht. */
function gapLine(node: Field | FunctionNode, fill: FieldFill | undefined): { line: string; after: boolean } | null {
  if (node.type !== 'function') return null
  const out = functionOut(node, fill)
  return out?.line ? { line: normalizeForTyping(out.line), after: out.after } : null
}

function renderFunctionR(node: FunctionNode, values: Values): Rendered | null {
  const out = functionOut(node, values[node.id])
  if (out === null) return null
  const effectiveBody = normalizeForTyping(out.body)
  // Die Zusatz-Zeile ist immer eine eigene Zeile: vor bzw. nach der ganzen Ausgabe der Funktion, auch vor einem
  // Titel in der Zeile („Dauermedikation: …“). Unter einem Titel auf eigener Zeile steht sie direkt unter ihm.
  const line = out.line ? normalizeForTyping(out.line) : ''
  let before = line && !out.after ? line : ''
  const after = line && out.after ? line : ''
  let text: string | null
  if (node.title && node.showTitle) {
    // Mit Titel zeigt sich die Ueberschrift auch ohne Daten (Editor-Vorschau); titleInline = Titel inline.
    const h = node.heading ?? DEFAULT_HEADING
    if (node.titleInline) text = `${h.prefix}${node.title}${h.suffix}${effectiveBody}`
    else {
      const head = renderHeading(node.title, h)
      text = effectiveBody ? `${head}\n${before ? `${before}\n` : ''}${effectiveBody}` : head
      before = ''
    }
  } else {
    text = effectiveBody || null
  }
  if (text === null || text === '') return null
  return { text, leadsPara: node.blankLineBefore === true && isBannerNode(node), before, after }
}

/** Geschwister zu Text fuegen (+ ob das ERSTE ausgegebene Kind einen Absatz davor verlangt - der
 *  Eltern-Container braucht das fuer die Naht Titel|erstes-Kind bzw. fuer eine transparente Gruppierung).
 *  - block (Default) = neue Zeile.  - leadsPara = Leerzeile davor.  - inline = an die laufende Zeile.
 *  Das ERSTE ausgegebene Kind bekommt hier nie einen fuehrenden Absatz (im selben Join steht nichts
 *  darueber); ob davor - eine Ebene hoeher - doch etwas steht, entscheidet der Eltern-Join via leadsPara. */
function joinNodesR(children: Node[], values: Values, sep: string, ctx: Ctx): Joined {
  let out = ''
  let started = false
  let firstLeadsPara = false
  let before = ''
  let after = ''
  let firstInline: Joined['firstInline']
  for (const child of children) {
    const r = renderNodeR(child, values, sep, ctx)
    if (r === null || r.text === '') continue // leere/excluded Kinder zaehlen nicht als „vorheriges Element"
    if (!started) {
      out = r.text
      firstLeadsPara = r.leadsPara
      if (!r.leadsPara && !r.before && child.inline && (child.type === 'field' ? !isBannerField(child) : !isBannerNode(child))) {
        firstInline = { noSep: child.noSeparatorBefore === true }
      }
      before = r.before ?? '' // steht vor dem ganzen Join: die Ebene darüber setzt sie
      after = r.after ?? ''
      started = true
      continue
    }
    // Eine eigene Zeile (Zusatz) des vorigen Kindes steht hinter ihm; danach geht es auf einer neuen Zeile weiter.
    const ownLine = after !== '' || !!r.before
    if (after) out += `\n${after}`
    const lead = r.before ? `${r.before}\n` : ''
    if (r.leadsPara) {
      out += `\n\n${lead}${r.text}` // Absatz: Leerzeile davor (Banner mit blankLineBefore - direkt oder hochgereicht)
    } else if (!ownLine && child.inline && (child.type === 'field' ? !isBannerField(child) : !isBannerNode(child))) {
      out += (child.noSeparatorBefore ? '' : sep) + r.text // inline an die laufende Zeile (Banner bleibt Block)
    } else {
      out += `\n${lead}${r.text}`
    }
    after = r.after ?? ''
  }
  return { text: out, firstLeadsPara, before, after, ...(firstInline ? { firstInline } : {}) }
}

interface Joined {
  text: string
  firstLeadsPara: boolean
  /** Erstes sichtbares Kind will an die laufende Zeile (fortlaufend, kein Banner, keine eigene Zeile davor);
   *  noSep: ohne Trenner. Nur der Lückentext nutzt das (Element direkt hinter dem Satz). */
  firstInline?: { noSep: boolean }
  /** Eigene Zeilen vor bzw. nach dem ganzen Join (siehe Rendered.before/after). */
  before: string
  after: string
}

/** Lückentext eines Abschnitts: der Satz mit den Werten der Lücken, darunter die Kinder, die in keiner
 *  Lücke stehen. In der Lücke steht nur der Wert (ohne Titel des Feldes). */
function clozeSentenceR(container: Container, cloze: Cloze, values: Values, ctx: Ctx): { text: string; before: string; after: string } {
  const own = new Map<string, Field | FunctionNode>()
  for (const child of container.children) if (child.type !== 'container') own.set(child.id, child)
  // Zusatz-Zeilen der Funktionen in Lücken: nie in den Satz, sondern als eigene Zeile vor bzw. nach dem ganzen
  // Lückentext (je Funktion einmal, auch wenn sie mehrfach im Text steht).
  const before: string[] = []
  const after: string[] = []
  const seen = new Set<string>()
  const text = joinCloze(
    cloze.parts.map((part) => {
      if (typeof part === 'string') return { text: part }
      const node = own.get(part.gap) ?? elsewhere(ctx, values, part.gap)
      if (!node) return { gap: '' }
      const gap = normalizeForTyping(gapText(node, values[node.id]))
      const line = gap && !seen.has(node.id) ? gapLine(node, values[node.id]) : null
      seen.add(node.id)
      if (line) (line.after ? after : before).push(line.line)
      return { gap }
    }),
  )
  return { text, before: text ? before.join('\n') : '', after: text ? after.join('\n') : '' }
}

/** Mit eigenem Text (clozeOwn.ts) steht dieser an der Stelle des Satzes; die Elemente unter dem Lückentext
 *  bleiben, wie sie sind. Ein leerer eigener Text gibt keinen Satz aus. */
function renderClozeR(container: Container, cloze: Cloze, values: Values, sep: string, ctx: Ctx): Joined {
  const s = ownTextOn(container, values)
    ? { text: (clozeOwnOf(values[container.id])?.text ?? '').trim(), before: '', after: '' }
    : clozeSentenceR(container, cloze, values, ctx)
  const rest = joinNodesR(clozeLeftovers(container, cloze), values, sep, ctx)
  if (s.text === '') return rest
  if (rest.text === '') return { text: s.text, firstLeadsPara: false, before: s.before, after: s.after }
  // Fortlaufend (Schalter am Element, Standard für neu eingefügte Elemente im Lückentext): direkt hinter dem Satz in
  // derselben Zeile. Nach einem Satzzeichen mit Leerzeichen, sonst mit dem Trenner des Abschnitts.
  if (rest.firstInline && !s.after && !rest.before) {
    const glue = rest.firstInline.noSep ? '' : /[.!?:;,]$/.test(s.text) ? ' ' : sep
    return { text: `${s.text}${glue}${rest.text}`, firstLeadsPara: false, before: s.before, after: rest.after }
  }
  const tail = `${rest.firstLeadsPara ? '\n\n' : '\n'}${rest.before ? `${rest.before}\n` : ''}${rest.text}`
  return { text: `${s.text}${s.after ? `\n${s.after}` : ''}${tail}`, firstLeadsPara: false, before: s.before, after: rest.after }
}

function renderContainerR(container: Container, values: Values, inheritedSep: string, ctx: Ctx): Rendered | null {
  // 2-stufiger Container-Status: „nicht erhoben" -> ganzer Container (inkl. Kinder) entfaellt.
  // „Nicht erhoben" -> der ganze Container entfaellt. Der Ausgangszustand ist knotenabhaengig:
  // mit defaultExcluded (UNO Reverse) startet der Abschnitt ausgeblendet und erscheint erst, wenn
  // der Anwender ihn einschaltet.
  if (container.excludable && (values[container.id] ?? defaultFill(container)).state === 'excluded') return null
  const sep = container.separator ?? inheritedSep // zentral an der Wurzel, pro Container ueberschreibbar
  const cloze = clozeOf(container)
  const joined = cloze ? renderClozeR(container, cloze, values, sep, ctx) : joinNodesR(container.children, values, sep, ctx)
  const hasBody = joined.text !== ''
  // Kinder leer UND emptyText gesetzt -> Ersatztext (Container bleibt sichtbar).
  const body = hasBody ? joined.text : (container.emptyText ?? '')
  if (container.title && container.showTitle) {
    const h = container.heading ?? DEFAULT_HEADING
    let text: string
    // Eigene Zeilen davor (Zusatz): vor einem Titel in der Zeile wandern sie nach oben, unter einem Titel auf eigener
    // Zeile stehen sie direkt unter ihm (wie bei einer Funktion mit Titel auf eigener Zeile).
    let before = joined.before
    if (container.titleInline) {
      text = `${h.prefix}${container.title}${h.suffix}${body}`
    } else {
      const head = renderHeading(container.title, h)
      // Absatz zwischen Titel-Banner und erstem echten Kind, wenn dieses „Absatz davor" verlangt.
      text = body ? `${head}${hasBody && joined.firstLeadsPara ? '\n\n' : '\n'}${before ? `${before}\n` : ''}${body}` : head
      before = ''
    }
    // leadsPara des Containers selbst = sein eigenes blankLineBefore-Flag (nur bei Banner-Container).
    return { text, leadsPara: container.blankLineBefore === true && isBannerNode(container), before, after: joined.after }
  }
  // Transparenter Wrapper (kein eigener Titel in der Ausgabe): reicht den Absatz-Wunsch des ersten
  // ausgegebenen Kindes nach oben durch, damit „Absatz davor" nicht an der Gruppierungsgrenze verloren geht.
  // AUSNAHME: ein explizit als `inline` markierter Wrapper wird - wie bisher - inline an die laufende Zeile
  // gejoint und reicht KEINEN Absatz hoch (widerspruechliche, nur per JSON erreichbare Konfiguration). So
  // bleibt das Alt-Verhalten exakt erhalten und es aendern sich ausschliesslich die #3-Absatz-Faelle.
  if (body === '') return null
  return { text: body, leadsPara: container.inline ? false : joined.firstLeadsPara, before: joined.before, after: joined.after }
}

function renderNodeR(node: Node, values: Values, sep: string, ctx: Ctx): Rendered | null {
  if (node.type === 'container') return renderContainerR(node, values, sep, ctx)
  if (node.type === 'function') return renderFunctionR(node, values)
  return renderFieldR(node, values)
}

// --- Oeffentliche String-API (unveraendert fuer App + Tests) ---
//
// Der Text kommt hier so heraus, wie die Bridge ihn tippt (normalizeForTyping in typeable.ts): gleichwertige
// Zeichen ersetzt, Emojis und unsichtbare Zeichen entfernt. Das geschieht an dieser einen Stelle und nicht
// erst bei der Übergabe an die Bridge, damit die Vorschau in App und Online-Editor genau den Text zeigt, der
// am Zielgerät ankommt, und Zeichenzahl, Fortschritt und der Text für den Knopf an der Bridge denselben Text
// meinen. Vorlagen und Eingaben bleiben unverändert gespeichert; ersetzt wird nur in der Ausgabe.

// `root` = die ganze Vorlage. Nur nötig, wenn ein TEIL gerendert wird und ein Lückentext darin Werte von
// anderer Stelle der Vorlage übernimmt; ohne Angabe wird nur im übergebenen Teil gesucht.
export function renderContainer(
  container: Container,
  values: Values = {},
  inheritedSep: string = DEFAULT_SEPARATOR,
  root: Container | null = container,
): string {
  const r = renderContainerR(container, values, inheritedSep, { root })
  return normalizeForTyping(r ? withLines(r) : '')
}

export function renderNode(
  node: Node,
  values: Values = {},
  sep: string = DEFAULT_SEPARATOR,
  root: Container | null = node.type === 'container' ? node : null,
): string | null {
  const r = renderNodeR(node, values, sep, { root })
  const text = r ? withLines(r) : undefined
  return text == null ? null : normalizeForTyping(text)
}

/** Der Satz eines Lückentexts, genau wie er mit den Lücken gerade im Protokoll stünde (ohne Überschrift und
 *  ohne die Elemente darunter), auch wenn der Abschnitt gerade seinen eigenen Text ausgibt. Grundlage für
 *  das Übernehmen in den eigenen Text und für den Hinweis „Lückentext seither geändert“. Die Zusatz-Zeile einer
 *  Funktion in einer Lücke steht wie im Protokoll als eigene Zeile davor bzw. danach, damit sie beim Übernehmen
 *  in den eigenen Text nicht verloren geht. */
export function renderClozeSentence(container: Container, values: Values = {}, root: Container | null = container): string {
  const cloze = clozeOf(container)
  return cloze ? normalizeForTyping(withLines(clozeSentenceR(container, cloze, values, { root }))) : ''
}

/** Wurzel-Container + Einsatz-Werte -> Klartext. */
export function render(root: Container, values: Values = {}): string {
  return renderContainer(root, values, DEFAULT_SEPARATOR)
}
