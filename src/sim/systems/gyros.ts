import { performance } from '../components/condition.ts'
import {
  conjugate,
  fromRotationVector,
  multiply,
  normalizeQuat,
  rotate,
  toRotationVector,
  unrotate,
} from '../math/quat.ts'
import { length, scale, type Vec3 } from '../math/vec3.ts'
import { componentsOf, inertiaOf, type Ship } from '../ship.ts'

/** What the gyros can do right now: the fastest turn, and how quickly they can change it about each of the ship's axes. */
export function turningAbility(ship: Ship): { maxRate: number; acceleration: Vec3 } {
  let torque = 0
  let maxRate = 0
  for (const gyro of componentsOf(ship, 'gyro')) {
    torque += gyro.spec.torqueNm * performance(gyro)
    if (performance(gyro) > 0) maxRate = Math.max(maxRate, gyro.spec.maxTurnRadPerS)
  }
  const inertia = inertiaOf(ship)
  return { maxRate, acceleration: { x: torque / inertia.x, y: torque / inertia.y, z: torque / inertia.z } }
}

export const canTurn = (ship: Ship): boolean => turningAbility(ship).maxRate > 0

/** Seconds to turn through an angle and stop, starting from rest. Infinite if the ship can't turn. */
export function secondsToTurn(ship: Ship, angle: number): number {
  const { maxRate, acceleration } = turningAbility(ship)
  const a = Math.min(acceleration.x, acceleration.y)
  if (a <= 0 || maxRate <= 0) return Infinity
  return angle <= maxRate ** 2 / a ? 2 * Math.sqrt(angle / a) : angle / maxRate + maxRate / a
}

/** Turns the ship towards its target orientation, slowing down in time to stop there. */
export function runGyros(ship: Ship, dt: number): void {
  const { maxRate, acceleration } = turningAbility(ship)
  if (maxRate > 0) {
    // Work in the ship's own axes, because it turns more easily about some than others.
    const error = toRotationVector(multiply(conjugate(ship.orientation), ship.nav.targetOrientation))
    const angle = length(error)
    const rate = unrotate(ship.orientation, ship.angularVelocity)
    let wanted: Vec3 = { x: 0, y: 0, z: 0 }
    if (angle > 1e-6) {
      const axis = scale(error, 1 / angle)
      const best = Math.min(
        acceleration.x / Math.max(1e-6, Math.abs(axis.x)),
        acceleration.y / Math.max(1e-6, Math.abs(axis.y)),
        acceleration.z / Math.max(1e-6, Math.abs(axis.z)),
      )
      // The fastest turn it could still stop from in time. The last limit makes the arrival gentle.
      wanted = scale(axis, Math.min(maxRate, Math.sqrt(1.7 * best * angle), angle / 0.25))
    }
    const change = (now: number, goal: number, limit: number) => now + Math.max(-limit, Math.min(limit, goal - now))
    ship.angularVelocity = rotate(ship.orientation, {
      x: change(rate.x, wanted.x, acceleration.x * dt),
      y: change(rate.y, wanted.y, acceleration.y * dt),
      z: change(rate.z, wanted.z, acceleration.z * dt),
    })
  }
  ship.orientation = normalizeQuat(multiply(fromRotationVector(scale(ship.angularVelocity, dt)), ship.orientation))
}
