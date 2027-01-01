import type { GunSpec } from '../components/kinds.ts'
import { advanceLock } from '../computer/lock.ts'
import type { Solution } from '../computer/solution.ts'
import type { TargetView } from '../computer/target.ts'
import { moveOn, type Motion } from '../math/motion.ts'
import { addScaled, dot, length, normalize, sub, type Vec3 } from '../math/vec3.ts'

export interface Aim {
  /** Where to point the gun. */
  direction: Vec3
  /** How long the shell flies before it meets the target. */
  seconds: number
  meetsAt: Vec3
}

const LONGEST_FLIGHT_S = 40
const STEP_S = 0.5

/**
 * Works out where to point a gun so that its shell meets a moving target, or gives null if no shell could. `shooter` and
 * `target` are how both are moving now, and the shell leaves after `delayS`. Both ships are expected to keep accelerating as
 * they are. The shell keeps the speed of the ship that fired it, and flies straight.
 */
export function aimAt(shooter: Motion, target: Motion, muzzleMps: number, delayS = 0): Aim | null {
  const gun = moveOn(shooter, delayS)
  /** Where the target is after some seconds, as seen from something that was let go by the gun without being fired. */
  const gapAfter = (seconds: number): Vec3 =>
    sub(moveOn(target, delayS + seconds).position, addScaled(gun.position, gun.velocity, seconds))
  const stillShort = (seconds: number): boolean => length(gapAfter(seconds)) > muzzleMps * seconds

  let early = 0
  while (stillShort(early + STEP_S)) {
    early += STEP_S
    if (early >= LONGEST_FLIGHT_S) return null
  }
  let late = early + STEP_S
  for (let i = 0; i < 24; i++) {
    const middle = (early + late) / 2
    if (stillShort(middle)) early = middle
    else late = middle
  }
  return {
    direction: normalize(gapAfter(late)),
    seconds: late,
    meetsAt: moveOn(target, delayS + late).position,
  }
}

/**
 * The size of a ship seen end on and from the side, and how big its radar echo is then. From the side it is smaller than its
 * outline: shells land in a round patch, and most of a long thin ship lies outside that.
 */
const SMALLEST = { silhouetteM2: 60, echoM2: 2.5 }
const LARGEST = { silhouetteM2: 110, echoM2: 60 }

/** About how big a ship looks, going by its echo. The computer has nothing better to go by. */
function silhouetteM2(echoM2: number): number {
  // Much smaller and larger ships look the same from in front or from the side, only smaller or larger.
  if (echoM2 < SMALLEST.echoM2) return (SMALLEST.silhouetteM2 * echoM2) / SMALLEST.echoM2
  if (echoM2 > LARGEST.echoM2) return (LARGEST.silhouetteM2 * echoM2) / LARGEST.echoM2
  const share = Math.log(echoM2 / SMALLEST.echoM2) / Math.log(LARGEST.echoM2 / SMALLEST.echoM2)
  return SMALLEST.silhouetteM2 * (LARGEST.silhouetteM2 / SMALLEST.silhouetteM2) ** share
}

/** The barrels are always this little bit behind, in square metres. */
const LAG_M2 = 4
/** A guess that is less likely than this isn't worth aiming by. */
const WORTH_AIMING_BY = 0.02

/**
 * The chance that one round hits, if the target does the same as now. It may miss because no gun shoots quite straight, and
 * because nobody knows exactly where the target will be when the round gets there. `asideM` is how far from there it is aimed.
 */
export function hitChance(
  { seconds }: Pick<Aim, 'seconds'>,
  { muzzleVelocityMps, spreadRad }: Pick<GunSpec, 'muzzleVelocityMps' | 'spreadRad'>,
  target: Solution,
  echoM2: number,
  asideM = 0,
): number {
  const then = { ...target }
  advanceLock(then, target.time + seconds)
  const patchM2 = (spreadRad * muzzleVelocityMps * seconds) ** 2 + then.spread.pp + LAG_M2
  const sizeM2 = silhouetteM2(echoM2) / Math.PI
  return (1 - Math.exp(-sizeM2 / (2 * patchM2))) * Math.exp(-(asideM ** 2) / (2 * patchM2 + sizeM2))
}

export interface BestAim extends Aim {
  /** The chance that a round hits then. */
  chance: number
  /** What it goes by. */
  known: Solution
}

/**
 * Where to point a gun at a target of which nobody knows for sure what it is up to. It takes the guess that gives the best chance
 * when all of them are weighed up: aiming by one of them mostly misses if another is right.
 */
export function bestAim(
  spec: Pick<GunSpec, 'muzzleVelocityMps' | 'spreadRad'>,
  shooter: Motion,
  { guesses, changesPerS, crossSectionM2 }: Pick<TargetView, 'guesses' | 'changesPerS' | 'crossSectionM2'>,
  delayS = 0,
): BestAim | null {
  let best: BestAim | null = null
  for (const { share, estimate: known } of guesses) {
    if (share < WORTH_AIMING_BY) continue
    const aim = aimAt(shooter, known, spec.muzzleVelocityMps, delayS)
    if (!aim) continue
    let chance = 0
    for (const other of guesses) {
      const asideM = asideOf(aim, moveOn(other.estimate, delayS + aim.seconds).position)
      chance += other.share * hitChance(aim, spec, other.estimate, crossSectionM2, asideM)
    }
    // Once it starts something else while the round is on its way, that misses.
    chance *= Math.exp(-changesPerS * aim.seconds)
    if (!best || chance > best.chance) best = { ...aim, known, chance }
  }
  return best
}

/** How far a round that is aimed like this passes from a place. */
function asideOf({ direction, meetsAt }: Aim, place: Vec3): number {
  const offBy = sub(place, meetsAt)
  return length(addScaled(offBy, direction, -dot(offBy, direction)))
}
