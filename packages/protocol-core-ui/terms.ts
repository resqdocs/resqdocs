// terms.ts - alle ⓘ-Erklaerungen an einer Stelle. Gilt fuer App und Online-Editor.
//
// {einsatz}, {vorlagen}, {einstellungen} im Text werden zu einem Tab-Verweis mit Icon (TabRef): So ist
// klar, dass der Tab gemeint ist und nicht der Einsatz selbst.
// Einheitliche Begriffe in der Oberflaeche (nomenclature.test.ts prueft die Altbegriffe). Datenformat und Code behalten
// ihre Namen, nur die Anzeige folgt dieser Liste:
//   Vorlagen = der Tab und Oberbegriff für drei Arten (Maintainer 2026-12-16):
//     Protokollvorlage (Code: protocol; nicht Vorlage allein, nicht Protokoll-Vorlage) · Protokollbaustein (Code: block; nicht
//     gespeicherter Abschnitt, nicht Baustein) · Textvorlage (Code: snippet; nicht Textbaustein, nicht Mustertext)
//   Protokolltext (nicht Ausgabe, Ausgabetext) · Abschnitt (type 'container') · Feld (nicht Befund) · Funktion (nicht Rechner)
//   Option (Eintrag einer Auswahlliste) · Standardwert (nicht Standardtext, Normalbefund) · Kennung (nicht Identifier)
//   Zustaende: bestaetigt, eigener Wert, nicht erhoben · Medikationsplan (nicht Medikamentenplan, BMP)
//   Bridge (nicht Geraet, Pico) · Bridge-ID · Zielgeraet (nicht NIDA, Ziel-OS) · An Zielgeraet senden
//   Eigene Bridge (nicht Verwalter) · Gast bzw. „Für diese Schicht“
//   Sicherung (nicht Backup) · Exportieren (nicht als Datei sichern) · Loeschen (was weg ist) · Einfuehrung (nicht Tour)
//   KI-Assistent = dein eigenes LLM, KI-Tool = unsere Seite (nicht LLM, KI-Hilfe)
//   Protokolltext (nicht Protokoll allein) · „Abschnitte“ allein nur im Aufbau · Als Protokollbaustein speichern
//   Einsatzentwurf (eine Schreibweise) · Einsatz löschen (nicht Abschließen) · Link & QR
//   Fehlerprotokoll (technisches Protokoll für „Fehler melden“; nie „Protokoll“ allein, das wäre der Protokolltext)
//   Protokollvorlage ohne Titel: „Unbenannte Protokollvorlage“, Element ohne Titel: „Feld ohne Titel“ usw. (nodeLabel.ts, nie die Kennung)

export type TabName = 'einsatz' | 'vorlagen' | 'einstellungen'
export const TAB_LABEL: Record<TabName, string> = {
  einsatz: 'Einsatz',
  vorlagen: 'Vorlagen',
  einstellungen: 'Einstellungen',
}

export interface InfoText {
  title: string
  text?: string
  items?: { term: string; text: string }[]
  /** So sieht es im Protokolltext aus. terms.examples.test.ts prueft jede Ausgabe gegen den echten Renderer. */
  examples?: { label: string; output: string }[]
}

const SECTION = 'Fasst zusammengehörige Felder unter einer Überschrift zusammen, z. B. „Anamnese“. Abschnitte lassen sich ineinander verschachteln.'
const FIELD = 'Eine einzelne Angabe in der Protokollvorlage, z. B. „Atmung“: frei eingeben oder aus einer Liste wählen.'
const FUNCTION = 'Fertige Eingabehilfe für Aufwendigeres: Medikationsplan, Kontakte/Ärzte, Pack-Years, NEWS2, LAMS, FAST4D, ZOPS, Sgarbossa, EGSYS, BMI und PERRLA.'
const SNIPPET = 'Fertiger Text, den du einmal anlegst und immer wieder nutzt. In der Protokollvorlage wird daraus ein Feld mit diesem Text, im {einsatz} landet er direkt im Feld.'
const CLOZE = 'Ein frei geschriebener Text, in dem Felder als Lücken stehen. Im {einsatz} tippst du die Lücken mit „Ausfüllen“ der Reihe nach durch.'
const SAVED_SECTION = 'Ein Abschnitt samt Inhalt, den du gespeichert hast, um ihn in andere Protokollvorlagen einzufügen. Eingefügt wird immer eine Kopie: Spätere Änderungen wirken nicht auf bereits eingefügte Kopien.'

export const INFO = {
  fillStates: {
    title: 'Felder ausfüllen',
    text: 'Tippe je Feld auf das Zeichen links. Die Vorschau zeigt den Protokolltext.',
    items: [
      { term: '✓', text: 'bestätigt' },
      { term: '✎', text: 'eigener Wert' },
      { term: '−', text: 'nicht erhoben, erscheint nicht im Protokolltext' },
    ],
  },
  addMenu: {
    title: 'Was kann ich hinzufügen?',
    items: [
      { term: 'Abschnitt', text: SECTION },
      { term: 'Feld', text: FIELD },
      { term: 'Lückentext', text: CLOZE },
      { term: 'Funktion', text: FUNCTION },
      { term: 'Textvorlage', text: SNIPPET },
      { term: 'Protokollbaustein', text: SAVED_SECTION },
    ],
  },
  section: { title: 'Abschnitt', text: SECTION },
  field: { title: 'Feld', text: FIELD },
  function: { title: 'Funktion', text: FUNCTION },
  snippets: { title: 'Textvorlagen', text: SNIPPET },
  // ⓘ der Gruppe Protokollvorlagen im Tab Vorlagen: alle drei Gruppen tragen eins, Pfeile und ⓘ stehen bündig (Maintainer 2026-12-16).
  protocolTemplates: { title: 'Protokollvorlagen', text: 'Der Aufbau eines Protokolls aus Abschnitten, Feldern und Funktionen. Im {einsatz} wählst du eine Protokollvorlage und füllst sie aus, daraus entsteht der Protokolltext. Bearbeiten geht hier oder bequemer im Online-Editor an Tablet oder PC.' },
  snippetGaps: {
    title: 'Lücken in der Textvorlage',
    text: 'Fügst du die Textvorlage im {einsatz} ein, fragt das Ausfüll-Fenster jede Lücke der Reihe nach ab. Was leer bleibt, steht als „…“ im Text. Im Text steht eine Lücke in doppelten geschweiften Klammern, so lässt sie sich auch von Hand schreiben.',
    items: [
      { term: 'Freitext, z. B. {{Grund}}', text: 'Du schreibst selbst. Die Bezeichnung sagt, was in die Lücke gehört.' },
      { term: 'Auswahl, z. B. {{ja|nein|unklar}}', text: 'Du tippst eine der Optionen an.' },
    ],
  },
  savedSections: { title: 'Protokollbausteine', text: `${SAVED_SECTION} Anlegen: in {vorlagen} unter den Eigenschaften eines Abschnitts „Als Protokollbaustein speichern“ wählen.` },
  savedSectionsEditor: { title: 'Protokollbausteine', text: `${SAVED_SECTION} Anlegen: unter den Eigenschaften eines Abschnitts „Als Protokollbaustein speichern“ wählen.` },
  saveForOtherTemplates: {
    title: 'Als Protokollbaustein speichern',
    text: 'Legt eine Kopie dieses Abschnitts mit allem, was darin liegt, in {vorlagen} bei den Protokollbausteinen ab. Über das ＋ fügst du ihn dann in jede Protokollvorlage ein.',
  },
  saveForOtherTemplatesEditor: {
    title: 'Als Protokollbaustein speichern',
    text: 'Legt eine Kopie dieses Abschnitts mit allem, was darin liegt, unter „Protokollbausteine“ ab. Über das ＋ fügst du ihn dann in jede Protokollvorlage ein.',
  },
  defaultValue: {
    title: 'Standardwert',
    text: 'Dieser Text steht im {einsatz} schon im Feld und kommt so in den Protokolltext, wenn du nichts änderst.',
  },
  options: {
    title: 'Auswahl-Optionen',
    text: 'Mit Optionen wird das Feld im {einsatz} zur Auswahlliste, die markierte Option ist vorausgewählt. Ohne Optionen bleibt es ein normales Textfeld. Bei Mehrfachauswahl gibt es je Option das Häkchen „allein“: Eine solche Option steht nie zusammen mit anderen. Wählst du sie, werden die anderen abgewählt; wählst du eine andere, verschwindet sie. Typisch für „keine“ oder „unauffällig“.',
  },
  allowCustom: {
    title: '„individuell“ erlauben',
    text: 'Hängt an die Liste den Eintrag ✎ individuell an. Ein Tipp darauf macht im {einsatz} aus der Liste ein Textfeld, gefüllt mit dem, was gerade ausgewählt ist, und du schreibst frei weiter. Der Schalter vor dem Titel (✓ → ✎) führt an dieselbe Stelle.',
  },
  customMultiline: {
    title: 'Großes Textfeld bei „individuell“',
    text: 'Wählst du im {einsatz} „individuell“, schreibst du in einem großen Textfeld statt in einer Zeile. Sinnvoll für längere Texte. Im Protokolltext steht in beiden Fällen dasselbe.',
  },
  customStartEmpty: {
    title: '„individuell“ startet leer',
    text: 'Wählst du im {einsatz} „individuell“, ist das Feld leer und du schreibst einen ganz eigenen Text. Ohne den Schalter steht dort zuerst die aktuelle Auswahl, an der du weiterschreiben kannst. Was du selbst schon geschrieben hast, bleibt in beiden Fällen stehen.',
  },
  ownStartEmpty: {
    title: 'Eigener Wert startet leer',
    text: 'Tippst du im {einsatz} auf ✎ (eigener Wert), ist das Feld leer und du schreibst einen ganz eigenen Text. Ohne den Schalter steht dort zuerst der Standardwert, an dem du weiterschreiben kannst. Was du selbst schon geschrieben hast, bleibt in beiden Fällen stehen.',
  },
  multiple: {
    title: 'Mehrfachauswahl',
    text: 'Im {einsatz} lassen sich mehrere Optionen ankreuzen. Mit „allein“ markierst du Optionen wie „keine“, die nie zusammen mit anderen stehen.',
  },
  defaultYield: {
    title: 'Standardwert weicht',
    text: 'Wählst du im {einsatz} eine weitere Option, verschwindet der Standardwert aus der Auswahl. Sinnvoll, wenn er eine pauschale Aussage ist, die jede genauere Angabe ersetzt, z. B. der Normalbefund beim EKG. Wählst du den Standardwert wieder, werden die anderen abgewählt.',
  },
  multiSeparator: {
    title: 'Verbindung im Protokolltext',
    text: 'Legt fest, wie mehrere gewählte Optionen im Protokolltext stehen. Standard ist die Aufzählung mit „und“ vor dem letzten Wert. Für Befundlisten passt oft Komma oder Semikolon. Beim eigenen Trenner zählen Leerzeichen mit. Ältere App-Versionen geben weiter die Aufzählung aus.',
  },
  selectionOrder: {
    title: 'Reihenfolge wie angeklickt',
    text: 'Im Protokolltext stehen die gewählten Optionen in der Reihenfolge, in der du sie im {einsatz} antippst: erst Sinusrhythmus, dann Bradykardie ergibt „Sinusrhythmus und Bradykardie“. Ein vorausgewählter Standard zählt als zuerst gewählt. Wählst du eine Option ab und wieder an, kommt sie ans Ende. Jede gewählte Option zeigt ihre Stelle als Nummer. Ohne den Schalter gilt die Reihenfolge der Liste; umschalten wirkt sofort, auch im laufenden {einsatz}. Ältere App-Versionen ordnen nach der Liste.',
  },
  pinnedOptions: {
    title: 'Immer vorn',
    text: 'Diese Option steht im Protokolltext immer vor den anderen gewählten, egal wann du sie antippst. Mehrere stehen untereinander in der Reihenfolge der Liste. Ältere App-Versionen ordnen wie ohne die Markierung.',
  },
  defaultEmpty: {
    title: 'Startet ohne Auswahl',
    text: 'Im {einsatz} ist nichts vorausgewählt, bei Einfach- und Mehrfachauswahl. Sinnvoll, wenn eine Vorauswahl etwas Falsches dokumentieren würde, z. B. bei Einsatzcodes. Ohne Auswahl gibt das Feld nichts aus; ein Pflichtfeld bleibt offen, bis etwas gewählt ist.',
  },
  required: {
    title: 'Pflichtfeld',
    text: 'Lässt sich im {einsatz} nicht auf „nicht erhoben“ stellen. Du bestätigst den Wert (✓) oder trägst einen eigenen ein (✎). Ist es noch leer, wird es als offen markiert; gesperrt wird nichts.',
  },
  general: {
    title: 'Allgemein',
    text: 'Das, was du fast immer einstellst: Titel und wie er im Protokolltext steht, Standardwert, ob das Element Pflicht ist, ob es im {einsatz} von Anfang an erhoben wird und ob es in derselben Zeile wie das vorherige Element steht.',
  },
  listOptions: {
    title: 'Listenoptionen',
    text: 'Alles rund um die Auswahlliste eines Feldes: die Optionen selbst, welche vorausgewählt ist, ob mehrere wählbar sind und ob man mit „individuell“ frei schreiben darf. Ohne Optionen bleibt das Feld ein normales Textfeld.',
  },
  dependency: {
    title: 'Abhängigkeit',
    text: 'Macht dieses Element von der Auswahl in einem anderen Feld abhängig. Es gibt zwei Arten: Das Element erscheint im {einsatz} nur unter einer Bedingung, oder ein Feld bekommt je nach Auswahl einen anderen Standardwert. Bedingung ist immer: In einem Feld mit Auswahl-Optionen ist eine bestimmte Option gewählt.',
  },
  dependencyVisible: {
    title: 'Nur anzeigen, wenn eine Bedingung zutrifft',
    text: 'Das Element ist im {einsatz} ausgeblendet und steht nicht im Protokolltext, bis die Bedingung zutrifft. Beispiel: Der Abschnitt „Reanimation“ erscheint nur, wenn im Feld „Reanimation durchgeführt“ die Option „ja“ gewählt ist. Änderst du das Element im {einsatz} selbst, bleibt es für diesen Einsatz so. Ältere App-Versionen kennen die Bedingung nicht: Dort startet das Element auf „nicht erhoben“ und lässt sich von Hand einschalten.',
  },
  conditionNot: {
    title: 'Verneinen',
    text: 'An: Die Bedingung trifft zu, wenn keine der angekreuzten Optionen gewählt ist. Ist das Feld nicht erhoben, trifft sie nicht zu. Ältere App-Versionen lassen das Element aus.',
  },
  dependencyWhenShown: {
    title: 'Wenn die Bedingung zutrifft',
    text: '„erhoben“: Das Element erscheint und ist gleich erhoben (✓), wie bisher. „nicht erhoben“: Es erscheint, steht aber auf „nicht erhoben“ (−) und kommt erst in den Protokolltext, wenn du es antippst. Gedacht für Elemente, die dann wichtig werden können, aber nicht immer gebraucht werden, z. B. Perfusoren beim Sekundärtransport. Ältere App-Versionen erheben das Element beim Zutreffen wie bisher.',
  },
  dependencyAny: {
    title: 'Eine Bedingung genügt',
    text: 'Aus: Das Element erscheint erst, wenn alle Bedingungen zutreffen. An: Es erscheint, sobald eine davon zutrifft.',
  },
  defaultWhen: {
    title: 'Anderer Standardwert',
    text: 'Solange die Bedingung zutrifft, steht im {einsatz} ein anderer Standardwert im Feld. Beispiel: Bei „Transport: Verbleib“ lautet der Standardwert der Übergabe „Patient verbleibt vor Ort“. Hast du im {einsatz} selbst etwas eingetragen, bleibt dein Text. Bei einem Feld mit Auswahl-Optionen wählst du die Option, die dann vorausgewählt ist. Ältere App-Versionen nehmen immer den normalen Standardwert.',
  },
  fieldStartsExcluded: {
    title: 'Startet auf „nicht erhoben“',
    text: 'Das Feld ist im {einsatz} zunächst aus und steht nicht im Protokolltext. Erst wenn du es einschaltest, kommt es dazu. Für Angaben, die man nur in bestimmten Lagen braucht.',
  },
  functionStartsExcluded: {
    title: 'Startet auf „nicht erhoben“',
    text: 'Die Funktion ist im {einsatz} zunächst aus und steht nicht im Protokolltext. Erst wenn du sie einschaltest, kommt sie dazu. Für Angaben, die man nur in bestimmten Lagen braucht.',
  },
  fast4dColors: {
    title: 'Farben bei FAST4D',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Grün', text: 'Alle sieben Zeichen sind unauffällig.' },
      { term: 'Gelb', text: 'Mindestens ein Zeichen ist auffällig.' },
      { term: 'Ohne Farbe', text: 'Nichts ist auffällig, aber nicht alles war prüfbar.' },
    ],
  },
  perrlaColors: {
    title: 'Farben bei PERRLA',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Grün', text: 'Weite, gleich weit, rund und Lichtreaktion sind erhoben und unauffällig.' },
      { term: 'Gelb', text: 'Mindestens ein Punkt ist auffällig.' },
      { term: 'Ohne Farbe', text: 'Nichts ist auffällig, aber nicht alles war prüfbar.' },
    ],
  },
  zopsColors: {
    title: 'Farben bei ZOPS',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Grün', text: 'Zu allen vier Punkten orientiert.' },
      { term: 'Gelb', text: 'Zu mindestens einem Punkt nicht orientiert.' },
      { term: 'Ohne Farbe', text: 'Nichts ist auffällig, aber nicht alles war prüfbar.' },
    ],
  },
  sgarbossaColors: {
    title: 'Farben bei Sgarbossa',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Rot', text: 'Mindestens ein Kriterium ist erfüllt.' },
      { term: 'Ohne Farbe', text: 'Kein Kriterium ist erfüllt. Grün gibt es hier nicht: Negative Sgarbossa-Kriterien schließen einen akuten Koronarverschluss nicht aus.' },
    ],
  },
  egsysColors: {
    title: 'Farben bei EGSYS',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Rot', text: '3 Punkte oder mehr.' },
      { term: 'Ohne Farbe', text: 'Unter 3 Punkten. Grün gibt es hier nicht: Ein EGSYS unter 3 Punkten schließt eine kardiale Synkope nicht aus.' },
    ],
  },
  lamsColors: {
    title: 'Farben bei LAMS',
    text: 'Die Farbe siehst nur du in der App. Im Protokolltext steht sie nicht.',
    items: [
      { term: 'Grün', text: '0 Punkte.' },
      { term: 'Gelb', text: '1 bis 3 Punkte.' },
      { term: 'Rot', text: 'Ab 4 Punkten. Im Text steht dann der Hinweis auf einen proximalen Verschluss (LVO).' },
    ],
  },
  sectionStartsExcluded: {
    title: 'Startet auf „nicht erhoben“',
    text: 'Der ganze Abschnitt ist im {einsatz} zunächst aus und steht nicht im Protokolltext. Ein Tipp schaltet ihn zu, statt jedes Feld einzeln. Für Abschnitte, die man nur in bestimmten Lagen braucht.',
  },
  excludable: {
    title: 'Als „nicht erhoben“ markierbar',
    text: 'Der Abschnitt bekommt im {einsatz} einen Schalter (✓ / −). Bei − fällt er mit allem, was darin liegt, aus dem Protokolltext.',
  },
  collapsible: {
    title: 'Einklappbar',
    text: 'Der Abschnitt lässt sich im {einsatz} zuklappen, damit die Ansicht übersichtlich bleibt. Am Protokolltext ändert das nichts. Liegt er in einem Abschnitt, der schon einklappbar ist, klappt er mit diesem zusammen ein. Einen eigenen Schalter gibt es dann nicht, damit keine Klappbox in einer Klappbox entsteht.',
  },
  showTitle: {
    title: 'Titel im Protokolltext',
    text: 'Zeigt den Titel auch im Protokolltext. Ohne den Schalter steht dort nur der Wert; beim Ausfüllen bleibt der Titel sichtbar.',
    examples: [{ label: 'Mit Titel', output: 'Puls: 80' }, { label: 'Ohne Titel', output: '80' }],
  },
  multiline: {
    title: 'Mehrzeilig',
    text: 'Im {einsatz} gibt es dafür ein großes Textfeld mit Zeilenumbrüchen. Im Protokolltext steht der Titel dann in einer eigenen Zeile, der Text darunter.',
    examples: [{ label: 'Im Protokolltext', output: 'Verlauf\nErste Zeile\nZweite Zeile' }],
  },
  advanced: {
    title: 'Erweitert',
    text: 'Selten Gebrauchtes: die interne Kennung des Elements, bei Abschnitten außerdem das Trennzeichen zwischen Elementen in derselben Zeile und der Text für einen leeren Abschnitt. Die Protokollvorlage funktioniert auch, wenn du hier nichts änderst.',
  },
  id: {
    title: 'Kennung (id)',
    text: 'Die interne Kennung dieses Elements. Im Protokolltext taucht sie nie auf, aber die App merkt sich daran, was im {einsatz} eingetragen wurde. Änderst du sie während eines laufenden Einsatzes, ist der eingetragene Wert dort weg. Normalerweise musst du hier nichts ändern.',
  },
  titleFormat: {
    title: 'Titel-Format',
    text: 'Bestimmt, wie der Titel im Protokolltext aussieht. Beim Ausfüllen ändert sich dadurch nichts.',
  },
  prefix: {
    title: 'Präfix',
    text: 'Steht im Protokolltext direkt vor dem Titel, z. B. als Aufzählungszeichen. Leerzeichen zählen mit.',
    examples: [{ label: 'Präfix „- “', output: '- Alter: 56' }],
  },
  suffix: {
    title: 'Suffix',
    text: 'Steht direkt hinter dem Titel und trennt ihn vom Wert. Ohne Suffix klebt der Wert am Titel.',
    examples: [{ label: 'Suffix „: “', output: 'Puls: 80' }, { label: 'Ohne Suffix', output: 'Puls80' }],
  },
  titleOwnLine: {
    title: 'Titel als eigene Zeile',
    text: 'Der Titel steht allein in seiner Zeile, der Inhalt beginnt darunter. Das gliedert lange Protokolltexte. Ohne den Schalter steht alles in einer Zeile, das spart Platz.',
    examples: [{ label: 'Eigene Zeile', output: 'Atmung\nunauffällig' }, { label: 'Gleiche Zeile', output: 'Atmung: unauffällig' }],
  },
  fill: {
    title: 'Füllzeichen',
    text: 'Füllt die Titelzeile mit diesem Zeichen auf, sodass sie als Trennlinie wirkt. Das hilft beim Überfliegen des Protokolltexts. Leer bedeutet: keine Linie.',
    examples: [{ label: 'Füllzeichen „=“', output: '# Anamnese =========' }],
  },
  width: {
    title: 'Breite',
    text: 'Wie lang die Linie wird, gemessen in Zeichen. Ist das Textfeld im Zielgerät schmaler, bricht die Linie um und wirkt zerrissen. Dann wähle einen kleineren Wert.',
  },
  fillMode: {
    title: 'Füllzeichen-Bezug',
    text: 'Legt fest, worauf sich die Breite bezieht.',
    examples: [
      { label: 'Inklusive: ganze Zeile, alle Linien enden gleich', output: '# Anamnese =========\n# Verlauf ==========' },
      { label: 'Exklusive: nur die Füllzeichen, längere Titel ragen weiter', output: '# Anamnese =====\n# Verlauf =====' },
    ],
  },
  blankLineBefore: {
    title: 'Absatz davor',
    text: 'Setzt eine Leerzeile über diese Überschrift, wenn darüber schon etwas steht. So trennst du Bereiche optisch, der Protokolltext wird aber länger.',
    examples: [{ label: 'Mit Absatz', output: 'Puls: 80\n\n# Verlauf' }, { label: 'Ohne Absatz', output: 'Puls: 80\n# Verlauf' }],
  },
  // Übergang (Maintainer 2026-12-14): „früher „Inline““ bleibt mindestens fünf Versionen im Hinweis, nicht vor 3.5.0 entfernen.
  inline: {
    title: 'Fortlaufend',
    text: 'Schreibt dieses Element direkt hinter das vorherige, statt eine neue Zeile zu beginnen. Das spart Platz, die Angaben stehen aber dicht hintereinander. Dazwischen steht der Feld-Trenner des Abschnitts. Im Lückentext stehen neu eingefügte Felder und Funktionen von selbst fortlaufend hinter dem Satz. Früher hieß der Schalter „Inline“.',
    examples: [{ label: 'Fortlaufend', output: 'Puls: 80, RR: 120/80' }, { label: 'Nicht fortlaufend', output: 'Puls: 80\nRR: 120/80' }],
  },
  sectionInline: {
    title: 'Fortlaufend',
    text: 'Schreibt diesen Abschnitt direkt hinter das vorherige Element, statt eine neue Zeile zu beginnen. Dazwischen steht der Feld-Trenner des Abschnitts, in dem er liegt. Fortlaufend ist die erste Zeile, was im Abschnitt untereinander steht, bleibt untereinander. Mit dem Titel als eigene Zeile beginnt der Abschnitt immer auf einer neuen Zeile. Früher hieß der Schalter „Inline“.',
    examples: [{ label: 'Fortlaufend', output: 'Puls: 80, rhythmisch und kräftig' }, { label: 'Nicht fortlaufend', output: 'Puls: 80\nrhythmisch und kräftig' }],
  },
  noSeparatorBefore: {
    title: 'Kein Trenner davor',
    text: 'Lässt den Feld-Trenner vor diesem Element weg, es klebt direkt am vorherigen. Für Angaben, die zusammengehören, z. B. Wert und Einheit.',
    examples: [{ label: 'Ohne Trenner', output: 'Puls: 80/min' }, { label: 'Mit Trenner', output: 'Puls: 80, /min' }],
  },
  separator: {
    title: 'Feld-Trenner',
    text: 'Steht zwischen Elementen, die inline hintereinander stehen. Er gilt für diesen Abschnitt und alles darin, solange dort kein eigener gesetzt ist. Eine Änderung wirkt also auf alle diese Zeilen.',
    examples: [{ label: 'Trenner „, “', output: 'Kein Stridor, Keine Dyspnoe' }, { label: 'Trenner „. “', output: 'Kein Stridor. Keine Dyspnoe' }],
  },
  emptyText: {
    title: 'Text wenn leer',
    text: 'Steht im Protokolltext, wenn der Abschnitt angezeigt wird, seine Felder aber nichts ausgeben. Sonst bliebe nur die Überschrift stehen.',
    examples: [{ label: 'Mit Text', output: 'Verlauf\nunauffällig' }, { label: 'Ohne Text', output: 'Verlauf' }],
  },
  rowLayout: {
    title: 'Hintereinander',
    text: 'Schreibt alle Einträge in eine Zeile. Das spart bei vielen Einträgen Platz, ist aber schwerer zu lesen.',
    examples: [{ label: 'Hintereinander', output: 'Medikament A; Medikament B' }, { label: 'Untereinander', output: 'Medikament A\nMedikament B' }],
  },
  rowSeparator: {
    title: 'Trenner zwischen Einträgen',
    text: 'Steht zwischen den Einträgen, wenn sie in einer Zeile stehen. Standard ist das Semikolon, weil innerhalb eines Eintrags schon Kommas vorkommen können.',
    examples: [{ label: 'Standard', output: 'Medikament A; Medikament B' }, { label: 'Trenner „ | “', output: 'Medikament A | Medikament B' }],
  },
  functionConfig: {
    title: 'Funktionskonfiguration',
    text: 'Einstellungen, die nur diese Funktion kennt, etwa wie ihr Ergebnis im Protokolltext steht. Sie gelten für die Protokollvorlage, also für jeden Einsatz damit. Hat eine Funktion nichts einzustellen, gibt es den Bereich nicht.',
  },
  lineEnd: {
    title: 'Zeilenende',
    text: 'Steht ganz am Ende der Ergebniszeile, z. B. ein Punkt oder ein Semikolon. Leer lassen, wenn nichts dahinter stehen soll.',
    examples: [{ label: 'Zeilenende „;“', output: 'EGSYS 4 Punkte (Palpitationen vor Synkope) - kardiale Synkope wahrscheinlich;' }],
  },
  thresholdText: {
    title: 'Text ab der Schwelle',
    text: 'Steht im Protokolltext hinter dem Ergebnis, sobald der Score seine Schwelle erreicht, bei EGSYS ab 3 Punkten. Darunter steht nichts dahinter.',
    examples: [{ label: 'Eigener Text „- kardiale Ursache abklären“', output: 'EGSYS 4 Punkte (Palpitationen vor Synkope) - kardiale Ursache abklären.' }],
  },
  rowPrefix: {
    title: 'Präfix je Zeile',
    text: 'Steht vor jedem Eintrag, z. B. als Aufzählungszeichen.',
    examples: [{ label: 'Präfix „- “', output: '- Medikament A\n- Medikament B' }],
  },
  rowSuffix: {
    title: 'Suffix je Zeile',
    text: 'Steht hinter jedem Eintrag, z. B. als Satzzeichen.',
    examples: [{ label: 'Suffix „;“', output: 'Medikament A;\nMedikament B;' }],
  },
  zusatzDiabetes: {
    title: 'Zusatz zum Plan: Diabetes',
    text: 'Steht ein Medikament im Plan, das in deiner PZN-Bibliothek als Insulin oder anderes Antidiabetikum markiert ist, kommt zum Plan die Zeile „Zusatz“ mit Diabetes (Bezeichnung und Stelle stellst du darunter ein). Den Typ wählst du im {einsatz}; „insulinpflichtig“ steht dabei, wenn Insulin im Plan ist. Ohne Insulin ist Diabetes nur ein Vorschlag („Diabetes ?“) und steht erst nach der Wahl eines Typs (auch „Typ offen“) im Protokolltext: Antidiabetika wie SGLT2-Hemmer werden auch ohne Diabetes verordnet, z. B. bei Herzinsuffizienz. Trifft nichts zu, entfällt die Zeile.',
    examples: [{ label: 'Typ 2, Insulin im Plan', output: 'Zusatz: Diabetes Typ 2, insulinpflichtig\nInsulin glargin, 0-0-0-20 IE' }],
  },
  zusatzBlutverduennung: {
    title: 'Zusatz zum Plan: Blutverdünnung',
    text: 'Steht ein Medikament im Plan, das in deiner PZN-Bibliothek als NOAK, Vitamin-K-Antagonist, Heparin oder Thrombozytenhemmer markiert ist, kommt zum Plan die Zeile „Zusatz“ mit der Blutverdünnung und dem Wirkstoff (Bezeichnung und Stelle stellst du darunter ein). Die App ordnet nichts selbst zu. Trifft nichts zu, entfällt die Zeile.',
    examples: [{ label: 'Apixaban als NOAK markiert', output: 'Zusatz: Blutverdünnung: NOAK (Apixaban)\nApixaban 5 mg, 1-0-1' }],
  },
  zusatzLabel: {
    title: 'Bezeichnung',
    text: 'So beginnt die Zeile im Protokolltext, z. B. „CAVE“. Im {einsatz} stehen dafür nur kurze Labels unter dem Medikationsplan. Leer lassen für „Zusatz“.',
    examples: [{ label: 'Bezeichnung „CAVE“', output: 'CAVE: Blutverdünnung: NOAK (Apixaban)\nApixaban 5 mg, 1-0-1' }],
  },
  zusatzPosition: {
    title: 'Stelle im Protokolltext',
    text: 'Die Zeile steht als eigene Zeile vor dem ersten oder nach dem letzten Medikament, egal ob die Medikamente untereinander oder hintereinander stehen.',
    examples: [{ label: 'Nach dem Plan', output: 'Apixaban 5 mg, 1-0-1\nZusatz: Blutverdünnung: NOAK (Apixaban)' }],
  },
  thirdPartyLicenses: {
    title: 'Drittanbieter-Lizenzen',
    text: 'ResQDocs nutzt Bausteine anderer Open-Source-Projekte. Deren Lizenzen verlangen, dass Copyright und Lizenztext mitgeliefert werden. Die Liste entsteht beim Bau der App aus den Teilen, die wirklich enthalten sind, und braucht kein Internet.',
  },
  diagLog: {
    title: 'Fehlerprotokoll',
    text: 'Zeichnet technische Ereignisse auf, nur auf diesem Gerät. Gesendet wird es nur mit einem Bericht über „Fehler melden“. Protokolltexte, Feldwerte, Protokollvorlagen, Textvorlagen, PZN-Einträge und Patientendaten sind darin nicht vorgesehen und werden herausgefiltert.',
    items: [
      { term: 'App', text: 'Start, Version, Wechsel in den Hintergrund und zurück, Tabwechsel, unerwartetes Ende der letzten Sitzung' },
      { term: 'Bridge', text: 'Verbindungsweg, verbunden oder nicht, Ergebnis und Dauer beim Senden, Fehlerkennung' },
      { term: 'Scanner', text: 'Ergebnis (gefunden, abgebrochen, Fehler), Code-Art, Anzahl und Dauer, nie der Inhalt' },
      { term: 'Transfer', text: 'Art der Anfrage, Antwort-Code und Dauer, nie Link oder Schlüssel' },
      { term: 'Fehler', text: 'Fehlermeldungen der App mit gekürztem technischen Verlauf; Zitate daraus werden entfernt' },
      { term: 'Absturz', text: 'Stürzt die App ab, notiert sie Art und Zeit für den nächsten Start; mit dem Bericht gehen Art, Grund, Zeit und eine Kurzbeschreibung' },
    ],
  },
  diagLogExtended: {
    title: 'Erweitertes Fehlerprotokoll',
    text: 'Zusätzlich zum Fehlerprotokoll, für die Suche nach schwierigen Fehlern. Bleibt nur auf diesem Gerät, bis du einen Bericht sendest. Ausschalten löscht die zusätzlichen Einträge.',
    items: [
      { term: 'Bridge', text: 'jeder Auftrag mit Pfad, Antwort-Code, Dauer und Größe in Bytes; beim Senden die Anzahl der Zeichen, nie der Text' },
      { term: 'App', text: 'Wechsel zwischen online und offline, Warnungen und Fehler der Programmkonsole ohne Werte' },
      { term: 'Bericht', text: 'beim Senden zusätzlich die ausführlichen Absturz-Verläufe: Aufrufliste der eigenen Notiz, unter iOS die vollständigen Absturzberichte des Systems, unter Android die Spuren des Systems und das Systemprotokoll der App (nur ausgewählte technische Quellen)' },
    ],
  },
  pznLibrary: {
    title: 'PZN-Bibliothek',
    text: 'Deine eigenen Einträge zu PZN: Wirkstoff, Wirkstärke, Bezeichnung, Kategorie und Zusatz im Medikationsplan. Nur Angaben zum Präparat, keine Patientendaten. Alles bleibt auf diesem Gerät.',
  },
  zusatzSection: {
    title: 'Zusatz in der PZN-Bibliothek',
    text: 'Eigene Angaben zum Präparat, unabhängig von der Kategorie. Steht das Präparat im Medikationsplan und ist die Angabe in der Protokollvorlage eingeschaltet, erscheint sie in der Zeile „Zusatz“ zum Plan. Bei älteren Einträgen steht hier „nein“, bis du etwas wählst.',
  },
  untypeable: {
    title: 'Zeichen, die die Bridge nicht tippen kann',
    text: 'Die Bridge tippt wie eine deutsche Tastatur: Buchstaben, Ziffern, die üblichen Satzzeichen, ä ö ü ß, dazu € § ° µ und é è ê à â î ô û á í ó ú. Für andere Zeichen wie ç, ñ oder É hat sie keine Taste. An ihrer Stelle steht am Zielgerät [?], am iPad {?}. Senden geht trotzdem.',
    items: [
      { term: 'Wird von selbst ersetzt', text: 'Typografische Anführungszeichen, Gedankenstriche und Auslassungspunkte, wie sie die Handy-Tastatur einsetzt, stehen im Protokolltext als gerade Anführungszeichen ("), Bindestrich (-) und drei Punkte (...).' },
      { term: 'Smileys und Symbole', text: 'Entfallen im Protokolltext, auch Zeichen wie ©, ™, ♀ oder ⚠. Im {einsatz} verschwinden sie schon beim Eingeben wieder aus dem Feld.' },
    ],
  },
  bridgeWifiSave: {
    title: 'Im Handy speichern',
    text: 'Verbindet ResQDocs das Handy mit der Bridge, gilt die Verbindung nur für die App: Android zeigt kein WLAN-Zeichen und verbindet später nicht von selbst. Im Handy gespeichert ist die Bridge ein normales WLAN: Android verbindet von selbst, sobald sie in der Nähe ist. Nach dem Umbenennen einmal neu speichern.',
  },
  bridgeBluetoothAndroid: {
    title: 'Bluetooth erst ab Android 12',
    text: 'Bis Android 11 verlangt Android für die Suche nach Bluetooth-Geräten die Standortberechtigung. ResQDocs fragt nie nach dem Standort, deshalb geht die Bridge auf diesem Handy nur über WLAN.',
  },
  bridgePairing: {
    title: 'Mit der Bridge koppeln',
    text: 'Die Bridge nimmt Aufträge nur von gekoppelten Handys an. Gekoppelt wird einmal mit dem Knopf an der Bridge: halten, bis das Licht dauerhaft leuchtet (etwa 3 Sekunden), dann loslassen. Ein kurzer Druck tippt weiter den abgelegten Text und koppelt nie.',
    items: [
      { term: 'Eigene Bridge', text: 'Die Bridge gehört zu dir, du verwaltest ihre Gäste. Gilt ein Jahr, 30 Tage vorher erinnert die App ans Neukoppeln. Jede Bridge ist die eigene Bridge von nur einem Handy; ein Handy kann mehrere eigene Bridges haben.' },
      { term: 'Gast', text: 'Für eine Bridge im Fahrzeug, die mehrere nutzen, oder eine geliehene Bridge. Gilt 14 Stunden ab dem Koppeln, auch wenn die Bridge zwischendurch ausgesteckt wird. Kennt eine Bridge dein Handy nicht, bietet die App das beim Verbinden und Senden selbst an. Deine eigenen Bridges bleiben gekoppelt.' },
      { term: 'Meine Bridges', text: 'Die App merkt sich alle eigenen Bridges und die zwei zuletzt als Gast genutzten. Beim Verbinden nimmt sie die davon, die gerade erreichbar ist.' },
      { term: 'Nicht mehr verwalten', text: 'Bridge abgeben: Bridge einstecken und mit diesem Handy verbinden, dann wird dein Handy von ihr entfernt und sie ist frei. Nur von diesem Handy entfernen: für eine neu geflashte, verlorene oder kaputte Bridge, sie wird dabei nicht angesprochen.' },
      { term: 'Alle Kopplungen löschen', text: 'Knopf an der Bridge mindestens 10 Sekunden halten, bis das Licht schnell flackert, dann loslassen. Der abgelegte Text und der Name der Bridge bleiben.' },
    ],
  },
  bridgeTransport: {
    title: 'Verbindungsweg',
    items: [
      { term: 'WLAN', text: 'Das Handy wechselt ins WLAN der Bridge und hat solange kein Internet.' },
      { term: 'Bluetooth', text: 'Das Handy bleibt im eigenen WLAN oder Mobilnetz. Geht ab Android 12 und auf jedem iPhone.' },
    ],
    text: 'Die Kopplung gilt für beide Wege.',
  },
} satisfies Record<string, InfoText>

/**
 * Einstellungen > Bridge (App): Beschriftungen der Seite, der Unterfenster und des Koppeln-Ablaufs.
 * Nutzerbegriff „Eigene Bridge“ (nie „Verwalter“; im Code heißt es weiter admin).
 */
/**
 * „Bridge abgeben“ und „Als Gast abmelden“ als geführte Abläufe (Maintainer 2026-12-15, Entwurf „Bridge abgeben 3.0“):
 * keine Fehlermeldungen, an jeder Stelle eine Führung. Abgeben macht die Bridge ganz frei: Gäste weg, Text auf dem Knopf
 * gelöscht, neuer zufälliger Name, dieses Handy entfernt.
 */
export const BRIDGE_GIVEAWAY_TEXT = {
  title: 'Bridge abgeben',
  steps: { what: 'Was passiert', connect: 'Verbinden', release: 'Freigeben', done: 'Fertig' },
  intro: (name: string): string => `Danach ist ${name} frei für jemand anderen. Dabei passiert:`,
  itemGuests: 'Alle Gäste werden entfernt',
  itemText: 'Ein abgelegter Text auf dem Knopf wird gelöscht',
  itemName: 'Die Bridge bekommt einen neuen Namen',
  itemSelf: 'Dein Handy wird von der Bridge entfernt',
  introHint: 'Die Bridge muss dafür eingesteckt sein. Ist ein Text auf dem Knopf abgelegt, hältst du zum Löschen einmal den Knopf. Sonst brauchst du ihn nicht.',
  next: 'Weiter',
  cancel: 'Abbrechen',
  connectingWifi: (name: string): string => `Verbinde mit dem WLAN von ${name} …`,
  connectingBle: (name: string): string => `Suche ${name} über Bluetooth …`,
  connectingBleHint: 'Halte das Handy in die Nähe der Bridge.',
  notFound: (name: string): string => `${name} antwortet gerade nicht. Prüf kurz:`,
  checkPlugged: 'Steckt die Bridge im Zielgerät?',
  checkPluggedSub: 'Sie braucht Strom über USB.',
  checkWifi: 'Ist WLAN am Handy eingeschaltet?',
  checkBle: 'Ist das Handy in der Nähe der Bridge?',
  retry: 'Noch einmal suchen',
  withoutConnection: 'Ohne Verbindung freigeben',
  doGuests: 'Gäste entfernen',
  doText: 'Text auf dem Knopf löschen',
  doName: 'Neuen Namen geben',
  doSelf: 'Dein Handy entfernen',
  holdNow: 'Jetzt den Knopf halten',
  holdText: 'Halte den Knopf an der Bridge gedrückt, bis hier ein Haken erscheint. So weiß die Bridge, dass du sie in der Hand hast.',
  holdTimeout: 'Der Knopf wurde nicht gehalten. Nichts ist verloren: Dein Handy verwaltet die Bridge weiter.',
  holdAgain: 'Noch einmal versuchen',
  stopped: 'Abgebrochen. Dein Handy verwaltet die Bridge weiter.',
  doneTitle: 'Die Bridge ist frei',
  doneText: (name: string, ble: boolean): string =>
    `Sie heißt jetzt ${name} und steht nicht mehr bei Meine Bridges. ${ble ? '' : 'Dein Handy hat ihr WLAN verlassen. '}Wer sie bekommt, koppelt sie einfach neu: Einstellungen › Bridge › Bridge koppeln.`,
  staleTitle: 'Entfernt',
  staleText: (name: string): string => `${name} kannte dein Handy schon nicht mehr. Hier steht sie jetzt auch nicht mehr.`,
  done: 'Fertig',
  // Ohne Verbindung
  resetTitle: 'Ohne Verbindung freigeben',
  resetHand: 'Ich habe die Bridge in der Hand',
  resetHandSub: 'Am Knopf alle Kopplungen löschen, dann hier entfernen.',
  resetGone: 'Die Bridge ist weg oder kaputt',
  resetGoneSub: 'Nur von diesem Handy entfernen.',
  back: 'Zurück',
  holdTitle: 'Knopf 10 Sekunden halten',
  holdStart: 'Ich halte den Knopf jetzt',
  holdHow: 'Halte den Knopf an der Bridge 10 Sekunden. Dann flackert das Licht schnell, und du lässt los.',
  holdCount: (s: number): string => `Weiter halten … noch ${s} s`,
  holdRelease: 'Flackert das Licht schnell? Dann jetzt loslassen.',
  holdReleased: 'Losgelassen',
  holdNote: 'Der Text auf dem Knopf und der Name der Bridge bleiben dabei. Bis 10 Sekunden zeigt das Licht nichts an, das ist richtig so.',
  goneText: (name: string): string => `Wir entfernen ${name} nur von diesem Handy.`,
  goneNote: 'Taucht die Bridge wieder auf, halte dort einmal den Knopf 10 Sekunden. Dann ist sie wirklich frei.',
  removeHere: 'Von diesem Handy entfernen',
  removedHere: (name: string): string => `${name} steht nicht mehr bei Meine Bridges.`,
  // Gast
  guestTitle: 'Als Gast abmelden',
  guestIntro: (name: string, until: string): string => `Du nutzt ${name} als Gast bis ${until}. Meldest du dich ab, sendest du nicht mehr an sie, bis du neu koppelst.`,
  guestGo: 'Abmelden',
  guestWorking: (name: string): string => `Melde dich bei ${name} ab …`,
  guestDoneTitle: 'Abgemeldet',
  guestDoneBridge: (name: string): string => `${name} kennt dein Handy nicht mehr.`,
  guestDoneLocal: (until: string): string => `Die Bridge war gerade nicht erreichbar. Das macht nichts: Deine Gast-Kopplung endet dort ${until} von selbst.`,
  // Gäste der eigenen Bridge
  guestConfirm: (label: string): string => `${label} entfernen?`,
  guestConfirmText: (name: string): string => `Dieses Handy kann danach nicht mehr an ${name} senden, bis es neu koppelt.`,
  guestsNotReached: (name: string): string => `Gäste entfernst du direkt auf der Bridge. ${name} antwortet gerade nicht. Steck die Bridge ins Zielgerät und versuch es noch einmal. Gast-Kopplungen enden außerdem nach 14 Stunden von selbst.`,
  guestsRetry: 'Noch einmal versuchen',
} as const

export const BRIDGE_PAGE_TEXT = {
  title: 'Bridge',
  yourBridge: 'Deine Bridge',
  noBridge: 'Noch keine Bridge',
  noBridgeHint: 'Stecke die Bridge ins Zielgerät und koppel sie einmal mit diesem Handy.',
  connectedVia: (way: 'wlan' | 'ble'): string => `Verbunden über ${way === 'ble' ? 'Bluetooth' : 'WLAN'}`,
  notConnected: 'Nicht verbunden',
  checking: 'Wird geprüft …',
  roleOwn: 'Eigene Bridge',
  roleGuest: (until: string): string => `Gast bis ${until}`,
  roleGuestExpired: 'Gast, abgelaufen',
  roleUnpaired: 'Nicht gekoppelt',
  connectBle: 'Mit Bridge verbinden',
  connectWlan: 'Mit Bridge-WLAN verbinden',
  /** Verbinden-Fenster, nachdem die bekannte Bridge nicht verbunden wurde: derselbe Knopf sucht dann jede Bridge. */
  searchAny: 'Bridge in der Nähe suchen',
  pair: 'Bridge koppeln',
  leaveWifi: 'Bridge-WLAN trennen',
  noInternet: 'Solange die App mit dem Bridge-WLAN verbunden ist, hat sie kein Internet.',
  transport: 'Verbindungsweg',
  wlanTileHint: 'Handy wechselt ins WLAN der Bridge',
  bleTileHint: 'Handy bleibt im eigenen WLAN',
  bleTileUnavailable: 'Erst ab Android 12',
  guide: 'Anleitung',
  manualTitle: 'Von Hand ins Bridge-WLAN',
  manualSteps: ['Bridge ins Zielgerät stecken.', 'In den WLAN-Einstellungen des Handys „ResQDocs-…“ wählen.', 'Passwort eingeben, dann zurück in die App.'],
  manualNote: 'Solange das Handy im Bridge-WLAN ist, hat die App kein Internet. Das Passwort ist für alle Bridges gleich; geschützt wird über die Kopplung.',
  openWifiSettings: 'WLAN-Einstellungen öffnen',
  bleHowTitle: 'So funktioniert es',
  bleHow: 'Bridge einstecken und senden. Die App verbindet sich mit deinen Bridges von selbst und trennt 2 Minuten nach dem Tippen wieder.',
  legendOwn: 'gehört zu dir, du verwaltest die Gäste',
  legendGuest: 'für eine Schicht, 14 Stunden',
  legendOwnTerm: 'Eigene',
  legendGuestTerm: 'Gast',
  rowOwnInfo: (until: string): string => `Du verwaltest diese Bridge. Gekoppelt bis ${until}, rechtzeitig vorher erinnert die App dich.`,
  rowGuestInfo: 'Nach 14 Stunden einfach wieder den Knopf halten.',
  rowGuestExpiredInfo: 'Beim nächsten Senden fragt die App nach dem Knopf.',
  guests: 'Gäste',
  leaveOwn: 'Nicht mehr verwalten',
  repair: 'Jetzt neu koppeln',
  removeFromList: 'Aus der Liste entfernen',
  removeFromListTitle: 'Aus der Liste entfernen?',
  removeFromListMessage: (name: string): string => `${name} ist noch für diese Schicht gekoppelt. Danach musst du für das nächste Senden wieder den Knopf an der Bridge halten.`,
  thisBridge: 'Diese Bridge',
  // Nur gemerkte, ungekoppelte Bridge (zuletzt per WLAN verbunden) auf der Karte: auf Wunsch vergessen (Maintainer 2026-12-16).
  forgetShown: 'Nicht mehr anzeigen',
  rowName: 'Name',
  rowButtonText: 'Text auf dem Knopf',
  rowFirmware: 'Firmware',
  rowTestText: 'Testtext senden',
  buttonTextSaved: 'gespeichert',
  buttonTextEmpty: 'leer',
  fwCurrent: (v: string): string => `${v} · aktuell`,
  fwUpdate: (v: string): string => `Update auf ${v}`,
  typing: 'Tippen auf dem Zielgerät',
  target: 'Zielgerät',
  targetHint: 'Bei „Dieses Gerät“ dokumentierst du auf diesem Handy, ohne Bridge.',
  targets: { win_de: 'Windows', mac_de: 'macOS', ios: 'iPad', this_device: 'Dieses Gerät' },
  testDefault: 'Test: äöü ÄÖÜ ß € @ / 1234',
  speed: 'Tippgeschwindigkeit',
  advanced: 'Für Fortgeschrittene',
  // Nicht mehr verwalten (Maintainer 2026-12-08): zwei Wege in einem Fenster, je mit einem Satz Erklärung.
  leaveTitle: (name: string): string => `${name} nicht mehr verwalten`,
  leaveIntro: 'Was trifft auf die Bridge zu?',
  leaveGive: 'Bridge abgeben',
  leaveGiveHint: 'Die Bridge ist da, zum Beispiel weil du sie verschenkst.',
  leaveGiveHow: 'Bridge einstecken und mit diesem Handy verbinden. Dann wird dein Handy von der Bridge entfernt und die Bridge ist frei für jemand anderen. Der gespeicherte Text auf dem Knopf bleibt.',
  leaveLocal: 'Nur von diesem Handy entfernen',
  leaveLocalHint: 'Die Bridge ist neu geflasht, verloren oder kaputt.',
  leaveLocalHow: 'Die Bridge wird dabei nicht angesprochen. Ist sie noch in Gebrauch und kennt dein Handy, bleibt es dort eingetragen, bis jemand den Knopf an der Bridge 10 Sekunden hält.',
  leaveSearching: 'Bridge wird gesucht …',
  leaveSearchingHint: 'Bridge ins Zielgerät stecken und das Handy daneben halten.',
  leaveRemoving: 'Dein Handy wird von der Bridge entfernt …',
  leaveDone: 'Abgegeben. Die Bridge ist jetzt frei für jemand anderen.',
  leaveStale: 'Die Bridge kannte dieses Handy nicht mehr (zurückgesetzt). Die alte Kopplung im Handy ist entfernt.',
  leaveLocalDone: 'Von diesem Handy entfernt.',
  leaveUnreachable: 'Bridge nicht erreichbar.',
  leaveFailed: (reason: string): string => `Auf der Bridge hat das nicht geklappt: ${reason}`,
  leaveFallback: 'Alternativ den Knopf an der Bridge 10 Sekunden halten: Das löscht alle Kopplungen auf der Bridge (der gespeicherte Text bleibt). Danach hier „Nur von diesem Handy entfernen“.',
  leaveNoPairing: 'Auf dieser Bridge läuft eine Firmware ohne Kopplung, dein Handy ist dort nicht eingetragen. Entferne sie nur von diesem Handy.',
  tryAgain: 'Nochmal versuchen',
  // Gäste der eigenen Bridge
  guestsTitle: (name: string): string => `Gäste an ${name}`,
  guestsIntro: 'Handys, die deine Bridge für eine Schicht gekoppelt haben. Nach 14 Stunden fallen sie von selbst heraus.',
  guestUntil: (until: string): string => `Gast bis ${until}`,
  guestRemove: 'Entfernen',
  guestsEmpty: 'Keine Gäste.',
  guestsHint: 'Gäste siehst und entfernst du nur, wenn dein Handy gerade mit dieser Bridge verbunden ist. Alle auf einmal: Knopf an der Bridge 10 Sekunden halten.',
  guestsNotConnected: (name: string): string => `Gäste siehst du nur, wenn ${name} gerade mit diesem Handy verbunden ist.`,
  guestPhone: 'Handy ohne Namen',
  // Name
  nameTitle: 'Name der Bridge',
  nameIntro: 'Unter diesem Namen findest du die Bridge im WLAN und per Bluetooth. Gut ist der Name des Fahrzeugs, etwa RTW1.',
  nameRule: 'Buchstaben ohne Umlaute, Ziffern, Bindestrich und Unterstrich, höchstens 23 Zeichen.',
  nameNote: 'Die Bridge startet ihr WLAN danach neu. Kopplungen und der Text auf dem Knopf bleiben erhalten. Hast du das WLAN der Bridge in den WLAN-Einstellungen deines Handys gespeichert, wähl es dort danach unter dem neuen Namen neu aus.',
  nameSaved: (name: string): string => `Gespeichert. Die Bridge heißt jetzt ${name} und startet ihr WLAN neu.`,
  nameFailed: (reason: string): string => `Nicht gespeichert: ${reason}`,
  // Nach dem Umbenennen verbindet die App selbst mit dem neuen WLAN (Maintainer 2026-12-16).
  renameSaved: (name: string): string => `Gespeichert. Die Bridge heißt jetzt ${name}.`,
  renameReconnecting: (name: string): string => `Gespeichert. Die Bridge startet ihr WLAN neu, das Handy verbindet sich mit ${name} …`,
  renameReconnected: (name: string): string => `Verbunden mit ${name}. Das Handy kennt jetzt den neuen Namen.`,
  renameReconnectLater: (name: string): string => `Das Handy kennt jetzt den neuen Namen ${name}. Verbunden wird beim nächsten „Mit ResQDocs-Bridge verbinden“.`,
  // Im Handy speichern (Android ab 11, BridgeWifiPlugin.save)
  wifiSaveTitle: 'Im Handy speichern',
  wifiSaveIntro: (name: string): string => `Speichere ${name} als WLAN in deinem Handy. Dann verbindet es sich von selbst mit der Bridge und zeigt das WLAN-Zeichen.`,
  wifiSaveIntroRenamed: (name: string): string => `Die Bridge hat jetzt ein WLAN mit neuem Namen. Speichere ${name} in deinem Handy, damit es sich wieder von selbst verbindet.`,
  wifiSavedState: (name: string): string => `${name} ist in deinem Handy gespeichert.`,
  wifiSaveResult: {
    saved: 'Gespeichert. Dein Handy verbindet sich jetzt von selbst, sobald die Bridge in der Nähe ist.',
    exists: 'Schon gespeichert. Dein Handy kennt dieses WLAN.',
    cancelled: 'Nicht gespeichert.',
    failed: 'Hat nicht geklappt. Speichere das WLAN von Hand in den WLAN-Einstellungen.',
    unsupported: 'Auf diesem Handy geht das nur in den WLAN-Einstellungen.',
  },
  save: 'Speichern',
  // Firmware
  fwTitle: 'Firmware',
  fwOnBridge: 'Auf der Bridge',
  fwInApp: 'Neu in der App',
  fwUnknown: 'unbekannt',
  fwNoBundle: 'Diese App-Version enthält keine Bridge-Firmware.',
  fwNoStatus: 'Die Version der Bridge ist noch nicht bekannt. Bridge verbinden, dann erneut prüfen.',
  fwUpToDate: 'Die Bridge ist aktuell.',
  fwUnsupported: (v: string): string => `Diese Firmware (${v}) kann noch kein Update über die App. Einmal von Hand aufspielen: Bridge mit gedrückter BOOTSEL-Taste per USB anschließen und die .uf2-Datei darauf kopieren.`,
  fwKeepPlugged: 'Die Bridge während des Updates eingesteckt lassen. Kopplungen und der Text auf dem Knopf bleiben erhalten.',
  fwStart: 'Jetzt aktualisieren',
  fwRecheck: 'Erneut prüfen',
  fwUploading: (pct: number): string => `Wird übertragen … ${pct} %`,
  fwVerifying: 'Die Bridge prüft die Signatur …',
  fwRebooting: 'Die Bridge startet neu …',
  fwRunningNote: 'Bridge eingesteckt lassen. Danach startet sie kurz neu.',
  fwDone: (v: string): string => `Fertig. Die Bridge läuft jetzt mit ${v}.`,
  fwFailed: (reason: string): string => `Update fehlgeschlagen: ${reason} Bei einem Prüffehler behält die Bridge die alte Firmware.`,
  // Testtext
  testTitle: 'Testtext senden',
  testIntro: 'Prüft, ob die Bridge richtig tippt, etwa Umlaute. Vorher ein leeres Textfeld auf dem Zielgerät antippen.',
  testLabel: 'Text',
  testNoPatientData: 'Keine Patientendaten.',
  testSend: 'An Zielgerät senden',
  testSent: (n: number): string => `An Gerät übertragen (${n} Zeichen).`,
  testFailed: (reason: string): string => `Senden fehlgeschlagen: ${reason}`,
  // Text auf dem Knopf (BridgeButtonTextDialog)
  btIntro: 'Ein kurzer Druck auf den Knopf tippt diesen Text, auch ohne Handy. Gut für das Gerüst, das immer gleich ist.',
  btLabel: 'Gespeicherter Text',
  btNoData: 'Keine Patientendaten, keine Befehle.',
  btHold: 'Zum Speichern, Laden und Löschen den Knopf an der Bridge gedrückt halten und dabei hier tippen.',
  btLoadFirst: 'Auf der Bridge liegt schon ein Text. Knopf gedrückt halten und „Von der Bridge laden“ tippen.',
  btLoad: 'Von der Bridge laden',
  btDelete: 'Text von der Bridge löschen',
  // Für Fortgeschrittene
  advFirmware: 'Firmware',
  advApi: 'Schnittstelle',
  advReady: 'Bereit',
  advTarget: 'Zielgerät',
  advCheck: 'Verbindung prüfen',
  advStatus: 'Status abrufen',
  advReachable: 'Bridge antwortet.',
  advUnreachable: 'Bridge antwortet nicht.',
  advNote: 'Lokale Verbindung zur Bridge, ohne Internet. Im Testtext keine Patientendaten. Im Browser kann die Verbindung an Sicherheitsregeln scheitern; die App selbst ist davon nicht betroffen. Den Namen kann man auch über USB ändern (Befehl id NEUERNAME).',
  // Koppeln-Ablauf
  pairTitle: 'Bridge koppeln',
  stepSearch: 'Suchen',
  stepFound: 'Gefunden',
  stepKind: 'Art wählen',
  stepGuestDone: 'Gast, 14 h',
  stepOwnDone: 'Eigene, 1 Jahr',
  stepHold: 'Knopf halten',
  stepHeld: 'Knopf gehalten',
  stepDone: 'Fertig',
  stepPaired: 'Gekoppelt',
  searching: 'Suche Bridge in der Nähe …',
  searchingHint: 'Bridge ins Zielgerät stecken und das Handy daneben halten. Du musst nichts tun.',
  searchingWifi: 'Gleich zeigt das Handy die Bridges in der Nähe. Wähle die Bridge, die du koppeln willst.',
  foundMany: (n: number): string => `${n} neue Bridges gefunden`,
  foundManyHint: 'Die nächste steht oben. Antippen, um sie zu koppeln.',
  near: 'sehr nah',
  far: 'weiter weg',
  alreadyListed: 'Bridges, mit denen du schon gekoppelt bist, stehen hier nicht.',
  notFound: 'Keine neue Bridge gefunden.',
  notFoundHint: 'Steckt die Bridge im Zielgerät? Ist sie gerade mit einem anderen Handy verbunden, dort die App schließen.',
  searchAgain: 'Nochmal suchen',
  alreadyPaired: (name: string): string => `Mit ${name} ist dieses Handy schon gekoppelt. Neu koppeln geht unter Meine Bridges.`,
  manualWifi: 'Verbinde das Handy von Hand mit dem WLAN der Bridge (Anleitung auf der Seite Bridge), dann hier erneut suchen.',
  recognize: 'Erkennst du deine Bridge nicht? Der Name steht in der App unter „Diese Bridge“, sobald sie gekoppelt ist. Im Zweifel nur eine Bridge einstecken.',
  kindQuestion: (name: string): string => `Wie nutzt du ${name}?`,
  kindGuest: 'Für diese Schicht',
  kindGuestHint: 'Gast für 14 Stunden. Für die Fahrzeug-Bridge oder eine geliehene.',
  kindOwn: 'Eigene Bridge',
  kindOwnHint: 'Gehört zu dir. Du verwaltest die Gäste. Gilt ein Jahr.',
  why: 'Warum koppeln? Damit nur Handys, die die Bridge in der Hand hatten, darüber tippen können.',
  next: 'Weiter',
  holdTitle: 'Knopf an der Bridge gedrückt halten, bis das Licht dauerhaft leuchtet. Dann loslassen.',
  holdConnecting: 'Verbinde mit der Bridge …',
  holdWaiting: (s: number): string => `Wartet auf den Knopf … noch ${s} s`,
  holdShortPress: 'Ein kurzer Druck tippt weiter den gespeicherten Text und koppelt nie. Gekoppelt wird nur mit langem Halten.',
  holdWrongBridge: (now: string, wanted: string): string => `Gerade ist ${now} verbunden, nicht ${wanted}. Erst mit ${wanted} verbinden, dann erneut koppeln.`,
  cancel: 'Abbrechen',
  retry: 'Nochmal koppeln',
  pairedGuest: (name: string, until: string): string => `${name} ist für diese Schicht gekoppelt, bis ${until}.`,
  pairedOwn: (name: string, until: string): string => `${name} ist jetzt deine eigene Bridge, gekoppelt bis ${until}.`,
  pairedAuto: 'Bis dahin verbindet die App diese Bridge von selbst.',
  done: 'Fertig',
  close: 'Schließen',
  staleTitle: 'Alte Kopplung entfernen?',
  staleKeep: 'Behalten',
  staleRemove: 'Entfernen',
  // Einsatz: fremde Bridge
  newBridge: (name: string): string => `Neue Bridge: ${name}`,
  stepPlugged: 'Eingesteckt',
  stepConnected: 'Verbunden',
  stepPair: 'Koppeln',
  stepSend: 'Senden',
  // App-Einstellungen: Verweis auf die verschobenen Einstellungen
  movedRow: 'Zielgerät und Tippgeschwindigkeit',
  movedHint: 'Stehen jetzt unter Bridge',
} as const

/**
 * Senden über Bluetooth und ehrliche Anzeige, ob die Bridge da ist (App: Einsatz, Fortschritt des Tippens,
 * Einstellungen > Bridge; Maintainer 2026-12-08).
 */
export const BRIDGE_SEND_TEXT = {
  /** Stufe vor „Sende …“: Die App lauscht bis zu 2 s und verbindet. */
  connecting: 'Verbinde mit Bridge …',
  /** Beim Lauschen gesehen, Leitung getrennt: Senden verbindet kurz. */
  ready: 'Bridge bereit',
  notFound: 'Bridge nicht gefunden',
  notFoundAsk: 'Bridge nicht gefunden. Ist sie eingesteckt?',
  /** Verbinden-Fenster über Bluetooth, nach erfolgloser Suche: was der Mensch an der Bridge prüfen kann. */
  notFoundHint: 'Handy nah an die Bridge halten. Ist sie gerade mit einem anderen Handy verbunden, dort die App schließen.',
  /** Schritt im Verbinden-Fenster über Bluetooth (die Suche beginnt beim Öffnen von selbst). */
  search: 'Bridge suchen',
  lostTitle: 'Verbindung zur Bridge verloren',
  lostDetail: 'Am Zielgerät nachsehen, was angekommen ist.',
  /** Vor dem Senden: Der vorige Auftrag wurde nicht fertig gemeldet und die Bridge tippt ihn noch (oder ist
   *  angehalten). Nichts gesendet; der Fortschritt ist wieder zu sehen. */
  stillTyping: 'Die Bridge tippt noch.',
} as const

/**
 * Meldungen rund um die Kopplung mit der Bridge (App: Einstellungen > Bridge und Senden im Einsatz).
 * {einstellungen} wird in der Oberflaeche zum Tab-Verweis mit Icon (TabRef, infoSegments); wo nur Text geht,
 * macht plainTabText daraus den Namen des Tabs.
 */
export const BRIDGE_PAIRING_TEXT = {
  required:
    'Die Bridge nimmt nur Aufträge von gekoppelten Handys an. Koppeln: {einstellungen} > Bridge > Bridge koppeln, dann den Knopf an der Bridge halten, bis das Licht dauerhaft leuchtet.',
  expired:
    'Die Kopplung mit der Bridge ist abgelaufen. Der Protokolltext bleibt hier erhalten. Neu koppeln: {einstellungen} > Bridge, dann den Knopf an der Bridge halten, bis das Licht dauerhaft leuchtet. Danach erneut senden.',
  expiresSoon: (days: number): string =>
    `Die Kopplung mit deiner eigenen Bridge läuft in ${days === 1 ? '1 Tag' : `${days} Tagen`} ab. Neu koppeln geht jederzeit: {einstellungen} > Bridge > Meine Bridges > Jetzt neu koppeln, dann den Knopf an der Bridge halten.`,
  adminExists: 'Diese Bridge ist schon die eigene Bridge eines anderen Handys. Du kannst sie für diese Schicht koppeln (14 Stunden).',
  alreadyAdmin: 'Das ist schon deine eigene Bridge. Für diese Schicht koppeln ist nicht nötig; zum Erneuern als Eigene Bridge koppeln.',
  /** Verbinden-Fenster: Die Bridge kennt dieses Handy nicht (oder der Gast-Schlüssel ist abgelaufen). Gast-Koppeln
   *  startet aus dem normalen Ablauf (Maintainer 2026-12-08); Verwalter nur bewusst über Einstellungen > Bridge. */
  guestStepTitle: 'Für diese Schicht koppeln',
  guestStepHold: 'Halte den Knopf an der Bridge gedrückt, bis das Licht dauerhaft leuchtet. Dann loslassen.',
  guestStepWhy: 'Warum? Damit nur Handys, die die Bridge in der Hand hatten, darüber tippen können. Gilt 14 Stunden, danach einfach wieder den Knopf halten.',
  guestStepWaiting: 'Wartet auf den Knopf …',
  guestStepRetry: 'Nochmal koppeln',
  /** Verbinden-Fenster: nicht die bevorzugte (bekannte) Bridge, sondern eine andere aus der Auswahl des Systems. */
  chooseOther: 'Andere Bridge wählen',
  /** Einstellungen > Bridge: die Bridges, die dieses Handy kennt und beim Verbinden vorzieht. */
  myBridges: 'Meine Bridges',
  noBridges: 'Noch keine Bridge gekoppelt',
  unknownPhone:
    'Diese Bridge kennt dieses Handy nicht mehr (sie wurde zurückgesetzt oder die Kopplung entfernt). Neu koppeln: {einstellungen} > Bridge.',
  staleQuestion: (name: string): string =>
    `${name} kennt dieses Handy nicht mehr als eigene Bridge (zurückgesetzt oder jetzt die eigene Bridge eines anderen Handys). Die alte Kopplung im Handy entfernen? Danach kannst du neu koppeln.`,
  staleDropped: 'Alte Kopplung entfernt. Jetzt neu koppeln: für diese Schicht oder, wenn die Bridge niemandem gehört, als Eigene Bridge.',
  storageFailed: 'Nicht gekoppelt: Die Bridge konnte die Kopplung nicht speichern. Bridge aus- und wieder einstecken und erneut koppeln.',
  badClock: 'Die Uhrzeit dieses Handys stimmt offenbar nicht. Bitte Datum und Uhrzeit automatisch stellen lassen und erneut koppeln.',
  bleNotFound: 'Bridge nicht gefunden. Ist sie gerade mit einem anderen Handy per Bluetooth verbunden? Dann dort die App schließen oder hier WLAN nutzen.',
  /** Weitere Gründe, warum „Bridge suchen“ (Bluetooth) nichts ergab (ble/bleSearchError.ts). */
  bleSearchCancelled: 'Keine Bridge gewählt.',
  bleSearchOff: 'Bluetooth ist aus. Bitte in den Einstellungen des Handys einschalten.',
  bleSearchPermission: 'ResQDocs darf Bluetooth nicht nutzen. Bitte in den Einstellungen des Handys erlauben (Bluetooth bzw. Geräte in der Nähe).',
  bleSearchUnsupported: 'Dieses Handy kann kein Bluetooth LE. Bitte WLAN nutzen.',
  bleSearchError: 'Bridge suchen hat nicht geklappt. Bitte nochmal versuchen oder WLAN nutzen.',
  bleNotAvailable: 'Bluetooth zur Bridge geht auf diesem Handy nicht (erst ab Android 12). Der Weg steht jetzt wieder auf WLAN.',
} as const

/**
 * Einrichtung der Bridge nach dem Update auf 3.0 (App; Prototyp „Bridge-Einrichtung 3.0“, Maintainer 2026-12-09):
 * Starthinweis, Karte auf der Seite Bridge, Ablauf „Bridge einrichten“, Fenster „Bluetooth einrichten“, Erinnerung.
 * Kopplung und Bluetooth brauchen die Firmware 0.6.0; per WLAN tippt eine ältere Bridge weiter wie bisher.
 * {einstellungen} wird zum Tab-Verweis (TermText).
 */
export const BRIDGE_SETUP_TEXT = {
  newIn: 'Neu in 3.0',
  // Starthinweis (nur bisherige Nutzer)
  hintTitle: 'Neu in 3.0: Bridge koppeln',
  hintIntro: 'Gekoppelt nimmt deine Bridge nur noch Aufträge von Handys an, die einmal mit ihr gekoppelt wurden. Dazu hältst du einmal den Knopf an der Bridge.',
  hintDone: 'Deine Bridge ist schon gekoppelt und läuft mit der Firmware 0.6.0.',
  hintSteps: [
    { strong: 'Bridge per WLAN verbinden', rest: ', wie bisher.' },
    { strong: 'Firmware der Bridge auf 0.6.0 aktualisieren.', rest: ' Die App bringt sie mit.' },
    { strong: 'Koppeln:', rest: ' Knopf an der Bridge halten, bis das Licht dauerhaft leuchtet.' },
  ],
  hintFirmwareStrong: 'Ohne das Firmware-Update bringen Kopplung und Bluetooth nichts.',
  hintFirmwareRest: 'Per WLAN tippt die Bridge auch ohne Update weiter wie bisher.',
  hintBle: 'Danach kannst du auch Bluetooth wählen: Das Handy bleibt im eigenen WLAN und behält sein Internet. Standard bleibt WLAN.',
  noBle: 'Bluetooth geht auf diesem Handy erst ab Android 12. Die Kopplung gilt auch für WLAN.',
  later: 'Später',
  setupNow: 'Jetzt einrichten',
  understood: 'Verstanden',
  showTransport: 'Verbindungsweg ansehen',
  // Karte auf der Seite Bridge (einmal nach dem Update)
  cardTitleOpen: 'So nutzt du Bluetooth',
  cardTitleDone: 'Bluetooth ist bereit',
  cardIntro: 'Du öffnest die Bridge-Einstellungen zum ersten Mal seit dem Update.',
  cardStepConnect: 'Bridge per WLAN verbinden',
  cardStepFirmware: 'Firmware-Update auf 0.6.0',
  cardStepPair: 'Bridge koppeln',
  cardFirmwareUnknown: 'Wird nach dem Verbinden geprüft.',
  cardFirmwareOn: (v: string): string => `Auf der Bridge: ${v}`,
  cardBle: 'Ab dann kannst du bei Verbindungsweg Bluetooth wählen. WLAN bleibt der Standard.',
  cardCheckFirmware: 'Firmware prüfen',
  done: 'erledigt',
  // Ablauf „Bridge einrichten“
  title: 'Bridge einrichten',
  stepConnect: 'Verbinden',
  stepFirmware: 'Firmware',
  stepTransport: 'Verbindungs­weg',
  connectTitle: 'Bridge ins Zielgerät stecken',
  connectHint: 'Dann verbindet sich das Handy mit dem WLAN der Bridge. Firmware-Update und Koppeln laufen darüber.',
  connectSearching: 'Suche Bridge …',
  connectSearchingHint: 'Gleich zeigt das Handy die Bridges in der Nähe. Wähle deine Bridge.',
  connectManual: 'Verbinde das Handy von Hand mit dem WLAN der Bridge (Anleitung auf der Seite Bridge), dann hier prüfen.',
  connectFailed: 'Bridge noch nicht erreichbar.',
  connectCancelled: 'Nicht verbunden.',
  fwNeededTitle: 'Update nötig für Kopplung und Bluetooth',
  fwNeeded: (v: string): string => `Mit ${v} kann die Bridge nicht koppeln und kein Bluetooth. Per WLAN tippt sie weiter wie bisher.`,
  fwWaiting: 'Verbindet sich das Handy nicht von selbst wieder mit der Bridge, hier verbinden.',
  fwRejoinTap: 'Danach das Handy wieder mit der Bridge verbinden: hier tippen und die Bridge in der Liste wählen.',
  fwLost: 'Die Bridge hat sich nach dem Neustart noch nicht gemeldet. Das Handy wieder mit dem Bridge-WLAN verbinden, dann prüft die App die Version.',
  fwCheckAgain: 'Version prüfen',
  pairOnlyPaired: 'Danach nimmt die Bridge Aufträge nur noch von gekoppelten Handys mit ResQDocs 3.0 an. Wer sie mitnutzt, aktualisiert die App und koppelt für die Schicht.',
  pairNotReady: 'Diese Bridge kann noch nicht koppeln. Erst die Firmware aktualisieren.',
  transportQuestion: 'Wie soll das Handy die Bridge erreichen?',
  transportChange: 'Umstellen jederzeit unter {einstellungen} > Bridge.',
  finishedTitle: 'Eingerichtet',
  finishedFirmware: (v: string): string => `Firmware ${v}`,
  finishedOwn: (until: string): string => `Eigene Bridge, gekoppelt bis ${until}`,
  finishedGuest: (until: string): string => `Gast, gekoppelt bis ${until}`,
  finishedWay: (way: 'wlan' | 'ble'): string => `Verbindungsweg: ${way === 'ble' ? 'Bluetooth' : 'WLAN'}`,
  finishedNoBle: 'Bluetooth zur Bridge geht auf diesem Handy erst ab Android 12. Die Bridge läuft über WLAN.',
  // Fenster „Bluetooth einrichten“ (Bluetooth-Kachel, solange Firmware oder Kopplung fehlen)
  bleTitle: 'Bluetooth einrichten',
  bleIntro: 'Über Bluetooth spricht die Bridge nur mit gekoppelten Handys. Dafür fehlt noch:',
  bleFirmware: 'Firmware 0.6.0',
  bleFirmwareUnknown: 'Noch nicht geprüft. Dafür die Bridge per WLAN verbinden.',
  bleFirmwareOld: (v: string): string => `Auf der Bridge läuft ${v}. Das Update geht nur über WLAN.`,
  bleFirmwareOk: (v: string): string => `Auf der Bridge läuft ${v}.`,
  blePair: 'Bridge koppeln',
  blePairOpen: 'Einmal den Knopf an der Bridge halten.',
  blePairDone: 'Gekoppelt.',
  bleStaysWlan: 'Bis dahin bleibt der Verbindungsweg WLAN. Senden geht wie bisher.',
  // Bluetooth zuerst (Maintainer 2026-12-15, Entwurf „Bluetooth einrichten 3.0“): Firmware unbekannt, nicht gekoppelt.
  // Findet das Handy die Bridge über Bluetooth, hat sie 0.6.0; WLAN braucht nur eine ältere Bridge, einmal zum Update.
  bleFirstIntro: 'Das Handy sucht deine Bridge über Bluetooth und koppelt sie einmal. WLAN brauchst du dafür nicht.',
  bleFirstHow: 'Steck die Bridge ins Zielgerät und halte das Handy in ihre Nähe.',
  bleFirstSearch: 'Bridge suchen',
  bleFirstNone: 'Über Bluetooth ist gerade keine Bridge zu finden. Woran kann es liegen?',
  bleFirstAway: 'Die Bridge steckt nicht oder ist weit weg',
  bleFirstAwaySub: 'Einstecken, Handy daneben halten, noch einmal suchen.',
  bleFirstOld: 'Es ist eine ältere Bridge',
  bleFirstOldSub: 'Sie kann Bluetooth erst nach einem Update. Das geht einmal über WLAN, danach weiter mit Bluetooth.',
  open: 'offen',
  // Erinnerung nach „Später“
  badge: 'einrichten',
  dotLabel: 'Bridge-Einrichtung offen',
  connectBox: 'Bridge koppeln und Bluetooth nutzen. Dafür braucht die Bridge die Firmware 0.6.0, die die App mitbringt.',
  connectBoxButton: 'Einrichten',
  // Hinweis oben (Firmware-Update verfügbar)
  bannerWhy: 'Nötig für Kopplung und Bluetooth.',
} as const

/**
 * Einstellungen > Info & Rechtliches > Open Source und die Seite „Drittanbieter-Lizenzen“ (App).
 * Lizenznamen: SPDX-Kennungen bleiben, wie sie sind; nur eigene Kennungen (LicenseRef-…) bekommen einen Namen.
 */
export const LICENSES_TEXT = {
  title: 'Drittanbieter-Lizenzen',
  navSub: 'Bestandteile anderer Projekte und ihre Lizenzen',
  intro: 'Bestandteile anderer Projekte, die mit ResQDocs ausgeliefert werden. Jeder steht unter seiner eigenen Lizenz.',
  searchLabel: 'Drittanbieter-Lizenzen durchsuchen',
  searchPlaceholder: 'Name oder Lizenz',
  noMatch: 'Keine Treffer.',
  loadError: 'Die Liste ist gerade nicht lesbar.',
  retry: 'Erneut versuchen',
  source: 'Quelle',
  via: (name: string): string => `über ${name}`,
  textAt: 'Lizenztext beim Hersteller',
  groups: {
    app: { title: 'App', text: 'Programmteile der Oberfläche.' },
    ios: { title: 'iOS', text: 'Native Bibliotheken der App für iPhone und iPad.' },
    android: { title: 'Android', text: 'Native Bibliotheken der App für Android, auch die, die über andere Bibliotheken mitkommen.' },
    firmware: { title: 'Bridge-Firmware', text: 'Bestandteile der Firmware, die die App auf die Bridge spielt.' },
  },
  licenseNames: {
    'LicenseRef-Android-SDK': 'Android Software Development Kit License (Google)',
    'LicenseRef-CYW43-RP': 'Lizenz von Raspberry Pi für den cyw43-Treiber',
    'LicenseRef-BTstack-RP': 'Lizenz von Raspberry Pi für BTstack',
    'LicenseRef-ARM-memcpy': 'BSD-artige Lizenz von ARM',
    'LicenseRef-newlib': 'newlib-Lizenzen (BSD-/MIT-artig)',
    'LicenseRef-PublicDomain': 'gemeinfrei (Public Domain)',
  } as Record<string, string>,
  ownLicense: 'Lizenz von ResQDocs',
  sourceApp: 'Quellcode der App',
  sourceFirmware: 'Quellcode der Bridge-Firmware',
} as const

/** Meldung zum Stand einer Kopplung (App: pairingFlow.ts PairingPhase), gleich in Einstellungen > Bridge und im
 *  Verbinden-Fenster. null = nichts anzeigen. */
export function pairPhaseMessage(phase: string): string | null {
  switch (phase) {
    case 'starting': return 'Verbinde mit der Bridge ...'
    case 'waiting': return 'Jetzt den Knopf an der Bridge halten, bis das Licht dauerhaft leuchtet (etwa 3 Sekunden), dann loslassen.'
    case 'paired': return 'Gekoppelt.'
    case 'conflict': return 'Nicht gekoppelt: Ein zweites Handy hat gleichzeitig gefragt. Bitte nochmal versuchen.'
    case 'expired': return 'Nicht gekoppelt: Der Knopf wurde nicht rechtzeitig gehalten.'
    case 'busy': return 'Die Bridge tippt gerade. Bitte warten und nochmal versuchen.'
    case 'unsupported': return 'Diese Bridge-Firmware kann noch nicht koppeln.'
    case 'adminExists': return BRIDGE_PAIRING_TEXT.adminExists
    case 'alreadyAdmin': return BRIDGE_PAIRING_TEXT.alreadyAdmin
    case 'storageFailed': return BRIDGE_PAIRING_TEXT.storageFailed
    case 'staleDropped': return BRIDGE_PAIRING_TEXT.staleDropped
    case 'badclock': return BRIDGE_PAIRING_TEXT.badClock
    case 'error': return 'Koppeln fehlgeschlagen. Ist die Bridge verbunden?'
    default: return null
  }
}

/** Tab-Platzhalter ({einstellungen} …) als reinen Text, wo kein TabRef geht (z. B. Error.message). */
export function plainTabText(text: string): string {
  return text.replace(/\{(einsatz|vorlagen|einstellungen)\}/g, (_, t: TabName) => TAB_LABEL[t])
}

export type InfoSegment = { text: string } | { tab: TabName }

/** Zerlegt einen ⓘ-Text in Fliesstext und Tab-Verweise. */
export function infoSegments(text: string): InfoSegment[] {
  const out: InfoSegment[] = []
  let last = 0
  for (const m of text.matchAll(/\{(einsatz|vorlagen|einstellungen)\}/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ tab: m[1] as TabName })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/**
 * „Fehler melden“ (App, Maintainer 2026-12-11): Käfer in der Kopfzeile, Blatt „Fehler melden“, Bereich Fehlerberichte in
 * den Einstellungen. Für Abstürze und Funktionen, die nicht tun, nicht für Wünsche. Standard: kein Fehlerprotokoll.
 * Was das Betriebssystem selbst festhält, liest die App nur beim Erstellen eines Berichts (systemNote).
 */
export type BugReportPlatform = 'ios' | 'android' | 'web'
export const BUG_REPORT_TEXT = {
  button: 'Fehler melden',
  buttonRecording: 'Fehler melden, Fehlerprotokoll wird aufgezeichnet',
  title: 'Fehler melden',
  scope: 'Für Abstürze und Funktionen, die nicht wie erwartet arbeiten.',
  // Einmaliger Hinweis mit 3.0 für alle (Maintainer 2026-12-15, neutral formuliert; 2026-12-16 als Bild mit Käfer,
  // Punkt und Schild, klare Empfehlung für das erweiterte Fehlerprotokoll). Je Zeile: kurze Überschrift, ein bis zwei Sätze.
  hintTitle: 'Fehler melden',
  hintSub: 'Hilf mit, Abstürze und Fehler zu finden und zu beheben.',
  hintKaeferTitle: 'Der Käfer oben neben dem Buch',
  hintKaefer: 'Damit schickst du einen Fehlerbericht, wenn die App abstürzt oder etwas nicht wie erwartet funktioniert.',
  hintPunktTitle: 'Punkt am Käfer: Das Fehlerprotokoll läuft',
  hintPunkt: 'Es hält nur technische Ereignisse fest, damit Fehler gefunden werden können, vor allem auf Android-Geräten. Davon profitieren alle, die ResQDocs nutzen.',
  hintNurFehlerTitle: 'Es geht ausschließlich um Fehler',
  hintNurFehler: 'Keine Auswertung, wie du die App benutzt, kein Interesse an deinen Daten. Patientendaten werden nie übertragen. Ein Bericht geht nur raus, wenn du selbst auf „Bericht senden“ tippst, und zwar verschlüsselt.',
  hintErweitertTitle: 'Empfehlung: erweitertes Fehlerprotokoll',
  hintErweitert: 'Gerade bei einem Absturz wichtig: Nur damit ist zu sehen, an welcher Stelle der App er passiert ist. Ohne diese Angabe lässt sich ein Absturz oft nicht finden.',
  hintErweitertOn: 'Erweitertes Fehlerprotokoll einschalten',
  hintErweitertIsOn: 'Das erweiterte Fehlerprotokoll ist eingeschaltet. Danke!',
  hintWo: 'Ein- und ausschalten: {einstellungen} > Fehlerberichte.',
  hintLater: 'Nicht jetzt',
  hintOk: 'Verstanden',
  privacy: 'Der Bericht enthält Angaben zu deinem Gerät (Modell, System, App-Version) und technische Angaben zum Fehler. Daraus lassen sich Rückschlüsse auf dich ziehen. Er hilft uns, Fehler zu finden und die App zu verbessern. Protokolltexte und Patientendaten sind darin nicht vorgesehen und werden herausgefiltert. Schreib bitte auch im Kommentar keine Patientendaten.',
  kindQuestion: 'Was ist passiert?',
  kinds: { closed: 'Die App hat sich geschlossen', broken: 'Eine Funktion geht nicht', other: 'Etwas anderes' },
  optional: '(optional)',
  commentLabel: 'Beschreib kurz, was du gemacht hast und was passiert ist',
  commentHint: 'Bitte keine Patientendaten.',
  recordingOn: (count: number, days: number, extended: boolean): string =>
    `${extended ? 'Erweitertes Fehlerprotokoll' : 'Fehlerprotokoll'} wird mitgesendet: ${count} ${count === 1 ? 'Eintrag' : 'Einträge'} aus den letzten ${days === 1 ? '24 Stunden' : `${days} Tagen`}.`,
  recordingOff: 'Das Fehlerprotokoll ist aus. Der Bericht enthält deshalb nur Geräteangaben, deine Angaben und, was das System selbst festhält.',
  enableForFuture: 'Fehlerprotokoll für künftige Fehler einschalten',
  enabledForFuture: 'Fehlerprotokoll ist ab jetzt eingeschaltet. Tritt der Fehler wieder auf, melde ihn bitte erneut.',
  changeInSettings: 'Ändern unter {einstellungen} > Fehlerberichte.',
  systemNote: (platform: BugReportPlatform): string =>
    platform === 'android'
      ? 'Auch ohne Fehlerprotokoll merkt sich Android selbst, warum die App zuletzt beendet wurde. ResQDocs liest das nur, wenn du einen Bericht ansiehst oder sendest. Mitgesendet werden daraus Grund und Zeit, die ausführlichen Spuren nur mit dem erweiterten Fehlerprotokoll.'
      : platform === 'ios'
        ? 'Auch ohne Fehlerprotokoll sammelt iOS selbst Absturzberichte der App. ResQDocs liest sie nur, wenn du einen Bericht ansiehst oder sendest. Mitgesendet werden daraus Art, Grund und Zeit, die vollständigen Berichte nur mit dem erweiterten Fehlerprotokoll.'
        : 'Im Browser gibt es keine Angaben des Systems.',
  preview: 'Was wird gesendet?',
  previewHint: 'Genau dieser Bericht, verschlüsselt. Lesen kann ihn nur der Entwickler von ResQDocs.',
  send: 'Bericht senden',
  sending: 'Wird gesendet …',
  cancel: 'Abbrechen',
  cancelSending: 'Senden abbrechen',
  close: 'Schließen',
  thanks: 'Danke! Bericht-Nummer:',
  thanksHint: 'Nenn diese Nummer, wenn du dich zu dem Fehler meldest.',
  copy: 'Nummer kopieren',
  copied: 'Kopiert',
  errors: {
    offline: 'Der Dienst ist gerade nicht erreichbar. Deine Angaben bleiben hier, du kannst es gleich noch einmal versuchen.',
    busy: 'Gerade gehen zu viele Berichte ein. Bitte in ein paar Minuten noch einmal senden.',
    http413: 'Der Bericht ist zu groß für den Dienst. Bitte die Beschreibung kürzen oder das Fehlerprotokoll löschen und den Fehler erneut auslösen.',
    http400: 'Der Dienst hat den Bericht nicht angenommen (ungültiges Format).',
    http415: 'Der Dienst hat den Bericht nicht angenommen (ungültiges Format).',
    http403: 'Der Dienst nimmt von dieser App gerade keine Berichte an.',
    http507: 'Der Dienst hat gerade keinen Platz für neue Berichte. Bitte später noch einmal senden.',
    answer: 'Der Dienst hat unerwartet geantwortet. Bitte später noch einmal senden.',
    aborted: 'Senden abgebrochen. Deine Angaben bleiben hier.',
    timeout: 'Der Dienst hat nicht rechtzeitig geantwortet. Deine Angaben bleiben hier, du kannst es noch einmal versuchen.',
    other: 'Senden hat nicht geklappt. Deine Angaben bleiben hier, du kannst es noch einmal versuchen.',
  } as Record<string, string>,
  // Einstellungen > Fehlerberichte
  settingsTitle: 'Fehlerberichte',
  settingsIntro: 'Über den Käfer oben meldest du Abstürze und Funktionen, die nicht wie erwartet arbeiten.',
  recordLabel: 'Fehlerprotokoll aufzeichnen',
  recordHint: 'Standard: aus. Nur auf diesem Gerät, gesendet wird es nur mit einem Bericht.',
  extendedLabel: 'Erweitertes Fehlerprotokoll',
  extendedHint: 'Mehr technische Einzelheiten, für schwierige Fehler.',
  retentionLabel: 'Aufbewahren',
  retentionOption: (days: number): string => (days === 1 ? '1 Tag' : `${days} Tage`),
  retentionHint: 'Ältere Einträge werden laufend gelöscht.',
  status: (count: number, days: number, extended: boolean): string =>
    `${extended ? 'Erweitert, ' : ''}${count} ${count === 1 ? 'Eintrag' : 'Einträge'} gespeichert, höchstens ${days === 1 ? '1 Tag' : `${days} Tage`} lang`,
  recordingBadge: 'zeichnet auf',
  clear: 'Fehlerprotokoll löschen',
  clearTitle: 'Fehlerprotokoll löschen?',
  clearMessage: 'Alle gespeicherten Einträge werden gelöscht. Die Aufzeichnung bleibt eingeschaltet.',
  clearConfirm: 'Löschen',
  offTitle: 'Fehlerprotokoll ausschalten?',
  offMessage: 'Die Aufzeichnung endet, und alle gespeicherten Einträge werden gelöscht.',
  offConfirm: 'Ausschalten und löschen',
  extendedOffTitle: 'Erweitertes Fehlerprotokoll ausschalten?',
  extendedOffMessage: 'Die zusätzlichen Einträge werden gelöscht. Das Fehlerprotokoll läuft weiter.',
  extendedOffConfirm: 'Ausschalten und löschen',
  openReport: 'Fehler melden',
} as const

/** Schalter „einklappbar“ in einem einklappbaren Abschnitt (nestedCollapse.ts, Maintainer 2026-12-16). */
export const NESTED_COLLAPSE_TEXT = {
  note: (outer: string): string => `Wirkt hier nicht: Der übergeordnete Abschnitt „${outer}“ ist schon einklappbar. Im Einsatz klappt dieser Abschnitt mit ihm zusammen ein.`,
}

/** Einmalige Erklärung „Blutverdünnung und Diabetes“ vor dem ersten Öffnen eines Medikationsplans mit Zusatz
 *  (Maintainer 2026-12-16, nach Rückmeldung: Apixaban ohne NOAK in der eigenen PZN-Bibliothek). Aufbau wie „Fehler melden“. */
export const MED_ZUSATZ_HINT_TEXT = {
  title: 'Blutverdünnung und Diabetes',
  sub: 'Eine eigene Zeile zum Medikationsplan, z. B.',
  beispiel: 'Blutverdünnung: NOAK (Apixaban)',
  rows: [
    { key: 'du', title: 'Du legst fest, was zählt', text: 'Die App ordnet Medikamente nicht selbst zu. Ob ein Präparat blutverdünnend oder ein Diabetes-Mittel ist, trägst du einmal ein.' },
    { key: 'bibliothek', title: 'Am besten in der PZN-Bibliothek', text: '{einstellungen} > PZN-Bibliothek (persönlich): bei Blutverdünnern und Diabetes-Mitteln den Wert setzen. Mit „Der Reihe nach nachtragen“ geht das zügig. Jeder Einsatz übernimmt die Angabe dann von selbst.' },
    { key: 'einsatz', title: 'Oder direkt im Einsatz', text: 'In der Karte des Medikaments den Wert wählen und auf Wunsch in die PZN-Bibliothek übernehmen.' },
    { key: 'diabetes', title: 'Diabetes erst mit Insulin oder Typ', text: 'Manche Antidiabetika werden auch ohne Diabetes verordnet. Diabetes erscheint deshalb erst, wenn ein Insulin im Plan steht oder du einen Typ wählst.' },
  ],
  wo: 'Ein- und ausschalten in der Protokollvorlage: Funktionskonfiguration > Zusatz zum Plan.',
  library: 'Zur PZN-Bibliothek',
  ok: 'Verstanden',
} as const

/** Tab Vorlagen mit drei Gruppen (Maintainer 2026-12-16, Entwurf „Vorlagen mit Bausteinen“): Der Tab Bausteine entfällt,
 *  Textvorlagen, Protokollvorlagen und Protokollbausteine stehen untereinander, je mit Zahl und einklappbar. */
export const VORLAGEN_TAB_TEXT = {
  title: 'Vorlagen',
  intro: 'Alles, was du im Einsatz wiederverwendest.',
  receive: 'Empfangen',
  receiveSub: 'Link, Code oder QR, für alle drei Arten',
  groups: {
    text: { title: 'Textvorlagen', empty: 'Noch keine Textvorlagen. Texte, die du immer wieder schreibst, auch mit Lücken zum Ausfüllen.' },
    proto: { title: 'Protokollvorlagen', empty: 'Noch keine Protokollvorlage.' },
    block: { title: 'Protokollbausteine', empty: 'Noch keine Protokollbausteine. Einen Abschnitt einer Protokollvorlage speicherst du im Editor über „Als Protokollbaustein speichern“.' },
  },
  // Oben in der aufgeklappten Gruppe Protokollvorlagen (Maintainer 2026-12-16).
  editorHint: 'Empfehlung: Protokollvorlagen am besten im Online-Editor an einem Tablet oder PC bearbeiten.',
  editorLink: 'Online-Editor öffnen',
  neutral: 'Vorlagen sind neutrale, wiederverwendbare Inhalte. Keine Patientendaten oder Einsatzdaten speichern.',
  open: (title: string): string => `${title} aufklappen`,
  close: (title: string): string => `${title} zuklappen`,
} as const
