import { addScaled, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { canTurn, secondsToTurn } from './gyros.ts'
import { ARRIVED_M, BRAKING_SHARE, nose, ROUGHLY_AIMED_RAD, SPENDS } from './steering.ts'
import { deltaVLeft, fullAcceleration } from './thrusters.ts'

/**
 * Works out beforehand how the autopilot is going to fly to a waypoint: how long it takes, and how much delta-v. That is worked
 * out and not flown, because the page needs it all the time. It has to follow what steering.ts does. Rocks in the way aren't
 * counted: going round one costs a few seconds more.
 */

export interface TripPlan {
  seconds: number
  deltaVMps: number
  /** The highest speed on the way. */
  speedMps: number
}

/** The slowest that the autopilot can be told to go. */
export const SLOWEST_MPS = 10

/** A ship as far as a trip is concerned. */
interface Craft {
  position: Vec3
  velocity: Vec3
  nose: Vec3
  /** Its acceleration with every thruster burning, which grows as the tanks get empty. */
  full: number
  exhaustMps: number
  leftMps: number
  secondsToTurn(radians: number): number
}

function craftOf(ship: Ship): Craft | null {
  const full = fullAcceleration(ship)
  if (full <= 0 || !canTurn(ship)) return null
  return {
    position: ship.position,
    velocity: ship.velocity,
    nose: nose(ship),
    full,
    exhaustMps: Math.min(...componentsOf(ship, 'thruster').map(({ spec }) => spec.exhaustVelocityMps)),
    leftMps: deltaVLeft(ship),
    secondsToTurn: (radians) => secondsToTurn(ship, radians),
  }
}

/** How a ship gets to a place, if it may go this fast. Null for as fast as the autopilot thinks best, or if it can't go. */
export function planTrip(
  ship: Ship,
  waypoint: Vec3,
  topSpeedMps: number | null = ship.nav.settings.topSpeedMps,
): TripPlan | null {
  const craft = craftOf(ship)
  if (!craft) return null
  return plan(craft, waypoint, topSpeedMps, ship.nav.settings.stopAtWaypoint)
}

const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))))

function plan(craft: Craft, goal: Vec3, topSpeedMps: number | null, stops: boolean, again = true): TripPlan {
  const offset = sub(goal, craft.position)
  const toGo = Math.max(0, length(offset) - ARRIVED_M / 2)
  const direction = normalize(offset)
  const closing = dot(craft.velocity, direction)
  const speedNow = length(craft.velocity)
  if (stops && length(offset) < ARRIVED_M)
    return { seconds: speedNow / craft.full, deltaVMps: speedNow, speedMps: speedNow }

  /** Turning the nose and burning until the ship goes this fast towards the goal, and nowhere else. */
  const speedUp = (speed: number) => {
    const change = sub(scale(direction, speed), craft.velocity)
    const spentMps = length(change)
    const burnsAtAll = spentMps > Math.max(2, speed * 0.02)
    const turns = burnsAtAll ? craft.secondsToTurn(angleBetween(craft.nose, normalize(change))) : 0
    const lighter = Math.exp(-spentMps / craft.exhaustMps)
    const burns = (craft.exhaustMps / craft.full) * (1 - lighter)
    /** What the distance would be if it had started from rest. */
    const fromRest = craft.exhaustMps * burns - (lighter * craft.exhaustMps * spentMps) / craft.full
    const share = spentMps > 0 ? (speed - closing) / spentMps : 0
    return {
      seconds: turns + burns,
      metres: closing * (turns + burns) + share * fromRest,
      spentMps,
      braking: (craft.full / lighter) * BRAKING_SHARE,
      /** Turning round after that, so that it can slow down. While it coasts it has often done so already. */
      turnsBack: craft.secondsToTurn(burnsAtAll ? Math.PI : angleBetween(craft.nose, scale(direction, -1))) + 1,
    }
  }
  const needs = (speed: number): number => {
    const { metres, turnsBack, braking } = speedUp(speed)
    return metres + (stops ? speed * turnsBack + speed ** 2 / (2 * braking) : 0)
  }

  const share = topSpeedMps === null ? SPENDS.trip : SPENDS.most
  const affordable = largest(0, craft.leftMps, (speed) => speed <= share * (craft.leftMps - speedUp(speed).spentMps))
  const keeps = Math.min(speedNow, SPENDS.most * craft.leftMps)
  const top = Math.min(topSpeedMps ?? Infinity, Math.max(affordable, keeps))
  const slowest = Math.max(1, Math.min(closing, top))
  const speed = largest(slowest, top, (one) => needs(one) <= toGo)
  if (needs(speed) > toGo * 1.001 && closing > 1) {
    // It is time to slow down already.
    const backwards = scale(craft.velocity, -1 / speedNow)
    // It burns before the nose is quite there.
    const turns = craft.secondsToTurn(Math.max(0, angleBetween(craft.nose, backwards) - ROUGHLY_AIMED_RAD))
    const stopsAfterM = speedNow * turns + speedNow ** 2 / (2 * craft.full)
    if (stopsAfterM <= toGo || !again)
      return { seconds: (2 * toGo) / closing - turns, deltaVMps: speedNow, speedMps: speedNow }
    const rest: Craft = {
      ...craft,
      position: addScaled(craft.position, craft.velocity, stopsAfterM / speedNow),
      velocity: { x: 0, y: 0, z: 0 },
      nose: backwards,
      full: craft.full * Math.exp(speedNow / craft.exhaustMps),
      leftMps: craft.leftMps - speedNow,
    }
    const back = plan(rest, goal, topSpeedMps, stops, false)
    return {
      seconds: turns + speedNow / craft.full + back.seconds,
      deltaVMps: speedNow + back.deltaVMps,
      speedMps: Math.max(speedNow, back.speedMps),
    }
  }
  const start = speedUp(speed)
  const slowing = stops ? speed / start.braking : 0
  // It goes half as fast on average while it slows down.
  const coasts = Math.max(0, (toGo - start.metres) / speed - slowing / 2)
  return {
    seconds: start.seconds + coasts + slowing,
    deltaVMps: start.spentMps + (stops ? speed : 0),
    speedMps: speed,
  }
}

/** The largest number between two others that will do, if everything below it does as well. */
function largest(from: number, to: number, does: (value: number) => boolean): number {
  if (does(to)) return to
  let [low, high] = [from, to]
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2
    if (does(middle)) low = middle
    else high = middle
  }
  return low
}

/** The speed at which a trip takes this long, or costs this much, or as near to that as the ship can get. */
export function speedFor(ship: Ship, waypoint: Vec3, wanted: { seconds: number } | { deltaVMps: number }): number {
  const isSlowEnough = (speed: number): boolean => {
    const plan = planTrip(ship, waypoint, speed)
    if (!plan) return false
    return 'seconds' in wanted ? plan.seconds >= wanted.seconds : plan.deltaVMps <= wanted.deltaVMps
  }
  const fastest = planTrip(ship, waypoint, 10_000)?.speedMps ?? SLOWEST_MPS
  return largest(SLOWEST_MPS, Math.max(SLOWEST_MPS, fastest), isSlowEnough)
}
