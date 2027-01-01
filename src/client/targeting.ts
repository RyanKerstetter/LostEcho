import type { Component, GunKind } from '../sim/components/kinds.ts'
import type { Motion } from '../sim/math/motion.ts'
import { rotate } from '../sim/math/quat.ts'
import { distance, dot, normalize, sub, type Vec3 } from '../sim/math/vec3.ts'
import type { Contact } from '../sim/computer/contact.ts'
import { componentsOf, type Ship } from '../sim/ship.ts'
import { type Intercept, planIntercept } from '../sim/systems/intercept.ts'
import { gunToPoint } from '../sim/systems/navigation.ts'
import { type Aim, aimAt } from '../sim/weapons/ballistics.ts'
import type { Game } from './game.ts'
import type { Pose } from './motion.ts'

/** What is known right now about the piloted ship's target. Every panel that shows the target gets its numbers from here. */
export interface Target {
  contact: Contact
  /** How it is moving, if its position is known. */
  motion: Motion | null
  /** Where to look for it, if this ship can tell. */
  direction: Vec3 | null
  rangeM: number | null
  /** How fast the distance is shrinking. Below 0 it is growing. */
  closingMps: number | null
  /** How far the lock radar has got. 'measuring' means it has found the target, but doesn't know its movement well enough. */
  lock: 'off' | 'searching' | 'measuring' | 'locked' | 'destroyed'
  /** For a living ship: where to point the guns that need it, if a shell can reach it at all. */
  aim: Aim | null
  /** How far the ship has to turn before one of them can point there. 0 if one already can. */
  turnRad: number | null
  /** The guns that this is about: the railgun while it is ready and in reach, or else the autocannons. */
  weapon: 'autocannon' | 'railgun'
  /** The chance that a round fired now would hit, from 0 to 1. */
  hitChance: number
  /** Where this ship could catch up with it, if it can at all. */
  intercept: Intercept | null
}

export function findTarget(game: Game): Target | null {
  const contact = game.piloted.targetId === null ? undefined : game.contacts.get(game.piloted.targetId)
  if (!contact) return null
  const ship: Ship = { ...game.piloted, ...game.poseOf(game.piloted) }
  // A ship that can be seen is drawn where it really is, and everything about it should agree with that.
  const seen = game.seen.get(contact.id)
  const known = game.motionOf(contact)
  const motion = seen && known ? { ...known, ...pick(game.poseOf(seen)) } : known
  const lock = lockOf(contact, ship)
  const direction = motion
    ? normalize(sub(motion.position, ship.position))
    : (contact.bearings.find((bearing) => bearing.ship === ship.number)?.direction ?? null)
  const worthShooting = motion !== null && !contact.wrecked
  const rangeM = motion && distance(motion.position, ship.position)
  const weapon = gunToPoint(ship, rangeM ?? Infinity)?.kind ?? 'autocannon'
  const best = worthShooting ? bestGun(ship, motion, weapon) : null
  return {
    contact,
    motion,
    direction,
    rangeM,
    closingMps: motion && direction && -dot(sub(motion.velocity, ship.velocity), direction),
    lock,
    aim: best && best.aim,
    turnRad: best && best.turnRad,
    weapon,
    hitChance: worthShooting ? Math.max(0, ...componentsOf(ship, weapon).map(({ state }) => state.hitChance)) : 0,
    intercept: motion && !contact.wrecked ? planIntercept(ship, motion) : null,
  }
}

/** The gun of a kind that can be brought to bear with the least turning, and where it has to point. */
export function bestGun(ship: Ship, target: Motion, kind: GunKind): { aim: Aim; turnRad: number } | null {
  const guns = componentsOf(ship, kind) as Component<GunKind>[]
  const options = guns.flatMap(({ integrity, facing, spec }) => {
    const aim = integrity > 0 ? aimAt(ship, target, spec.muzzleVelocityMps) : null
    if (!aim) return []
    const off = Math.acos(Math.max(-1, Math.min(1, dot(rotate(ship.orientation, facing), aim.direction))))
    return [{ aim, turnRad: Math.max(0, off - spec.swingRad) }]
  })
  return options.sort((a, b) => a.turnRad - b.turnRad)[0] ?? null
}

/** The enemy ship to step to from the present target: the next one further away, or else the nearest. */
export function nextTarget(game: Game): string | null {
  const { position } = game.poseOf(game.piloted)
  const ships = [...game.contacts.values()]
    .filter(({ guess, wrecked, station }) => guess === 'ship' && !wrecked && !station)
    .map(({ id, fix }) => ({ id, rangeM: fix ? distance(fix.position, position) : Infinity }))
    .sort((a, b) => a.rangeM - b.rangeM)
  const now = ships.findIndex(({ id }) => id === game.piloted.targetId)
  return ships[(now + 1) % ships.length]?.id ?? null
}

const pick = ({ position, velocity }: Pose) => ({ position, velocity })

/** Ships share their locks, so a target can be locked while this ship's own lock radar is off. */
function lockOf({ lock }: Contact, ship: Ship): Target['lock'] {
  if (lock) return lock.steady ? 'locked' : 'measuring'
  const radars = componentsOf(ship, 'lockRadar')
  if (radars.length > 0 && radars.every(({ integrity }) => integrity <= 0)) return 'destroyed'
  return radars.some(({ state, integrity }) => state.on && integrity > 0) ? 'searching' : 'off'
}
