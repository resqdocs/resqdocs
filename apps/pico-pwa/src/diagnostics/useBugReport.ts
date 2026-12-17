// useBugReport.ts — „Fehler melden“ von überall öffnen (Käfer in der Kopfzeile, Einstellungen > Fehlerberichte).
// Muster wie useBridgePage: ein Zähler, das Blatt (BugReportSheet in App.vue) öffnet sich bei jeder Erhöhung.
import { ref } from 'vue'

export const bugReportRequest = ref(0)

export function openBugReport(): void {
  bugReportRequest.value++
}
