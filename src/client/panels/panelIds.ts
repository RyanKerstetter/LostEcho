/** Every panel, in the order the menu page lists them. */
export const PANEL_IDS = [
  'flight',
  'radar',
  'nav',
  'autopilot',
  'weapons',
  'cargo',
  'dock',
  'industry',
  'feedback',
  'damage',
  'thrusters',
  'coolant',
  'electrical',
  'ships',
  'corporation',
  'editor',
] as const

export type PanelId = (typeof PANEL_IDS)[number]

/** The menu page has this many places. Those that are left over are for panels to come. */
export const MENU_PLACES = 24

/** What the menu page calls them. There is room for four letters. */
export const SHORT_NAMES: Record<PanelId, string> = {
  flight: 'FLT',
  radar: 'RDR',
  nav: 'NAV',
  autopilot: 'AUTO',
  weapons: 'WPN',
  cargo: 'CRGO',
  dock: 'DOCK',
  industry: 'IND',
  feedback: 'FDBK',
  damage: 'DMG',
  thrusters: 'THR',
  coolant: 'COOL',
  electrical: 'ELEC',
  ships: 'SHIP',
  corporation: 'CORP',
  editor: 'EDIT',
}

/** The panels that can grow to fill half of the display. */
export const EXPANDABLE: readonly PanelId[] = ['flight', 'radar', 'editor']

/** The panels that do so as soon as they are opened, because there is too little room for them on a small screen. */
export const OPENS_GROWN: readonly PanelId[] = ['editor']
