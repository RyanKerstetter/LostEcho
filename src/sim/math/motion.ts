import { addScaled, type Vec3 } from './vec3.ts'

/** How something is moving at one moment. */
export interface Motion {
  position: Vec3
  velocity: Vec3
  acceleration: Vec3
}

/** Where it will be and how fast it will be going, if it keeps accelerating just as it is now. */
export const moveOn = ({ position, velocity, acceleration }: Motion, seconds: number): Motion => ({
  position: addScaled(addScaled(position, velocity, seconds), acceleration, 0.5 * seconds * seconds),
  velocity: addScaled(velocity, acceleration, seconds),
  acceleration,
})

/** Nobody burns for long. Further ahead than this, a ship is expected to coast. */
const BURN_GUESS_S = 15

/** A guess at where something will be a good while from now: it keeps accelerating for a little longer, and then coasts. */
export function courseAfter(motion: Motion, seconds: number): Vec3 {
  if (seconds <= BURN_GUESS_S) return moveOn(motion, seconds).position
  const { position, velocity } = moveOn(motion, BURN_GUESS_S)
  return addScaled(position, velocity, seconds - BURN_GUESS_S)
}
