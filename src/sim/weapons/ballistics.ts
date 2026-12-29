import type { GunSpec } from '../components/kinds.ts'
import { advanceLock, type LockEstimate } from '../computer/lock.ts'
import { moveOn, type Motion } from '../math/motion.ts'
import { addScaled, length, normalize, sub, type Vec3 } from '../math/vec3.ts'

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
  const share = Math.log(echoM2 / SMALLEST.echoM2) / Math.log(LARGEST.echoM2 / SMALLEST.echoM2)
  return SMALLEST.silhouetteM2 * (LARGEST.silhouetteM2 / SMALLEST.silhouetteM2) ** Math.max(0, Math.min(1, share))
}

/** A lock allows for a target that starts to dodge. One that carries on as it is will be this much nearer to where it should. */
const CARRIES_ON = 0.35
/** A target that is burning may stop at any moment. This much of the distance that would make counts against a hit. */
const MAY_STOP = 0.3
/** The barrels are always this little bit behind, in square metres. */
const LAG_M2 = 4

/**
 * The chance that one round hits, if the target does about the same as now. It may miss because no gun shoots quite straight, and
 * because nobody knows exactly where the target will be when the shell gets there.
 */
export function hitChance(
  { seconds }: Pick<Aim, 'seconds'>,
  { muzzleVelocityMps, spreadRad }: Pick<GunSpec, 'muzzleVelocityMps' | 'spreadRad'>,
  target: LockEstimate,
  echoM2: number,
): number {
  const then = { ...target }
  advanceLock(then, target.time + seconds)
  const gunM = spreadRad * muzzleVelocityMps * seconds
  const burnM = MAY_STOP * 0.5 * length(target.acceleration) * seconds ** 2
  const patchM2 = gunM ** 2 + CARRIES_ON * then.spread.pp + burnM ** 2 + LAG_M2
  return 1 - Math.exp(-silhouetteM2(echoM2) / (2 * Math.PI * patchM2))
}
