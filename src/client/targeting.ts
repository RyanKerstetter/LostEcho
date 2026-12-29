import type { Motion } from '../sim/math/motion.ts'
import { FORWARD, rotate } from '../sim/math/quat.ts'
import { distance, dot, normalize, sub, type Vec3 } from '../sim/math/vec3.ts'
import type { Contact } from '../sim/computer/contact.ts'
import { motionNow } from '../sim/computer/target.ts'
import { componentsOf, type Ship } from '../sim/ship.ts'
import { type Intercept, planIntercept } from '../sim/systems/intercept.ts'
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
  lock: 'off' | 'searching' | 'measuring' | 'locked'
  /** With a lock on a living ship: where to point the autocannons, if a shell can reach it at all. */
  aim: Aim | null
  /** The angle between the nose and there. */
  offRad: number | null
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
  const known = contact.fix && motionNow(contact.fix, game.time)
  const motion = seen && known ? { ...known, ...pick(game.poseOf(seen)) } : known
  const lock = lockOf(contact, ship)
  const direction = motion
    ? normalize(sub(motion.position, ship.position))
    : (contact.bearings.find((bearing) => bearing.ship === ship.number)?.direction ?? null)
  const gun = componentsOf(ship, 'autocannon')[0]
  const worthShooting = lock === 'locked' && !contact.wrecked
  const aim = worthShooting && motion && gun ? aimAt(ship, motion, gun.spec.muzzleVelocityMps) : null
  return {
    contact,
    motion,
    direction,
    rangeM: motion && distance(motion.position, ship.position),
    closingMps: motion && direction && -dot(sub(motion.velocity, ship.velocity), direction),
    lock,
    aim,
    offRad: aim && Math.acos(Math.min(1, dot(rotate(ship.orientation, FORWARD), aim.direction))),
    hitChance: worthShooting ? Math.max(0, ...componentsOf(ship, 'autocannon').map(({ state }) => state.hitChance)) : 0,
    intercept: motion && !contact.wrecked ? planIntercept(ship, motion) : null,
  }
}

/** The enemy ship to step to from the present target: the next one further away, or else the nearest. */
export function nextTarget(game: Game): string | null {
  const { position } = game.poseOf(game.piloted)
  const ships = [...game.contacts.values()]
    .filter(({ guess, wrecked }) => guess === 'ship' && !wrecked)
    .map(({ id, fix }) => ({ id, rangeM: fix ? distance(fix.position, position) : Infinity }))
    .sort((a, b) => a.rangeM - b.rangeM)
  const now = ships.findIndex(({ id }) => id === game.piloted.targetId)
  return ships[(now + 1) % ships.length]?.id ?? null
}

const pick = ({ position, velocity }: Pose) => ({ position, velocity })

/** Ships share their locks, so a target can be locked while this ship's own lock radar is off. */
function lockOf({ lock }: Contact, ship: Ship): Target['lock'] {
  if (lock) return lock.steady ? 'locked' : 'measuring'
  return componentsOf(ship, 'lockRadar').some((radar) => radar.state.on) ? 'searching' : 'off'
}
