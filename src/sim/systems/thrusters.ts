import { faultTotal, performance, stuckThrottle } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { FORWARD, rotate } from '../math/quat.ts'
import { addScaled, scale } from '../math/vec3.ts'
import { G0 } from '../physics.ts'
import { canThrust, componentsOf, massOf, type Ship } from '../ship.ts'

/** Acceleration one thruster gives at full throttle right now, in m/s². */
export function accelerationFrom(ship: Ship, thruster: Component<'thruster'>, mass: number): number {
  if (!canThrust(ship, thruster)) return 0
  const { maxThrustN, accelerationLimitG } = thruster.spec
  return Math.min(maxThrustN / mass, accelerationLimitG * G0) * performance(thruster)
}

/** Acceleration with every working thruster at full throttle. */
export function fullAcceleration(ship: Ship): number {
  const mass = massOf(ship)
  return componentsOf(ship, 'thruster').reduce((sum, thruster) => sum + accelerationFrom(ship, thruster, mass), 0)
}

/** Pushes the ship along its nose and moves it. Burning uses up no propellant, but a tank with a hole in it runs dry. */
export function runThrusters(ship: Ship, dt: number): void {
  const mass = massOf(ship)
  let acceleration = 0
  for (const thruster of componentsOf(ship, 'thruster')) {
    const throttle = stuckThrottle(thruster) ?? (thruster.state.on ? 1 : thruster.state.autoThrottle)
    const given = throttle * accelerationFrom(ship, thruster, mass)
    thruster.state.thrustN = given * mass
    acceleration += given
  }
  for (const tank of componentsOf(ship, 'tank')) {
    const lostKg = tank.integrity > 0 ? faultTotal(tank, 'leakKgPerS') * dt : tank.state.propellantKg
    tank.state.propellantKg = Math.max(0, tank.state.propellantKg - lostKg)
  }

  // Thrusters swivel to push through the ship's balance point, so firing only some of them doesn't turn it.
  ship.acceleration = scale(rotate(ship.orientation, FORWARD), acceleration)
  ship.position = addScaled(addScaled(ship.position, ship.velocity, dt), ship.acceleration, 0.5 * dt * dt)
  ship.velocity = addScaled(ship.velocity, ship.acceleration, dt)
}
