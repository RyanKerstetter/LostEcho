import { getPart } from '../components/parts.ts'
import { goesOn, hardpointBoxes, type Hull, type Layout, thrusterBox, tilesOf } from './blueprint.ts'
import {
  ALL_SIDES,
  axisOf,
  type Box,
  boxTiles,
  placeOf,
  type Side,
  SIDES,
  tileKey,
  TILE_M,
  type Tiles,
} from './tiles.ts'

/**
 * How big a ship looks to a radar, which is up to its shape. A flat wall throws the pulse straight back to whoever sent it, if it
 * faces them. A slope throws it aside, so a nose that gets narrower sends back only a little.
 */

/** The share that comes back from a wall that faces the radar, on top of the share that any surface sends back. */
const FLAT_SHARE = 0.44
const ANY_SHARE = 0.04

/** How big a ship looks to a radar from each side, in square metres. */
export type Echo = Readonly<Record<Side, number>>

/** What a hull sends back to each side, with everything that stands on it, such as engines and turrets. Those have few flat walls. */
export function echoOf(tiles: Tiles, gear: readonly Box[]): Echo {
  const outside = gear.flatMap(boxTiles).map(tileKey)
  const echo = {} as Record<Side, number>
  for (const side of ALL_SIDES) echo[side] = seenFrom(tiles, outside, side) * TILE_M ** 2
  return echo
}

function seenFrom(tiles: Tiles, outside: readonly number[], side: Side): number {
  const axis = axisOf(side)
  const way = SIDES[side][axis]
  const [across, up] = [0, 1, 2].filter((other) => other !== axis).map((other) => stepAlong(other))
  /** The name of the line of sight that a tile is on. */
  const lineOf = (key: number) => key - placeOf(key)[axis] * stepAlong(axis)
  /** How near the first tile on each line of sight is. */
  const near = new Map<number, number>()
  for (const key of tiles.keys()) {
    const line = lineOf(key)
    near.set(line, Math.max(near.get(line) ?? -Infinity, placeOf(key)[axis] * way))
  }
  /** How much further back the surface is one tile further on. */
  const slope = (line: number, step: number): number => {
    const [before, here, after] = [near.get(line - step), near.get(line)!, near.get(line + step)]
    if (before !== undefined && after !== undefined) return (after - before) / 2
    return after !== undefined ? after - here : before !== undefined ? here - before : 0
  }
  let shares = 0
  for (const line of near.keys()) {
    /** The square of the cosine of the angle between the surface and one that faces the radar. */
    const facing = 1 / (1 + slope(line, across) ** 2 + slope(line, up) ** 2)
    shares += ANY_SHARE + FLAT_SHARE * facing ** 2
  }
  const more = new Set(outside.map(lineOf).filter((line) => !near.has(line)))
  return shares + more.size * ANY_SHARE
}
const stepAlong = (axis: number): number =>
  tileKey([axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0]) - tileKey([0, 0, 0])

const known = new WeakMap<Hull, { mounts: Layout['mounts']; echo: Echo }>()
const NO_MOUNTS: Layout['mounts'] = []

/** The echo of a ship: of its hull, its engines and whatever is on its hardpoints. */
export function shipEcho(hull: Hull, mounts: Layout['mounts'] = NO_MOUNTS): Echo {
  const last = known.get(hull)
  if (last?.mounts === mounts) return last.echo
  const gear = [
    ...hull.thrusters.map(thrusterBox),
    ...mounts.flatMap(({ hardpoint, part }) => {
      const under = hull.hardpoints.find(({ id }) => id === hardpoint)
      // Radiators and solar panels can be folded, and are thin.
      return under && !getPart(part).reachesM ? [hardpointBoxes({ ...under, size: goesOn(getPart(part)) }).space] : []
    }),
  ]
  const echo = echoOf(tilesOf(hull), gear)
  known.set(hull, { mounts, echo })
  return echo
}
