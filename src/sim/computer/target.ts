import { moveOn, type Motion } from '../math/motion.ts'
import type { Vec3 } from '../math/vec3.ts'
import type { Ship } from '../ship.ts'
import { directionTo } from './estimate.ts'
import type { LockEstimate } from './lock.ts'
import { findTrack, type Fix, type TeamPicture, type Track } from './picture.ts'

/** What a team knows right now about the target of one of its ships. */
export interface TargetView {
  /** Where to look for it. */
  direction: Vec3
  /** How it is moving, if its position is known. */
  motion: Motion | null
  /** A lock radar is measuring it, and has done so for long enough to shoot by. */
  locked: boolean
  /** What that lock radar makes of it, and how big its echo is. */
  lock: LockEstimate | null
  crossSectionM2: number
  /** It is known to be dead. */
  wrecked: boolean
}

const STILL: Vec3 = { x: 0, y: 0, z: 0 }

/** Where something should be by now, and how it should be moving, going by the last that was known of it. */
export const motionNow = (fix: Pick<Fix, 'at' | 'position' | 'velocity' | 'acceleration'>, time: number): Motion =>
  moveOn({ position: fix.position, velocity: fix.velocity, acceleration: fix.acceleration ?? STILL }, time - fix.at)

/** Works out where a signal is now. Without a position, only a direction this ship measured itself will do. */
export function viewTrack(track: Track, ship: Ship, time: number): TargetView | null {
  const { fix, lock, bearings, wrecked, echo } = track
  const crossSectionM2 = echo?.crossSectionM2 ?? 10
  if (fix) {
    const motion = motionNow(fix, time)
    return {
      direction: directionTo(ship.position, motion.position).direction,
      motion,
      locked: lock?.settled ?? false,
      lock: lock?.estimate ?? null,
      crossSectionM2,
      wrecked,
    }
  }
  const own = bearings.filter((bearing) => bearing.shipId === ship.id)
  if (own.length === 0) return null
  const { direction } = own.reduce((a, b) => (b.time > a.time ? b : a))
  return { direction, motion: null, locked: false, lock: null, crossSectionM2, wrecked }
}

export function viewTarget(picture: TeamPicture, ship: Ship, time: number): TargetView | null {
  const track = findTrack(picture, ship.targetId)
  return track && viewTrack(track, ship, time)
}
