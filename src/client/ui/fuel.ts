import { componentsOf, type Ship } from '../../sim/ship.ts'
import { fuelLeftKg } from '../../sim/systems/fuel.ts'
import { deltaVLeft } from '../../sim/systems/thrusters.ts'

/** How much propellant a ship has left: in all, as a share of what its tanks can hold, and how far it goes. */
export function fuelOf(ship: Ship): { leftKg: number; share: number; deltaVMps: number } {
  const leftKg = fuelLeftKg(ship)
  const fullKg = componentsOf(ship, 'tank').reduce((sum, { spec }) => sum + spec.capacityKg, 0)
  return { leftKg, share: fullKg > 0 ? leftKg / fullKg : 0, deltaVMps: deltaVLeft(ship) }
}
