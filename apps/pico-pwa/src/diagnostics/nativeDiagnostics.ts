// nativeDiagnostics.ts — lokales Plugin ResQDiagnostics (android/.../DiagnosticsPlugin.kt, ios/App/App/DiagnosticsPlugin.swift).
//
// Was das Betriebssystem ohnehin selbst festhält (Android: Grund des letzten App-Endes, iOS: MetricKit-Absturzberichte),
// liest die App NUR beim Erstellen eines Berichts (collect). Die eigenen Absturz-Notizen (nicht abgefangene Ausnahme,
// Signal) schreibt der native Teil nur, wenn die Aufzeichnung an ist (configure). Das Plugin spricht mit niemandem.
// Im Browser gibt es das Plugin nicht: dann leere Antworten.
import { Capacitor, registerPlugin } from '@capacitor/core'

export interface NativeDevice {
  model?: string
  manufacturer?: string
  os?: string
  osVersion?: string
  sdk?: number
  webview?: string
}

export interface NativeExitReason {
  reason: string
  time: number
  description?: string
  importance?: number
  status?: number
  trace?: string
}

export interface NativeCollectResult {
  device?: NativeDevice
  exitReasons?: NativeExitReason[]
  lastCrash?: { time: number; kind: string; text: string }
  logcat?: string
  metricKit?: string[]
  /** Android: die WebView-Darstellung ist gestorben, die App wurde neu gestartet (nur mit Aufzeichnung notiert). */
  renderGone?: { time: number; didCrash: boolean }[]
}

interface ResQDiagnosticsPlugin {
  configure(options: { record: boolean; extended: boolean; retentionDays: number }): Promise<void>
  collect(options: { extended: boolean; retentionDays: number }): Promise<NativeCollectResult>
  clear(): Promise<void>
  status(): Promise<{ notes?: number }>
}

const ResQDiagnostics = registerPlugin<ResQDiagnosticsPlugin>('ResQDiagnostics')

const native = (): boolean => Capacitor.isNativePlatform()

/**
 * Aufzeichnung an den nativen Teil melden (er merkt es sich für den nächsten Start). Die Aufbewahrung gilt auch für
 * die nativen Notizen: Älteres löscht der native Teil hier und beim Lesen (collect). Wirft nicht.
 */
export async function configureNative(record: boolean, extended: boolean, retentionDays: number): Promise<void> {
  if (!native()) return
  await ResQDiagnostics.configure({ record, extended: record && extended, retentionDays }).catch(() => {})
}

/** Beim Erstellen des Berichts: Geräteangaben und was das System bzw. der native Teil festgehalten hat. */
export async function collectNative(extended: boolean, retentionDays: number): Promise<NativeCollectResult> {
  if (!native()) return {}
  try {
    return await ResQDiagnostics.collect({ extended, retentionDays })
  } catch {
    return {}
  }
}

/** Zahl der eigenen nativen Notizen (Absturz, Signal, WebView-Ende, abgelegte MetricKit-Berichte); 0 im Browser. */
export async function nativeNoteCount(): Promise<number> {
  if (!native()) return 0
  try {
    const r = await ResQDiagnostics.status()
    return typeof r?.notes === 'number' ? r.notes : 0
  } catch {
    return 0
  }
}

/** Eigene native Notizen löschen (die des Systems lassen sich nicht löschen). */
export async function clearNative(): Promise<void> {
  if (!native()) return
  await ResQDiagnostics.clear().catch(() => {})
}
