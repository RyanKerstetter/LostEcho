import { type FaultEffects, faultSpec } from './faults.ts'
import type { Component } from './kinds.ts'

type Multiplier = 'output' | 'heat' | 'bearingError'
type Extra = 'leakKgPerS' | 'pipeLeakKgPerS' | 'wastedPowerW' | 'fireW' | 'decayPerS'

/** All of a component's faults combined into one multiplier. 1 when it has none. */
export function faultMultiplier(component: Component, effect: Multiplier): number {
  let total = 1
  for (const fault of component.faults) total *= faultSpec(fault).effects[effect] ?? 1
  return total
}

/** All of a component's faults added up. 0 when it has none. */
export function faultTotal(component: Component, effect: Extra): number {
  let total = 0
  for (const fault of component.faults) total += faultSpec(fault).effects[effect] ?? 0
  return total
}

export function stuckThrottle(component: Component): FaultEffects['stuckThrottle'] | null {
  for (const fault of component.faults) {
    const stuck = faultSpec(fault).effects.stuckThrottle
    if (stuck !== undefined) return stuck
  }
  return null
}

/** How well a component works right now: 1 is like new, 0 is not at all. */
export function performance(component: Component): number {
  if (component.integrity <= 0 || !component.enabled || !component.energized) return 0
  const wear = component.integrity >= 0.9 ? 1 : 0.3 + 0.7 * (component.integrity / 0.9)
  const { maxTempK } = component.spec.heat
  const overheat = Math.max(0, component.temperatureK - maxTempK) / (0.25 * maxTempK)
  return wear * faultMultiplier(component, 'output') * Math.max(0, 1 - overheat)
}

export type Condition = 'good' | 'damaged' | 'critical' | 'destroyed'

/** One word for a component's state, used to pick its colour on screen. */
export function conditionOf(component: Pick<Component, 'integrity' | 'faults'>): Condition {
  if (component.integrity <= 0) return 'destroyed'
  if (component.integrity < 0.35) return 'critical'
  return component.integrity < 0.9 || component.faults.length > 0 ? 'damaged' : 'good'
}
