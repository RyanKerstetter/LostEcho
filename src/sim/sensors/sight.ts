import { blockingRock, type Rock } from '../belt.ts'
import { distance, type Vec3 } from '../math/vec3.ts'
import type { Ship } from '../ship.ts'
import { blendsWithRock } from './radar.ts'

/** What can be seen with ordinary light. */

/** How close a ship must be to make out a rock. Large ones can be seen from further away. */
export const rockVisibleWithin = ({ radiusM }: Pick<Rock, 'radiusM'>): number =>
  Math.min(25_000 + 10 * radiusM, 150 * radiusM)

/** From nearer than this a ship can be seen to be a ship. Dark against a rock, it has to be nearer still. */
export const SHIP_VISIBLE_WITHIN_M = 5000
const AGAINST_ROCK_WITHIN_M = 2000

/** Whether something at `from` can see a ship. */
export function canSeeShip(from: Vec3, ship: Pick<Ship, 'position' | 'velocity'>, rocks: readonly Rock[]): boolean {
  const range = distance(from, ship.position)
  if (range > SHIP_VISIBLE_WITHIN_M || blockingRock(rocks, from, ship.position)) return false
  return (
    range < AGAINST_ROCK_WITHIN_M ||
    !blendsWithRock(from, ship, rocks, { crossSectionM2: 0, beamRad: 0, resolutionM: 0 })
  )
}
