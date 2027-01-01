import type { Rock } from '../belt.ts'
import { moveOn, type Motion } from '../math/motion.ts'
import { ZERO } from '../math/vec3.ts'
import { type LockEstimate, RESTLESSNESS } from './lock.ts'
import type { Fix, Track } from './picture.ts'

/**
 * Where something is, how it moves, and how sure that is. This is all that anything on a ship needs to aim at it, and it doesn't
 * matter where it comes from: a lock radar, a search radar, the eyes of the crew, or the chart, for a rock that never moves. The
 * better it is, the more of what is fired at it hits.
 */
export type Solution = LockEstimate

/** Unless a lock radar measures it, nobody knows how hard a target is burning. This makes the chance to hit about right. */
const UNKNOWN_THRUST_MPS2 = 1

/** Where something should be by now, and how it should be moving, going by the last that was known of it. */
export const motionNow = (fix: Pick<Fix, 'at' | 'position' | 'velocity' | 'acceleration'>, time: number): Motion =>
  moveOn({ position: fix.position, velocity: fix.velocity, acceleration: fix.acceleration ?? ZERO }, time - fix.at)

/** What is known well enough about a signal to aim at it, or null if only its direction is. */
export function solutionForTrack({ fix, lock }: Track, time: number): Solution | null {
  if (!fix) return null
  if (lock?.settled) return lock.estimate
  const alongM2 = fix.errorM ** 2
  return {
    ...motionNow(fix, time),
    time,
    spread: {
      ...{ pp: (alongM2 + 2 * fix.errorAcrossM ** 2) / 3, pv: 0, pa: 0 },
      ...{ vv: fix.velocityErrorMps ** 2, va: 0, aa: UNKNOWN_THRUST_MPS2 ** 2 },
    },
    restlessness: RESTLESSNESS,
  }
}

export const solutionForRock = ({ position }: Pick<Rock, 'position'>, time: number): Solution => ({
  ...{ position, velocity: ZERO, acceleration: ZERO, time },
  spread: { pp: 0, pv: 0, pa: 0, vv: 0, va: 0, aa: 0 },
  restlessness: 0,
})
