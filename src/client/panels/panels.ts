import { createEditorPanel } from '../editor/editorPanel.ts'
import { createAutopilotPanel } from './autopilot.ts'
import { createCargoPanel } from './cargo.ts'
import { createCoolantPanel } from './coolant.ts'
import { createCorporationPanel } from './corporation.ts'
import { createDamagePanel } from './damage.ts'
import { createDockPanel } from './dock.ts'
import { createElectricalPanel } from './electrical.ts'
import { createFeedbackPanel } from './feedback.ts'
import { createFlightPanel } from './flight.ts'
import { createIndustryPanel } from './industry.ts'
import { createNavPanel } from './nav.ts'
import type { PanelType } from './panel.ts'
import type { PanelId } from './panelIds.ts'
import { perDesign } from './perDesign.ts'
import { createRadarPanel } from './radar.ts'
import { createShipsPanel } from './ships.ts'
import { createThrustersPanel } from './thrusters.ts'
import { createWeaponsPanel } from './weapons.ts'

/** What each panel is called, and how to make one. */
export const PANELS: Record<PanelId, PanelType> = {
  flight: { title: 'FLIGHT', aboutShip: true, create: createFlightPanel },
  radar: { title: 'RADAR', aboutShip: true, create: createRadarPanel },
  nav: { title: 'NAVIGATION', aboutShip: true, create: createNavPanel },
  autopilot: { title: 'AUTOPILOT', aboutShip: true, create: createAutopilotPanel },
  weapons: { title: 'WEAPONS', aboutShip: true, create: perDesign(createWeaponsPanel) },
  cargo: { title: 'CARGO', aboutShip: true, create: createCargoPanel },
  dock: { title: 'DOCKING', aboutShip: true, create: createDockPanel },
  industry: { title: 'INDUSTRY', aboutShip: true, create: createIndustryPanel },
  feedback: { title: 'FEEDBACK', aboutShip: false, create: createFeedbackPanel },
  damage: { title: 'DAMAGE', aboutShip: true, create: perDesign(createDamagePanel) },
  thrusters: { title: 'THRUSTERS', aboutShip: true, create: perDesign(createThrustersPanel) },
  coolant: { title: 'COOLANT', aboutShip: true, create: perDesign(createCoolantPanel) },
  electrical: { title: 'ELECTRICAL', aboutShip: true, create: perDesign(createElectricalPanel) },
  ships: { title: 'SHIPS', aboutShip: false, create: createShipsPanel },
  corporation: { title: 'CORPORATION', aboutShip: false, create: createCorporationPanel },
  editor: { title: 'EDITOR', aboutShip: false, create: createEditorPanel },
}
