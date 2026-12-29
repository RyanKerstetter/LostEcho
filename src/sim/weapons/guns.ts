import { performance } from '../components/condition.ts'
import type { Component, GunKind } from '../components/kinds.ts'
import { type TargetView, viewTarget } from '../computer/target.ts'
import type { Motion } from '../math/motion.ts'
import { between, fromRotationVector, rotate, toRotationVector } from '../math/quat.ts'
import type { Rng } from '../math/rng.ts'
import { add, distance, dot, length, normalize, scale, type Vec3 } from '../math/vec3.ts'
import type { Battlefield } from '../sensors/runSensors.ts'
import type { Ship } from '../ship.ts'
import { type Aim, aimAt, hitChance } from './ballistics.ts'
import { type Gunfire, launch } from './shells.ts'

/** A gun is on target when it points this close to where it should. */
const ON_TARGET_COS = Math.cos(0.004)
/** A round with less of a chance than this isn't worth giving yourself away for, unless the player says so. */
const WORTH_FIRING = 0.05
/** The rate of fire shown, and the heat and flash that follow from it, settle over about this long. */
const RATE_SETTLES_S = 0.3

export const isGun = (component: Component): component is Component<GunKind> =>
  component.kind === 'autocannon' || component.kind === 'ciws'

/** Whether a gun is firing right now. The rate of fire takes a moment to die away after the last shot. */
export const isFiring = ({ spec, state }: Component<GunKind>): boolean =>
  state.roundsPerS > (0.2 * spec.roundsPerMinute) / 60

/** Whether a target is near enough to fire at: by the range the player set, or else by the chance to hit it. */
export const isNearEnough = (ship: Ship, { kind, state }: Component<GunKind>, rangeM: number): boolean => {
  const from = ship.fireFromM[kind]
  return from === null ? state.hitChance >= WORTH_FIRING : rangeM <= from
}

/** Points every gun, and fires the ones that are lined up. Nobody ever has to pull a trigger. */
export function runGuns(battlefield: Battlefield & { gunfire: Gunfire }, dt: number): void {
  for (const ship of battlefield.ships) {
    const view = ship.destroyed ? null : viewTarget(battlefield.pictures[ship.team], ship, battlefield.time)
    const target = view?.locked && !view.wrecked ? view : null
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
  const shoot = ship.weaponsFree[gun.kind] && health > 0 && state.onTarget && isNearEnough(ship, gun, rangeM)
  while (shoot && state.reloadS < dt) {
    const rounds = spec.roundsPerShot
    const direction = scatter(battlefield.rng, withinReach(ship, gun, state.aim), spec.spreadRad)
    launch(battlefield, ship, gun, muzzle.position, direction, rounds)
    fired += rounds
    state.fired += rounds
    state.reloadS += (60 / spec.roundsPerMinute) * rounds
  }
  state.roundsPerS += (fired / dt - state.roundsPerS) * Math.min(1, dt / RATE_SETTLES_S)
  if (state.roundsPerS < 0.01) state.roundsPerS = 0

  // Then turn towards where the next shell should go. By then both ships will have moved on a little.
  const best = target?.motion && health > 0 ? aimAt(muzzle, target.motion, spec.muzzleVelocityMps, dt) : null
  if (health > 0) {
    const wanted = withinReach(ship, gun, best?.direction ?? rotate(ship.orientation, gun.facing))
    state.aim = turnTowards(state.aim, wanted, spec.turnRadPerS * dt)
  }
  state.onTarget = best !== null && inReachOfShells(gun, best) && dot(state.aim, best.direction) > ON_TARGET_COS
  state.hitChance = best && target?.lock ? hitChance(best, spec, target.lock, target.crossSectionM2) : 0
}

const inReachOfShells = ({ spec }: Component<GunKind>, aim: Aim): boolean => aim.seconds < spec.reachS

/** The nearest direction the gun can point in. Each can only swing so far from the way it faces. */
function withinReach(ship: Ship, { facing, spec }: Component<GunKind>, direction: Vec3): Vec3 {
  const rest = rotate(ship.orientation, facing)
  return turnTowards(rest, direction, spec.swingRad)
}

/** Turns one direction towards another, by no more than `most` radians. */
function turnTowards(from: Vec3, to: Vec3, most: number): Vec3 {
  const turn = toRotationVector(between(from, to))
  const angle = length(turn)
  return angle <= most ? to : rotate(fromRotationVector(scale(turn, most / angle)), from)
}

const scatter = (rng: Rng, { x, y, z }: Vec3, spreadRad: number): Vec3 =>
  normalize({ x: x + rng.normal() * spreadRad, y: y + rng.normal() * spreadRad, z: z + rng.normal() * spreadRad })
