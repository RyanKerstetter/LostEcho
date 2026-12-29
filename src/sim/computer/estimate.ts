import {
  addMat,
  diagonal,
  invert,
  invertAcross,
  type Mat3,
  mulMat,
  mulVec,
  outer,
  scaleMat,
  subMat,
  symmetric,
  transpose,
  widest,
} from '../math/mat3.ts'
import { add, addScaled, dot, scale, sub, type Vec3 } from '../math/vec3.ts'

/**
 * A running best guess of where something is and how fast it is going, with how sure we are of each (a Kalman filter).
 *
 * Every new measurement is averaged in, weighted by how accurate it is. `pp`, `pv` and `vv` are the uncertainty of the
 * position, of the position and velocity together, and of the velocity.
 */
export interface Estimate {
  time: number
  position: Vec3
  velocity: Vec3
  pp: Mat3
  pv: Mat3
  vv: Mat3
  /**
   * How hard it seems to be burning, in m/s². It goes up when measurements are further off than they should be, and back down
   * when they fit. The higher it is, the sooner the guess follows new measurements.
   */
  burning: number
}

/** Before anything is known about its speed, assume it could be about this fast in any direction. */
const UNKNOWN_SPEED_MPS = 150
/** The least and the most that anything is thought to be burning. */
const COASTING_MPS2 = 0.3
export const HARDEST_BURN_MPS2 = 22
/** A burn is expected to last about this long before it changes direction. */
const BURN_LASTS_S = 2
/** How hard a ship is likely to have burned while nobody was looking, and for how long at most. */
const HIDDEN_BURN_MPS2 = 10
export const LONGEST_BURN_S = 8
/** How far off a measurement is, squared and in units of its own error, when it is a little odd and when it is a surprise. */
const ODD = 1.6
const SURPRISE = 4.5

export function startEstimate(position: Vec3, uncertainty: Mat3, time: number): Estimate {
  return {
    time,
    position,
    velocity: { x: 0, y: 0, z: 0 },
    pp: uncertainty,
    pv: diagonal(0),
    vv: diagonal(UNKNOWN_SPEED_MPS ** 2),
    burning: COASTING_MPS2,
  }
}

/** Moves the guess forward in time. It drifts at its last known velocity, and becomes less certain. */
export function advance(estimate: Estimate, time: number): void {
  const dt = time - estimate.time
  if (dt <= 0) return
  const { pp, pv, vv } = estimate
  estimate.time = time
  estimate.position = addScaled(estimate.position, estimate.velocity, dt)
  estimate.pp = addMat(addMat(pp, scaleMat(addMat(pv, transpose(pv)), dt)), scaleMat(vv, dt * dt))
  estimate.pv = addMat(pv, scaleMat(vv, dt))
  allowForBurn(estimate, estimate.burning, dt)
}

/** Makes the guess less certain by what a burn could have done over some seconds. */
function allowForBurn(estimate: Estimate, burningMps2: number, seconds: number): void {
  const spread = burningMps2 ** 2 * BURN_LASTS_S
  estimate.pp = addMat(estimate.pp, diagonal((spread * seconds ** 3) / 3))
  estimate.pv = addMat(estimate.pv, diagonal((spread * seconds ** 2) / 2))
  estimate.vv = addMat(estimate.vv, diagonal(spread * seconds))
}

/** Makes the guess less certain by what a ship could have done while nothing noticed it for some seconds. */
export function allowForHiddenBurn(estimate: Estimate, unseenForS: number): void {
  const seconds = Math.min(LONGEST_BURN_S, unseenForS)
  const metres = (HIDDEN_BURN_MPS2 * seconds ** 2) / 2
  const mps = HIDDEN_BURN_MPS2 * seconds
  estimate.pp = addMat(estimate.pp, diagonal(metres ** 2))
  estimate.pv = addMat(estimate.pv, diagonal(metres * mps))
  estimate.vv = addMat(estimate.vv, diagonal(mps ** 2))
}

/** Learns from how far off a measurement was, as a share of what was to be expected, whether the target is burning. */
function noticeBurn(estimate: Estimate, offBy: number, sinceLast: number): void {
  if (offBy > SURPRISE) {
    if (estimate.burning < HARDEST_BURN_MPS2) allowForBurn(estimate, HARDEST_BURN_MPS2, Math.max(0.2, sinceLast))
    estimate.burning = HARDEST_BURN_MPS2
  } else if (offBy > ODD) {
    estimate.burning = Math.min(HARDEST_BURN_MPS2, estimate.burning * 1.4 + 0.3)
  } else {
    estimate.burning = Math.max(COASTING_MPS2, estimate.burning * 0.8)
  }
}

/** Takes in a measured position. `sinceLast` is the time since the previous measurement, in seconds. */
export function measurePosition(estimate: Estimate, measured: Vec3, uncertainty: Mat3, sinceLast: number): void {
  averageIn(estimate, sub(measured, estimate.position), (pp) => invert(addMat(pp, uncertainty)), sinceLast)
}

/**
 * Averages in a measurement that is `offBy` away from the guess. `weigh` takes the uncertainty of the guess, and gives the
 * inverse of that and the measurement's own uncertainty together.
 */
function averageIn(estimate: Estimate, offBy: Vec3, weigh: (pp: Mat3) => Mat3 | null, sinceLast: number): void {
  const expected = weigh(estimate.pp)
  if (expected) noticeBurn(estimate, dot(offBy, mulVec(expected, offBy)) / 3, sinceLast)
  const inverse = weigh(estimate.pp)
  if (!inverse) return
  const { pp, pv, vv } = estimate
  const positionGain = mulMat(pp, inverse)
  const velocityGain = mulMat(transpose(pv), inverse)
  estimate.position = add(estimate.position, mulVec(positionGain, offBy))
  estimate.velocity = add(estimate.velocity, mulVec(velocityGain, offBy))
  estimate.pp = symmetric(subMat(pp, mulMat(positionGain, pp)))
  estimate.pv = subMat(pv, mulMat(positionGain, pv))
  estimate.vv = symmetric(subMat(vv, mulMat(velocityGain, pv)))
}

/** Takes in a measured speed along one direction (what a radar gets from the echo's change in pitch). */
export function measureSpeedAlong(
  estimate: Estimate,
  direction: Vec3,
  speed: number,
  errorMps: number,
  sinceLast = 0,
): void {
  const expected = dot(direction, mulVec(estimate.vv, direction)) + errorMps ** 2
  if (sinceLast > 0) noticeBurn(estimate, (speed - dot(estimate.velocity, direction)) ** 2 / expected, sinceLast)
  const { pv, vv } = estimate
  const toPosition = mulVec(pv, direction)
  const toVelocity = mulVec(vv, direction)
  const total = dot(direction, toVelocity) + errorMps ** 2
  const offBy = (speed - dot(estimate.velocity, direction)) / total
  estimate.position = addScaled(estimate.position, toPosition, offBy)
  estimate.velocity = addScaled(estimate.velocity, toVelocity, offBy)
  estimate.pp = subMat(estimate.pp, scaleMat(outer(toPosition, toPosition), 1 / total))
  estimate.pv = subMat(pv, scaleMat(outer(toPosition, toVelocity), 1 / total))
  estimate.vv = subMat(vv, scaleMat(outer(toVelocity, toVelocity), 1 / total))
}

export interface SightLine {
  origin: Vec3
  direction: Vec3
  errorRad: number
}

/**
 * How far sideways a target at `position` would have to move to sit exactly on a sight line. Working from where we already
 * believe the target is, instead of from the measured direction, keeps errors from pulling every guess closer.
 */
function sidewaysMiss(position: Vec3, line: SightLine): { offset: Vec3; expected: Vec3; range: number } | null {
  const { direction: expected, range } = directionTo(line.origin, position)
  const agreement = dot(expected, line.direction)
  if (agreement < 0.2 || range < 100) return null
  return { offset: scale(sub(scale(line.direction, 1 / agreement), expected), range), expected, range }
}

/** Takes in a direction. It says a lot about where the target is sideways, and nothing about how far away it is. */
export function measureDirection(estimate: Estimate, line: SightLine, sinceLast: number): void {
  const miss = sidewaysMiss(estimate.position, line)
  if (!miss) return
  const errorM = miss.range * line.errorRad
  averageIn(estimate, miss.offset, (pp) => invertAcross(pp, miss.expected, errorM), sinceLast)
}

/**
 * Finds where several sight lines cross. Returns null when they don't cross well enough to trust: they are nearly parallel, or
 * the crossing would be behind one of the observers.
 */
export function triangulate(lines: SightLine[]): { position: Vec3; uncertainty: Mat3 } | null {
  if (lines.length < 2) return null
  let position = roughCrossing(lines)
  if (!position) return null
  // Improve the rough answer until it fits all the lines as well as it can.
  for (let pass = 0; pass < 12; pass++) {
    let weights: Mat3 = diagonal(0)
    let pull: Vec3 = { x: 0, y: 0, z: 0 }
    let nearest = Infinity
    for (const line of lines) {
      const miss = sidewaysMiss(position, line)
      if (!miss) return null
      const sideways = subMat(diagonal(1), outer(miss.expected, miss.expected))
      const weighted = scaleMat(sideways, 1 / (miss.range * line.errorRad) ** 2)
      weights = addMat(weights, weighted)
      pull = add(pull, mulVec(weighted, miss.offset))
      nearest = Math.min(nearest, miss.range)
    }
    const uncertainty = invert(weights)
    if (!uncertainty) return null
    const step = mulVec(uncertainty, pull)
    position = add(position, step)
    const settled = dot(step, step) < 1
    if (settled || pass === 11) {
      return settled && widest(uncertainty).along < TRUSTED_CROSSING * nearest ? { position, uncertainty } : null
    }
  }
  return null
}

/** A crossing is only believed if its error is less than this share of the distance to it. */
const TRUSTED_CROSSING = 0.22

/** The point closest to all of the lines. */
function roughCrossing(lines: SightLine[]): Vec3 | null {
  let weights: Mat3 = diagonal(0)
  let pull: Vec3 = { x: 0, y: 0, z: 0 }
  for (const { origin, direction } of lines) {
    const sideways = subMat(diagonal(1), outer(direction, direction))
    weights = addMat(weights, sideways)
    pull = add(pull, mulVec(sideways, origin))
  }
  const inverse = invert(weights)
  return inverse && mulVec(inverse, pull)
}

export const directionTo = (from: Vec3, to: Vec3): { direction: Vec3; range: number } => {
  const offset = sub(to, from)
  const range = Math.sqrt(dot(offset, offset))
  return { direction: scale(offset, 1 / Math.max(range, 1e-9)), range }
}
