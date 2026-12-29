import { courseAfter, type Motion } from '../math/motion.ts'
import { FORWARD, rotate } from '../math/quat.ts'
import { dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import type { Ship } from '../ship.ts'
import { canTurn, secondsToTurn } from './gyros.ts'
import { BRAKING_SHARE } from './steering.ts'
import { fullAcceleration } from './thrusters.ts'

/** Any closer than this to the target is too close. */
export const TOO_CLOSE_M = 600
/** An intercept ends when the ship is about this close to its place beside the target, and hardly moving past it. */
export const ON_STATION_M = 300
export const ON_STATION_MPS = 3
/** A flight that takes longer than this is no use to anyone. */
const LONGEST_S = 1800

/** The distance to keep from a target that is `rangeM` away. A ship that is nearer already may stay there, within reason. */
export const stationM = (rangeM: number, standoffM: number): number =>
  Math.max(1.2 * TOO_CLOSE_M, Math.min(standoffM, rangeM))
/** Whether a ship is where an intercept would take it: beside the target, at the same speed. */
export const isOnStation = (rangeM: number, driftMps: number, standoffM: number): boolean =>
  rangeM > TOO_CLOSE_M && rangeM < standoffM + ON_STATION_M && driftMps < ON_STATION_MPS

export interface Intercept {
  /** Time until the ship could be beside the target, at the same speed. 0 when it already is. */
  seconds: number
  /** Where that would be, if the target carries on as it is. */
  meetsAt: Vec3
}

/**
 * Plans the quickest way to draw level with a moving target: burn towards it, turn round, and brake until both ships fly at the
 * same speed. Gives null if the ship can't, because it is unable to move or turn.
 */
export function planIntercept(ship: Ship, target: Motion): Intercept | null {
  const full = fullAcceleration(ship)
  if (full <= 0 || !canTurn(ship)) return null
  const braking = full * BRAKING_SHARE
  const turnRound = secondsToTurn(ship, Math.PI) + 1
  const offset = sub(target.position, ship.position)
  const direction = normalize(offset)
  const range = length(offset)
  // Everything from here on is seen by someone flying along with the target.
  const velocity = sub(ship.velocity, target.velocity)
  const { standoffM } = ship.nav.settings
  if (isOnStation(range, length(velocity), standoffM)) return { seconds: 0, meetsAt: target.position }
  /** Below 0 it is too close, and has to back away. */
  const toGo = range - stationM(range, standoffM)
  const closing = dot(velocity, direction)

  /** A flight that speeds up to `peak` and brakes again, without any coasting in between. */
  const flight = (peak: number) => {
    const change = sub(scale(direction, peak), velocity)
    const burnS = length(change) / full
    const lined = dot(rotate(ship.orientation, FORWARD), normalize(change))
    const aimS = secondsToTurn(ship, Math.acos(Math.max(-1, Math.min(1, lined))))
    return {
      seconds: aimS + burnS + (peak > 1 ? turnRound : 0) + peak / braking,
      distanceM: closing * aimS + ((closing + peak) / 2) * burnS + peak * turnRound + peak ** 2 / (2 * braking),
    }
  }

  let slow = 0
  // Braking from this speed alone would take it further than it has to go.
  let fast = Math.sqrt(2 * braking * Math.max(0, toGo)) + 3 * Math.abs(closing) + 50
  if (flight(fast).distanceM > toGo) {
    for (let i = 0; i < 24; i++) {
      const middle = (slow + fast) / 2
      if (flight(middle).distanceM > toGo) fast = middle
      else slow = middle
    }
  } else {
    slow = fast
  }
  const { seconds, distanceM } = flight(slow)
  const left = toGo - distanceM
  if (slow <= 1 && left > 1) return null
  // Coast over what is left. If it is already too late to stop in time, it has to come back, unless it is only a little way.
  const coastS = left > 0 && slow > 1 ? left / slow : 0
  const comeBackS = left < -ON_STATION_M ? 2 * turnRound + 2 * Math.sqrt(-left / braking) : 0
  const total = seconds + coastS + comeBackS
  return total < LONGEST_S ? { seconds: total, meetsAt: courseAfter(target, total) } : null
}
