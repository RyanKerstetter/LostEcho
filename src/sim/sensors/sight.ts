import { blockingRock, type Rock, type Rocks } from '../belt.ts'
import { distance, type Vec3 } from '../math/vec3.ts'
import { isStation, type Ship } from '../ship.ts'
import { blendsWithRock } from './radar.ts'

/** What can be seen with ordinary light. */

/** How close a ship must be to make out a rock. Large ones can be seen from further away. */
export const rockVisibleWithin = ({ radiusM }: Pick<Rock, 'radiusM'>): number =>
  Math.min(25_000 + 10 * radiusM, 150 * radiusM)

/** Whether something at `from` can make out a rock. */
export const canSeeRock = (from: Vec3, rock: Rock, rocks: Rocks): boolean =>
  distance(from, rock.position) < rockVisibleWithin(rock) && !blockingRock(rocks, from, rock.position, rock)

/** From nearer than this a ship can be seen to be a ship. Dark against a rock, it has to be nearer still. */
export const SHIP_VISIBLE_WITHIN_M = 5000
const AGAINST_ROCK_WITHIN_M = 2000
/** A station is large, brightly lit and doesn't try to hide. */
export const STATION_VISIBLE_WITHIN_M = 25_000

/** Whether something at `from` can see a ship. */
export function canSeeShip(from: Vec3, ship: Pick<Ship, 'position' | 'velocity' | 'design'>, rocks: Rocks): boolean {
  const range = distance(from, ship.position)
  const withinM = isStation(ship) ? STATION_VISIBLE_WITHIN_M : SHIP_VISIBLE_WITHIN_M
  if (range > withinM || blockingRock(rocks, from, ship.position)) return false
  if (isStation(ship)) return true
  return (
    range < AGAINST_ROCK_WITHIN_M ||
    !blendsWithRock(from, ship, rocks, { crossSectionM2: 0, beamRad: 0, resolutionM: 0 })
  )
}
