import { add as addVec, cross, dot, length, scale, sub, type Vec3 } from '../../sim/math/vec3.ts'
import { type Box, crossTiles, type Side, sideAlong, type Tiles } from '../../sim/ships/tiles.ts'

/** What the pointer points at. Everything here is in tiles. */

/** The line of sight through a place on the screen. Its direction has a length of 1. */
export interface Ray {
  from: Vec3
  direction: Vec3
}

/** Across, up, or along the ship. */
export type Axis = 0 | 1 | 2
/** The keys that turn something around X, Y and Z. In the editor X is across, Y forwards and Z up. */
export const TURN_KEYS: Readonly<Record<string, Axis>> = { j: 0, k: 2, l: 1 }

export interface Hit {
  distance: number
  /** The side that is seen, and the exact place on it. */
  side: Side
  point: Vec3
}

/** A place on the outside of some tiles. */
export interface Spot {
  tile: number
  side: Side
  point: Vec3
}

export const toArray = ({ x, y, z }: Vec3): [number, number, number] => [x, y, z]

export const pointAt = ({ from, direction }: Ray, distance: number): Vec3 => addVec(from, scale(direction, distance))

export function pickTile(tiles: Tiles, ray: Ray): (Hit & Spot) | null {
  const [first] = crossTiles(tiles, ray.from, ray.direction)
  if (!first) return null
  return { tile: first.tile, side: first.side, distance: first.enter, point: pointAt(ray, first.enter) }
}

export function pickBox({ min, size }: Box, ray: Ray): Hit | null {
  const { from, direction } = ray
  const [start, speed] = [toArray(from), toArray(direction)]
  let enter = 0
  let exit = Infinity
  let side: Side | null = null
  for (const axis of [0, 1, 2] as const) {
    const [low, high] = [min[axis], min[axis] + size[axis]]
    if (Math.abs(speed[axis]) < 1e-12) {
      if (start[axis] < low || start[axis] > high) return null
      continue
    }
    const [a, b] = [(low - start[axis]) / speed[axis], (high - start[axis]) / speed[axis]]
    if (Math.min(a, b) > enter) [enter, side] = [Math.min(a, b), sideAlong(axis, speed[axis] < 0)]
    exit = Math.min(exit, Math.max(a, b))
  }
  return side && enter < exit ? { distance: enter, side, point: pointAt(ray, enter) } : null
}

/** Where the line of sight goes through a plane across one of the axes. */
export function onPlane(ray: Ray, axis: Axis, height: number): Vec3 | null {
  const [start, speed] = [toArray(ray.from)[axis], toArray(ray.direction)[axis]]
  const distance = (height - start) / speed
  return Math.abs(speed) > 1e-6 && distance > 0 ? pointAt(ray, distance) : null
}

/** How far the pointer is along an axis through a point: the place on it that is nearest to the line of sight. */
export function alongAxis({ from, direction }: Ray, point: Vec3, axis: Axis): number | null {
  const way: Vec3 = { x: axis === 0 ? 1 : 0, y: axis === 1 ? 1 : 0, z: axis === 2 ? 1 : 0 }
  const across = cross(way, direction)
  const size = length(across)
  if (size < 0.05) return null
  return dot(cross(sub(from, point), direction), across) / size ** 2
}
