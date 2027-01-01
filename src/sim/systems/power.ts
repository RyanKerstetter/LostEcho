import { faultTotal, performance } from '../components/condition.ts'
import { behaviourOf, type Component } from '../components/kinds.ts'
import { componentsOf, type Ship } from '../ship.ts'
import { take } from './cargo.ts'

/**
 * Electricity. It comes from solar panels, reactors and batteries, in that order, and through the cable of a dock. What there
 * isn't enough of goes to the most important components first.
 */

/**
 * The heat that a reactor gets out of a kilogram of uranium before it has to be changed. Real reactors get a thousand times
 * more, but then nobody would ever have to buy any. This way a full core lasts for ten hours at full power.
 */
export const URANIUM_J_PER_KG = 3e9
/** A core that is less full than this is topped up from the hold. */
const TOPS_UP_BELOW = 0.95

/** Electricity a component would use right now if it could get it. */
function wattsWanted(component: Component): number {
  if (!component.enabled || component.integrity <= 0) return 0
  const wanted = behaviourOf(component).wattsWanted?.(component) ?? component.spec.power.drawW
  return wanted + faultTotal(component, 'wastedPowerW')
}

/** The most a reactor can give right now. */
export const reactorMostW = (reactor: Component<'reactor'>): number =>
  reactor.state.uraniumKg > 0 ? reactor.spec.maxOutputW * performance(reactor) : 0

/** Shares out electricity: most important first, reactor before battery, and spare power charges the battery. */
export function runPower(ship: Ship, dt: number): void {
  for (const component of ship.components) {
    component.energized = component.enabled
    component.powerUsedW = 0
  }
  const reactors = componentsOf(ship, 'reactor')
  const batteries = componentsOf(ship, 'battery')
  const reactorMaxW = reactors.reduce((sum, reactor) => sum + reactorMostW(reactor), 0)
  const solarW = componentsOf(ship, 'solarPanel').reduce((sum, { state }) => sum + state.outputW, 0)
  const batteryMaxW = batteries.reduce((sum, battery) => sum + batteryFlow(battery, battery.state.chargeJ / dt), 0)
  const { cableW } = ship.power
  // What goes out through a cable is spare, so it never takes anything away from this ship.
  const steadyW = Math.max(0, solarW + reactorMaxW + cableW)

  let usedW = 0
  let wantedW = 0
  const consumers = [...ship.components].sort((a, b) => b.priority - a.priority)
  for (const component of consumers) {
    const wanted = wattsWanted(component)
    if (wanted === 0) continue
    wantedW += wanted
    component.energized = usedW + wanted <= steadyW + batteryMaxW
    if (!component.energized) continue
    component.powerUsedW = wanted
    usedW += wanted
  }

  // A positive shortfall drains the battery. A negative one is spare power that charges it.
  let shortfallW = usedW - steadyW
  let chargingW = 0
  let couldChargeW = 0
  for (const battery of batteries) {
    const roomW = batteryFlow(battery, (battery.spec.capacityJ - battery.state.chargeJ) / dt)
    couldChargeW += roomW
    const change =
      shortfallW > 0
        ? -Math.min(shortfallW, batteryFlow(battery, battery.state.chargeJ / dt))
        : Math.min(-shortfallW, roomW)
    battery.state.chargeJ = Math.max(0, battery.state.chargeJ + change * dt)
    shortfallW += change
    if (change > 0) chargingW += change
  }

  // Sunlight costs nothing, so the reactors only make up for what is missing.
  const reactorOutputW = Math.max(0, Math.min(reactorMaxW, usedW + chargingW - solarW - cableW))
  for (const reactor of reactors) {
    const share = reactorMaxW > 0 ? reactorMostW(reactor) / reactorMaxW : 0
    reactor.state.outputW = reactorOutputW * share
    const heatW = reactor.state.outputW / reactor.spec.efficiency
    reactor.state.uraniumKg = Math.max(0, reactor.state.uraniumKg - (heatW * dt) / URANIUM_J_PER_KG)
    topUp(ship, reactor)
  }
  ship.power = {
    availableW: steadyW + batteryMaxW,
    usedW,
    batteryJ: batteries.reduce((sum, battery) => sum + battery.state.chargeJ, 0),
    batteryMaxJ: batteries.reduce((sum, battery) => sum + battery.spec.capacityJ, 0),
    ownW: solarW + reactorMaxW,
    wantedW: wantedW + couldChargeW,
    cableW,
  }
}

/** Puts new uranium from the hold in a core that has room for it. */
function topUp(ship: Ship, { state, spec, integrity }: Component<'reactor'>): void {
  if (integrity <= 0 || state.uraniumKg > TOPS_UP_BELOW * spec.coreKg) return
  const fresh = take(ship, 'material-uranium', spec.coreKg - state.uraniumKg)
  if (fresh?.type === 'material') state.uraniumKg += fresh.kg
}

const batteryFlow = (battery: Component<'battery'>, limitW: number): number =>
  battery.integrity > 0 && battery.enabled ? Math.min(battery.spec.maxFlowW, limitW) : 0
