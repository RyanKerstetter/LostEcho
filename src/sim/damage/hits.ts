import type { Body, Component } from '../components/kinds.ts'
import type { Rng } from '../math/rng.ts'
import { addScaled, distance, dot, normalize, scale, sub, type Vec3 } from '../math/vec3.ts'
import { findComponent, massOf, type Ship } from '../ship.ts'
import { SLAG, slagOf, tilesOf, wallAt } from '../ships/blueprint.ts'
import { axisOf, crossTiles, placeOf, type Side, TILE_M } from '../ships/tiles.ts'
import { bodiesOf, type DamageEntry, hurt } from './integrity.ts'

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
/** A hit with less than this share of its energy left is spent. */
const SPENT_BELOW = 0.02
/** Share of the energy a component absorbs that flies out as fragments, and how far they reach. */
const FRAGMENT_SHARE = 0.2
const FRAGMENT_REACH_M = 3
/** A shell bursts this far behind the first thing it touches. That is inside the ship if it gets through the armour. */
const FUSE_M = 1.5
/** The burst does nothing to components further away than this. */
const BURST_REACH_M = 4.5
/** What still reaches a component when there is an armour block between it and the burst. */
const BEHIND_BLOCK = 0.1
/** Share of the burst that tears up the hull around it. */
const BURST_TO_HULL = 0.35
/** Share of the energy lost in armour, or in what is left of a destroyed component, that damages the hull itself. */
const ENERGY_TO_HULL = 0.3
/** The same for slag, which crumbles where it is hit and holds the rest. */
const SLAG_TO_HULL = 0.1

interface Path {
  from: Vec3
  direction: Vec3
}

/** What a hit does to a ship: its path through the armour and the components behind it, and then the burst. */
export function applyHit(ship: Ship, hit: Hit, rng: Rng): HitReport {
  const path = { from: hit.from, direction: normalize(hit.direction) }
  const { report, burstsAt } = followPath(ship, path, hit, rng)
  if (burstsAt && hit.burstJ > 0) burst(ship, burstsAt, hit.burstJ * burstsAt.share, report, rng)
  if (ship.safe && report.outcome === 'penetrated') report.outcome = 'stopped'
  return report
}

interface BurstPoint {
  centre: Vec3
  /** Behind the walls of the hull. */
  inside: boolean
  /** How much of the shell is still whole by then, from 0 to 1. Armour that doesn't stop it still breaks it up. */
  share: number
}

/** Sets off a shell's explosive. The nearer a component is to it, the more of it that component takes. */
function burst(ship: Ship, { centre, inside }: BurstPoint, burstJ: number, report: HitReport, rng: Rng): void {
  const hull = findComponent(ship, 'hull')
  const blocks = ship.components.filter(({ kind, integrity }) => kind === 'armour' && integrity > 0)
  if (hull) hurt(ship, hull, burstJ * BURST_TO_HULL * (inside ? 1 : 0.2), rng, report.damaged)
  // The walls keep a burst inside from reaching what is outside, and the other way round.
  const near = ship.components.flatMap((component) => {
    if (component.kind === 'hull') return []
    const [body] = bodiesOf(component)
      .filter((one) => one.inside === inside)
      .sort((a, b) => gapTo(a, centre) - gapTo(b, centre))
    const gapM = body ? gapTo(body, centre) : Infinity
    if (gapM >= BURST_REACH_M) return []
    const covered =
      isBehindSlag(ship, centre, body.position) ||
      blocks.some((block) => block !== component && isBetween(block, centre, body.position))
    return [{ component, share: (covered ? BEHIND_BLOCK : 1) / (1 + gapM ** 2) }]
  })
  const total = near.reduce((sum, { share }) => sum + share, 0)
  for (const { component, share } of near) {
    hurt(ship, component, (burstJ * (1 - BURST_TO_HULL) * share) / Math.max(1, total), rng, report.damaged)
  }
}

/** Distance from a point to the nearest part of something. 0 when the point is inside it. */
function gapTo({ position, size }: Body, point: Vec3): number {
  const beyond = (axis: 'x' | 'y' | 'z') => Math.max(0, Math.abs(point[axis] - position[axis]) - size[axis] / 2)
  return Math.hypot(beyond('x'), beyond('y'), beyond('z'))
}

function isBetween(block: Component, from: Vec3, to: Vec3): boolean {
  const gapM = distance(from, to)
  if (gapM === 0) return false
  const span = crossing({ from, direction: scale(sub(to, from), 1 / gapM) }, block.position, block.size)
  return span !== null && span.enter < gapM
}

/** Whether a straight line goes through more than a little slag. */
function isBehindSlag({ design }: Ship, from: Vec3, to: Vec3): boolean {
  const slag = slagOf(design.hull)
  const gap = distance(from, to) / TILE_M
  if (slag.size === 0 || gap === 0) return false
  const start = scale(sub(from, design.hull.originM), 1 / TILE_M)
  const direction = scale(sub(to, from), 1 / (gap * TILE_M))
  return crossTiles(slag, start, direction).some(({ enter, exit }) => Math.min(exit, gap) - enter > 0.1)
}

/** Something on a hit's way through a ship: a component, a wall of the hull, or a block of slag. */
type Obstacle = { at: number } & (
  | { type: 'component'; component: Component; body: Body & { inside: boolean }; lengthM: number }
  /** `until` is where it would come out of the hull again. */
  | { type: 'wall'; goingIn: boolean; tile: number; side: Side; until: number }
  | { type: 'slag'; lengthM: number; until: number }
)

/** Everything on a path, in the order it comes to it. */
function obstaclesOn(ship: Ship, path: Path): Obstacle[] {
  const { hull } = ship.design
  const inTiles = scale(sub(path.from, hull.originM), 1 / TILE_M)
  const stretches = crossTiles(tilesOf(hull), inTiles, path.direction)
  const slag = crossTiles(slagOf(hull), inTiles, path.direction).map(({ enter, exit }): Obstacle => {
    const around = stretches.find((stretch) => stretch.exit >= exit)
    return {
      type: 'slag',
      at: enter * TILE_M,
      lengthM: (exit - enter) * TILE_M,
      until: (around?.exit ?? exit) * TILE_M,
    }
  })
  const walls = stretches.flatMap((stretch): Obstacle[] => {
    // A wall comes just before whatever stands against it.
    const [enter, exit] = [stretch.enter * TILE_M - 0.001, stretch.exit * TILE_M - 0.001]
    return [
      { type: 'wall', goingIn: true, at: enter, tile: stretch.tile, side: stretch.side, until: exit },
      { type: 'wall', goingIn: false, at: exit, tile: stretch.lastTile, side: stretch.lastSide, until: exit },
    ]
  })
  const components = ship.components.flatMap((component): Obstacle[] =>
    component.kind === 'hull'
      ? []
      : bodiesOf(component).flatMap((body): Obstacle[] => {
          const span = crossing(path, body.position, body.size)
          return span ? [{ type: 'component', at: span.enter, component, body, lengthM: span.exit - span.enter }] : []
        }),
  )
  return [...components, ...slag, ...walls].sort((a, b) => a.at - b.at)
}

/** Follows a hit through the ship, from one wall or component to the next, until its energy is spent. */
function followPath(ship: Ship, path: Path, hit: Hit, rng: Rng): { report: HitReport; burstsAt: BurstPoint | null } {
  const report: HitReport = { outcome: 'missed', damaged: [] }
  const obstacles = obstaclesOn(ship, path)
  if (obstacles.length === 0) return { report, burstsAt: null }
  const hull = findComponent(ship, 'hull')
  const tearHull = (energyJ: number, share = ENERGY_TO_HULL) => {
    if (hull) hurt(ship, hull, energyJ * share, rng, report.damaged)
  }
  /** The stretches inside the hull that it has got into. */
  const inside: { from: number; until: number }[] = []

  let energyJ = hit.energyJ
  let stoppedAt = Infinity
  /** The shell sets itself off here, unless something stops it before that. */
  const fuseAt = obstacles[0].at + FUSE_M
  let whole = 1
  const breakUp = (at: number, thicknessMm: number, penetrationMm: number) => {
    if (at < fuseAt) whole *= Math.max(0, 1 - thicknessMm / penetrationMm)
  }
  const stopAt = (at: number) => {
    stoppedAt = at
    energyJ = 0
  }
  /** It meets armour that is this thick on its way in. What it loses there is lost to the hull, for this share. */
  const strike = (at: number, thicknessMm: number, penetrationMm: number, until: number, toHull: number) => {
    const lostShare = Math.min(1, (thicknessMm / penetrationMm) ** 2)
    // A round too weak for the armour shatters on it, and leaves hardly a mark.
    const bite = lostShare < 1 ? 1 : 0.1 * (penetrationMm / thicknessMm) ** 2
    tearHull(energyJ * lostShare * bite, toHull)
    energyJ *= 1 - lostShare
    if (lostShare < 1) {
      report.outcome = 'penetrated'
      breakUp(at, thicknessMm, penetrationMm)
      inside.push({ from: at, until })
    } else {
      if (inside.length === 0) report.outcome = 'stopped'
      stopAt(at)
    }
  }
  for (const obstacle of obstacles) {
    // It loses its force along with its energy.
    const penetrationMm = hit.penetrationMm * Math.sqrt(energyJ / hit.energyJ)
    if (obstacle.type === 'wall') {
      const square = Math.abs(Object.values(path.direction)[axisOf(obstacle.side)])
      const thicknessMm = wallAt(ship.design.hull, obstacle.tile, obstacle.side) / Math.max(square, 0.01)
      if (!obstacle.goingIn) {
        const lostShare = Math.min(1, (thicknessMm / penetrationMm) ** 2)
        // Whatever is left tears its way out through the far side.
        tearHull(energyJ)
        energyJ *= 1 - Math.max(ENERGY_TO_HULL, lostShare)
        if (lostShare === 1) stopAt(obstacle.at)
      } else if (inside.length === 0 && square < BOUNCE_BELOW) {
        report.outcome = 'bounced'
        if (hull) hurt(ship, hull, energyJ * 0.02, rng, report.damaged)
        stopAt(obstacle.at)
      } else if (tilesOf(ship.design.hull).get(obstacle.tile) !== 'slag') {
        strike(obstacle.at, thicknessMm, penetrationMm, obstacle.until, ENERGY_TO_HULL)
      }
    } else if (obstacle.type === 'slag') {
      const thicknessMm = (SLAG.stopsMm * obstacle.lengthM) / TILE_M
      strike(obstacle.at, thicknessMm, penetrationMm, obstacle.until, SLAG_TO_HULL)
    } else {
      if (report.outcome === 'missed') report.outcome = 'outer'
      const { component, lengthM } = obstacle
      const lostJ = goThrough(ship, obstacle, energyJ, penetrationMm, rng, report.damaged)
      if (component.kind === 'armour' && lostJ < energyJ)
        breakUp(obstacle.at, (component.spec.thicknessMm * lengthM) / TILE_M, penetrationMm)
      energyJ -= lostJ
      // An armour block stops it at its face. Anything softer, somewhere inside.
      if (energyJ < hit.energyJ * SPENT_BELOW) stopAt(obstacle.at + (component.kind === 'armour' ? 0 : lengthM))
    }
    if (energyJ <= 0) break
  }

  const burstM = Math.min(fuseAt, stoppedAt)
  return {
    report,
    burstsAt: {
      centre: addScaled(path.from, path.direction, burstM),
      inside: inside.some(({ from, until }) => burstM >= from && burstM <= until),
      share: whole,
    },
  }
}

/** A hit going through a component. Gives back the energy that it loses there. */
function goThrough(
  ship: Ship,
  { component, body, lengthM }: Extract<Obstacle, { type: 'component' }>,
  energyJ: number,
  penetrationMm: number,
  rng: Rng,
  damaged: DamageEntry[],
): number {
  if (component.kind === 'armour' && component.integrity > 0) {
    const thicknessMm = (component.spec.thicknessMm * lengthM) / TILE_M
    const lostJ = energyJ * Math.min(1, (thicknessMm / penetrationMm) ** 2)
    hurt(ship, component, lostJ, rng, damaged)
    return lostJ
  }
  const absorbedJ = energyJ * (1 - Math.exp(-lengthM / STOPPING_LENGTH_M))
  if (component.integrity <= 0) {
    // There is only wreckage left, so the hull around it takes the force.
    const hull = findComponent(ship, 'hull')
    if (body.inside && hull) hurt(ship, hull, absorbedJ * ENERGY_TO_HULL, rng, damaged)
    return absorbedJ
  }
  hurt(ship, component, absorbedJ * (1 - FRAGMENT_SHARE), rng, damaged)
  if (body.inside) scatterFragments(ship, component, body, absorbedJ * FRAGMENT_SHARE, rng, damaged)
  return absorbedJ
}

function scatterFragments(
  ship: Ship,
  source: Component,
  { position }: Body,
  energyJ: number,
  rng: Rng,
  damaged: DamageEntry[],
): void {
  const near = ship.components.filter(
    (other) =>
      other !== source &&
      other.kind !== 'hull' &&
      bodiesOf(other).some((body) => body.inside && distance(body.position, position) < FRAGMENT_REACH_M),
  )
  for (const other of near) hurt(ship, other, energyJ / near.length, rng, damaged)
}

/** Where a straight path goes through a box: how far along it goes in and comes out. Null if it misses. */
function crossing(path: Path, centre: Vec3, size: Vec3): { enter: number; exit: number } | null {
  let enter = 0
  let exit = Infinity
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
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  return exit > enter ? { enter, exit } : null
}

/** Below this speed, touching a rock does no harm. */
export const SAFE_TOUCH_MPS = 2

/** Damage from running into something solid. `towards` points from the ship to what it hit, in the ship's own axes. */
export function applyCrash(ship: Ship, speedMps: number, towards: Vec3, rng: Rng): DamageEntry[] {
  const damaged: DamageEntry[] = []
  if (speedMps <= SAFE_TOUCH_MPS) return damaged
  const energyJ = 0.5 * massOf(ship) * speedMps ** 2
  const hull = findComponent(ship, 'hull')
  const others = ship.components.filter((component) => component !== hull)
  // The end that struck takes the worst of it.
  const depth = (component: Component) => dot(component.position, towards)
  const deepest = Math.max(...others.map(depth))
  const weights = others.map((component) => Math.exp((depth(component) - deepest) / 5))
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (hull) hurt(ship, hull, energyJ / 2, rng, damaged)
  others.forEach((component, i) => hurt(ship, component, ((energyJ / 2) * weights[i]) / totalWeight, rng, damaged))
  return damaged
}

/** A hit from a random direction, aimed somewhere at the ship. Used to try out the damage system without any guns. */
export function randomHit(ship: Ship, rng: Rng): Hit {
  const { hull, radiusM } = ship.design
  const tiles = [...tilesOf(hull).keys()]
  const [x, y, z] = placeOf(tiles[Math.floor(rng.next() * tiles.length)])
  const target = addScaled(hull.originM, { x: x + rng.next(), y: y + rng.next(), z: z + rng.next() }, TILE_M)
  const direction = rng.direction()
  return {
    from: addScaled(target, direction, -2 * radiusM - 10),
    direction,
    // A 40 mm shell: about a kilogram at 1.5 km/s, plus its explosive filling.
    energyJ: rng.range(0.8e6, 1.4e6),
    burstJ: 1.2e6,
    penetrationMm: 90,
  }
}
