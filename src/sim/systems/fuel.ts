import type { Component } from '../components/kinds.ts'

/** Rocket fuel: water that was split into hydrogen and oxygen. It only goes in tanks. */

interface Tanker {
  components: readonly Component[]
}

const tanksOf = ({ components }: Tanker): Component<'tank'>[] =>
  components.filter((component): component is Component<'tank'> => component.kind === 'tank' && component.integrity > 0)

/** The fuel in all tanks that are still whole. */
export const fuelLeftKg = (ship: Tanker): number =>
  tanksOf(ship).reduce((sum, { state }) => sum + state.propellantKg, 0)

export const roomForFuelKg = (ship: Tanker): number =>
  tanksOf(ship).reduce((sum, { spec, state }) => sum + spec.capacityKg - state.propellantKg, 0)

/** Puts fuel in the tanks, and gives back how much of it fitted. */
export function storeFuel(ship: Tanker, kg: number): number {
  let leftKg = kg
  for (const { spec, state } of tanksOf(ship)) {
    const fits = Math.min(leftKg, spec.capacityKg - state.propellantKg)
    state.propellantKg += fits
    leftKg -= fits
  }
  return kg - leftKg
}

/** Takes fuel out of the tanks, and gives back how much there was of it. */
export function takeFuel(ship: Tanker, kg: number): number {
  let leftKg = kg
  for (const { state } of tanksOf(ship)) {
    const taken = Math.min(leftKg, state.propellantKg)
    state.propellantKg -= taken
    leftKg -= taken
  }
  return kg - leftKg
}
