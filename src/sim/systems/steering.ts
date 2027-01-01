import { LARGEST_SURFACE, reachTowards, type Obstacle, surfaceRadius } from '../belt.ts'
import { stuckThrottle } from '../components/condition.ts'
import type { Motion } from '../math/motion.ts'
import { between, FORWARD, multiply, normalizeQuat, rotate } from '../math/quat.ts'
import {
  add,
  addScaled,
  cross,
  distance,
  dot,
  length,
  normalize,
  perpendicular,
  scale,
  sub,
  type Vec3,
} from '../math/vec3.ts'
import { canThrust, componentsOf, type Ship } from '../ship.ts'
import { secondsToTurn } from './gyros.ts'
import { deltaVLeft } from './thrusters.ts'

/** The movements that every way of flying by itself is made of. */

/** Plan to brake a little less hard than the thrusters allow, so there is something in hand. */
export const BRAKING_SHARE = 0.85
/** Close enough to a place to call it reached. */
export const ARRIVED_M = 100
/**
 * How much faster to lose the drift than the way to the goal swings round because of it. At 1 the ship would only just keep up,
 * and circle the goal.
 */
const STRAIGHTENS = 3
/**
 * Braking goes on until less than this share of it would do, which is when there turns out to be much more room than before. Below
 * 1, because a ship that let go as soon as it could would start and stop all the time.
 */
const EASES_OFF_AT = 0.5
/** The nose must be within this angle of the right direction before the thrusters fire. */
const AIMED_COS = Math.cos((3 * Math.PI) / 180)
/** While braking the right direction keeps changing. Waiting for the nose to catch up with it would take longer than there is. */
export const ROUGHLY_AIMED_RAD = (30 * Math.PI) / 180
const ROUGHLY_AIMED_COS = Math.cos(ROUGHLY_AIMED_RAD)

export const nose = (ship: Ship): Vec3 => rotate(ship.orientation, FORWARD)

/** Turns the nose of a ship somewhere, or some other side of it. */
export function pointAlong(ship: Ship, direction: Vec3, side: Vec3 = FORWARD): void {
  const now = rotate(ship.orientation, side)
  ship.nav.targetOrientation = normalizeQuat(multiply(between(now, normalize(direction)), ship.orientation))
}

export const secondsToFace = (ship: Ship, direction: Vec3): number =>
  secondsToTurn(ship, Math.acos(Math.max(-1, Math.min(1, dot(nose(ship), direction)))))

export function setThrottle(ship: Ship, throttle: number): void {
  for (const thruster of componentsOf(ship, 'thruster')) {
    const usable = canThrust(ship, thruster) && stuckThrottle(thruster) === null
    thruster.state.autoThrottle = usable ? throttle : 0
  }
}

/**
 * Turns to push in the direction of `wanted`, and fires once lined up. `wanted` is a change in speed, to be made over the next
 * `overSeconds`. The nose may be further off as long as less than `spareMps` of it would be left over sideways.
 */
export function push(
  ship: Ship,
  wanted: Vec3,
  full: number,
  phase: 'burning' | 'braking',
  overSeconds = 0.5,
  spareMps = 0,
  aimedCos = AIMED_COS,
): void {
  pointAlong(ship, wanted)
  const ahead = dot(nose(ship), wanted)
  const sideways = length(cross(nose(ship), wanted))
  const aimed = ahead > 0 && (ahead > aimedCos * length(wanted) || sideways < spareMps)
  setThrottle(ship, aimed ? Math.min(1, ahead / overSeconds / full) : 0)
  // Stay in 'braking' while turning, because flyTowards relies on it.
  ship.nav.phase = aimed || phase === 'braking' ? phase : 'turning'
}

/** The fastest a ship can go and still have time to turn round and slow down to `arriveMps` within a distance. */
export function fastestOver(ship: Ship, full: number, distanceM: number, arriveMps = 0): number {
  const braking = full * BRAKING_SHARE
  const turning = braking * (secondsToTurn(ship, Math.PI) + 1)
  return Math.max(arriveMps, Math.sqrt(turning ** 2 + arriveMps ** 2 + 2 * braking * Math.max(0, distanceM)) - turning)
}

/**
 * How much of the speed that its fuel is good for the autopilot takes on: a third on a trip, so that half of the fuel is left once
 * the ship has stopped again, half for an attack, and hardly more than can be lost again if the player insists.
 */
export const SPENDS = { trip: 1 / 3, attack: 1 / 2, most: 0.9 }

/** The fastest a ship should go for the fuel it has. `velocity` is its speed by now, which it need not lose if it can still stop. */
export function affordableMps(ship: Ship, share: number, velocity = ship.velocity): number {
  const left = deltaVLeft(ship)
  return Math.max(share * left, Math.min(length(velocity), SPENDS.most * left))
}

export interface Trip {
  /** Where to go. The place may itself be moving, and then every speed is as seen by someone moving along with it. */
  goal: Pick<Motion, 'position' | 'velocity'>
  /** Never go faster than this. */
  topSpeedMps: number
  /** The speed to have on arrival. */
  arriveMps: number
  /** Counts as arrived this far from the goal. */
  shortByM?: number
  /** The least it must push aside on the way, to keep clear of a rock. */
  dodge?: Vec3 | null
}

/** Adds to a push what is missing from the push aside that a rock asks for, and takes it off the rest if it is too much. */
function leanAside(wanted: Vec3, dodge: Vec3 | null, full: number): Vec3 {
  if (!dodge) return wanted
  const aside = normalize(dodge)
  const already = dot(wanted, aside)
  const needed = Math.max(already, length(dodge))
  const rest = addScaled(wanted, aside, -already)
  const room = Math.sqrt(Math.max(0, full ** 2 - needed ** 2))
  return addScaled(scale(rest, Math.min(1, room / Math.max(0.001, length(rest)))), aside, needed)
}

/** Flies to a place, clear of rocks, and arrives there at the right speed. */
export function flyTowards(
  ship: Ship,
  { goal, topSpeedMps, arriveMps, shortByM = 0, dodge = null }: Trip,
  rocks: readonly Obstacle[],
  full: number,
): void {
  const { nav } = ship
  const toGo = Math.max(0, distance(ship.position, goal.position) - shortByM)
  const braking = full * BRAKING_SHARE
  const straightOn = Math.min(topSpeedMps, fastestOver(ship, full, toGo, arriveMps))

  // Only the rocks stand still in the world.
  const velocity = sub(ship.velocity, goal.velocity)
  const { direction, bend } = wayTo(ship, goal, rocks, straightOn)
  /** The speed at which it can still make the bend round a rock and stop after it. */
  const bendMps = bend && arriveMps === 0 ? fastestRound(bend, braking) : Infinity
  const topSpeed = bend ? Math.min(straightOn, fastestOver(ship, full, bend.inM, bendMps)) : straightOn
  const closing = dot(velocity, direction)
  const sideways = addScaled(velocity, direction, -closing)
  const drift = length(sideways)
  /** How hard it must slow down, and lose its drift, to be right at the end of the way, with `spentM` of it gone. */
  const slowingAfter = (spentM: number) =>
    Math.max(
      (closing ** 2 - arriveMps ** 2) / (2 * Math.max(1, toGo - spentM)),
      bend && closing > bendMps ? (closing ** 2 - bendMps ** 2) / (2 * Math.max(1, bend.inM - spentM)) : 0,
    )
  const straighteningAfter = (spentM: number) => (STRAIGHTENS * closing * drift) / Math.max(1, toGo - spentM)

  // Once the ship must slow down in time, keep at it until it nearly has, or has all the room it needs after a change of plan.
  const tooFast = closing > Math.max(arriveMps + 1, topSpeed / 2)
  const aimsOverM = closing * (secondsToFace(ship, scale(direction, -1)) + 1)
  // A big drift is better lost by burning sideways than by braking early.
  const straightening = drift < 0.25 * closing ? straighteningAfter(aimsOverM) : 0
  const needed = Math.hypot(slowingAfter(aimsOverM), straightening)
  if (tooFast && needed >= braking * (nav.phase === 'braking' ? EASES_OFF_AT : 1)) {
    const slowing = slowingAfter(ARRIVED_M / 2)
    // Slowing down comes first.
    const spare = Math.sqrt(Math.max(0, full ** 2 - slowing ** 2))
    const aside = Math.min(straighteningAfter(ARRIVED_M / 2), drift / 4, spare)
    const wanted = addScaled(scale(direction, -slowing), normalize(sideways), -aside)
    push(ship, leanAside(wanted, dodge, full), full, 'braking', 1, 0, ROUGHLY_AIMED_COS)
    return
  }

  // Once it puts its course right it does so properly, or it would soon have to do it again.
  const isSettled = nav.phase === 'coasting'
  const spareOf = (speed: number) => Math.max(2, speed * 0.02)
  const fastest = topSpeedMps + spareOf(topSpeedMps) * (isSettled ? 2 : 1)
  const rightSpeed = closing > topSpeed - spareOf(topSpeed) && closing < fastest
  // Braking straightens out what is left. Turning round for it on the way would take longer.
  const mayDrift = arriveMps > 0 ? 0.02 : isSettled ? 0.15 : 0.03
  if (rightSpeed && drift < Math.max(2, closing * mayDrift)) {
    if (dodge) {
      // It is about to slow down anyway, or has speed to spare, so there is no need to turn away.
      const onwards = scale(normalize(velocity), closing > arriveMps * 1.05 + 1 ? -full : full)
      push(ship, leanAside(onwards, dodge, full), full, 'braking', 1, 0, ROUGHLY_AIMED_COS)
      return
    }
    nav.phase = 'coasting'
    setThrottle(ship, 0)
    // Turn round while there is time, so that braking can start as late as possible.
    if (closing > 1) pointAlong(ship, closing > arriveMps * 1.05 + 1 ? scale(velocity, -1) : velocity)
  } else {
    const missing = sub(scale(direction, topSpeed), velocity)
    const wanted = scale(normalize(missing), Math.min(full, length(missing) / 0.5))
    // Once it burns it keeps on, although the right direction moves on a little faster than the nose.
    const aimedCos = nav.phase === 'burning' ? ROUGHLY_AIMED_COS : AIMED_COS
    push(ship, leanAside(wanted, dodge, full), full, 'burning', 1, 0, aimedCos)
  }
}

/** Where the way round a rock turns towards the goal. */
interface Bend {
  /** How far it is to there, and from there to the goal. */
  inM: number
  leftM: number
  /** The angle to turn through. */
  angle: number
}

/** The fastest a ship can go round a bend and still lose its speed and its drift on the way that is left after it. */
function fastestRound({ leftM, angle }: Bend, braking: number): number {
  const [ahead, aside] = [Math.max(0.1, Math.cos(angle)), Math.sin(angle)]
  return Math.sqrt((braking * leftM) / Math.hypot(ahead ** 2 / 2, STRAIGHTENS * ahead * aside))
}

/** The way to a goal, clear of rocks, as seen by someone moving along with the goal. */
function wayTo(
  ship: Ship,
  goal: Trip['goal'],
  rocks: readonly Obstacle[],
  speedMps: number,
): { direction: Vec3; bend: Bend | null } {
  const straight = sub(goal.position, ship.position)
  const meetsAt = addScaled(goal.position, goal.velocity, (1.5 * length(straight)) / Math.max(50, speedMps))
  const aim = steerAround(ship.position, meetsAt, rocks)
  if (aim === meetsAt) return { direction: normalize(straight), bend: null }
  // Pick the speed along the clear path that closes on the goal at `speedMps`.
  const clear = normalize(sub(aim, ship.position))
  const along = dot(clear, goal.velocity)
  const spare = speedMps ** 2 - dot(goal.velocity, goal.velocity) + along ** 2
  const after = sub(meetsAt, aim)
  return {
    direction: normalize(sub(scale(clear, along + Math.sqrt(Math.max(1, spare))), goal.velocity)),
    bend: {
      inM: distance(aim, ship.position),
      leftM: length(after),
      angle: Math.acos(Math.max(-1, Math.min(1, dot(clear, normalize(after))))),
    },
  }
}

/** The shortest way in which a ship can still stop: it turns round at once and then brakes as hard as it can. */
export function stopsWithin(ship: Ship, full: number): number {
  const speed = length(ship.velocity)
  return speed * secondsToFace(ship, normalize(scale(ship.velocity, -1))) + speed ** 2 / (2 * full)
}

/**
 * How to push at once if the ship is about to pass too close to a rock on its present course, or null if there is no hurry.
 * The steering above keeps well clear of rocks, so this is only needed after starting out at speed in a bad direction. The
 * ship comes to rest after `untilM`. With `earlyS` it starts that many seconds before it has to.
 */
export function wayToDodge(
  ship: Ship,
  rocks: readonly Obstacle[],
  full: number,
  untilM = Infinity,
  earlyS = 0,
): Vec3 | null {
  const speedSquared = dot(ship.velocity, ship.velocity)
  if (speedSquared < 400) return null
  const speed = Math.sqrt(speedSquared)
  let soonest = Infinity
  let dodge: Vec3 | null = null
  for (const rock of rocks) {
    const seconds = dot(sub(rock.position, ship.position), ship.velocity) / speedSquared
    if (seconds <= 0 || seconds >= soonest) continue
    const miss = sub(addScaled(ship.position, ship.velocity, seconds), rock.position)
    const nearest = sub(addScaled(ship.position, ship.velocity, Math.min(seconds, untilM / speed)), rock.position)
    const tooCloseBy = lacks(rock, nearest, CLEAR_M - 20)
    if (tooCloseBy <= 0) continue
    const sideways = normalize(miss, perpendicular(normalize(ship.velocity)))
    if (seconds > secondsToFace(ship, sideways) + Math.sqrt((2 * tooCloseBy) / full) * 1.4 + 3 + earlyS) continue
    soonest = seconds
    // Twice what is needed, up to all there is.
    dodge = scale(sideways, Math.min(full, (4 * tooCloseBy) / seconds ** 2))
  }
  return dodge
}

/** The nearest that a ship gets to a rock by itself. Mining lasers are best from close by. */
const CLEAR_M = 120

/**
 * The nearest a ship may get to the middle of a rock by itself: a bit further than its highest lump on the side that `towards`
 * points to, or than any that a rock can have, if no side is given.
 */
export const closestTo = (rock: Obstacle, towards?: Vec3): number =>
  (towards ? reachTowards(rock, normalize(towards)) : rock.radiusM * LARGEST_SURFACE) + CLEAR_M

/** How much further from the middle of a rock a place would have to be, to be clear of it by `clearM`. None if it already is. */
function lacks(rock: Obstacle, fromMiddle: Vec3, clearM = CLEAR_M): number {
  const away = length(fromMiddle)
  if (away >= closestTo(rock) - CLEAR_M + clearM) return 0
  return Math.max(0, closestTo(rock, fromMiddle) - CLEAR_M + clearM - away)
}

/** The nearest place to `position` that is clear of rocks, on the side of whoever comes `from` somewhere. */
export function clearOfRocks(rocks: Iterable<Obstacle>, from: Vec3, position: Vec3): Vec3 {
  for (const rock of rocks) {
    const outwards = normalize(sub(position, rock.position), normalize(sub(from, rock.position)))
    const away = distance(rock.position, position)
    if (lacks(rock, scale(outwards, Math.max(1e-6, away))) > 0)
      return addScaled(rock.position, outwards, closestTo(rock, outwards) + 5)
  }
  return position
}

/** How far to either side of the shortest way to look for a good place beside a rock. */
const LOOKS_ROUND_RAD = Math.PI / 3
const LOOKS = 12

/**
 * A place next to a rock and level with it, on the side of a ship. It is above a lump rather than in a hollow, because that is
 * where the ship gets closest to the rock.
 */
export function besideRock(rock: Obstacle, from: Vec3): Vec3 {
  const shortest = Math.atan2(from.z - rock.position.z, from.x - rock.position.x)
  let best = { towards: { x: 1, y: 0, z: 0 }, deep: Infinity }
  for (let i = -LOOKS; i <= LOOKS; i++) {
    const angle = shortest + (LOOKS_ROUND_RAD * i) / LOOKS
    const towards = { x: Math.cos(angle), y: 0, z: Math.sin(angle) }
    const deep = reachTowards(rock, towards) - surfaceRadius(rock, towards)
    if (deep < best.deep) best = { towards, deep }
  }
  return addScaled(rock.position, best.towards, closestTo(rock, best.towards) + 5)
}

/** How far from a rock's centre to fly past it, given the room. */
const safeDistance = (rock: Obstacle): number => rock.radiusM * 1.5 + Math.min(500, 150 + rock.radiusM)

/**
 * The way that just touches a ball round a rock, on the side that `miss` points to. From inside the ball it leads along the
 * rock and slowly away from it.
 */
function wayPast(from: Vec3, centre: Vec3, radiusM: number, miss: Vec3): Vec3 {
  const outwards = normalize(sub(from, centre))
  const along = normalize(addScaled(miss, outwards, -dot(miss, outwards)), perpendicular(outwards))
  const share = radiusM / Math.max(1, distance(from, centre))
  const angle = share < 1 ? Math.asin(share) : Math.PI / 2 + Math.min(0.5, 3 * (share - 1))
  return add(scale(outwards, -Math.cos(angle)), scale(along, Math.sin(angle)))
}

/** Where to aim so that the way to a place stays clear of rocks: the place itself, or a point beside the nearest rock. */
function steerAround(from: Vec3, goal: Vec3, rocks: readonly Obstacle[]): Vec3 {
  const path = sub(goal, from)
  const total = length(path)
  const direction = normalize(path)
  let nearest = Infinity
  let aim = goal
  for (const rock of rocks) {
    const along = dot(sub(rock.position, from), direction)
    if (along <= 0 || along >= total || along >= nearest) continue
    const miss = sub(addScaled(from, direction, along), rock.position)
    // Something hiding close to a rock can only be reached by flying close to that rock.
    const ends = Math.min(distance(from, rock.position), distance(goal, rock.position))
    const clear = Math.max(closestTo(rock), Math.min(safeDistance(rock), ends * 0.95))
    if (length(miss) >= clear || (ends < clear && lacks(rock, miss, CLEAR_M / 2) === 0)) continue
    nearest = along
    aim = addScaled(from, wayPast(from, rock.position, clear * 1.1, miss), Math.max(along, clear))
  }
  return aim
}
