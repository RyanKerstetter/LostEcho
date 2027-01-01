import { faultTotal, performance, stuckThrottle } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { FORWARD, rotate } from '../math/quat.ts'
import { addScaled, scale } from '../math/vec3.ts'
import { canThrust, componentsOf, massOf, type Ship, tankFor } from '../ship.ts'
import { fuelLeftKg } from './fuel.ts'

/** Acceleration one thruster gives at full throttle right now, in m/s². */
const accelerationFrom = (ship: Ship, thruster: Component<'thruster'>, mass: number): number =>
  canThrust(ship, thruster) ? (thruster.spec.maxThrustN / mass) * performance(thruster) : 0

/** Acceleration with every working thruster at full throttle. */
export function fullAcceleration(ship: Ship): number {
  const mass = massOf(ship)
  return componentsOf(ship, 'thruster').reduce((sum, thruster) => sum + accelerationFrom(ship, thruster, mass), 0)
}

/** How much the ship can still change its speed by, in all, before its tanks are empty. */
export function deltaVLeft(ship: Pick<Ship, 'components'>): number {
  const thrusters = componentsOf(ship, 'thruster').filter((thruster) => canThrust(ship, thruster))
  if (thrusters.length === 0) return 0
  const massKg = massOf(ship)
  const exhaust = Math.min(...thrusters.map(({ spec }) => spec.exhaustVelocityMps))
  return exhaust * Math.log(massKg / (massKg - fuelLeftKg(ship)))
}

/** Pushes the ship along its nose and moves it, and uses up the propellant that takes. A tank with a hole in it runs dry. */
export function runThrusters(ship: Ship, dt: number): void {
  const mass = massOf(ship)
  let acceleration = 0
  for (const thruster of componentsOf(ship, 'thruster')) {
    const throttle = stuckThrottle(thruster) ?? (thruster.state.on ? 1 : thruster.state.autoThrottle)
    const given = throttle * accelerationFrom(ship, thruster, mass)
    const tank = given > 0 ? tankFor(ship, thruster) : null
    thruster.state.thrustN = given * mass
    acceleration += given
    if (tank) {
      const usedKg = (thruster.state.thrustN / thruster.spec.exhaustVelocityMps) * dt
      tank.state.propellantKg = Math.max(0, tank.state.propellantKg - usedKg)
    }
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
