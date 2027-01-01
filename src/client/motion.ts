import {
  conjugate,
  fromRotationVector,
  IDENTITY,
  multiply,
  normalizeQuat,
  type Quat,
  toRotationVector,
} from '../sim/math/quat.ts'
import type { Fix } from '../sim/computer/picture.ts'
import { motionNow } from '../sim/computer/solution.ts'
import type { Motion as FreeMotion } from '../sim/math/motion.ts'
import { addScaled, distance, scale, sub, type Vec3, vec3, ZERO } from '../sim/math/vec3.ts'
import type { Ship } from '../sim/ship.ts'

type Moving = Pick<Ship, 'position' | 'velocity' | 'acceleration' | 'orientation' | 'angularVelocity'> & {
  time: number
}

export interface Pose {
  position: Vec3
  velocity: Vec3
  orientation: Quat
}

/** Updates come ten times a second. Never guess further ahead than this if they stop. */
const LONGEST_GUESS_S = 0.75
/** How quickly a wrong guess is blended away. */
const BLEND_S = 0.1

function predict(state: Moving, time: number): Pose {
  const dt = Math.max(0, Math.min(LONGEST_GUESS_S, time - state.time))
  return {
    position: addScaled(addScaled(state.position, state.velocity, dt), state.acceleration, 0.5 * dt * dt),
    velocity: addScaled(state.velocity, state.acceleration, dt),
    orientation: normalizeQuat(multiply(fromRotationVector(scale(state.angularVelocity, dt)), state.orientation)),
  }
}

/** Fills in a ship's movement between updates from the server, so that it looks smooth and has no added delay. */
export function createMotion() {
  let latest: Moving | null = null
  // The gap between where the ship was being drawn and where the last update put it. It fades to nothing.
  let slip = vec3(0, 0, 0)
  let twist = IDENTITY
  let slipTime = 0

  const at = (time: number): Pose => {
    if (!latest) return { position: vec3(0, 0, 0), velocity: vec3(0, 0, 0), orientation: IDENTITY }
    const pose = predict(latest, time)
    const left = Math.exp(-Math.max(0, time - slipTime) / BLEND_S)
    return {
      ...pose,
      position: addScaled(pose.position, slip, left),
      orientation: multiply(fromRotationVector(scale(toRotationVector(twist), left)), pose.orientation),
    }
  }

  return {
    at,
    update(state: Moving, time: number): void {
      if (latest) {
        const drawn = at(time)
        const next = predict(state, time)
        slip = sub(drawn.position, next.position)
        twist = multiply(drawn.orientation, conjugate(next.orientation))
        slipTime = time
      }
      latest = state
    },
  }
}

export type Motion = ReturnType<typeof createMotion>

/** A correction is blended in over about this long: quickly while a lock radar measures several times a second. */
const GLIDES_S = { locked: 0.25, unlocked: 0.8 }
/** Something this far from where it was thought to be isn't moved there bit by bit. */
const TOO_FAR_M = 3000

/**
 * Where the computer thinks that something is. Every new measurement corrects that a little, for a ship that burns by up to a
 * hundred metres with each sweep. That is not how the ship moves, so instead of jumping it glides to where it should be.
 */
export function createGlide() {
  let latest: Pick<Fix, 'at' | 'position' | 'velocity' | 'acceleration'> | null = null
  let slip = { position: ZERO, velocity: ZERO }
  let [slipTime, lasts] = [0, 1]

  const at = (time: number): FreeMotion | null => {
    if (!latest) return null
    const now = motionNow(latest, Math.min(time, latest.at + LONGEST_GUESS_S))
    const left = Math.exp(-Math.max(0, time - slipTime) / lasts)
    return {
      ...now,
      position: addScaled(now.position, slip.position, left),
      velocity: addScaled(now.velocity, slip.velocity, left),
    }
  }

  return {
    at,
    update(fix: NonNullable<typeof latest>, isLocked: boolean, time: number): void {
      const shown = at(time)
      latest = fix
      const next = motionNow(fix, time)
      const isNear = shown !== null && distance(shown.position, next.position) < TOO_FAR_M
      slip = isNear
        ? { position: sub(shown.position, next.position), velocity: sub(shown.velocity, next.velocity) }
        : { position: ZERO, velocity: ZERO }
      slipTime = time
      lasts = isLocked ? GLIDES_S.locked : GLIDES_S.unlocked
    },
  }
}

export type Glide = ReturnType<typeof createGlide>
