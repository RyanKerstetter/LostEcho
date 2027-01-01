import type { Obstacle } from '../belt.ts'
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
import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { FORWARD, rotate } from '../math/quat.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { roundsLeft } from './cargo.ts'
import { bestAim } from '../weapons/ballistics.ts'
import { isArmed, isUsable } from '../weapons/fight.ts'
import { isNearEnough, turnTowards } from '../weapons/guns.ts'
import { canTurn, secondsToTurn } from './gyros.ts'
import { facingSun } from './solar.ts'
import { isOnStation, ON_STATION_M, ON_STATION_MPS, stationM, TOO_CLOSE_M } from './intercept.ts'
import {
  affordableMps,
  ARRIVED_M,
  clearOfRocks,
  fastestOver,
  flyTowards,
  pointAlong,
  push,
  setThrottle,
  SPENDS,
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
const LOCKS_FROM_M = 24_000
/** From here on in, a flyby keeps the nose on the target, whatever the chance to hit it. */
const FLYBY_ATTACK_M = 5000
/** The guns may start to hit from about here, so by then a flyby should have the right speed and its nose round. */
const FLYBY_READY_M = 15_000
/** Coming in up to this many times too fast is better than turning the tail to a target that is near to slow down. */
const FLYBY_TOO_FAST = 1.5
/** A flyby keeps its nose on the target until the chance to hit it has dropped below this. */
const STAYS_ON_TARGET = 0.01
/** How far the nose may be off to correct the course. Even a fixed gun swings by more than that. */
const LEANS_RAD = 0.025
/**
 * An intercept brakes with its tail to the target, which is no way to meet one that shoots. If somebody aims at the ship or hits
 * it when the target is this near, and they don't rush past each other, it turns its nose there and shoots back. Once it does,
 * it goes on a bit beyond these limits.
 */
const SHOOTS_BACK_WITHIN_M = 5000
const SHOOTS_BACK_BELOW_MPS = 350
const GOES_ON = 1.4
/** How long after the last warning or hit the ship still takes itself to be under attack. */
const DANGER_LASTS_S = 15

/** How well the speed of a target has to be known to aim ahead of it. */
const STEADY_AIM_MPS = 25

/** A railgun that is ready within this time is worth turning the ship for. Until then the other guns come first. */
const NEARLY_CHARGED_S = 8

/** The gun that the ship has to be pointed for: a railgun with a slug in it, or else the autocannons that only fire forward. */
export function gunToPoint(ship: Ship, rangeM: number): Component<'autocannon'> | Component<'railgun'> | undefined {
  const cannons = componentsOf(ship, 'autocannon')
  const cannon = cannons.find(({ spec }) => spec.faces === 'forward') ?? cannons[0]
  const reachM = cannon ? cannon.spec.muzzleVelocityMps * cannon.spec.reachS : 0
  const railgun = componentsOf(ship, 'railgun')
    .filter((gun) => performance(gun) > 0 && roundsLeft(ship, gun.spec.calibreMm) > 0)
    .sort((a, b) => a.state.reloadS - b.state.reloadS)[0]
  return railgun && (rangeM > reachM || railgun.state.reloadS < NEARLY_CHARGED_S) ? railgun : cannon
}

/**
 * Turns the ship so that its guns can fire. If it is known well enough how the target moves, they point at where a shell would
 * meet it, which is some way ahead of it. If not, they point at the target itself.
 */
function pointGuns(ship: Ship, target: TargetView): void {
  const { direction, solution } = target
  const gun = gunToPoint(ship, solution ? distance(ship.position, solution.position) : Infinity)
  const aim = gun ? bestAim(gun.spec, ship, target) : null
  const canLead = aim !== null && aim.known.spread.vv < STEADY_AIM_MPS ** 2
  const forward = gun?.kind === 'railgun' ? gun.facing : FORWARD
  pointAlong(ship, canLead ? aim.direction : direction, forward)
}

/**
 * Decides where to point and how hard to push, for the pointing modes and the autopilot. `rocks` are the ones the team knows,
 * `target` is what it knows about the ship's target, and `sun` the way to the sun.
 */
export function runNavigation(
  ship: Ship,
  rocks: readonly Obstacle[],
  target: TargetView | null = null,
  time = 0,
  sun: Vec3 | null = null,
): void {
  const { nav } = ship
  if (nav.autopilot === 'off') {
    if (nav.pointing === 'target' && target) pointGuns(ship, target)
    if (nav.pointing === 'rock' && ship.mining) pointAlong(ship, sub(ship.mining.position, ship.position))
    if (nav.pointing === 'sun' && sun) nav.targetOrientation = facingSun(ship, sun) ?? nav.targetOrientation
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
      else chase(ship, target, target.motion, rocks, full, time)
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

/** Brings the ship to rest. Returns whether it is. */
function stop(ship: Ship, full: number): boolean {
  if (length(ship.velocity) > STOPPED_MPS) {
    push(ship, scale(ship.velocity, -1), full, 'braking')
    return false
  }
  disengageAutopilot(ship)
  return true
}

function goTo(ship: Ship, waypoint: Vec3, rocks: readonly Obstacle[], full: number, dodge: Vec3 | null): void {
  const { nav } = ship
  const { stopAtWaypoint, topSpeedMps } = nav.settings
  const left = sub(waypoint, ship.position)
  const goal = { position: waypoint, velocity: STILL }
  const fastest = Math.min(topSpeedMps ?? Infinity, affordableMps(ship, topSpeedMps ? SPENDS.most : SPENDS.trip))
  if (stopAtWaypoint) {
    if (length(left) > ARRIVED_M) flyTowards(ship, { goal, topSpeedMps: fastest, arriveMps: 0, dodge }, rocks, full)
    else if (stop(ship, full) && ship.mining) nav.pointing = 'rock'
    return
  }
  // Going past close by will do. There is no point in turning back for the last few metres.
  const past = dot(left, ship.velocity) <= 0 && length(ship.velocity) > 5
  if (length(left) < ARRIVED_M || (past && length(left) < 1000)) {
    disengageAutopilot(ship)
    return
  }
  const arriveMps = topSpeedMps
    ? fastest
    : Math.min(fastest, fastestOver(ship, full, length(left)) + length(ship.velocity))
  flyTowards(ship, { goal, topSpeedMps: arriveMps, arriveMps, dodge }, rocks, full)
}

const isUnderAttack = ({ lockWarningS, lastHit }: Ship, time: number): boolean =>
  time - Math.max(lockWarningS ?? -Infinity, lastHit?.time ?? -Infinity) < DANGER_LASTS_S

/** Flies to a place beside a moving target, matches its speed, and then keeps the guns on it. */
function chase(
  ship: Ship,
  target: TargetView,
  motion: Motion,
  rocks: readonly Obstacle[],
  full: number,
  time: number,
): void {
  const { nav } = ship
  const { standoffM } = nav.settings
  const range = distance(ship.position, motion.position)
  const drift = sub(ship.velocity, motion.velocity)

  const more = nav.phase === 'attacking' ? GOES_ON : 1
  // By the time it has turned round to brake it would be this much nearer.
  const nearerM = Math.max(0, dot(drift, target.direction)) * secondsToTurn(ship, Math.PI)
  const canShootBack = range - nearerM < SHOOTS_BACK_WITHIN_M * more && length(drift) < SHOOTS_BACK_BELOW_MPS * more
  if (canShootBack && isUnderAttack(ship, time) && ship.weaponsFree.autocannon && isArmed(ship)) {
    nav.phase = 'attacking'
    setThrottle(ship, 0)
    pointGuns(ship, target)
    return
  }
  const station = addScaled(motion.position, target.direction, -stationM(range, standoffM))
  const offStationM = distance(ship.position, station)

  const stays = range > TOO_CLOSE_M && range < 2 * standoffM && length(drift) < LOST_STATION_MPS
  if (nav.phase === 'holding' ? stays : isOnStation(range, length(drift), standoffM)) {
    nav.phase = 'holding'
    setThrottle(ship, 0)
    pointGuns(ship, target)
  } else if (offStationM > ON_STATION_M / 2) {
    const goal = { position: station, velocity: motion.velocity }
    flyTowards(ship, { goal, topSpeedMps: affordableMps(ship, SPENDS.attack, drift), arriveMps: 0 }, rocks, full)
  } else {
    // A lock is a few metres per second off, which makes the direction of a small drift jump about.
    push(ship, scale(drift, -1), full, 'braking', 0.5, ON_STATION_MPS)
  }
}

/**
 * Goes past a target at speed, flies on until there is room to turn, and comes back. Shooting comes first: from the moment that the
 * guns can hit the target the nose stays on it, and the ship only pushes as far as it can without turning away.
 */
function flyBy(ship: Ship, target: TargetView, motion: Motion, rocks: readonly Obstacle[], full: number): void {
  const { nav } = ship
  const { flybySpeedMps, flybyDistanceM } = nav.settings
  const offset = sub(motion.position, ship.position)
  const velocity = sub(ship.velocity, motion.velocity)
  const range = length(offset)
  const closing = dot(velocity, target.direction)
  // Aim beside the target, on the side that is easiest to reach.
  const side = normalize(
    addScaled(velocity, target.direction, -closing),
    normalize(cross(target.direction, { x: 0, y: 1, z: 0 }), perpendicular(target.direction)),
  )
  const goal = { position: addScaled(motion.position, side, flybyDistanceM), velocity: motion.velocity }

  /** Room to get the nose round again before it is time to shoot. */
  const turnsFromM = FLYBY_READY_M + flybySpeedMps * (secondsToTurn(ship, Math.PI) + 5)
  const missM = length(addScaled(offset, velocity, -dot(offset, velocity) / Math.max(1, dot(velocity, velocity))))
  const onCourse =
    closing > 0.9 * flybySpeedMps - 5 &&
    closing < FLYBY_TOO_FAST * flybySpeedMps + 5 &&
    Math.abs(missM - flybyDistanceM) < 0.3 * flybyDistanceM

  const goesOn = nav.phase === 'attacking'
  const isClose = goesOn ? range < FLYBY_ATTACK_M * 1.1 : range < FLYBY_ATTACK_M && closing > flybySpeedMps * 0.3
  if (isClose || canHit(ship, range, goesOn) || (range < turnsFromM && onCourse)) {
    nav.phase = 'attacking'
    pointGuns(ship, target)
    const wanted = addScaled(scale(velocity, -1), normalize(sub(goal.position, ship.position)), flybySpeedMps)
    if (isClose || onCourse) setThrottle(ship, 0)
    else pushAlongNose(ship, wanted, full)
    return
  }
  const arriveMps =
    range < turnsFromM ? Math.max(1, Math.min(FLYBY_TOO_FAST, closing / flybySpeedMps)) * flybySpeedMps : flybySpeedMps
  const topSpeedMps = Math.max(arriveMps, affordableMps(ship, SPENDS.attack, velocity))
  const trip = { goal, topSpeedMps, arriveMps, shortByM: turnsFromM }
  flyTowards(ship, trip, rocks, full)
}

/**
 * Whether the target is near enough for the gun that the ship has to be pointed for. Once it is, it stays so for a moment when the
 * chance drops: the target burns now and then, and turning away each time would take longer than that lasts.
 */
function canHit(ship: Ship, rangeM: number, goesOn: boolean): boolean {
  const gun = gunToPoint(ship, rangeM)
  if (!gun || !isUsable(ship, gun) || !ship.weaponsFree[gun.kind]) return false
  if (gun.kind === 'railgun' && gun.state.reloadS > NEARLY_CHARGED_S) return false
  return isNearEnough(ship, gun, rangeM) || (goesOn && gun.state.recentChance > STAYS_ON_TARGET)
}

/** Burns towards a change in speed without turning for it: the nose leans over as far as the guns can still make up for. */
function pushAlongNose(ship: Ship, wanted: Vec3, full: number): void {
  const aim = rotate(ship.nav.targetOrientation, FORWARD)
  const ahead = dot(wanted, aim)
  if (ahead <= 0) return setThrottle(ship, 0)
  pointAlong(ship, turnTowards(aim, normalize(wanted), LEANS_RAD))
  setThrottle(ship, Math.min(1, ahead / 0.5 / full))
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
