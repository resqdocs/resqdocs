// useButtonTextStatus.ts — geteilter Stand zum Text fuer den Knopf an der Bridge (Singleton).
//
// Abschnitt (Einstellungen > Bridge) und Dialog zeigen denselben Stand: kann die Bridge das, liegt ein
// Text dort, besteht er die Pruefung. Nur Angaben, nie Inhalt.
import { computed, ref, watch } from 'vue'
import { useStorage } from '@/storage/useStorage'
import { bridgeHttpAdapter } from './bridgeTransport'
import { createPicoClient } from './picoClient'
import { useBridgeConnection } from './useBridgeConnection'
import type { PicoClient, StoredTextInfo } from './picoTypes'
import { prepareButtonText } from './buttonTextReady'
import { BRIDGE_PAIRING_TEXT, BRIDGE_SEND_TEXT } from '@resqdocs/protocol-core-ui/terms'

export type ButtonTextSupport = 'unknown' | 'offline' | 'old' | 'ok'

const support = ref<ButtonTextSupport>('unknown')
/** Grund, wenn die Abfrage scheitert (nur Technik, kein Inhalt) - hilft beim Eingrenzen. */
const failReason = ref('')
const checking = ref(false)
const info = ref<StoredTextInfo | null>(null)
let client: PicoClient | null = null
let bridgeReachable: { readonly value: boolean | null } = { value: null }

/**
 * Meldet der Verbindungs-Indikator schon „keine Bridge", gilt das sofort - sonst wartet man beim ersten
 * Oeffnen die ganze Zeitueberschreitung ab. Die echte Abfrage laeuft danach trotzdem.
 */
function presumeOfflineIfDisconnected(): void {
  if (support.value === 'unknown' && bridgeReachable.value === false) {
    support.value = 'offline'
    failReason.value = ''
  }
}

let inflight: Promise<void> | null = null
let connection: ReturnType<typeof useBridgeConnection> | null = null

/** passive: ohne Nutzeraktion (nach Wiederverbinden): über Bluetooth nur bei bestehender Verbindung. Läuft schon eine
 *  Abfrage, genügt passiv deren Ergebnis; sonst wird danach selbst gefragt (jemand wartet auf den frischen Stand). */
async function refresh(opts?: { passive?: boolean }): Promise<void> {
  if (!client) return
  while (inflight) {
    await inflight
    if (opts?.passive) return
  }
  const c = client
  const run = (async () => {
    checking.value = true
    try {
      const i = await c.storedInfo(opts?.passive ? { passive: true } : undefined)
      failReason.value = ''
      if (i === null) {
        support.value = 'old'
        info.value = null
      } else {
        support.value = 'ok'
        info.value = i
      }
    } catch (e) {
      // Passiv und keine Bluetooth-Verbindung (die App hat selbst getrennt, Ruhezeit): nichts erfahren, Stand bleibt.
      // Sonst stünde hier „nicht verbunden“, obwohl Senden die Bridge von selbst wieder verbindet.
      if (opts?.passive && (e as { notSent?: boolean } | null)?.notSent === true) return
      support.value = 'offline'
      failReason.value = (e as Error)?.message ?? ''
    } finally {
      checking.value = false
    }
  })()
  inflight = run
  try {
    await run
  } finally {
    if (inflight === run) inflight = null
  }
}

/**
 * Fenster „Text für den Knopf“ geöffnet (oder „Erneut prüfen“): Verbindung und Sitzung (Kennung, Nonce) gleich
 * aufbauen (buttonTextReady.ts), damit ein Tipp mit gedrücktem Knopf nur noch den Auftrag braucht. Findet die App
 * die Bridge nicht, steht das sofort da, nicht erst, während jemand den Knopf hält.
 */
async function prepare(): Promise<void> {
  const conn = connection
  if (!client || !conn) return
  checking.value = true
  const r = await prepareButtonText({
    connect: () => conn.prepareSend(() => {}),
    session: () => refresh(),
  }).finally(() => { if (!inflight) checking.value = false })
  if (r.kind !== 'notReachable') return
  support.value = 'offline'
  failReason.value = r.reason === 'notFound'
    ? BRIDGE_SEND_TEXT.notFoundAsk
    : r.reason === 'off' ? BRIDGE_PAIRING_TEXT.bleSearchOff
    : r.reason === 'permission' ? BRIDGE_PAIRING_TEXT.bleSearchPermission
    : BRIDGE_PAIRING_TEXT.noBridges
}

/** Fenster offen und bereit: Verbindung halten (alle BUTTON_TEXT_WARM_MS). Ein Fehler hier ändert die Anzeige nicht
 *  (der nächste Tipp meldet ihn); nur ein neuer Stand der Bridge wird übernommen. */
async function keepWarm(): Promise<void> {
  if (!client || inflight || support.value !== 'ok') return
  try {
    const i = await client.storedInfo()
    if (i) info.value = i
  } catch {
    /* nächster Tipp meldet es */
  }
}

const savedText = computed(() => {
  const s = info.value?.savedAt ?? 0
  if (!s) return ''
  return `, gespeichert am ${new Date(s * 1000).toLocaleDateString('de-DE')}`
})

const summary = computed(() => {
  switch (support.value) {
    case 'offline': return 'Die Bridge ist nicht verbunden oder nicht erreichbar.'
    case 'old': return 'Diese Bridge kann das erst nach dem Firmware-Update.'
    case 'unknown': return ''
    default:
      if (!info.value?.present) return 'Auf der Bridge liegt noch kein Text.'
      if (info.value.blocked) return 'Der Text auf der Bridge besteht die Prüfung nicht und wird nicht getippt. Bitte neu speichern oder entfernen.'
      return `Auf der Bridge liegt ein Text mit ${info.value.chars} Zeichen${savedText.value}.`
  }
})

export function useButtonTextStatus() {
  if (!client) {
    const storage = useStorage()
    client = createPicoClient(bridgeHttpAdapter(), () => storage.settings.picoBaseUrl)
    // Der Stand darf nicht am ersten Versuch haengen bleiben: neu fragen, sobald die Bridge (wieder)
    // erreichbar ist - etwa nach dem WLAN-Wechsel oder dem Neustart nach einem Firmware-Update.
    connection = useBridgeConnection()
    const { reachable } = connection
    bridgeReachable = reachable
    watch(reachable, (r) => {
      if (r === true && support.value !== 'ok') void refresh({ passive: true })
    })
  }
  return { client: client as PicoClient, support, failReason, checking, info, summary, refresh, prepare, keepWarm, presumeOfflineIfDisconnected }
}
