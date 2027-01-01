import { addScaled, dot, sub, type Vec3, ZERO } from '../math/vec3.ts'
import { advanceLock, type LockEstimate, startLock, takeIn } from './lock.ts'

/**
 * What a lock radar, or somebody's eyes, make of a target that they measure several times a second.
 *
 * How it will go on depends on what it is up to, and nobody can see that. So several guesses run side by side, and each takes in
 * every measurement. Those that fit best count for more, and the others for less, but none is ever dropped. When the target
 * starts to burn, or stops, the right guess takes over within a second or so, without starting anything from scratch.
 */
export interface Course {
  /** That it only drifts, that it burns steadily, and that it turns while it burns, always in this order. */
  guesses: Guess[]
  /** How often it started or stopped burning lately. Older times count for less and less. */
  changes: number
  /** Whether it was drifting when that was last certain. Null until it has been for the first time. */
  drifted: boolean | null
}

export interface Guess {
  /** How likely it is to be the right one, from 0 to 1. Together they make 1. */
  share: number
  estimate: LockEstimate
}

/** For each guess, how quickly the thrust may change, in (m/s²)² each second. */
const RESTLESSNESS = [0, 0.03, 10]
const DRIFTS = 0
/** How likely each is before anything is known. */
const AT_FIRST = [0.4, 0.3, 0.3]
/** How often a target goes over from one of them, down, to another, across, each second. A ship that drifts mostly goes on drifting. */
const CHANGES = [
  [0, 0.003, 0.003],
  [0.02, 0, 0.15],
  [0.05, 0.4, 0],
]
/** How hard a target may be burning once it starts to. */
const NEW_BURN_MPS2 = 12
/**
 * What another guess knows only counts if it is at least this likely. If not, the long and exact record of a target that drifts
 * would be spoilt by guesses that hardly anything speaks for.
 */
const WORTH_HEARING = 0.03
/** How long it takes into account what a target did. */
const REMEMBERS_S = 20
/** It counts as drifting, or as burning, once that is at least this likely. */
const CERTAIN = 0.7
/** The share of changes that make a round miss. Some come too late to matter, or push the target only a little. */
const MAKES_IT_MISS = 0.7
/** No guess gets less likely than this, so that it can always come back. */
const LEAST = 1e-6

/** `known` is what other sensors already say about the target's speed. */
export function startCourse(
  position: Vec3,
  errorM: number,
  time: number,
  known: { velocity: Vec3; errorMps: number } | null,
): Course {
  return {
    changes: 0,
    drifted: null,
    guesses: RESTLESSNESS.map((restlessness, i) => {
      const estimate = { ...startLock(position, errorM, time, known), restlessness }
      return { share: AT_FIRST[i], estimate: i === DRIFTS ? withoutThrust(estimate) : estimate }
    }),
  }
}

/** How fast something goes away along one direction, which a radar tells from the pitch of its echo. */
export interface SpeedAway {
  direction: Vec3
  speedAway: number
}

/** How exact that is. */
const SPEED_ERROR_MPS = 1
/** A speed this far off, squared and in units of its error, speaks against a guess. One that is nearer says nothing. */
const SURPRISE = 6

/** Takes in one measured position, and the speed if that was measured with it. */
export function measureCourse(
  course: Course,
  measured: Vec3,
  errorM: number,
  time: number,
  speed: SpeedAway | null = null,
): void {
  const seconds = time - course.guesses[0].estimate.time
  if (seconds > 0) course.guesses = allowForChange(course.guesses, seconds)
  const weights = course.guesses.map(({ share, estimate }) => {
    advanceLock(estimate, time)
    const offBy = sub(measured, estimate.position)
    const spread = estimate.spread.pp + errorM ** 2
    takeIn(estimate, offBy, errorM)
    const fit = -1.5 * Math.log(spread) - dot(offBy, offBy) / (2 * spread)
    return Math.log(share) + fit + (speed ? takeInSpeed(estimate, speed) : 0)
  })
  const most = Math.max(...weights)
  const shares = weights.map((weight) => Math.max(LEAST, Math.exp(weight - most)))
  const total = shares.reduce((a, b) => a + b)
  course.guesses.forEach((guess, i) => (guess.share = shares[i] / total))
  course.changes *= Math.exp(-seconds / REMEMBERS_S)
  const { share } = course.guesses[DRIFTS]
  if (share > 1 - CERTAIN && share < CERTAIN) return
  const drifts = share > 0.5
  // In the first moments of a lock, a target that drifts may look as if it burns.
  if (course.drifted === null && !drifts) return
  if (course.drifted === !drifts) course.changes++
  course.drifted = drifts
}

/** How often a target will probably do something each second that makes a round miss: about as often as it did lately. */
export const changesPerS = ({ changes }: Course): number => (MAKES_IT_MISS * changes) / REMEMBERS_S

/**
 * Corrects a guess by a speed along one direction, and gives how much that speaks against it. It is no surer of itself
 * afterwards, because this says nothing about the other directions. For the same reason a speed that fits proves nothing: a
 * target that burns sideways comes closer as fast as before.
 */
function takeInSpeed(estimate: LockEstimate, { direction, speedAway }: SpeedAway): number {
  const { pv, vv, va } = estimate.spread
  const spread = vv + SPEED_ERROR_MPS ** 2
  const offBy = speedAway - dot(estimate.velocity, direction)
  estimate.position = addScaled(estimate.position, direction, (offBy * pv) / spread)
  estimate.velocity = addScaled(estimate.velocity, direction, (offBy * vv) / spread)
  estimate.acceleration = addScaled(estimate.acceleration, direction, (offBy * va) / spread)
  return -Math.max(0, offBy ** 2 / spread - SURPRISE) / 2
}

/** The target may have started something else since the last measurement. Then the new guess goes on from what the old one knew. */
function allowForChange(guesses: readonly Guess[], seconds: number): Guess[] {
  return guesses.map((_, to) => {
    const from = guesses.map(({ share, estimate }, i): Guess => {
      if (i === to) return { share: share * Math.exp(-sum(CHANGES[i]) * seconds), estimate }
      const goesOver = share * (1 - Math.exp(-CHANGES[i][to] * seconds))
      if (to === DRIFTS) return { share: goesOver, estimate: withoutThrust(estimate) }
      return { share: goesOver, estimate: i === DRIFTS ? withThrust(estimate) : estimate }
    })
    const share = sum(from.map((guess) => guess.share))
    const heard = from.filter((guess, i) => i === to || guess.share > WORTH_HEARING * share)
    return { share, estimate: { ...average(heard), restlessness: RESTLESSNESS[to] } }
  })
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0)

const withoutThrust = (estimate: LockEstimate): LockEstimate => ({
  ...estimate,
  acceleration: ZERO,
  spread: { ...estimate.spread, pa: 0, va: 0, aa: 0 },
})

const withThrust = (estimate: LockEstimate): LockEstimate => ({
  ...estimate,
  spread: { ...estimate.spread, aa: NEW_BURN_MPS2 ** 2 },
})

/** Makes one estimate of several, each by its share. The further they are apart, the less sure it is. */
export function average(guesses: readonly Guess[]): LockEstimate {
  const total = sum(guesses.map(({ share }) => share))
  let [position, velocity, acceleration] = [ZERO, ZERO, ZERO]
  let restlessness = 0
  for (const { share, estimate } of guesses) {
    position = addScaled(position, estimate.position, share / total)
    velocity = addScaled(velocity, estimate.velocity, share / total)
    acceleration = addScaled(acceleration, estimate.acceleration, share / total)
    restlessness += (estimate.restlessness * share) / total
  }
  const spread = { pp: 0, pv: 0, pa: 0, vv: 0, va: 0, aa: 0 }
  for (const { share, estimate } of guesses) {
    const part = share / total
    const p = sub(estimate.position, position)
    const v = sub(estimate.velocity, velocity)
    const a = sub(estimate.acceleration, acceleration)
    spread.pp += part * (estimate.spread.pp + dot(p, p) / 3)
    spread.pv += part * (estimate.spread.pv + dot(p, v) / 3)
    spread.pa += part * (estimate.spread.pa + dot(p, a) / 3)
    spread.vv += part * (estimate.spread.vv + dot(v, v) / 3)
    spread.va += part * (estimate.spread.va + dot(v, a) / 3)
    spread.aa += part * (estimate.spread.aa + dot(a, a) / 3)
  }
  return { time: guesses[0].estimate.time, position, velocity, acceleration, spread, restlessness }
}

/** What each guess says about some moment. */
export const guessesAt = ({ guesses }: Course, time: number): Guess[] =>
  guesses.map(({ share, estimate }) => {
    const then = { ...estimate }
    advanceLock(then, time)
    return { share, estimate: then }
  })
