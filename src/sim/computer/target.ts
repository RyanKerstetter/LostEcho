import type { Motion } from '../math/motion.ts'
import type { Vec3 } from '../math/vec3.ts'
import type { Ship } from '../ship.ts'
import { changesPerS, type Guess, guessesAt } from './course.ts'
import { directionTo } from './estimate.ts'
import { findTrack, type TeamPicture, type Track } from './picture.ts'
import { motionNow, type Solution, solutionForTrack } from './solution.ts'

/** What a team knows right now about the target of one of its ships. */
export interface TargetView {
  /** Where to look for it. */
  direction: Vec3
  /** How it is moving, if its position is known. */
  motion: Motion | null
  /** The same with how sure it is. A lock radar makes it much better. */
  solution: Solution | null
  /** What it may be up to, and how likely each of these is. Guns are aimed by this. Empty if its position isn't known. */
  guesses: readonly Guess[]
  /** How often it probably does something each second that makes a round miss, going by what it did lately. */
  changesPerS: number
  /** How big its echo is. */
  crossSectionM2: number
  /** It is known to be dead. */
  wrecked: boolean
}

/** Works out where a signal is now. Without a position, only a direction this ship measured itself will do. */
export function viewTrack(track: Track, ship: Ship, time: number): TargetView | null {
  const { fix, bearings, wrecked, echo } = track
  const crossSectionM2 = echo?.crossSectionM2 ?? 10
  if (fix) {
    const motion = motionNow(fix, time)
    const { direction } = directionTo(ship.position, motion.position)
    const solution = solutionForTrack(track, time)
    const guesses = track.course ? guessesAt(track.course, time) : solution ? [{ share: 1, estimate: solution }] : []
    const often = track.course ? changesPerS(track.course) : 0
    return { direction, motion, solution, guesses, changesPerS: often, crossSectionM2, wrecked }
  }
  const own = bearings.filter((bearing) => bearing.shipId === ship.id)
  if (own.length === 0) return null
  const { direction } = own.reduce((a, b) => (b.time > a.time ? b : a))
  return { direction, motion: null, solution: null, guesses: [], changesPerS: 0, crossSectionM2, wrecked }
}

export function viewTarget(picture: TeamPicture, ship: Ship, time: number): TargetView | null {
  const track = findTrack(picture, ship.targetId)
  return track && viewTrack(track, ship, time)
}
