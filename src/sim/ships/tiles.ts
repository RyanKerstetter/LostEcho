import type { Vec3 } from '../math/vec3.ts'

/**
 * Ships are built on a grid of cubes. A tile is one of them. Everything in this file counts in tiles: the tile [2, 0, -3] fills
 * the space from 2 to 3 across, from 0 to 1 up, and from -3 to -2 along. The nose points along -z, up is +y and right is +x.
 */

/** Ships are built from cubes this big, in metres. */
export const TILE_M = 1.2

export type TileAt = readonly [x: number, y: number, z: number]

/** The thickness of a wall in millimetres, or null for the same as the rest of the hull. */
export type Wall = number | null
/**
 * The walls of a tile: one thickness for all of them, or one for each side, in the order of ALL_SIDES. A tile of slag is solid
 * armour, so it has no walls, and there is no room for anything in it.
 */
export type Walls = Wall | readonly Wall[] | 'slag'
/** Tiles by their key, with their walls. */
export type Tiles = ReadonlyMap<number, Walls>

export type Side = 'left' | 'right' | 'bottom' | 'top' | 'front' | 'back'

/** The way out of a tile through each of its sides. */
export const SIDES: Readonly<Record<Side, TileAt>> = {
  left: [-1, 0, 0],
  right: [1, 0, 0],
  bottom: [0, -1, 0],
  top: [0, 1, 0],
  front: [0, 0, -1],
  back: [0, 0, 1],
}
export const ALL_SIDES = Object.keys(SIDES) as Side[]

/** The side that looks along an axis (0, 1 or 2), towards higher numbers or lower ones. */
export const sideAlong = (axis: number, up: boolean): Side => ALL_SIDES[2 * axis + (up ? 1 : 0)]
/** The axis that a side looks along. */
export const axisOf = (side: Side): 0 | 1 | 2 => (ALL_SIDES.indexOf(side) >> 1) as 0 | 1 | 2
export const oppositeOf = (side: Side): Side => ALL_SIDES[ALL_SIDES.indexOf(side) ^ 1]

const isOnEach = (walls: Walls): walls is readonly Wall[] => typeof walls === 'object' && walls !== null

/** How thick the wall on one side of a tile is. `usualMm` is what the rest of the hull has. */
export const wallOn = (walls: Walls, side: Side, usualMm: number): number =>
  walls === 'slag' ? 0 : (ownWall(walls, side) ?? usualMm)

const wallsFrom = (wallOf: (side: Side) => Wall): Walls => {
  const each = ALL_SIDES.map(wallOf)
  return each.every((wall) => wall === each[0]) ? each[0] : each
}
const ownWall = (walls: Exclude<Walls, 'slag'>, side: Side): Wall =>
  isOnEach(walls) ? walls[ALL_SIDES.indexOf(side)] : walls

/** The same walls with another one on this side. */
export const withWall = (walls: Walls, side: Side, wall: Wall): Walls =>
  walls === 'slag' ? walls : wallsFrom((other) => (other === side ? wall : ownWall(walls, other)))

/** The walls after a tile was turned or mirrored. `to` says where each side goes. */
export const mapWalls = (walls: Walls, to: (side: Side) => Side): Walls =>
  isOnEach(walls)
    ? wallsFrom((side) =>
        ownWall(
          walls,
          ALL_SIDES.find((from) => to(from) === side)!,
        ),
      )
    : walls

/** Tiles can be up to 64 away from the middle. */
const HALF = 64
const BITS = 7

/** One number for a tile's place, because looking up numbers is quick. */
export const tileKey = ([x, y, z]: TileAt): number => ((x + HALF) << (2 * BITS)) | ((y + HALF) << BITS) | (z + HALF)
export const placeOf = (key: number): TileAt => {
  const mask = 2 * HALF - 1
  return [(key >> (2 * BITS)) - HALF, ((key >> BITS) & mask) - HALF, (key & mask) - HALF]
}
/** What to add to a tile's key to get the key of its neighbour on each side. */
export const STEP: Readonly<Record<Side, number>> = {
  left: -(1 << (2 * BITS)),
  right: 1 << (2 * BITS),
  bottom: -(1 << BITS),
  top: 1 << BITS,
  front: -1,
  back: 1,
}

/** One number for one side of a tile. */
export const faceKey = (tile: number, side: Side): number => tile * ALL_SIDES.length + ALL_SIDES.indexOf(side)
export const tileOfFace = (face: number): number => Math.floor(face / ALL_SIDES.length)
export const sideOfFace = (face: number): Side => ALL_SIDES[face % ALL_SIDES.length]
/** All the sides of some tiles. */
export const facesOf = (tiles: Iterable<number>): Set<number> =>
  new Set([...tiles].flatMap((tile) => ALL_SIDES.map((side) => faceKey(tile, side))))

export const add = (a: TileAt, b: TileAt, times = 1): TileAt => [
  a[0] + b[0] * times,
  a[1] + b[1] * times,
  a[2] + b[2] * times,
]

/** Tiles in a line along the ship: the first, how many there are, and their walls if they have their own. */
export type TileRow =
  | readonly [x: number, y: number, z: number, count: number]
  | readonly [x: number, y: number, z: number, count: number, walls: Exclude<Walls, null>]

/** The tiles as they are saved. */
export function toRows(tiles: Tiles): TileRow[] {
  const rows: { x: number; y: number; z: number; count: number; walls: Walls }[] = []
  for (const [key, walls] of [...tiles].sort(([a], [b]) => a - b)) {
    const [x, y, z] = placeOf(key)
    const last = rows.at(-1)
    if (last && last.x === x && last.y === y && last.z + last.count === z && isSame(last.walls, walls)) last.count++
    else rows.push({ x, y, z, count: 1, walls })
  }
  return rows.map(({ x, y, z, count, walls }) => (walls === null ? [x, y, z, count] : [x, y, z, count, walls]))
}
const isSame = (a: Walls, b: Walls): boolean => a === b || (isOnEach(a) && isOnEach(b) && a.join() === b.join())

export function fromRows(rows: readonly TileRow[]): Map<number, Walls> {
  const tiles = new Map<number, Walls>()
  for (const [x, y, z, count, walls] of rows)
    for (let i = 0; i < count; i++) tiles.set(tileKey([x, y, z + i]), walls ?? null)
  return tiles
}

/** A block of tiles: its lowest corner, and how many tiles it is across, high and long. */
export interface Box {
  readonly min: TileAt
  readonly size: TileAt
}

export function boxTiles({ min, size }: Box): TileAt[] {
  const all: TileAt[] = []
  for (let x = 0; x < size[0]; x++)
    for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) all.push([min[0] + x, min[1] + y, min[2] + z])
  return all
}

export const overlap = (a: Box, b: Box): boolean =>
  [0, 1, 2].every((axis) => a.min[axis] < b.min[axis] + b.size[axis] && b.min[axis] < a.min[axis] + a.size[axis])

/** The smallest box around some tiles. */
export function boxAround(tiles: Tiles): Box {
  if (tiles.size === 0) return { min: [0, 0, 0], size: [0, 0, 0] }
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const key of tiles.keys())
    placeOf(key).forEach((value, axis) => {
      min[axis] = Math.min(min[axis], value)
      max[axis] = Math.max(max[axis], value)
    })
  return { min: [min[0], min[1], min[2]], size: [max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1] }
}

/** Some tiles as boxes that don't overlap, each as large as it gets. */
export function boxesOf(tiles: Tiles): Box[] {
  const left = new Set([...tiles.keys()].sort((a, b) => a - b))
  const boxes: Box[] = []
  // What is taken away from a set while it is gone through doesn't come up any more.
  for (const key of left) {
    const size: [number, number, number] = [1, 1, 1]
    const isLeft = (at: TileAt) => left.has(tileKey(at))
    for (const axis of [2, 1, 0]) {
      const layer = (index: number) => {
        const [min, across] = [[...placeOf(key)], [...size]]
        min[axis] += index
        across[axis] = 1
        return boxTiles({ min: [min[0], min[1], min[2]], size: [across[0], across[1], across[2]] })
      }
      while (layer(size[axis]).every(isLeft)) size[axis]++
    }
    const box: Box = { min: placeOf(key), size }
    for (const at of boxTiles(box)) left.delete(tileKey(at))
    boxes.push(box)
  }
  return boxes
}

/** Whether you can get from any tile to any other without leaving them. */
export function allTouch(tiles: Tiles): boolean {
  const [first] = tiles.keys()
  if (first === undefined) return true
  const reached = new Set([first])
  // A set can be added to while it is gone through, and then goes on to what was added.
  for (const key of reached)
    for (const side of ALL_SIDES) if (tiles.has(key + STEP[side])) reached.add(key + STEP[side])
  return reached.size === tiles.size
}

/** One stretch of a path that lies inside the tiles. */
export interface Stretch {
  /** How far along the path it goes in, and comes out again. */
  enter: number
  exit: number
  /** The tile it goes in through, and which side of it. If the path starts inside, it is the side it would have come through. */
  tile: number
  side: Side
  /** The tile it comes out of, and which side of that. */
  lastTile: number
  lastSide: Side
}

/** Follows a straight path from tile to tile. `direction` has a length of 1. */
export function crossTiles(tiles: Tiles, from: Vec3, direction: Vec3): Stretch[] {
  if (tiles.size === 0) return []
  const start = [from.x, from.y, from.z]
  const speed = [direction.x, direction.y, direction.z]
  const { min, size } = boundsOf(tiles)

  // Skip ahead to the box around all the tiles.
  let along = 0
  let leaves = Infinity
  let axis = 2
  for (let i = 0; i < 3; i++) {
    const [low, high] = [min[i], min[i] + size[i]]
    if (Math.abs(speed[i]) < 1e-12) {
      if (start[i] < low || start[i] >= high) return []
      continue
    }
    const [a, b] = [(low - start[i]) / speed[i], (high - start[i]) / speed[i]]
    if (Math.min(a, b) > along) [along, axis] = [Math.min(a, b), i]
    leaves = Math.min(leaves, Math.max(a, b))
  }
  if (along >= leaves) return []

  const cell = [0, 1, 2].map((i) => {
    const at = start[i] + speed[i] * along
    // Right on the edge of the box, rounding could put it on the wrong side.
    const tile = i === axis && along > 0 ? (speed[i] > 0 ? min[i] : min[i] + size[i] - 1) : Math.floor(at)
    return Math.max(min[i], Math.min(min[i] + size[i] - 1, tile))
  })
  const next = [0, 1, 2].map((i) =>
    Math.abs(speed[i]) < 1e-12 ? Infinity : (cell[i] + (speed[i] > 0 ? 1 : 0) - start[i]) / speed[i],
  )
  const stretches: Stretch[] = []
  let current: Stretch | null = null
  for (;;) {
    const key = tileKey(cell as unknown as TileAt)
    if (tiles.has(key)) {
      const side = sideAlong(axis, speed[axis] < 0)
      if (!current) {
        current = { enter: along, exit: along, tile: key, side, lastTile: key, lastSide: oppositeOf(side) }
        stretches.push(current)
      }
      current.lastTile = key
    } else {
      current = null
    }
    axis = next[0] <= next[1] ? (next[0] <= next[2] ? 0 : 2) : next[1] <= next[2] ? 1 : 2
    along = next[axis]
    if (current) {
      current.exit = along
      current.lastSide = sideAlong(axis, speed[axis] > 0)
    }
    cell[axis] += speed[axis] > 0 ? 1 : -1
    next[axis] += Math.abs(1 / speed[axis])
    if (cell[axis] < min[axis] || cell[axis] >= min[axis] + size[axis]) return stretches
  }
}

const bounds = new WeakMap<Tiles, Box>()

/** The box around some tiles, worked out once. Tiles are never changed: an edit makes new ones. */
function boundsOf(tiles: Tiles): Box {
  let box = bounds.get(tiles)
  if (!box) bounds.set(tiles, (box = boxAround(tiles)))
  return box
}
