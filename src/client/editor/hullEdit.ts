import type { HardpointSize } from '../../sim/components/kinds.ts'
import {
  type Hardpoint,
  hardpointBoxes,
  type Hull,
  largestOf,
  type Thruster,
  thrusterBox,
  tilesOf,
} from '../../sim/ships/blueprint.ts'
import { hardpointProblem, thrusterProblem } from '../../sim/ships/checks.ts'
import { freeId } from '../../sim/ships/config.ts'
import {
  add,
  ALL_SIDES,
  axisOf,
  type Box,
  boxAround,
  boxTiles,
  mapWalls,
  placeOf,
  type Side,
  sideOfFace,
  SIDES,
  STEP,
  type TileAt,
  tileKey,
  tileOfFace,
  type Tiles,
  toRows,
  type Walls,
  withWall,
} from '../../sim/ships/tiles.ts'
import { type Axis, type Spot, toArray } from './pick.ts'

/** Changes to a hull. Each gives a new hull, and leaves the old one as it was. */

export const emptyHull = (station = false): Hull => ({
  ...(station ? { station } : {}),
  wallMm: 8,
  tiles: [],
  hardpoints: [],
  thrusters: [],
})

/** What is selected: tiles by their keys, and hardpoints, thrusters or components by their ids. */
export interface Selection {
  tiles: ReadonlySet<number>
  ids: ReadonlySet<string>
}
export const NOTHING: Selection = { tiles: new Set(), ids: new Set() }
export const isEmpty = ({ tiles, ids }: Selection): boolean => tiles.size + ids.size === 0

export const selectAll = (hull: Hull): Selection => ({
  tiles: new Set(tilesOf(hull).keys()),
  ids: new Set([...hull.hardpoints, ...hull.thrusters].map(({ id }) => id)),
})

/**
 * With the mirror on, everything happens on both sides of the ship. A tile and its mirror image have places across the ship that
 * add up to this number. Null means that the mirror is off.
 */
export type Mirror = number | null

/** Puts the mirror in the middle of a hull. */
export function mirrorPlane(hull: Hull): number {
  const { min, size } = boxAround(tilesOf(hull))
  return hull.tiles.length === 0 ? 0 : 2 * min[0] + size[0] - 1
}

/** The mirror for a hull that was just opened: in its middle, but only if both sides are the same. */
export function mirrorOf(hull: Hull): Mirror {
  const mirror = mirrorPlane(hull)
  const tiles = tilesOf(hull)
  return [...tiles.keys()].every((key) => tiles.has(tileKey(mirrorAt(placeOf(key), mirror)))) ? mirror : null
}

const mirrorAt = ([x, y, z]: TileAt, mirror: number, across = 1): TileAt => [mirror - x - (across - 1), y, z]
const mirrorSide = (side: Side): Side => (side === 'left' ? 'right' : side === 'right' ? 'left' : side)
export const mirrorHardpoint = <T extends Omit<Hardpoint, 'id'>>(item: T, mirror: number): T => ({
  ...item,
  at: mirrorAt(item.at, mirror),
  side: mirrorSide(item.side),
})
export const mirrorThruster = <T extends Omit<Thruster, 'id'>>(item: T, mirror: number): T => ({
  ...item,
  at: mirrorAt(item.at, mirror, thrusterBox(item).size[0]),
})

/** Whether a hull may have a tile there. A station may be larger than a ship. */
const within = (hull: Hull) => {
  const { across, along } = largestOf(hull)
  return ([x, y, z]: TileAt): boolean => Math.abs(x) <= across && Math.abs(y) <= across && Math.abs(z) <= along
}

/** The same hull with other tiles, or the hull as it was if those are too many. */
const withTiles = (hull: Hull, tiles: Tiles): Hull =>
  tiles.size > largestOf(hull).tiles ? hull : { ...hull, tiles: toRows(tiles) }

/** The part of a box that is within bounds, and its mirror image. */
function placesIn(hull: Hull, { min, size }: Box, mirror: Mirror): TileAt[] {
  const { across, along } = largestOf(hull)
  const most = [across, across, along]
  const low = min.map((value, axis) => Math.max(value, -most[axis]))
  const high = min.map((value, axis) => Math.min(value + size[axis], most[axis] + 1))
  if (low.some((value, axis) => value >= high[axis])) return []
  const inside = boxTiles({
    min: [low[0], low[1], low[2]],
    size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
  })
  return mirror === null ? inside : [...inside, ...inside.map((at) => mirrorAt(at, mirror)).filter(within(hull))]
}

export function fillBox(hull: Hull, box: Box, mirror: Mirror, walls: Walls = null): Hull {
  const tiles = new Map(tilesOf(hull))
  for (const at of placesIn(hull, box, mirror)) if (!tiles.has(tileKey(at))) tiles.set(tileKey(at), walls)
  return withTiles(hull, tiles)
}

export function carveBox(hull: Hull, box: Box, mirror: Mirror): Hull {
  const tiles = new Map(tilesOf(hull))
  for (const at of placesIn(hull, box, mirror)) tiles.delete(tileKey(at))
  return withTiles(hull, tiles)
}

export interface Edited {
  hull: Hull
  selection: Selection
}

const mirrorKeys = (hull: Hull, keys: ReadonlySet<number>, mirror: number): Set<number> =>
  new Set(
    [...keys]
      .map((key) => mirrorAt(placeOf(key), mirror))
      .filter(within(hull))
      .map(tileKey),
  )

/** Pulls the selected tiles out of the hull on one side, or pushes them in if `amount` is negative. */
export function extrude(hull: Hull, selection: Selection, side: Side, amount: number, mirror: Mirror): Edited {
  const tiles = new Map(tilesOf(hull))
  const isAllowed = within(hull)
  const ends = new Set<number>()
  const pull = (keys: ReadonlySet<number>, way: Side, isSelected: boolean) => {
    for (const key of keys) {
      if (!tilesOf(hull).has(key)) continue
      const from = placeOf(key)
      const walls = tilesOf(hull).get(key) ?? null
      if (amount < 0) for (let i = 0; i < -amount; i++) tiles.delete(tileKey(add(from, SIDES[way], -i)))
      for (let i = 1; i <= amount; i++) {
        const at = add(from, SIDES[way], i)
        if (isAllowed(at) && !tiles.has(tileKey(at))) tiles.set(tileKey(at), walls)
      }
      const end = tileKey(add(from, SIDES[way], amount))
      if (isSelected && tiles.has(end)) ends.add(end)
    }
  }
  pull(selection.tiles, side, true)
  if (mirror !== null) pull(mirrorKeys(hull, selection.tiles, mirror), mirrorSide(side), false)
  const changed = withTiles(hull, tiles)
  return changed === hull ? { hull, selection } : { hull: changed, selection: { ...selection, tiles: ends } }
}

/** The names of the selected hardpoints and thrusters, and of the hardpoints that stand on nothing but selected tiles. */
function carried(hull: Hull, { tiles, ids }: Selection): Set<string> {
  const standing = hull.hardpoints.filter((item) =>
    boxTiles(hardpointBoxes(item).base).every((at) => tiles.has(tileKey(at))),
  )
  return new Set([...ids, ...standing.map(({ id }) => id)])
}

/** The mirror image of what is selected, without what is selected itself. */
function otherSide(hull: Hull, selection: Selection, mirror: number): Selection {
  const tiles = mirrorKeys(hull, selection.tiles, mirror)
  for (const key of selection.tiles) tiles.delete(key)
  const isSame = (a: TileAt, b: TileAt) => a.every((value, axis) => value === b[axis])
  const twins = [
    ...hull.hardpoints.map((item) => {
      const { at, side } = mirrorHardpoint(item, mirror)
      return { item, twin: hull.hardpoints.find((other) => other.side === side && isSame(other.at, at)) }
    }),
    ...hull.thrusters.map((item) => {
      const { at, part } = mirrorThruster(item, mirror)
      return { item, twin: hull.thrusters.find((other) => other.part === part && isSame(other.at, at)) }
    }),
  ]
  const ids = twins.flatMap(({ item, twin }) =>
    selection.ids.has(item.id) && twin && !selection.ids.has(twin.id) ? [twin.id] : [],
  )
  return { tiles, ids: new Set(ids) }
}

/** A way to move things: where a tile goes, and which way a side looks after that. */
interface Motion {
  at(place: TileAt): TileAt
  side(side: Side): Side
}

interface MoveOptions {
  /** Leaves the original where it is. */
  copy: boolean
  mirror: Mirror
}

/** Moves what is selected, or makes a copy of it there. With the mirror on, its mirror image makes the mirrored movement. */
function transform(hull: Hull, selection: Selection, motion: Motion, { copy, mirror }: MoveOptions): Edited {
  const own: Selection = { tiles: selection.tiles, ids: carried(hull, selection) }
  const parts: { from: Selection; reflect: Mirror }[] = [{ from: own, reflect: null }]
  if (mirror !== null) parts.push({ from: otherSide(hull, own, mirror), reflect: mirror })
  const isAllowed = within(hull)
  const old = tilesOf(hull)
  const tiles = new Map(old)
  if (!copy) for (const { from } of parts) for (const key of from.tiles) tiles.delete(key)

  let { hardpoints, thrusters } = hull
  const next = { tiles: new Set<number>(), ids: new Set<string>() }
  for (const { from, reflect } of parts) {
    for (const key of from.tiles) {
      if (!old.has(key)) continue
      const start = placeOf(key)
      const at = reflect === null ? motion.at(start) : mirrorAt(motion.at(mirrorAt(start, reflect)), reflect)
      if (!isAllowed(at)) return { hull, selection }
      const turned = (side: Side) => (reflect === null ? motion.side(side) : mirrorSide(motion.side(mirrorSide(side))))
      tiles.set(tileKey(at), mapWalls(old.get(key) ?? null, turned))
      if (reflect === null) next.tiles.add(tileKey(at))
    }
    const moved = <T extends Hardpoint | Thruster>(items: readonly T[], prefix: string, move: (item: T) => T): T[] => {
      const all = [...items]
      items.forEach((item, i) => {
        if (!from.ids.has(item.id)) return
        const taken = all.map((other) => other.id)
        const id = copy ? freeId(prefix, taken) : item.id
        all[copy ? all.length : i] = { ...move(item), id }
        if (reflect === null && (copy || selection.ids.has(item.id))) next.ids.add(id)
      })
      return all
    }
    hardpoints = moved(hardpoints, 'hardpoint', (item) => {
      const start = reflect === null ? item : mirrorHardpoint(item, reflect)
      const end = { ...start, at: motion.at(start.at), side: motion.side(start.side) }
      return reflect === null ? end : mirrorHardpoint(end, reflect)
    })
    thrusters = moved(thrusters, 'thruster', (item) => {
      const start = reflect === null ? item : mirrorThruster(item, reflect)
      const end = { ...start, at: motion.at(start.at) }
      return reflect === null ? end : mirrorThruster(end, reflect)
    })
  }
  if (tiles.size > largestOf(hull).tiles) return { hull, selection }
  return { hull: { ...withTiles(hull, tiles), hardpoints, thrusters }, selection: next }
}

export function moveSelection(hull: Hull, selection: Selection, by: TileAt, options: MoveOptions): Edited {
  if (by.every((value) => value === 0) && !options.copy) return { hull, selection }
  return transform(hull, selection, { at: (place) => add(place, by), side: (side) => side }, options)
}

/** Turns the selected tiles a quarter round their middle, with the hardpoints on them. Thrusters always point straight back. */
export function turnSelection(hull: Hull, { tiles }: Selection, axis: Axis, options: MoveOptions): Edited {
  const box = boxAround(new Map([...tiles].map((key) => [key, null])))
  const motion: Motion = {
    at: (place) => turnedBox({ min: place, size: [1, 1, 1] }, axis, box).min,
    side: (side) => {
      const [x, y, z] = turnedWay(SIDES[side], axis)
      return ALL_SIDES.find((other) => SIDES[other].every((value, i) => value === [x, y, z][i]))!
    },
  }
  return transform(hull, { tiles, ids: new Set() }, motion, options)
}

/** A direction after a quarter turn around an axis. */
function turnedWay(way: TileAt, axis: Axis): TileAt {
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  const turned = [way[0], way[1], way[2]]
  turned[b] = 0 - way[c]
  turned[c] = way[b]
  return [turned[0], turned[1], turned[2]]
}

/** Where a box goes when another box around it turns a quarter round its own middle. */
export function turnedBox({ min, size }: Box, axis: Axis, around: Box): Box {
  const [b, c] = [(axis + 1) % 3, (axis + 2) % 3]
  // A middle may lie between tiles. Rounding it one way for wide boxes and the other way for tall ones brings four turns full circle.
  const round = around.size[b] > around.size[c] ? Math.floor : Math.ceil
  const middle = (i: number) => around.min[i] + around.size[i] / 2
  const low = [min[0], min[1], min[2]]
  low[b] = round(middle(b) + middle(c)) - min[c] - size[c]
  low[c] = round(middle(c) - middle(b)) + min[b]
  const turned = [size[0], size[1], size[2]]
  turned[b] = size[c]
  turned[c] = size[b]
  return { min: [low[0], low[1], low[2]], size: [turned[0], turned[1], turned[2]] }
}

export function removeSelection(hull: Hull, selection: Selection, mirror: Mirror): Hull {
  if (isEmpty(selection)) return hull
  const gone = [selection, ...(mirror === null ? [] : [otherSide(hull, selection, mirror)])]
  const tiles = new Map(tilesOf(hull))
  for (const { tiles: keys } of gone) for (const key of keys) tiles.delete(key)
  const isLeft = ({ id }: { id: string }) => !gone.some(({ ids }) => ids.has(id))
  return {
    ...withTiles(hull, tiles),
    hardpoints: hull.hardpoints.filter(isLeft),
    thrusters: hull.thrusters.filter(isLeft),
  }
}

/** Sets the thickness of the walls on some sides of tiles, or of the whole hull if there are none. */
export function setWall(hull: Hull, faces: ReadonlySet<number> | null, wallMm: number, mirror: Mirror): Hull {
  if (!faces) return { ...hull, wallMm }
  const tiles = new Map(tilesOf(hull))
  const coat = (tile: number, side: Side) => {
    const walls = tiles.get(tile)
    if (walls !== undefined) tiles.set(tile, withWall(walls, side, wallMm === hull.wallMm ? null : wallMm))
  }
  for (const face of faces) {
    const [tile, side] = [tileOfFace(face), sideOfFace(face)]
    coat(tile, side)
    if (mirror !== null) for (const twin of mirrorKeys(hull, new Set([tile]), mirror)) coat(twin, mirrorSide(side))
  }
  return withTiles(hull, tiles)
}

/** Gives every tile of a hull the same walls. Slag has none. */
export const coatAll = (hull: Hull, wallMm: number): Hull => ({
  ...hull,
  wallMm,
  tiles: toRows(new Map([...tilesOf(hull)].map(([key, walls]) => [key, walls === 'slag' ? walls : null]))),
})

/** All the tiles of one flat piece of wall. */
export function flatRegion(tiles: Tiles, tile: number, side: Side): Set<number> {
  const isWall = (key: number) => tiles.has(key) && !tiles.has(key + STEP[side])
  const region = new Set(isWall(tile) ? [tile] : [])
  const ways = ALL_SIDES.filter((way) => axisOf(way) !== axisOf(side)).map((way) => STEP[way])
  // A set can be added to while it is gone through, and then goes on to what was added.
  for (const key of region) for (const way of ways) if (isWall(key + way)) region.add(key + way)
  return region
}

/** Something that was put somewhere, and what is wrong with that place, if anything. */
export interface Put<T> {
  item: T
  problem: string | null
}

/** Tries places around the best one, the nearest first, until there is one without a problem. */
export function nearestFit<T>(
  best: TileAt,
  reach: TileAt,
  put: (at: TileAt) => T,
  problemOf: (item: T) => string | null,
): Put<T> {
  const first = { item: put(best), problem: problemOf(put(best)) }
  if (!first.problem) return first
  const spread = (most: number) => Array.from({ length: 2 * most + 1 }, (_, i) => i - most)
  const steps = spread(reach[0])
    .flatMap((x) => spread(reach[1]).flatMap((y) => spread(reach[2]).map((z): TileAt => [x, y, z])))
    .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
  for (const step of steps) {
    const item = put(add(best, step))
    if (!problemOf(item)) return { item, problem: null }
  }
  return first
}

/** How far something may slide along a wall to find a place, but never away from the wall. */
const alongWall = (side: Side, reach: TileAt): TileAt => {
  const [x, y, z] = reach.map((most, axis) => (axis === axisOf(side) ? 0 : most))
  return [x, y, z]
}

/** Something on the outside of a hull. */
export type Fixture = { type: 'hardpoint'; item: Hardpoint } | { type: 'thruster'; item: Thruster }

const fixtureProblem = (hull: Hull, { type, item }: Fixture): string | null =>
  type === 'hardpoint' ? hardpointProblem(hull, item) : thrusterProblem(hull, item)

const mirrorFixture = (fixture: Fixture, mirror: number): Fixture =>
  fixture.type === 'hardpoint'
    ? { type: 'hardpoint', item: mirrorHardpoint(fixture.item, mirror) }
    : { type: 'thruster', item: mirrorThruster(fixture.item, mirror) }

const withId = (fixture: Fixture, id: string): Fixture => ({ ...fixture, item: { ...fixture.item, id } }) as Fixture

/** The hull with this fixture on it, in place of the one with the same id if there is one. */
function withFixture(hull: Hull, { type, item }: Fixture): Hull {
  const add = <T extends { id: string }>(items: readonly T[], added: T): T[] =>
    items.some(({ id }) => id === added.id)
      ? items.map((other) => (other.id === added.id ? added : other))
      : [...items, added]
  return type === 'hardpoint'
    ? { ...hull, hardpoints: add(hull.hardpoints, item) }
    : { ...hull, thrusters: add(hull.thrusters, item) }
}

/**
 * Attaches a hardpoint or a thruster to a hull: a new one if it has no id yet, or else one that is moved. With the mirror on, the
 * same happens on the other side, if there is room. Gives everything that was put somewhere, whether it fits or not.
 */
export function attach(hull: Hull, fixture: Fixture, mirror: Mirror): { hull: Hull; put: Put<Fixture>[] } {
  const { type, item } = fixture
  const nameFor = (on: Hull) =>
    freeId(
      type,
      [...on.hardpoints, ...on.thrusters].map(({ id }) => id),
    )
  const own = item.id ? fixture : withId(fixture, nameFor(hull))
  const problem = fixtureProblem(hull, own)
  let next = problem ? hull : withFixture(hull, own)
  const put: Put<Fixture>[] = [{ item: own, problem }]
  if (mirror === null) return { hull: next, put }

  const image = mirrorFixture(own, mirror)
  if (image.item.at.every((value, axis) => value === own.item.at[axis])) return { hull: next, put }
  const [twinId] = item.id
    ? otherSide(hull, { tiles: new Set(), ids: new Set([item.id]) }, mirror).ids
    : [nameFor(next)]
  if (!twinId) return { hull: next, put }
  const twin = withId(image, twinId)
  const twinProblem = fixtureProblem(next, twin)
  if (!problem && !twinProblem) next = withFixture(next, twin)
  put.push({ item: twin, problem: twinProblem })
  return { hull: next, put }
}

/** Puts a hardpoint under the pointer. Give the id of one that is already there to move it. */
export function putHardpoint(
  hull: Hull,
  { size, id = '' }: { size: HardpointSize; id?: string },
  { tile, side }: Pick<Spot, 'tile' | 'side'>,
): Put<Hardpoint> {
  const half = size === 'small' ? 0 : size === 'medium' ? 1 : 2
  return nearestFit(
    placeOf(tile),
    alongWall(side, [half, half, half]),
    (at): Hardpoint => ({ id, size, at, side }),
    (item) => hardpointProblem(hull, item),
  )
}

/** The lowest corner of a box that stands on a wall, with its middle under the pointer. */
export function against({ tile, side, point }: Spot, size: TileAt): TileAt {
  const place = placeOf(tile)
  const [x, y, z] = toArray(point).map((value, axis) => {
    // Adding zero gets rid of minus zero.
    if (axis !== axisOf(side)) return Math.round(value - size[axis] / 2) + 0
    return SIDES[side][axis] > 0 ? place[axis] + 1 : place[axis] - size[axis]
  })
  return [x, y, z]
}

/** Puts a thruster against the wall under the pointer. */
export function putThruster(hull: Hull, { part, id = '' }: { part: string; id?: string }, spot: Spot): Put<Thruster> {
  const { size } = thrusterBox({ part, at: [0, 0, 0] })
  return nearestFit(
    against(spot, size),
    alongWall(spot.side, size),
    (at): Thruster => ({ id, part, at }),
    (item) => thrusterProblem(hull, item),
  )
}
