import type { Rock } from '../belt.ts'
import type { TargetView } from '../computer/target.ts'
import type { Motion } from '../math/motion.ts'
import {
  add,
  addScaled,
  distance,
  dot,
  length,
  normalize,
  perpendicular,
  cross,
  scale,
  sub,
  type Vec3,
} from '../math/vec3.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { aimAt } from '../weapons/ballistics.ts'
import { canTurn, secondsToTurn } from './gyros.ts'
import { isOnStation, ON_STATION_M, ON_STATION_MPS, stationM, TOO_CLOSE_M } from './intercept.ts'
import {
  ARRIVED_M,
  clearOfRocks,
  fastestOver,
  flyTowards,
  pointAlong,
  push,
  setThrottle,
  stopsWithin,
  wayToDodge,
} from './steering.ts'
import { fullAcceleration } from './thrusters.ts'

const STILL: Vec3 = { x: 0, y: 0, z: 0 }
const STOPPED_MPS = 0.3
/** After an intercept the nose stays on the target, until it has got twice as far away as it should be or this much faster. */
const LOST_STATION_MPS = 40
/** With a rock right ahead, any push that is more or less sideways helps. Waiting for the nose to be exact doesn't. */
const DODGES_COS = Math.cos(Math.PI / 4)
/** Leaning aside for a rock costs next to nothing, so do it well before it is urgent. */
const LEANS_EARLY_S = 15
/** The ship's own lock radar gives it away, so it stays off until the target is nearly near enough to shoot at. */
const LOCKS_FROM_M = 12_000
/** From here on in, a flyby keeps the nose on the target. */
const FLYBY_ATTACK_M = 5000

/**
 * Where to point the nose for the guns that only fire forward. With a lock, that is where a shell would meet the target, which
 * is some way ahead of it. Without one, it is the target itself.
 */
function aimingDirection(ship: Ship, { direction, motion, locked }: TargetView): Vec3 {
  const gun = componentsOf(ship, 'autocannon')[0]
  const aim = locked && motion && gun ? aimAt(ship, motion, gun.spec.muzzleVelocityMps) : null
  return aim?.direction ?? direction
}

/**
 * Decides where to point and how hard to push, for the pointing modes and the autopilot. `rocks` are the ones the team knows,
 * and `target` is what it knows about the ship's target.
 */
export function runNavigation(ship: Ship, rocks: readonly Rock[], target: TargetView | null = null, time = 0): void {
  const { nav } = ship
  if (nav.autopilot === 'off') {
    if (nav.pointing === 'target' && target) pointAlong(ship, aimingDirection(ship, target))
    if (nav.pointing === 'waypoint' && nav.waypoint) pointAlong(ship, sub(nav.waypoint, ship.position))
    if (nav.pointing === 'prograde' && length(ship.velocity) > 1) pointAlong(ship, ship.velocity)
    if (nav.pointing === 'retrograde' && length(ship.velocity) > 1) pointAlong(ship, scale(ship.velocity, -1))
    return
  }

  const full = fullAcceleration(ship)
  if (full <= 0 || !canTurn(ship)) {
    disengageAutopilot(ship)
    return
  }
  // A rock may turn up where the waypoint is.
  if (nav.autopilot === 'go' && nav.waypoint) nav.waypoint = clearOfRocks(rocks, ship.position, nav.waypoint)
  const dodge = wayToDodge(ship, rocks, full, stopsAfter(ship, full), nav.autopilot === 'go' ? LEANS_EARLY_S : 0)
  // Leaning over a little is enough most of the time. Turning away from everything else takes long, so that is the last resort.
  if (dodge && (nav.autopilot !== 'go' || length(dodge) > full / 2)) {
    push(ship, scale(normalize(dodge), full), full, 'burning', 1, 0, DODGES_COS)
    return
  }
  switch (nav.autopilot) {
    case 'go':
      if (nav.waypoint) goTo(ship, nav.waypoint, rocks, full, dodge)
      else disengageAutopilot(ship)
      return
    case 'stop':
      stop(ship, full)
      return
    case 'evade':
      evade(ship, target, full, time)
      return
    case 'intercept':
    case 'flyby':
      if (!target?.motion || target.wrecked) {
        disengageAutopilot(ship)
        return
      }
      armFor(ship, distance(ship.position, target.motion.position))
      if (nav.autopilot === 'flyby') flyBy(ship, target, target.motion, rocks, full)
      else chase(ship, target, target.motion, rocks, full)
  }
}

/** How far the ship still goes before it comes to rest, or Infinity if it isn't going to. */
function stopsAfter(ship: Ship, full: number): number {
  const { autopilot, waypoint, settings } = ship.nav
  if (autopilot === 'stop') return stopsWithin(ship, full)
  if (autopilot !== 'go' || !waypoint || !settings.stopAtWaypoint) return Infinity
  return Math.max(distance(ship.position, waypoint), stopsWithin(ship, full))
}

export function disengageAutopilot(ship: Ship): void {
  ship.nav.autopilot = 'off'
  ship.nav.phase = 'idle'
  ship.nav.pointing = 'manual'
  ship.nav.targetOrientation = ship.orientation
  setThrottle(ship, 0)
}

/** Turns on the lock radar once the target is near enough. Only once, so that the player can turn it off again. */
function armFor(ship: Ship, rangeM: number): void {
  if (ship.nav.lockedOn || rangeM > LOCKS_FROM_M) return
  ship.nav.lockedOn = true
  for (const radar of componentsOf(ship, 'lockRadar')) radar.state.on = true
}

function stop(ship: Ship, full: number): void {
  if (length(ship.velocity) > STOPPED_MPS) push(ship, scale(ship.velocity, -1), full, 'braking')
  else disengageAutopilot(ship)
}

function goTo(ship: Ship, waypoint: Vec3, rocks: readonly Rock[], full: number, dodge: Vec3 | null): void {
  const { stopAtWaypoint, topSpeedMps } = ship.nav.settings
  const left = sub(waypoint, ship.position)
  const goal = { position: waypoint, velocity: STILL }
  const fastest = topSpeedMps ?? Infinity
  if (stopAtWaypoint) {
    if (length(left) > ARRIVED_M) flyTowards(ship, { goal, topSpeedMps: fastest, arriveMps: 0, dodge }, rocks, full)
    else stop(ship, full)
    return
  }
  // Going past close by will do. There is no point in turning back for the last few metres.
  const past = dot(left, ship.velocity) <= 0 && length(ship.velocity) > 5
  if (length(left) < ARRIVED_M || (past && length(left) < 1000)) {
    disengageAutopilot(ship)
    return
  }
  const arriveMps = topSpeedMps ?? fastestOver(ship, full, length(left)) + length(ship.velocity)
  flyTowards(ship, { goal, topSpeedMps: arriveMps, arriveMps, dodge }, rocks, full)
}

/** Flies to a place beside a moving target, matches its speed, and then keeps the guns on it. */
function chase(ship: Ship, target: TargetView, motion: Motion, rocks: readonly Rock[], full: number): void {
  const { nav } = ship
  const { standoffM } = nav.settings
  const range = distance(ship.position, motion.position)
  const drift = sub(ship.velocity, motion.velocity)
  const station = addScaled(motion.position, target.direction, -stationM(range, standoffM))
  const offStationM = distance(ship.position, station)

  const stays = range > TOO_CLOSE_M && range < 2 * standoffM && length(drift) < LOST_STATION_MPS
  if (nav.phase === 'holding' ? stays : isOnStation(range, length(drift), standoffM)) {
    nav.phase = 'holding'
    setThrottle(ship, 0)
    pointAlong(ship, aimingDirection(ship, target))
  } else if (offStationM > ON_STATION_M / 2) {
    const goal = { position: station, velocity: motion.velocity }
    flyTowards(ship, { goal, topSpeedMps: Infinity, arriveMps: 0 }, rocks, full)
  } else {
    // A lock is a few metres per second off, which makes the direction of a small drift jump about.
    push(ship, scale(drift, -1), full, 'braking', 0.5, ON_STATION_MPS)
  }
}

/** Goes past a target at speed with the nose on it, flies on until there is room to turn, and comes back. */
function flyBy(ship: Ship, target: TargetView, motion: Motion, rocks: readonly Rock[], full: number): void {
  const { nav } = ship
  const { flybySpeedMps, flybyDistanceM } = nav.settings
  const offset = sub(motion.position, ship.position)
  const velocity = sub(ship.velocity, motion.velocity)
  const range = length(offset)
  const closing = dot(velocity, target.direction)
  /** Room to get the nose round again before it is time to shoot. */
  const turnsFromM = FLYBY_ATTACK_M + flybySpeedMps * (secondsToTurn(ship, Math.PI) + 5)
  const missM = length(addScaled(offset, velocity, -dot(offset, velocity) / Math.max(1, dot(velocity, velocity))))
  const onCourse =
    Math.abs(closing - flybySpeedMps) < 0.1 * flybySpeedMps + 5 &&
    Math.abs(missM - flybyDistanceM) < 0.3 * flybyDistanceM

  const attacks =
    nav.phase === 'attacking'
      ? range < FLYBY_ATTACK_M * 1.1 || onCourse
      : (range < FLYBY_ATTACK_M && closing > flybySpeedMps * 0.3) || (range < turnsFromM && onCourse)
  if (attacks) {
    nav.phase = 'attacking'
    setThrottle(ship, 0)
    pointAlong(ship, aimingDirection(ship, target))
    return
  }
  // Aim beside the target, on the side that is easiest to reach.
  const side = normalize(
    addScaled(velocity, target.direction, -closing),
    normalize(cross(target.direction, { x: 0, y: 1, z: 0 }), perpendicular(target.direction)),
  )
  const goal = { position: addScaled(motion.position, side, flybyDistanceM), velocity: motion.velocity }
  const trip = { goal, topSpeedMps: Infinity, arriveMps: flybySpeedMps, shortByM: turnsFromM }
  flyTowards(ship, trip, rocks, full)
}

/**
 * Makes it hard to say where the ship will be when a shell gets there: it burns sideways as seen from the target, slowly swings
 * round, and cuts its thrusters at moments nobody can guess.
 */
function evade(ship: Ship, target: TargetView | null, full: number, time: number): void {
  const from = target?.direction ?? normalize(ship.velocity, { x: 0, y: 0, z: 1 })
  const right = perpendicular(from)
  const up = cross(right, from)
  const turned = time * EVADE_TURN_RAD_PER_S + ship.id
  const way = add(scale(right, full * Math.cos(turned)), scale(up, full * Math.sin(turned)))
  // Without this it would drift further and further away.
  const sideways = addScaled(ship.velocity, from, -dot(ship.velocity, from))
  // The nose trails a little behind a direction that never stops turning.
  push(ship, addScaled(way, sideways, -full / EVADE_DRIFT_MPS), full, 'burning', 0.5, full * 0.6)
  if (guess(Math.floor(time / EVADE_BLINKS_S), ship.id) < 0.4) setThrottle(ship, 0)
}

const EVADE_TURN_RAD_PER_S = 0.12
const EVADE_BLINKS_S = 0.8
const EVADE_DRIFT_MPS = 120

/** A number from 0 to 1 that looks random, but is always the same for the same moment and ship. */
function guess(moment: number, seed: number): number {
  let h = Math.imul(moment + 1, 374761393) ^ Math.imul(seed + 7, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}
