import { faultTotal, performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { findComponent, type Ship } from '../ship.ts'

/** Heat that warms one kilogram of water by one kelvin, and heat that turns it into steam at the pressure in the pipes. */
const WATER_J_PER_KG_K = 4186
const BOIL_J_PER_KG = 1.2e6

/** A loop pumping at least this well is good enough. Below it, a component looks for a better one. */
const ENOUGH_FLOW = 0.5
/** What still gets through a pipe that is leaking. */
const LEAKING_FLOW = 0.25

/** The water a component is being cooled by. */
export interface Pipe {
  tank: Component<'coolant'>
  /** How much gets through, from 0 to 1. */
  flow: number
  leaking: boolean
}

/** How well a coolant tank pumps, from 0 to 1. Once it is half empty the pump starts sucking in steam. */
export const pumpFlow = (tank: Component<'coolant'>): number =>
  performance(tank) * Math.min(1, (2 * tank.state.waterKg) / tank.spec.capacityKg)

/**
 * Finds the loop cooling a component: the first on its list that works well enough, or else the best there is. A leaking pipe
 * is always the one to its first loop. Its valves are shut if there is another loop to change over to.
 */
export function pipeFor(ship: Pick<Ship, 'components'>, component: Component): Pipe | null {
  if (component.integrity <= 0) return null
  const pipes = component.coolantSlots.flatMap((slot, i): Pipe[] => {
    const tank = findComponent(ship, slot)
    if (tank?.kind !== 'coolant') return []
    const leaking = i === 0 && faultTotal(component, 'pipeLeakKgPerS') > 0
    return [{ tank, flow: pumpFlow(tank) * (leaking ? LEAKING_FLOW : 1), leaking }]
  })
  const good = pipes.find((pipe) => pipe.flow >= ENOUGH_FLOW)
  if (good) return good
  const best = pipes.reduce<Pipe | null>((a, b) => (b.flow > (a?.flow ?? 0) ? b : a), null)
  return best
}

/** Loses water: through holes in tanks and pipes, and as steam once it is too hot. */
export function runCoolant(ship: Ship, dt: number): void {
  for (const component of ship.components) {
    if (component.kind === 'coolant') {
      lose(component, faultTotal(component, 'leakKgPerS') * dt)
      boil(component)
    }
    // Switching a component off shuts the valves in its pipes.
    const leakKg = component.enabled ? faultTotal(component, 'pipeLeakKgPerS') * dt : 0
    const pipe = leakKg > 0 ? pipeFor(ship, component) : null
    if (pipe?.leaking) lose(pipe.tank, leakKg)
  }
}

function lose(tank: Component<'coolant'>, kg: number): void {
  tank.state.waterKg = Math.max(0, tank.state.waterKg - kg)
}

/** Turning to steam takes up the heat above boiling point, so the water stays at that temperature until it is all gone. */
function boil(tank: Component<'coolant'>): void {
  const tooHotByK = tank.temperatureK - tank.spec.heat.maxTempK
  if (tooHotByK <= 0 || tank.state.waterKg <= 0) return
  const capacity = heatCapacityOf(tank)
  const boiledKg = Math.min(tank.state.waterKg, (tooHotByK * capacity) / BOIL_J_PER_KG)
  tank.temperatureK -= (boiledKg * BOIL_J_PER_KG) / capacity
  lose(tank, boiledKg)
}

/** Heat that warms a component by one kelvin, counting the water in it. */
export const heatCapacityOf = (component: Component): number =>
  component.spec.heat.capacityJPerK + (component.kind === 'coolant' ? component.state.waterKg * WATER_J_PER_KG_K : 0)
