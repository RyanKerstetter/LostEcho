/** Every panel, in the order the menu page lists them. */
export const PANEL_IDS = [
  'flight',
  'radar',
  'autopilot',
  'weapons',
  'feedback',
  'damage',
  'thrusters',
  'coolant',
  'electrical',
  'ships',
] as const

export type PanelId = (typeof PANEL_IDS)[number]

/** What the menu page calls them. There is room for four letters. */
export const SHORT_NAMES: Record<PanelId, string> = {
  flight: 'FLT',
  radar: 'RDR',
  autopilot: 'AUTO',
  weapons: 'WPN',
  feedback: 'FDBK',
  damage: 'DMG',
  thrusters: 'THR',
  coolant: 'COOL',
  electrical: 'ELEC',
  ships: 'SHIP',
}

/** The panels that can grow to fill half of the display. */
export const EXPANDABLE: readonly PanelId[] = ['flight', 'radar']
