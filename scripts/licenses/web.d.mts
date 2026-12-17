// Typen für die Vite-Konfigurationen von Online-Editor, KI-Seite und Webseite (web.mjs ist reines JavaScript).
import type { Plugin } from 'vite'

export declare const WEB_APPS: Record<'editor' | 'ki' | 'web', { title: string; host: string; dir: string; css: string[]; extra: string[]; notInBundle: string[] }>
export declare function webLicensesGuard(appKey: 'editor' | 'ki' | 'web'): Plugin
