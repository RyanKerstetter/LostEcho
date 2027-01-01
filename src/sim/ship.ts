import { performance, stuckThrottle } from './components/condition.ts'
import { behaviourOf, type Component, type ComponentKind, type GunKind, isGun } from './components/kinds.ts'
import { getPart } from './components/parts.ts'
import { FORWARD, IDENTITY, type Quat, rotate } from './math/quat.ts'
import { addScaled, type Vec3, vec3 } from './math/vec3.ts'
import type { CoolantLine } from './ships/blueprint.ts'
import type { ShipDesign, Slot } from './ships/designs.ts'
import { TILE_M } from './ships/tiles.ts'
import { cargoMassKg, loadAmmo } from './systems/cargo.ts'
import type { Docking } from './systems/docking.ts'
import { settleHeat } from './systems/heat.ts'
import type { Job } from './systems/industry.ts'

export type { Component }

/** Whoever ships belong to. A battle has teams 0 and 1. In the belt every player is a team of their own. */
export type TeamId = number

/** What the gyros keep the nose pointed at. */
export type Pointing = 'manual' | 'prograde' | 'retrograde' | 'waypoint' | 'target' | 'rock' | 'sun'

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

/** What a ship has in electricity, and what it does with it. */
export interface PowerState {
  availableW: number
  usedW: number
  batteryJ: number
  batteryMaxJ: number
  /** What its reactors and panels could give, and what it could use, if there were enough. */
  ownW: number
  wantedW: number
  /** What comes through the cable of its dock, or goes out if it is below 0. */
  cableW: number
}

export interface Ship {
  id: number
  team: TeamId
  /** Counts from 1, as the player sees it. */
  number: number
  design: ShipDesign
  position: Vec3
  velocity: Vec3
  /** Acceleration over the last tick, so the screen can predict smoothly between updates. */
  acceleration: Vec3
  orientation: Quat
  /** Turn rate about the world's axes, in radians per second. */
  angularVelocity: Vec3
  components: Component[]
  power: PowerState
  /** There is a rock between it and the sun. */
  inShadow: boolean
  nav: Navigation
  /** The signal picked as this ship's target, such as 'S04'. The lock radar and the guns point at it. */
  targetId: string | null
  /** The asteroid that its mining lasers are locked on. */
  mining: { rockId: string; position: Vec3 } | null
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
  /** Nothing can damage it. */
  safe: boolean
  /** The cable to another ship or a station, if it has one. */
  docked: Docking | null
  /** What its machines have to do, in this order. */
  jobs: Job[]
}

/** Stations are built and work like ships, only that they never move. */
export const isStation = ({ design }: Pick<Ship, 'design'>): boolean => design.station

export interface NewShip {
  id: number
  team: TeamId
  number: number
  design: ShipDesign
  position: Vec3
  orientation?: Quat
}

const fresh = { integrity: 1, temperatureK: 0, tripped: false, energized: true, powerUsedW: 0, leaksFrom: null }

/** A new component in its slot. */
export function installPart(slot: Slot, lines: readonly CoolantLine[] = []): Component {
  const part = getPart(slot.part)
  return {
    ...fresh,
    kind: part.kind,
    spec: part,
    state: behaviourOf(part).newState(part),
    slot: slot.id,
    label: slot.label,
    position: slot.position,
    size: slot.size,
    inside: slot.inside,
    outwards: slot.outwards,
    roots: slot.roots,
    feedSlot: slot.feedSlot,
    lines: lines.filter(({ parts }) => parts.includes(slot.id)),
    facing: slot.facing,
    priority: slot.priority,
    enabled: slot.startsOn,
    faults: [],
  } as Component
}

/** Every component of a design, as new. */
function install({ station, hull, slots, lines, start }: ShipDesign): Component[] {
  const { spec, centreM } = hull
  const components = slots.map((slot) => installPart(slot, lines))
  loadAmmo({ components }, start.ammo)
  for (const component of components) {
    if (component.kind === 'radiator') component.state.deployed = start.radiatorsOut
    // A station makes its own fuel.
    if (component.kind === 'tank' && station) component.state.propellantKg = 0
    if (component.kind === 'regulator')
      for (const { valve, open } of lines)
        if (valve?.block === component.slot) component.state.valves[valve.number - 1].open = open
  }
  const [x, y, z] = spec.tiles
  const frame: Component<'hull'> = {
    ...fresh,
    roots: [],
    kind: 'hull',
    spec,
    state: {},
    slot: 'hull',
    label: spec.label,
    position: centreM,
    size: vec3(x * TILE_M, y * TILE_M, z * TILE_M),
    inside: false,
    outwards: null,
    feedSlot: null,
    lines: [],
    facing: FORWARD,
    priority: 0,
    enabled: true,
    faults: [],
  }
  return [frame, ...components]
}

/** A new ship, warmed up and ready to go. */
export function createShip(newShip: NewShip): Ship {
  const ship = assembleShip(newShip)
  settleHeat(ship)
  return ship
}

/** A new ship, stone cold. That is good enough for one that is only looked at. */
export function assembleShip({ id, team, number, design, position, orientation = IDENTITY }: NewShip): Ship {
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
    components: install(design),
    power: { availableW: 0, usedW: 0, batteryJ: 0, batteryMaxJ: 0, ownW: 0, wantedW: 0, cableW: 0 },
    inShadow: false,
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
    mining: null,
    lockWarningS: null,
    weaponsFree: { ...design.start.weaponsFree },
    fireFromM: { ...design.start.fireFromM },
    lastHit: null,
    destroyed: false,
    safe: false,
    docked: null,
    jobs: [],
  }
  for (const component of ship.components) {
    if (isGun(component)) component.state.aim = rotate(orientation, component.facing)
  }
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
  if (component.kind === 'cargo') return massKg + cargoMassKg(component)
  return component.kind === 'coolant' ? massKg + component.state.waterKg : massKg
}

export const massOf = (ship: Pick<Ship, 'components'>): number =>
  ship.components.reduce((total, component) => total + ownMass(component), 0)

/** How hard the ship is to turn about each of its own axes (moment of inertia), in kg m². */
export function inertiaOf(ship: Pick<Ship, 'components'>): Vec3 {
  let mass = 0
  let balance = vec3(0, 0, 0)
  for (const component of ship.components) {
    mass += ownMass(component)
    balance = addScaled(balance, component.position, ownMass(component))
  }
  const inertia = vec3(0, 0, 0)
  for (const component of ship.components) {
    const m = ownMass(component)
    const p = addScaled(component.position, balance, -1 / mass)
    const s = component.size
    inertia.x += m * (p.y ** 2 + p.z ** 2 + (s.y ** 2 + s.z ** 2) / 12)
    inertia.y += m * (p.x ** 2 + p.z ** 2 + (s.x ** 2 + s.z ** 2) / 12)
    inertia.z += m * (p.x ** 2 + p.y ** 2 + (s.x ** 2 + s.y ** 2) / 12)
  }
  return inertia
}

/** The tank feeding a thruster: its own, or the fullest of the others once that is empty. Null if there is no fuel left. */
export function tankFor(ship: Pick<Ship, 'components'>, thruster: Component<'thruster'>): Component<'tank'> | null {
  let fullest: Component<'tank'> | null = null
  for (const tank of ship.components) {
    if (tank.kind !== 'tank' || tank.integrity <= 0 || tank.state.propellantKg <= 0) continue
    if (tank.slot === thruster.feedSlot) return tank
    if (!fullest || tank.state.propellantKg > fullest.state.propellantKg) fullest = tank
  }
  return fullest
}

/** Whether a thruster could give thrust if it were asked to. */
export const canThrust = (ship: Pick<Ship, 'components'>, thruster: Component<'thruster'>): boolean =>
  thruster.enabled && thruster.integrity > 0 && stuckThrottle(thruster) !== 0 && tankFor(ship, thruster) !== null
