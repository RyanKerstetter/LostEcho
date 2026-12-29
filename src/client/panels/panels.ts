import { createAutopilotPanel } from './autopilot.ts'
import { createCoolantPanel } from './coolant.ts'
import { createDamagePanel } from './damage.ts'
import { createElectricalPanel } from './electrical.ts'
import { createFeedbackPanel } from './feedback.ts'
import { createFlightPanel } from './flight.ts'
import type { PanelType } from './panel.ts'
import type { PanelId } from './panelIds.ts'
import { createRadarPanel } from './radar.ts'
import { createShipsPanel } from './ships.ts'
import { createThrustersPanel } from './thrusters.ts'
import { createWeaponsPanel } from './weapons.ts'

/** What each panel is called, and how to make one. */
export const PANELS: Record<PanelId, PanelType> = {
  flight: { title: 'FLIGHT', aboutShip: true, create: createFlightPanel },
  radar: { title: 'RADAR', aboutShip: true, create: createRadarPanel },
  autopilot: { title: 'AUTOPILOT', aboutShip: true, create: createAutopilotPanel },
  weapons: { title: 'WEAPONS', aboutShip: true, create: createWeaponsPanel },
  feedback: { title: 'FEEDBACK', aboutShip: false, create: createFeedbackPanel },
  damage: { title: 'DAMAGE', aboutShip: true, create: createDamagePanel },
  thrusters: { title: 'THRUSTERS', aboutShip: true, create: createThrustersPanel },
  coolant: { title: 'COOLANT', aboutShip: true, create: createCoolantPanel },
  electrical: { title: 'ELECTRICAL', aboutShip: true, create: createElectricalPanel },
  ships: { title: 'SHIPS', aboutShip: false, create: createShipsPanel },
}
