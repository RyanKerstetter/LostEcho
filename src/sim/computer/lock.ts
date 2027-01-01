import { moveOn, type Motion } from '../math/motion.ts'
import { addScaled, type Vec3 } from '../math/vec3.ts'

/**
 * A best guess of the position, velocity and acceleration of something that is measured several times a second, always with a
 * small error. It averages all the measurements, and forgets the old ones as quickly as it has to (a Kalman filter).
 */
export interface LockEstimate extends Motion {
  time: number
  /** How unsure each of the three is, and how their errors go together. It is the same along every axis. */
  spread: { pp: number; pv: number; pa: number; vv: number; va: number; aa: number }
  /** How quickly the thrust of the target may change, in (m/s²)² each second. 0 for something that is sure to go on as it does. */
  restlessness: number
}

/** What the target could be doing before anything is known, and after it does something unexpected. */
const UNKNOWN_SPEED_MPS = 1200
const POSSIBLE_THRUST_MPS2 = 15
/** How quickly the thrust of a ship changes as it turns, in (m/s²)² each second. */
export const RESTLESSNESS = 0.03

/** Good enough to shoot by. */
const STEADY_SPEED_ERROR_MPS = 5
const STEADY_THRUST_ERROR_MPS2 = 3.5

export const isSteady = ({ spread }: Pick<LockEstimate, 'spread'>): boolean =>
  spread.vv < STEADY_SPEED_ERROR_MPS ** 2 && spread.aa < STEADY_THRUST_ERROR_MPS2 ** 2

/** `known` is what other sensors already say about the target's speed. */
export function startLock(
  position: Vec3,
  errorM: number,
  time: number,
  known: { velocity: Vec3; errorMps: number } | null,
): LockEstimate {
  const speedError = Math.min(UNKNOWN_SPEED_MPS, known ? 3 * known.errorMps + 20 : Infinity)
  return {
    time,
    position,
    velocity: known?.velocity ?? { x: 0, y: 0, z: 0 },
    acceleration: { x: 0, y: 0, z: 0 },
    spread: { pp: errorM ** 2, pv: 0, pa: 0, vv: speedError ** 2, va: 0, aa: POSSIBLE_THRUST_MPS2 ** 2 },
    restlessness: RESTLESSNESS,
  }
}

/** Moves the guess forward in time. It keeps accelerating as it was, and becomes less certain. */
export function advanceLock(estimate: LockEstimate, time: number): void {
  const d = time - estimate.time
  if (d <= 0) return
  const { pp, pv, pa, vv, va, aa } = estimate.spread
  const h = (d * d) / 2
  const pvLater = pv + d * vv + h * va
  const paLater = pa + d * va + h * aa
  const vaLater = va + d * aa
  const q = estimate.restlessness
  Object.assign(estimate, moveOn(estimate, d))
  estimate.time = time
  estimate.spread = {
    pp: pp + d * pv + h * pa + d * pvLater + h * paLater + (q * d ** 5) / 20,
    pv: pvLater + d * paLater + (q * d ** 4) / 8,
    pa: paLater + (q * d ** 3) / 6,
    vv: vv + d * va + d * vaLater + (q * d ** 3) / 3,
    va: vaLater + (q * d ** 2) / 2,
    aa: aa + q * d,
  }
}

/** Corrects the guess by a measurement that is this far off it. The surer it was, the less that changes. */
export function takeIn(estimate: LockEstimate, offBy: Vec3, errorM: number): void {
  const { pp, pv, pa, vv, va, aa } = estimate.spread
  const total = pp + errorM ** 2
  estimate.position = addScaled(estimate.position, offBy, pp / total)
  estimate.velocity = addScaled(estimate.velocity, offBy, pv / total)
  estimate.acceleration = addScaled(estimate.acceleration, offBy, pa / total)
  estimate.spread = {
    pp: pp - (pp * pp) / total,
    pv: pv - (pp * pv) / total,
    pa: pa - (pp * pa) / total,
    vv: vv - (pv * pv) / total,
    va: va - (pv * pa) / total,
    aa: aa - (pa * pa) / total,
  }
}
