import { faultTotal } from '../components/condition.ts'
import { hasSwitch } from '../components/kinds.ts'
import { hurt } from '../damage/integrity.ts'
import type { Rng } from '../math/rng.ts'
import type { Ship } from '../ship.ts'

/** This many times hotter than its limit, a component switches itself off to save what is left of it. */
const TRIPS_AT = 1.15

/** Slow damage: components that are too hot, and faults that eat away at a component, such as a fire. */
export function runWear(ship: Ship, dt: number, rng: Rng): void {
  for (const component of ship.components) {
    if (component.integrity <= 0) continue
    const heat = component.temperatureK / component.spec.heat.maxTempK
    if (heat >= TRIPS_AT && component.enabled && hasSwitch(component)) {
      component.enabled = false
      component.tripped = true
    }
    // Heat only wears out what is running, so switching a component off in time saves it.
    const overheat = component.enabled ? Math.max(0, heat - 1) : 0
    const lostPerS = 0.02 * overheat + faultTotal(component, 'decayPerS')
    if (lostPerS > 0) hurt(ship, component, lostPerS * dt * component.spec.toughnessJ, rng)
  }
}
