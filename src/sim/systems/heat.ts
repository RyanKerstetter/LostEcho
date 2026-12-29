import { faultMultiplier, faultTotal, performance } from '../components/condition.ts'
import { behaviourOf, type Component } from '../components/kinds.ts'
import { infraredShare, STEFAN_BOLTZMANN } from '../physics.ts'
import { findComponent, type Ship } from '../ship.ts'
import type { Vec3 } from '../math/vec3.ts'
import { heatCapacityOf, pipeFor } from './coolant.ts'
import { runPower } from './power.ts'

/** Sunlight and warm rocks keep everything in the belt from cooling below this. */
const SURROUNDINGS_K = 160

function exposedArea(component: Component): number {
  const area = behaviourOf(component).exposedAreaM2?.(component) ?? component.spec.heat.exposedAreaM2
  // A torn radiator has less working surface. Other parts keep theirs however damaged they are.
  return component.kind === 'radiator' ? area * Math.max(0.05, performance(component)) : area
}

/** Everything the component's surface radiates, in watts. */
const radiatedW = (component: Component): number =>
  component.spec.heat.emissivity * STEFAN_BOLTZMANN * exposedArea(component) * component.temperatureK ** 4

/** Where a component's heat comes from and goes to right now, in watts. */
export interface HeatFlow {
  /** The electricity it uses, all of which ends up as heat, and whatever else warms it. */
  madeW: number
  toCoolantW: number
  toHullW: number
  /** What its surface radiates, less the warmth that comes back from the sun and the rocks. */
  toSpaceW: number
}

export function heatFlow(ship: Pick<Ship, 'components'>, component: Component): HeatFlow {
  const { heat } = component.spec
  const pipe = heat.coolantLinkWPerK > 0 ? pipeFor(ship, component) : null
  const hull = findComponent(ship, 'hull')
  const absorbedW = heat.emissivity * STEFAN_BOLTZMANN * exposedArea(component) * SURROUNDINGS_K ** 4
  return {
    madeW:
      component.powerUsedW +
      (behaviourOf(component).heatMadeW?.(component) ?? 0) * faultMultiplier(component, 'heat') +
      faultTotal(component, 'fireW'),
    toCoolantW: pipe ? heat.coolantLinkWPerK * pipe.flow * (component.temperatureK - pipe.tank.temperatureK) : 0,
    toHullW: hull ? heat.hullLinkWPerK * (component.temperatureK - hull.temperatureK) : 0,
    toSpaceW: radiatedW(component) - absorbedW,
  }
}

/**
 * Moves heat around the ship. Components warm up as they work. The coolant takes their heat to the radiators, which send it
 * out to space, where infrared sensors can see it. What the coolant doesn't take leaks into the hull, which glows too.
 */
export function runHeat(ship: Ship, dt: number): void {
  const gainedW = new Map<Component, number>()
  const gain = (component: Component, watts: number) => gainedW.set(component, (gainedW.get(component) ?? 0) + watts)
  const hull = findComponent(ship, 'hull')
  for (const component of ship.components) {
    const flow = heatFlow(ship, component)
    gain(component, flow.madeW - flow.toCoolantW - flow.toHullW - flow.toSpaceW)
    if (hull) gain(hull, flow.toHullW)
    const tank = flow.toCoolantW !== 0 ? pipeFor(ship, component)?.tank : undefined
    if (tank) gain(tank, flow.toCoolantW)
  }
  for (const [component, watts] of gainedW) {
    component.temperatureK = Math.max(3, component.temperatureK + (watts * dt) / heatCapacityOf(component))
  }
}

const settled = new Map<string, number[]>()

/** Gives a new ship the temperatures it would have after idling for a long time, so that it doesn't start the match cold. */
export function settleHeat(ship: Ship): void {
  let temperatures = settled.get(ship.design)
  if (!temperatures) {
    for (const component of ship.components) component.temperatureK = component.kind === 'hull' ? 285 : 330
    runPower(ship, 1)
    for (let i = 0; i < 15_000; i++) runHeat(ship, 1)
    temperatures = ship.components.map((component) => component.temperatureK)
    settled.set(ship.design, temperatures)
  }
  ship.components.forEach((component, i) => (component.temperatureK = temperatures[i]))
}

/** From further forward than this, the ship hides its own exhaust. It is about 20 degrees ahead of straight side-on. */
export const PLUME_HIDDEN_BEYOND = 0.35

/**
 * How bright a burning engine looks from an angle, compared with looking straight up its exhaust. `towardsExhaust` is 1 when
 * looking into the nozzle, 0 from the side and -1 from dead ahead. An engine that points away from the viewer can't be seen.
 */
export const plumeBrightness = (towardsExhaust: number): number =>
  Math.max(0, (towardsExhaust + PLUME_HIDDEN_BEYOND) / (1 + PLUME_HIDDEN_BEYOND)) ** 1.6

/**
 * The ship's infrared brightness seen from one side, in watts that a sensor can use. `direction` points from the ship to the
 * viewer, in the ship's own axes.
 */
export function infraredSignature(ship: Pick<Ship, 'components'>, direction: Vec3): number {
  const towardsExhaust = direction.z
  let watts = 0
  for (const component of ship.components) {
    const surfaceW = radiatedW(component) * infraredShare(component.temperatureK)
    if (component.kind === 'thruster') {
      // The nozzle faces backwards, so its glow is only seen from behind.
      watts += surfaceW * 4 * Math.max(0, towardsExhaust)
      const exhaustW = 0.5 * component.state.thrustN * component.spec.exhaustVelocityMps
      watts += exhaustW * component.spec.plumeInfraredShare * plumeBrightness(towardsExhaust)
    } else {
      watts += surfaceW
    }
    // Muzzle flash lights up everything around the ship, so there is no hiding it.
    if (component.kind === 'autocannon' || component.kind === 'ciws')
      watts += component.state.roundsPerS * component.spec.flashJ
  }
  return watts
}
