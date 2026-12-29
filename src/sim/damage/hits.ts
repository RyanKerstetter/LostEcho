import type { Component } from '../components/kinds.ts'
import type { Rng } from '../math/rng.ts'
import { addScaled, distance, dot, length, normalize, type Vec3 } from '../math/vec3.ts'
import { designOf, findComponent, massOf, type Ship } from '../ship.ts'
import { type DamageEntry, hurt, isInsideArmour } from './integrity.ts'

/** Something striking a ship. Guns, missiles and fragments will all describe themselves this way. */
export interface Hit {
  /** A point on its path before it reaches the ship, in the ship's own axes. */
  from: Vec3
  direction: Vec3
  /** The energy of its speed. */
  energyJ: number
  /** The energy of its explosive, which goes off just after it strikes. */
  burstJ: number
  /** Thickness of armour it can go through when it strikes square on, in millimetres. */
  penetrationMm: number
}

export interface HitReport {
  /** 'outer' means it only struck something on the outside, such as a radiator. */
  outcome: 'missed' | 'outer' | 'bounced' | 'stopped' | 'penetrated'
  damaged: DamageEntry[]
}

/** Shallower than this against the armour, a hit skips off. This is the sine of the angle, about 11 degrees. */
const BOUNCE_BELOW = 0.2
/** A hit gives up about two thirds of its energy for each stretch this long of solid components it goes through. */
const STOPPING_LENGTH_M = 2
/** Share of the energy a component absorbs that flies out as fragments, and how far they reach. */
const FRAGMENT_SHARE = 0.2
const FRAGMENT_REACH_M = 3
/** A shell bursts this far behind the first thing it touches. That is inside the ship if it gets through the armour. */
const FUSE_M = 1.5
/** The burst does nothing to components further away than this. */
const BURST_REACH_M = 4.5
/** Share of the burst that tears up the hull around it. */
const BURST_TO_HULL = 0.35
/** Share of the energy lost in armour, or in what is left of a destroyed component, that damages the hull itself. */
const ENERGY_TO_HULL = 0.3

/** What a hit does to a ship: its path through the armour and the components behind it, and then the burst. */
export function applyHit(ship: Ship, hit: Hit, rng: Rng): HitReport {
  const report = followPath(ship, hit, rng)
  if (report.outcome !== 'missed' && hit.burstJ > 0) burst(ship, hit, report, rng)
  return report
}

/** Sets off a shell's explosive. The nearer a component is to it, the more of it that component takes. */
function burst(ship: Ship, { from, direction, burstJ }: Hit, report: HitReport, rng: Rng): void {
  const path = { from, direction: normalize(direction) }
  const hullBox = crossing(path, { x: 0, y: 0, z: 0 }, designOf(ship).sizeM)
  const touched = ship.components.flatMap((component) => {
    const span = component.kind === 'hull' ? null : crossing(path, component.position, component.size)
    return span ? [span.enter] : []
  })
  const burstsAt = Math.min(...touched, hullBox?.enter ?? Infinity) + FUSE_M
  const inside = report.outcome === 'penetrated' && hullBox !== null && burstsAt >= hullBox.enter
  const centre = addScaled(path.from, path.direction, burstsAt)
  const hull = findComponent(ship, 'hull')
  if (hull) hurt(ship, hull, burstJ * BURST_TO_HULL * (inside ? 1 : 0.2), rng, report.damaged)
  // The armour keeps a burst inside from reaching what is outside, and the other way round.
  const near = ship.components.flatMap((component) => {
    if (component.kind === 'hull' || isInsideArmour(ship, component) !== inside) return []
    const gapM = gapTo(component, centre)
    return gapM < BURST_REACH_M ? [{ component, share: 1 / (1 + gapM ** 2) }] : []
  })
  const total = near.reduce((sum, { share }) => sum + share, 0)
  for (const { component, share } of near) {
    hurt(ship, component, (burstJ * (1 - BURST_TO_HULL) * share) / Math.max(1, total), rng, report.damaged)
  }
}

/** Distance from a point to the nearest part of a component. 0 when the point is inside it. */
function gapTo({ position, size }: Component, point: Vec3): number {
  const beyond = (axis: 'x' | 'y' | 'z') => Math.max(0, Math.abs(point[axis] - position[axis]) - size[axis] / 2)
  return Math.hypot(beyond('x'), beyond('y'), beyond('z'))
}

/** Follows a hit through the ship: armour first, then each component along its path until its energy is spent. */
function followPath(ship: Ship, hit: Hit, rng: Rng): HitReport {
  const path = { from: hit.from, direction: normalize(hit.direction) }
  const report: HitReport = { outcome: 'missed', damaged: [] }
  const hull = findComponent(ship, 'hull')
  const armourAt = crossing(path, { x: 0, y: 0, z: 0 }, designOf(ship).sizeM)
  const inPath = ship.components
    .flatMap((component) => {
      const span = component.kind === 'hull' ? null : crossing(path, component.position, component.size)
      return span ? [{ component, span }] : []
    })
    .sort((a, b) => a.span.enter - b.span.enter)

  let energyJ = hit.energyJ
  let throughArmour = false
  const goThroughArmour = (): boolean => {
    if (throughArmour || !armourAt) return true
    throughArmour = true
    const square = Math.abs(path.direction[armourAt.axis])
    if (square < BOUNCE_BELOW) {
      report.outcome = 'bounced'
      if (hull) hurt(ship, hull, energyJ * 0.02, rng, report.damaged)
      return false
    }
    const thickness = armourThickness(ship, path.direction, armourAt) / square
    const lostShare = Math.min(1, (thickness / hit.penetrationMm) ** 2)
    // A round too weak for the armour shatters on it, and leaves hardly a mark.
    const bite = lostShare < 1 ? 1 : 0.1 * (hit.penetrationMm / thickness) ** 2
    if (hull) hurt(ship, hull, energyJ * lostShare * bite * ENERGY_TO_HULL, rng, report.damaged)
    energyJ *= 1 - lostShare
    report.outcome = lostShare < 1 ? 'penetrated' : 'stopped'
    return lostShare < 1
  }

  for (const { component, span } of inPath) {
    if (armourAt && span.enter >= armourAt.enter && !goThroughArmour()) return report
    if (report.outcome === 'missed') report.outcome = 'outer'
    const absorbedJ = energyJ * (1 - Math.exp(-(span.exit - span.enter) / STOPPING_LENGTH_M))
    energyJ -= absorbedJ
    if (component.integrity <= 0 && throughArmour && hull) {
      hurt(ship, hull, absorbedJ * ENERGY_TO_HULL, rng, report.damaged)
      continue
    }
    hurt(ship, component, absorbedJ * (1 - FRAGMENT_SHARE), rng, report.damaged)
    if (throughArmour) scatterFragments(ship, component, absorbedJ * FRAGMENT_SHARE, rng, report.damaged)
    if (energyJ < hit.energyJ * 0.02) return report
  }
  // Whatever is left tears its way out through the far side.
  if (goThroughArmour() && throughArmour && hull) hurt(ship, hull, energyJ * ENERGY_TO_HULL, rng, report.damaged)
  return report
}

function scatterFragments(ship: Ship, source: Component, energyJ: number, rng: Rng, damaged: DamageEntry[]): void {
  const near = ship.components.filter(
    (other) =>
      other !== source && other.kind !== 'hull' && distance(other.position, source.position) < FRAGMENT_REACH_M,
  )
  for (const other of near) hurt(ship, other, energyJ / near.length, rng, damaged)
}

function armourThickness(ship: Ship, direction: Vec3, { axis }: Crossing): number {
  const { armourMm } = designOf(ship)
  if (axis !== 'z') return armourMm.side
  return direction.z > 0 ? armourMm.front : armourMm.rear
}

interface Crossing {
  /** Distance along the path where it enters and leaves the box. */
  enter: number
  exit: number
  /** Which pair of faces it came in through. */
  axis: 'x' | 'y' | 'z'
}

/** Where a straight path goes through a box, or null if it misses. */
function crossing(path: { from: Vec3; direction: Vec3 }, centre: Vec3, size: Vec3): Crossing | null {
  let enter = -Infinity
  let exit = Infinity
  let axis: Crossing['axis'] = 'x'
  for (const side of ['x', 'y', 'z'] as const) {
    const start = path.from[side] - centre[side]
    const speed = path.direction[side]
    const half = size[side] / 2
    if (Math.abs(speed) < 1e-9) {
      if (Math.abs(start) > half) return null
      continue
    }
    const a = (-half - start) / speed
    const b = (half - start) / speed
    if (Math.min(a, b) > enter) [enter, axis] = [Math.min(a, b), side]
    exit = Math.min(exit, Math.max(a, b))
  }
  return exit > Math.max(enter, 0) ? { enter: Math.max(enter, 0), exit, axis } : null
}

/** Below this speed, touching a rock does no harm. */
export const SAFE_TOUCH_MPS = 2

/** Damage from running into something solid. `towards` points from the ship to what it hit, in the ship's own axes. */
export function applyCrash(ship: Ship, speedMps: number, towards: Vec3, rng: Rng): DamageEntry[] {
  const damaged: DamageEntry[] = []
  if (speedMps <= SAFE_TOUCH_MPS) return damaged
  const energyJ = 0.5 * massOf(ship) * speedMps ** 2
  const hull = findComponent(ship, 'hull')
  const inside = ship.components.filter((component) => component !== hull)
  // The end that struck takes the worst of it.
  const depth = (component: Component) => dot(component.position, towards)
  const deepest = Math.max(...inside.map(depth))
  const weights = inside.map((component) => Math.exp((depth(component) - deepest) / 5))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (hull) hurt(ship, hull, energyJ / 2, rng, damaged)
  inside.forEach((component, i) => hurt(ship, component, ((energyJ / 2) * weights[i]) / totalWeight, rng, damaged))
  return damaged
}

/** A hit from a random direction, aimed somewhere at the ship. Used to try out the damage system without any guns. */
export function randomHit(ship: Ship, rng: Rng): Hit {
  const { sizeM } = designOf(ship)
  const target = {
    x: (rng.next() - 0.5) * sizeM.x * 0.8,
    y: (rng.next() - 0.5) * sizeM.y * 0.8,
    z: (rng.next() - 0.5) * sizeM.z * 0.9,
  }
  const direction = rng.direction()
  return {
    from: addScaled(target, direction, -(length(sizeM) + 10)),
    direction,
    // A 40 mm shell: about a kilogram at 1.5 km/s, plus its explosive filling.
    energyJ: rng.range(0.8e6, 1.4e6),
    burstJ: 1.2e6,
    penetrationMm: 90,
  }
}
