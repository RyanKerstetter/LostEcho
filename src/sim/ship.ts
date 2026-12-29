import { performance, stuckThrottle } from './components/condition.ts'
import { behaviourOf, type Component, type ComponentKind, type GunKind } from './components/kinds.ts'
import { getPart } from './components/parts.ts'
import { FORWARD, IDENTITY, type Quat, rotate } from './math/quat.ts'
import { type Vec3, vec3 } from './math/vec3.ts'
import { type DesignId, DESIGNS, type ShipDesign } from './ships/designs.ts'
import { settleHeat } from './systems/heat.ts'

export type { Component }

export type TeamId = 0 | 1

/** What the gyros keep the nose pointed at. */
export type Pointing = 'manual' | 'prograde' | 'retrograde' | 'waypoint' | 'target'

export interface Navigation {
  pointing: Pointing
  targetOrientation: Quat
  waypoint: Vec3 | null
  /**
   * 'go' flies to the waypoint. 'stop' brings the ship to rest where it is. 'intercept' catches up with the target, matches
   * its speed and stays near it. 'flyby' goes past it at speed, again and again. 'evade' makes the ship hard to hit.
   */
  autopilot: 'off' | 'go' | 'stop' | 'intercept' | 'flyby' | 'evade'
  /**
   * What the autopilot is doing right now, for the player to see. 'holding' means it has caught up with the target, and
   * 'attacking' that it is going past it.
   */
  phase: 'idle' | 'turning' | 'burning' | 'coasting' | 'braking' | 'holding' | 'attacking'
  settings: AutopilotSettings
  /** The autopilot has turned on the lock radar for this attack, and won't do it again. */
  lockedOn: boolean
}

/** How the player wants the autopilot to fly. */
export interface AutopilotSettings {
  /** The fastest it may fly to a waypoint. Null for as fast as it can. */
  topSpeedMps: number | null
  /** Stop at a waypoint, or fly on through it. */
  stopAtWaypoint: boolean
  /** How fast to go past a target, and how far from it. */
  flybySpeedMps: number
  flybyDistanceM: number
  /** How far to stay from a target after catching up with it. */
  standoffM: number
}

export interface Ship {
  id: number
  team: TeamId
  /** Counts from 1, as the player sees it. */
  number: number
  design: DesignId
  position: Vec3
  velocity: Vec3
  /** Acceleration over the last tick, so the screen can predict smoothly between updates. */
  acceleration: Vec3
  orientation: Quat
  /** Turn rate about the world's axes, in radians per second. */
  angularVelocity: Vec3
  components: Component[]
  power: { availableW: number; usedW: number; batteryJ: number; batteryMaxJ: number }
  nav: Navigation
  /** The signal picked as this ship's target, such as 'S04'. The lock radar and the guns point at it. */
  targetId: string | null
  /** The last time its passive radar heard an enemy lock radar pointing at it. */
  lockWarningS: number | null
  /** Which guns may fire. They do it by themselves, as soon as they are lined up on a target that is locked. */
  weaponsFree: Record<GunKind, boolean>
  /** How near the target must be before they fire. Null leaves it to them: they wait for a fair chance to hit. */
  fireFromM: Record<GunKind, number | null>
  /** The last shell that hit this ship, and the direction it came from. */
  lastHit: { time: number; from: Vec3; weapon: GunKind } | null
  /** True once the hull or the reactor is gone. A destroyed ship drifts on as a wreck. */
  destroyed: boolean
}

export interface NewShip {
  id: number
  team: TeamId
  number: number
  design: DesignId
  position: Vec3
  orientation?: Quat
}

export const designOf = (ship: Pick<Ship, 'design'>): ShipDesign => DESIGNS[ship.design]

export function createShip({ id, team, number, design, position, orientation = IDENTITY }: NewShip): Ship {
  const ship: Ship = {
    id,
    team,
    number,
    design,
    position,
    velocity: vec3(0, 0, 0),
    acceleration: vec3(0, 0, 0),
    orientation,
    angularVelocity: vec3(0, 0, 0),
    components: DESIGNS[design].slots.map((slot) => {
      const spec = getPart(slot.part)
      return {
        kind: spec.kind,
        spec,
        state: behaviourOf(spec).newState(spec),
        slot: slot.id,
        label: slot.label,
        position: slot.position,
        size: slot.size,
        feedSlot: slot.feedSlot ?? null,
        coolantSlots: slot.coolant ?? [],
        facing: slot.facing ?? FORWARD,
        integrity: 1,
        temperatureK: 0,
        enabled: true,
        tripped: false,
        energized: true,
        powerUsedW: 0,
        faults: [],
      } as Component
    }),
    power: { availableW: 0, usedW: 0, batteryJ: 0, batteryMaxJ: 0 },
    nav: {
      pointing: 'manual',
      targetOrientation: orientation,
      waypoint: null,
      autopilot: 'off',
      phase: 'idle',
      settings: {
        topSpeedMps: null,
        stopAtWaypoint: true,
        flybySpeedMps: 300,
        flybyDistanceM: 500,
        standoffM: 1500,
      },
      lockedOn: false,
    },
    targetId: null,
    lockWarningS: null,
    weaponsFree: { autocannon: true, ciws: true },
    fireFromM: { autocannon: null, ciws: null },
    lastHit: null,
    destroyed: false,
  }
  for (const component of ship.components) {
    if (component.kind === 'autocannon' || component.kind === 'ciws')
      component.state.aim = rotate(orientation, component.facing)
  }
  settleHeat(ship)
  return ship
}

/** Forgets a ship's target, and switches off the lock radar that was pointing at it. */
export function dropTarget(ship: Ship): void {
  ship.targetId = null
  for (const radar of componentsOf(ship, 'lockRadar')) {
    radar.state.on = false
    radar.state.lastEchoS = null
  }
}

/** How much of a ship still works, from 0 to 1. */
export function intactShare(ship: Pick<Ship, 'components' | 'destroyed'>): number {
  if (ship.destroyed) return 0
  const [hull, ...rest] = [...ship.components].sort((a) => (a.kind === 'hull' ? -1 : 1))
  return (hull.integrity * rest.reduce((sum, { integrity }) => sum + integrity, 0)) / rest.length
}

export const componentsOf = <K extends ComponentKind>(ship: Pick<Ship, 'components'>, kind: K): Component<K>[] =>
  ship.components.filter((component) => component.kind === kind) as Component<K>[]

export const findComponent = (ship: Pick<Ship, 'components'>, slot: string): Component | undefined =>
  ship.components.find((component) => component.slot === slot)

/** The best working component of a kind, or null if the ship has none that work. */
export function bestOf<K extends ComponentKind>(ship: Ship, kind: K): Component<K> | null {
  let best: Component<K> | null = null
  let bestPerformance = 0
  for (const component of componentsOf(ship, kind)) {
    const score = performance(component as Component)
    if (score > bestPerformance) [best, bestPerformance] = [component, score]
  }
  return best
}

function ownMass(component: Component): number {
  const { massKg } = component.spec
  if (component.kind === 'tank') return massKg + component.state.propellantKg
  return component.kind === 'coolant' ? massKg + component.state.waterKg : massKg
}

export const massOf = (ship: Pick<Ship, 'components'>): number =>
  ship.components.reduce((total, component) => total + ownMass(component), 0)

/** How hard the ship is to turn about each of its own axes (moment of inertia), in kg m². */
export function inertiaOf(ship: Pick<Ship, 'components'>): Vec3 {
  let mass = 0
  let balance = 0
  for (const component of ship.components) {
    mass += ownMass(component)
    balance += ownMass(component) * component.position.z
  }
  const centreZ = balance / mass
  const inertia = vec3(0, 0, 0)
  for (const component of ship.components) {
    const m = ownMass(component)
    const { position: p, size: s } = component
    const z = p.z - centreZ
    inertia.x += m * (p.y ** 2 + z ** 2 + (s.y ** 2 + s.z ** 2) / 12)
    inertia.y += m * (p.x ** 2 + z ** 2 + (s.x ** 2 + s.z ** 2) / 12)
    inertia.z += m * (p.x ** 2 + p.y ** 2 + (s.x ** 2 + s.y ** 2) / 12)
  }
  return inertia
}

/** The tank feeding a thruster, if it can still feed it. */
export function tankFor(ship: Pick<Ship, 'components'>, thruster: Component<'thruster'>): Component<'tank'> | null {
  const tank = thruster.feedSlot ? findComponent(ship, thruster.feedSlot) : undefined
  return tank?.kind === 'tank' && tank.integrity > 0 ? tank : null
}

/** Whether a thruster could give thrust if it were asked to. */
export const canThrust = (ship: Pick<Ship, 'components'>, thruster: Component<'thruster'>): boolean =>
  thruster.enabled &&
  thruster.integrity > 0 &&
  stuckThrottle(thruster) !== 0 &&
  (tankFor(ship, thruster)?.state.propellantKg ?? 0) > 0
