import { faultTotal, performance } from '../components/condition.ts'
import { behaviourOf, type Component } from '../components/kinds.ts'
import { componentsOf, type Ship } from '../ship.ts'

/** Electricity a component would use right now if it could get it. */
function wattsWanted(component: Component): number {
  if (!component.enabled || component.integrity <= 0) return 0
  const wanted = behaviourOf(component).wattsWanted?.(component) ?? component.spec.power.drawW
  return wanted + faultTotal(component, 'wastedPowerW')
}

/** Shares out electricity: most important first, reactor before battery, and spare reactor power charges the battery. */
export function runPower(ship: Ship, dt: number): void {
  for (const component of ship.components) {
    component.energized = component.enabled
    component.powerUsedW = 0
  }
  const reactors = componentsOf(ship, 'reactor')
  const batteries = componentsOf(ship, 'battery')
  const reactorMaxW = reactors.reduce((sum, reactor) => sum + reactor.spec.maxOutputW * performance(reactor), 0)
  const batteryMaxW = batteries.reduce((sum, battery) => sum + batteryFlow(battery, battery.state.chargeJ / dt), 0)

  let usedW = 0
  const consumers = [...ship.components].sort((a, b) => b.spec.power.priority - a.spec.power.priority)
  for (const component of consumers) {
    const wanted = wattsWanted(component)
    if (wanted === 0) continue
    component.energized = usedW + wanted <= reactorMaxW + batteryMaxW
    if (!component.energized) continue
    component.powerUsedW = wanted
    usedW += wanted
  }

  // A positive shortfall drains the battery. A negative one is spare power that charges it.
  let shortfallW = usedW - reactorMaxW
  let chargingW = 0
  for (const battery of batteries) {
    const change =
      shortfallW > 0
        ? -Math.min(shortfallW, batteryFlow(battery, battery.state.chargeJ / dt))
        : Math.min(-shortfallW, batteryFlow(battery, (battery.spec.capacityJ - battery.state.chargeJ) / dt))
    battery.state.chargeJ = Math.max(0, battery.state.chargeJ + change * dt)
    shortfallW += change
    if (change > 0) chargingW += change
  }

  const reactorOutputW = Math.min(reactorMaxW, usedW + chargingW)
  for (const reactor of reactors) {
    const share = reactorMaxW > 0 ? (reactor.spec.maxOutputW * performance(reactor)) / reactorMaxW : 0
    reactor.state.outputW = reactorOutputW * share
  }
  ship.power = {
    availableW: reactorMaxW + batteryMaxW,
    usedW,
    batteryJ: batteries.reduce((sum, battery) => sum + battery.state.chargeJ, 0),
    batteryMaxJ: batteries.reduce((sum, battery) => sum + battery.spec.capacityJ, 0),
  }
}

const batteryFlow = (battery: Component<'battery'>, limitW: number): number =>
  battery.integrity > 0 && battery.enabled ? Math.min(battery.spec.maxFlowW, limitW) : 0
