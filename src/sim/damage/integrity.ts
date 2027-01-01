import { FAULTS, type FaultId, type FaultSpec } from '../components/faults.ts'
import { behaviourOf, type Body, type Component, type ComponentKind, forGuns } from '../components/kinds.ts'
import type { Rng } from '../math/rng.ts'
import { addScaled, distance, type Vec3 } from '../math/vec3.ts'
import { componentsOf, dropTarget, type Ship } from '../ship.ts'
import { pipeFor } from '../systems/coolant.ts'

/** What a hit did to one component. */
export interface DamageEntry {
  slot: string
  /** Share of the component's integrity that was lost. */
  lost: number
  destroyed: boolean
  faults: FaultId[]
}

/** The solid things a component is made of. What is on a hardpoint is partly outside and partly inside the hull. */
export const bodiesOf = (component: Component): (Body & { inside: boolean })[] => [
  { ...(component.kind === 'radiator' ? panelsOf(component) : component), inside: component.inside },
  ...component.roots.map((root) => ({ ...root, inside: true })),
]

/** How many panels a radiator has, one after the other, and how much of its reach is left once they lie on top of each other. */
export const RADIATOR_PANELS = 8
const FOLDED_SHARE = 0.1

/** The panels of a radiator: spread out, or folded into a stack against the hull that is as wide as one of them is long. */
function panelsOf({ position, size, outwards, state }: Component<'radiator'>): Body {
  if (state.deployed || !outwards) return { position, size }
  const axes = ['x', 'y', 'z'] as const
  const out = axes.find((axis) => Math.abs(outwards[axis]) > 0.5) ?? 'y'
  const [across] = axes.filter((axis) => axis !== out).sort((a, b) => size[a] - size[b])
  const reachM = size[out]
  return {
    position: addScaled(position, outwards, (-reachM * (1 - FOLDED_SHARE)) / 2),
    size: { ...size, [out]: reachM * FOLDED_SHARE, [across]: Math.max(size[across], reachM / RADIATOR_PANELS) },
  }
}

/** A hit that takes this much of a component's integrity gives each fault its full chance. */
const FULL_FAULT_CHANCE_AT = 0.4

/**
 * Damages one component. All damage in the game ends up here, whatever caused it: it takes integrity, may cause faults, and
 * sets off a blast if the component is destroyed, which can destroy its neighbours in turn.
 */
export function hurt(ship: Ship, component: Component, energyJ: number, rng: Rng, report: DamageEntry[] = []): void {
  if (ship.safe || component.integrity <= 0 || energyJ <= 0) return
  const line = (pipeFor(ship, component)?.line ?? component.lines[0])?.id ?? null
  const lost = Math.min(component.integrity, energyJ / component.spec.toughnessJ)
  component.integrity -= lost
  if (component.integrity < 0.002) component.integrity = 0

  let entry = report.find(({ slot }) => slot === component.slot)
  if (!entry) report.push((entry = { slot: component.slot, lost: 0, destroyed: false, faults: [] }))
  entry.lost += lost

  if (component.integrity > 0) {
    for (const [id, fault] of Object.entries(FAULTS) as [FaultId, FaultSpec][]) {
      if (!fault.kinds.includes(component.kind) || component.faults.includes(id)) continue
      if (id === 'coolant-leak' && line === null) continue
      if (rng.next() >= fault.chance * Math.min(1, lost / FULL_FAULT_CHANCE_AT)) continue
      component.faults.push(id)
      entry.faults.push(id)
      if (id === 'coolant-leak') component.leaksFrom = line
    }
    return
  }

  entry.destroyed = true
  // All that can still go wrong with what is left of it is water running out of its pipe.
  const { kinds, chance }: FaultSpec = FAULTS['coolant-leak']
  const leaks = component.faults.includes('coolant-leak')
  component.leaksFrom ??= line !== null && kinds.includes(component.kind) && rng.next() < chance ? line : null
  if (component.leaksFrom !== null && !leaks) entry.faults.push('coolant-leak')
  component.faults = component.leaksFrom === null ? [] : ['coolant-leak']
  const blastJ = behaviourOf(component).blastJ?.(component) ?? 0
  if (component.kind === 'tank') component.state.propellantKg = 0
  if (component.kind === 'coolant') component.state.waterKg = 0
  if (component.kind === 'cargo') component.state.items = []
  const { inside } = component
  for (const neighbour of ship.components) {
    if (neighbour === component) continue
    if (neighbour.kind === 'hull') {
      hurt(ship, neighbour, blastJ * (inside ? 0.5 : 0.1), rng, report)
    } else {
      // The armour keeps a blast on its own side.
      const awayM = nearestTo(bodiesOf(component)[0].position, inside, neighbour)
      if (awayM < Infinity) hurt(ship, neighbour, blastJ / (1 + awayM ** 2), rng, report)
    }
  }
  if (VITAL.includes(component.kind) && componentsOf(ship, component.kind).every(({ integrity }) => integrity <= 0)) {
    wreck(ship)
  }
}

/** The distance to the middle of whatever of a component is on the same side of the walls. */
const nearestTo = (place: Vec3, inside: boolean, component: Component): number =>
  Math.min(...bodiesOf(component).flatMap((body) => (body.inside === inside ? [distance(body.position, place)] : [])))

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
  for (const { state } of componentsOf(ship, 'radar')) state.transmitting = state.broadcasting = false
  for (const laser of componentsOf(ship, 'miningLaser'))
    Object.assign(laser.state, { on: false, rockId: null, kgPerS: 0 })
  ship.mining = null
  ship.docked = null
  ship.jobs = []
  dropTarget(ship)
  ship.weaponsFree = forGuns(false)
  ship.nav.autopilot = 'off'
  ship.nav.phase = 'idle'
}
