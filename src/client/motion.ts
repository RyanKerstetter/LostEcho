import {
  conjugate,
  fromRotationVector,
  IDENTITY,
  multiply,
  normalizeQuat,
  type Quat,
  toRotationVector,
} from '../sim/math/quat.ts'
import { addScaled, scale, sub, type Vec3, vec3 } from '../sim/math/vec3.ts'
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
