import { FAULTS, type FaultId, type FaultSpec } from '../components/faults.ts'
import { behaviourOf, type Component, type ComponentKind } from '../components/kinds.ts'
import type { Rng } from '../math/rng.ts'
import { distance } from '../math/vec3.ts'
import { componentsOf, designOf, dropTarget, type Ship } from '../ship.ts'

/** Whether a component is wholly behind the armour, instead of sticking out through it. */
export function isInsideArmour(ship: Ship, { position, size }: Component): boolean {
  const { sizeM } = designOf(ship)
  return (['x', 'y', 'z'] as const).every((axis) => Math.abs(position[axis]) + size[axis] / 2 <= sizeM[axis] / 2 + 0.01)
}

/** What a hit did to one component. */
export interface DamageEntry {
  slot: string
  /** Share of the component's integrity that was lost. */
  lost: number
  destroyed: boolean
  faults: FaultId[]
}

/** A hit that takes this much of a component's integrity gives each fault its full chance. */
const FULL_FAULT_CHANCE_AT = 0.4

/**
 * Damages one component. All damage in the game ends up here, whatever caused it: it takes integrity, may cause faults, and
 * sets off a blast if the component is destroyed, which can destroy its neighbours in turn.
 */
export function hurt(ship: Ship, component: Component, energyJ: number, rng: Rng, report: DamageEntry[] = []): void {
  if (component.integrity <= 0 || energyJ <= 0) return
  const lost = Math.min(component.integrity, energyJ / component.spec.toughnessJ)
  component.integrity -= lost
  if (component.integrity < 0.002) component.integrity = 0

  let entry = report.find(({ slot }) => slot === component.slot)
  if (!entry) report.push((entry = { slot: component.slot, lost: 0, destroyed: false, faults: [] }))
  entry.lost += lost

  if (component.integrity > 0) {
    for (const [id, fault] of Object.entries(FAULTS) as [FaultId, FaultSpec][]) {
      if (!fault.kinds.includes(component.kind) || component.faults.includes(id)) continue
      if (rng.next() >= fault.chance * Math.min(1, lost / FULL_FAULT_CHANCE_AT)) continue
      component.faults.push(id)
      entry.faults.push(id)
    }
    return
  }

  entry.destroyed = true
  component.faults = []
  const blastJ = behaviourOf(component).blastJ?.(component) ?? 0
  if (component.kind === 'tank') component.state.propellantKg = 0
  if (component.kind === 'coolant') component.state.waterKg = 0
  const inside = isInsideArmour(ship, component)
  for (const neighbour of ship.components) {
    if (neighbour === component) continue
    if (neighbour.kind === 'hull') {
      hurt(ship, neighbour, blastJ * (inside ? 0.5 : 0.1), rng, report)
    } else if (isInsideArmour(ship, neighbour) === inside) {
      // The armour keeps a blast on its own side.
      hurt(ship, neighbour, blastJ / (1 + distance(neighbour.position, component.position) ** 2), rng, report)
    }
  }
  if (VITAL.includes(component.kind) && componentsOf(ship, component.kind).every(({ integrity }) => integrity <= 0)) {
    wreck(ship)
  }
}

/** A ship is lost with the last of any of these. */
const VITAL: ComponentKind[] = ['hull', 'reactor']

/** Ends a ship: everything in it is shut down, and it drifts on. */
function wreck(ship: Ship): void {
  ship.destroyed = true
  for (const component of ship.components) component.enabled = false
  for (const thruster of componentsOf(ship, 'thruster')) {
    thruster.state.on = false
    thruster.state.autoThrottle = 0
    thruster.state.thrustN = 0
  }
  for (const radar of componentsOf(ship, 'radar')) radar.state.transmitting = false
  dropTarget(ship)
  ship.weaponsFree = { autocannon: false, ciws: false }
  ship.nav.autopilot = 'off'
  ship.nav.phase = 'idle'
}
