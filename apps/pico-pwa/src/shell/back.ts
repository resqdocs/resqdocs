// back.ts — „Zurück“ an EINER Stelle.
//
// Android: Systemtaste und Zurück-Geste (über @capacitor/app). Reihenfolge und Regeln stehen in backRules.ts,
// das Finden und Schließen des obersten Fensters im gemeinsamen Paket (backLayer.ts): Dort wird die Seite gefragt,
// was zuoberst liegt, und das Fenster über sein eigenes Bedienelement geschlossen. Kein Fenster braucht dafür
// eigenen Code, und für ungespeicherte Eingaben gilt, was beim Schließen des Fensters ohnehin gilt.
//
// An der Wurzel (Tab Einsatz, nichts offen) geht die App in den Hintergrund, wie beim Wechsel zum Startbildschirm.
// Sie wird nicht beendet: Ein laufender Einsatz bleibt, wie er ist.
//
// iOS hat keine Zurück-Taste und bleibt unberührt. Im Browser (Vorschau der App) schließt Escape das oberste
// Fenster, und das Ereignis `backbutton` am Dokument spielt die Android-Taste nach (so wird es geprüft).
import { ref } from 'vue'
import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { closeLayer, installEscapeClose, topLayer } from '@resqdocs/protocol-core-ui/backLayer'
import { activeTab } from '@/composables/useActiveTab'
import { installSwipeGestures, type SwipeBackTarget } from './swipeGestures'
import { HOME_TAB, headerSubpage, nextBackStep, openSubpage, type BackStep, type BackTab, type Subpage, type SubpageHeader } from './backRules'

const subpages: Subpage[] = []
// Zählt An- und Abmeldungen, damit die Kopfzeile (currentPageHeader) auch darauf reagiert.
const subpagesChanged = ref(0)

/** Eine Unterseite anmelden (z. B. Einstellungen → Bridge). Die Rückgabe meldet sie wieder ab.
 *  `header` meldet eine Titelzeile: Die Kopfzeile zeigt dann ‹ und den Titel statt der Marke. */
export function registerSubpage(tab: BackTab, isOpen: () => boolean, close: () => void, header?: () => SubpageHeader): () => void {
  const entry: Subpage = { tab, isOpen, close, header }
  subpages.push(entry)
  subpagesChanged.value++
  return () => {
    const i = subpages.indexOf(entry)
    if (i >= 0) subpages.splice(i, 1)
    subpagesChanged.value++
  }
}

/** Titelzeile für die Kopfzeile: die offene Unterseite des sichtbaren Tabs, die eine meldet. Reaktiv lesbar
 *  (in einem computed), weil isOpen und header reaktive Werte lesen. */
export function currentPageHeader(): (SubpageHeader & { close: () => void }) | null {
  void subpagesChanged.value
  const page = headerSubpage(subpages, activeTab.value)
  return page?.header ? { ...page.header(), close: page.close } : null
}

/** Startseite eines Tabs (Doppeltipp auf den aktiven Tab, Maintainer 2026-12-17): alle offenen Unterseiten des Tabs
 *  von innen nach außen schließen. Bleibt eine offen (sie fragt erst nach, z. B. ungespeicherte Änderung in der
 *  PZN-Bibliothek), endet es dort: die Nachfrage entscheidet. Gibt zurück, ob danach keine Unterseite mehr offen ist. */
export function closeSubpages(tab: BackTab): boolean {
  for (let i = 0; i < 8; i++) {
    const s = openSubpage(subpages, tab)
    if (!s) return true
    s.close()
    if (s.isOpen()) return false
  }
  return !openSubpage(subpages, tab)
}

/** Ein „Zurück“ ausführen. Gibt zurück, was getan wurde ('system' = an der Wurzel, das System ist dran). */
export function handleBack(): BackStep {
  const layer = topLayer()
  // Fenster: schließen über seinen eigenen Weg; hat es keinen, bleibt es offen.
  const window = layer ? (closeLayer(layer) === 'closed' ? 'open' : 'locked') : null
  const subpage = window ? null : openSubpage(subpages, activeTab.value)
  const step = nextBackStep({ window, subpage: !!subpage, tab: activeTab.value })
  if (step === 'subpage') subpage?.close()
  else if (step === 'tab') activeTab.value = HOME_TAB
  return step
}

/**
 * Wischen vom linken Rand (iOS): die offene Unterseite des sichtbaren Tabs samt der Fläche, die dem Finger folgt.
 * Derselbe Schritt wie bei der Zurück-Geste von Android (aus Eigenschaften oder Vorschau erst in den Aufbau, dann
 * zur Liste). null, wenn keine Unterseite offen ist oder ein Fenster darüber liegt: Fenster schließt man nicht
 * mit „zurück“, sondern nach unten (swipeGestures.ts). Einen Tab-Wechsel löst das Wischen nie aus.
 */
export function swipeBackTarget(): SwipeBackTarget | null {
  if (topLayer()) return null
  const subpage = openSubpage(subpages, activeTab.value)
  const page = document.querySelector<HTMLElement>(`[data-tab-scroll="${activeTab.value}"]`)
  // stays: Die Unterseite ist nach dem Schritt noch offen (sie fragt erst nach, z. B. „Änderungen verwerfen?“).
  return subpage && page ? { page, back: () => subpage.close(), stays: () => subpage.isOpen() } : null
}

/** Einmal beim Start der App. */
export function installAppBack(): void {
  if (Capacitor.getPlatform() === 'android') {
    void CapApp.addListener('backButton', () => {
      // Wurzel: in den Hintergrund, nicht beenden (kein exitApp).
      if (handleBack() === 'system') void CapApp.minimizeApp().catch(() => {})
    }).catch(() => {})
    return
  }
  // iOS (und die Vorschau im Browser): Wischgesten statt Zurück-Taste.
  installSwipeGestures(swipeBackTarget)
  if (Capacitor.isNativePlatform()) return // iOS: keine Zurück-Taste
  installEscapeClose()
  document.addEventListener('backbutton', () => {
    document.documentElement.dataset.lastBack = handleBack()
  })
}
