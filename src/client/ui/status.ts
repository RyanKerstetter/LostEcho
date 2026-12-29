import { faultSpec } from '../../sim/components/faults.ts'
import { type Component, hasSwitch } from '../../sim/components/kinds.ts'
import type { ColorName } from './colors.ts'

/** The one thing most worth knowing about a component, and its colour. The same words are used on every panel. */
export function statusOf(component: Component): [string, ColorName] {
  if (component.integrity <= 0) return ['DESTROYED', 'grey']
  if (component.tripped) return ['SHUT DOWN, TOO HOT', 'red']
  if (!component.enabled) return ['SWITCHED OFF', 'grey']
  if (!component.energized) return ['NO POWER', 'red']
  if (component.temperatureK > component.spec.heat.maxTempK) return ['OVERHEATING', 'red']
  if (component.faults.length > 0) return [faultSpec(component.faults[0]).label, 'yellow']
  if (component.integrity < 0.9) return ['DAMAGED', 'yellow']
  return [hasSwitch(component) ? 'ON' : 'OK', 'green']
}

/** White while a component is well below its limit, yellow close to it, and red above it. */
export function heatColor({ temperatureK, spec }: Pick<Component, 'temperatureK' | 'spec'>): ColorName {
  const share = temperatureK / spec.heat.maxTempK
  return share > 1 ? 'red' : share > 0.85 ? 'yellow' : 'white'
}
