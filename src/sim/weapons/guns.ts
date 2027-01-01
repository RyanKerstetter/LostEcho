import { blockingRock } from '../belt.ts'
import { performance } from '../components/condition.ts'
import { type Component, type GunKind, type GunState, isGun } from '../components/kinds.ts'
import { type TargetView, viewTarget } from '../computer/target.ts'
import type { Motion } from '../math/motion.ts'
import { between, fromRotationVector, rotate, toRotationVector } from '../math/quat.ts'
import type { Rng } from '../math/rng.ts'
import { add, distance, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import type { Battlefield } from '../sensors/runSensors.ts'
import type { Ship } from '../ship.ts'
import { takeRounds } from '../systems/cargo.ts'
import { type Aim, bestAim } from './ballistics.ts'
import { type Gunfire, launch } from './shells.ts'

/** A gun is on target when it is off by no more than this share of how far its rounds scatter. */
const ON_TARGET = 0.1
/**
 * A round with less of a chance than this isn't worth giving yourself away for, unless the player says so. A slug costs a minute
 * of charging, and the chances get better by the second while the target drifts, so a railgun waits for a good one.
 */
const WORTH_FIRING: Record<GunKind, number> = { autocannon: 0.05, ciws: 0.05, railgun: 0.2 }
/** Within the range that the player set, the guns still wait for this much of a chance. */
const LEAST_CHANCE: Record<GunKind, number> = { autocannon: 0, ciws: 0, railgun: 0.05 }
/** With a slug, it pays to wait while the chance is this much better than it was over the last few seconds: it still improves. */
const STILL_IMPROVES = 1.08
/** A chance like this is not worth waiting with. */
const GOOD_ENOUGH = 0.75
const RECENTLY_S = 2
/** The chance goes up with every pulse of the lock radar and down again until the next one. This evens that out. */
const CHANCE_SETTLES_S = 0.4
/** A slug keeps this far from the ships of its own team. */
const CLEAR_OF_FRIENDS_M = 100
/** The rate of fire shown, and the heat and flash that follow from it, settle over about this long. */
const RATE_SETTLES_S = 0.3

/** Whether a gun is firing right now. The rate of fire takes a moment to die away after the last shot. */
export const isFiring = ({ spec, state }: Component<GunKind>): boolean =>
  state.roundsPerS > (0.2 * spec.roundsPerMinute) / 60

/** Whether a target is near enough to fire at: by the range the player set, or else by the chance to hit it. */
export const isNearEnough = (ship: Ship, { kind, state }: Component<GunKind>, rangeM: number): boolean => {
  const from = ship.fireFromM[kind]
  return from === null ? state.hitChance >= WORTH_FIRING[kind] : rangeM <= from && state.hitChance >= LEAST_CHANCE[kind]
}

/** Whether it is better to wait a little, because the chance to hit is still going up. */
export const isImproving = ({ hitChance, recentChance }: GunState): boolean =>
  hitChance < GOOD_ENOUGH && hitChance > recentChance * STILL_IMPROVES

/** Points every gun, and fires the ones that are lined up. Nobody ever has to pull a trigger. */
export function runGuns(battlefield: Battlefield & { gunfire: Gunfire }, dt: number): void {
  for (const ship of battlefield.ships) {
    if (!(ship.team in battlefield.pictures)) continue
    const view = ship.destroyed ? null : viewTarget(battlefield.pictures[ship.team], ship, battlefield.time)
    const target = view?.solution && !view.wrecked ? view : null
    for (const gun of ship.components) if (isGun(gun)) runGun(battlefield, ship, gun, target, dt)
  }
}

function runGun(
  battlefield: Battlefield & { gunfire: Gunfire },
  ship: Ship,
  gun: Component<GunKind>,
  target: TargetView | null,
  dt: number,
): void {
  const { spec, state } = gun
  const health = ship.destroyed ? 0 : performance(gun)
  const muzzle: Motion = {
    position: add(ship.position, rotate(ship.orientation, gun.position)),
    velocity: ship.velocity,
    acceleration: ship.acceleration,
  }

  // Fire along the aim that was worked out for this moment on the last tick.
  let fired = 0
  state.reloadS = Math.max(0, state.reloadS - dt * health)
  const rangeM = target?.motion ? distance(target.motion.position, ship.position) : Infinity
  const isReady = state.onTarget && !state.blocked && !(gun.kind === 'railgun' && isImproving(state))
  const shoot = ship.weaponsFree[gun.kind] && health > 0 && isReady && isNearEnough(ship, gun, rangeM)
  while (shoot && state.reloadS < dt) {
    const rounds = takeRounds(ship, spec.calibreMm, spec.roundsPerShot)
    if (rounds === 0) break
    const direction = scatter(battlefield.rng, withinReach(ship, gun, state.aim), spec.spreadRad)
    launch(battlefield, ship, gun, muzzle.position, direction, rounds)
    fired += rounds
    state.fired += rounds
    state.reloadS += (60 / spec.roundsPerMinute) * rounds
  }
  state.roundsPerS += (fired / dt - state.roundsPerS) * Math.min(1, dt / RATE_SETTLES_S)
  if (state.roundsPerS < 0.01) state.roundsPerS = 0

  // Then turn towards where the next shell should go. By then both ships will have moved on a little.
  const best = target && health > 0 ? bestAim(spec, muzzle, target, dt) : null
  if (health > 0) {
    const wanted = withinReach(ship, gun, best?.direction ?? rotate(ship.orientation, gun.facing))
    // The gun is carried along when the ship turns, so it is never further round than it can swing.
    state.aim = turnTowards(withinReach(ship, gun, state.aim), wanted, spec.turnRadPerS * dt)
  }
  state.onTarget =
    best !== null && inReachOfShells(gun, best) && dot(state.aim, best.direction) > Math.cos(ON_TARGET * spec.spreadRad)
  state.hitChance = best ? state.hitChance + (best.chance - state.hitChance) * Math.min(1, dt / CHANCE_SETTLES_S) : 0
  state.recentChance += (state.hitChance - state.recentChance) * Math.min(1, dt / RECENTLY_S)
  state.blocked =
    gun.kind === 'railgun' &&
    best !== null &&
    state.onTarget &&
    state.reloadS < dt &&
    isBlocked(battlefield, ship, muzzle, best)
}

/** Whether a round would hit an asteroid that is on the chart, or a ship of its own team, before it gets to where it should. */
function isBlocked(
  { pictures, ships }: Battlefield,
  ship: Ship,
  { position }: Motion,
  { meetsAt, seconds }: Aim,
): boolean {
  if (blockingRock(pictures[ship.team].chart, position, meetsAt)) return true
  const flight = scale(sub(meetsAt, position), 1 / seconds)
  return ships.some((other) => {
    if (other === ship || other.team !== ship.team) return false
    const speed = sub(flight, other.velocity)
    const offset = sub(other.position, position)
    const after = Math.max(0, Math.min(seconds, dot(offset, speed) / dot(speed, speed)))
    return length(sub(offset, scale(speed, after))) < other.design.radiusM + CLEAR_OF_FRIENDS_M
  })
}

const inReachOfShells = ({ spec }: Component<GunKind>, aim: Aim): boolean => aim.seconds < spec.reachS

/** The nearest direction the gun can point in. Each can only swing so far from the way it faces. */
function withinReach(ship: Ship, { facing, spec }: Component<GunKind>, direction: Vec3): Vec3 {
  const rest = rotate(ship.orientation, facing)
  return turnTowards(rest, direction, spec.swingRad)
}

/** Turns one direction towards another, by no more than `most` radians. */
export function turnTowards(from: Vec3, to: Vec3, most: number): Vec3 {
  const turn = toRotationVector(between(from, to))
  const angle = length(turn)
  return angle <= most ? to : rotate(fromRotationVector(scale(turn, most / angle)), from)
}

const scatter = (rng: Rng, { x, y, z }: Vec3, spreadRad: number): Vec3 =>
  normalize({ x: x + rng.normal() * spreadRad, y: y + rng.normal() * spreadRad, z: z + rng.normal() * spreadRad })
