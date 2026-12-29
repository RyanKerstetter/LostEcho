import { moveOn, type Motion } from '../math/motion.ts'
import { addScaled, dot, sub, type Vec3 } from '../math/vec3.ts'

/**
 * What a lock radar makes of its target. It measures several times a second, always with a small error, and this averages the
 * measurements into a best guess of position, velocity and acceleration (a Kalman filter).
 */
export interface LockEstimate extends Motion {
  time: number
  /** How unsure each of the three is, and how their errors go together. It is the same along every axis. */
  spread: { pp: number; pv: number; pa: number; vv: number; va: number; aa: number }
}

/** What the target could be doing before anything is known, and after it does something unexpected. */
const UNKNOWN_SPEED_MPS = 1200
const POSSIBLE_THRUST_MPS2 = 15
/** How quickly the target's thrust drifts as it turns, in (m/s²)² each second. */
const RESTLESSNESS = 0.03
/** If a measurement is further off than this (squared, in units of its own error), the target has fired or cut its thrusters. */
const SURPRISE = 18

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
  const q = RESTLESSNESS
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

/** Takes in one measured position. */
export function measureLock(estimate: LockEstimate, measured: Vec3, errorM: number, time: number): void {
  advanceLock(estimate, time)
  const offBy = sub(measured, estimate.position)
  const { spread } = estimate
  if (dot(offBy, offBy) > SURPRISE * (spread.pp + errorM ** 2)) {
    spread.pp += errorM ** 2 + 100
    spread.vv += POSSIBLE_THRUST_MPS2 ** 2
    spread.aa += POSSIBLE_THRUST_MPS2 ** 2
  }
  const { pp, pv, pa, vv, va, aa } = spread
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
