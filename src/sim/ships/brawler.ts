import file from '../../../public-ships/brawler.json' with { type: 'json' }
import { type Blueprint, findBlueprint } from './blueprint.ts'
import { buildDesign } from './compile.ts'
import type { ShipDesign } from './designs.ts'
import { readDesigns } from './read.ts'

/**
 * The brawler: a short gun ship with four thrusters and thin armour. Nobody is on board. It is saved as a file like every other
 * ship, so it can be opened in the ship editor.
 *
 * From nose to tail: the sensors, the computer, the guns around the main coolant tank, gyros and battery, four propellant
 * tanks, and the reactor with a radiator on each side and the backup coolant below it.
 */
export const BRAWLER_PLANS: Blueprint = findBlueprint('brawler', readDesigns(file).ships)!

export const BRAWLER: ShipDesign = buildDesign(BRAWLER_PLANS)
