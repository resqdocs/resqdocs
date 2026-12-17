// Schritte der Leiste (BridgeSteps.vue): Koppeln in den Einstellungen, Koppeln aus dem Einsatz und „Bridge einrichten“.
export type StepIcon = 'search' | 'clock' | 'key' | 'hold' | 'check' | 'stick' | 'link' | 'send' | 'wifi' | 'ble'
export interface Step {
  label: string
  icon: StepIcon
  state: 'done' | 'active' | 'todo'
}

/** Zustand des Schritts i, wenn gerade Schritt current läuft (current = Anzahl = alle erledigt). */
export function stepState(i: number, current: number): Step['state'] {
  return i < current ? 'done' : i === current ? 'active' : 'todo'
}
