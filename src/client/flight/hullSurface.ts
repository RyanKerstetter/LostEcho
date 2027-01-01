import {
  ALL_SIDES,
  axisOf,
  faceKey,
  oppositeOf,
  placeOf,
  type Side,
  sideAlong,
  sideOfFace,
  SIDES,
  STEP,
  TILE_M,
  tileOfFace,
  type Tiles,
  wallOn,
} from '../../sim/ships/tiles.ts'

/** The outside of a hull, as triangles. */
export interface Surface {
  /** Three numbers for each corner and three corners for each triangle, anticlockwise from outside, in tiles. */
  points: number[]
  /** The side of a tile that each triangle belongs to, by its key. */
  faces: number[]
}

/** Every wall is a whole number of these parts of a tile thick. That keeps sums of them exact. */
const PARTS = 1024
/** Where two sides of a hull meet at less than this angle, they are shaded as if they were one round piece. */
const SMOOTH_COS = Math.cos((44 * Math.PI) / 180)

type Point = [x: number, y: number, z: number]
/** A side of a tile that is on the outside of the hull. */
interface Face {
  tile: number
  side: Side
}

/**
 * The surface of a hull, without any gaps. The armour is a layer on top of the tiles, so a hull is bigger on every side by the
 * thickness of its wall there. In the middle of a tile the armour is as thick as its wall. From there it goes over smoothly to
 * whatever is around it: halfway to the next tile it is as thick as the two of them on average, and at an edge of the hull it has
 * come down to the armour round the corner, if that is thinner. So there are never any steps, and armour that is the same
 * everywhere has sharp edges. Under the `level` sides, where something is mounted, it stays flat.
 */
export function hullSurface(tiles: Tiles, wallMm: number, level: ReadonlySet<number> = new Set()): Surface {
  const outlineOf = outliner(tiles, wallMm, level)
  const surface: Surface = { points: [], faces: [] }
  const add = (face: number, ...corners: Point[]) => {
    for (const corner of corners) surface.points.push(...corner)
    surface.faces.push(face)
  }
  for (const tile of tiles.keys())
    for (const side of ALL_SIDES) {
      if (tiles.has(tile + STEP[side])) continue
      const face = { tile, side }
      const key = faceKey(tile, side)
      const outline = outlineOf(face)
      const { points, middle } = outline
      // Halfway along an edge there only has to be a corner if either of the sides that meet there bends.
      const around = points.filter(
        (_, i) => i % 2 === 0 || !outline.plain || !outlineOf(across(tiles, face, EDGES[side][i >> 1]).face).plain,
      )
      if (around.length === 4) {
        add(key, around[0], around[1], around[2])
        add(key, around[0], around[2], around[3])
      } else around.forEach((point, i) => add(key, middle, point, around[(i + 1) % around.length]))
    }
  return surface
}

/** The edge of one side of a tile, as pairs of points. */
export function outlineOfFace(
  tiles: Tiles,
  wallMm: number,
  face: number,
  level: ReadonlySet<number> = new Set(),
): number[] {
  const { points } = outliner(tiles, wallMm, level)({ tile: tileOfFace(face), side: sideOfFace(face) })
  return points.flatMap((point, i) => [...point, ...points[(i + 1) % points.length]])
}

/** The corners of each side of a tile, anticlockwise from outside, as which end of it they are at along each axis. */
const CORNERS = Object.fromEntries(
  ALL_SIDES.map((side) => {
    const axis = axisOf(side)
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const around = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([cu, cv]) => {
      const corner: Point = [0, 0, 0]
      corner[axis] = SIDES[side][axis] > 0 ? 1 : 0
      corner[u] = cu
      corner[v] = cv
      return corner
    })
    return [side, SIDES[side][axis] > 0 ? around : around.reverse()]
  }),
) as unknown as Record<Side, readonly Point[]>

/** Which way each edge of a side is, from one of those corners to the next. */
const EDGES = Object.fromEntries(
  ALL_SIDES.map((side) => [
    side,
    CORNERS[side].map((from, i) => {
      const to = CORNERS[side][(i + 1) % 4]
      const axis = [0, 1, 2].find((one) => one !== axisOf(side) && from[one] === to[one])!
      return sideAlong(axis, from[axis] === 1)
    }),
  ]),
) as unknown as Record<Side, readonly Side[]>

/** What lies on the other side of an edge, and whether the hull turns away there, as at the edge of a box. */
function across(tiles: Tiles, { tile, side }: Face, way: Side): { face: Face; back: Side; turnsAway: boolean } {
  const cell = tile + STEP[side]
  // A wall that stands on this one, the tile beside it, or another side of the same tile.
  if (tiles.has(cell + STEP[way]))
    return { face: { tile: cell + STEP[way], side: oppositeOf(way) }, back: oppositeOf(side), turnsAway: false }
  if (tiles.has(tile + STEP[way]))
    return { face: { tile: tile + STEP[way], side }, back: oppositeOf(way), turnsAway: false }
  return { face: { tile, side: way }, back: side, turnsAway: true }
}

interface Outline {
  /** The corners of a side with the middles of its edges between them, all the way round. */
  points: Point[]
  middle: Point
  /** It is flat, and its edges are straight. */
  plain: boolean
}

/** Works out the outlines of the sides of a hull, each of them once. */
function outliner(tiles: Tiles, wallMm: number, level: ReadonlySet<number>): (face: Face) => Outline {
  const thickness = ({ tile, side }: Face): number =>
    Math.round((wallOn(tiles.get(tile) ?? null, side, wallMm) / 1000 / TILE_M) * PARTS) / PARTS

  /** How far the armour stands out along each axis at a place where these sides meet. */
  const standsOut = (meeting: readonly Face[], turns: readonly (readonly [Side, Side])[]): Point => {
    const alike = (side: Side) => meeting.filter((face) => face.side === side)
    const average = (faces: readonly Face[]) => faces.reduce((sum, face) => sum + thickness(face), 0) / faces.length
    const out = (side: Side): number => {
      const own = alike(side)
      if (own.length === 0) return 0
      const mounted = own.filter((face) => level.has(faceKey(face.tile, face.side)))
      if (mounted.length > 0) return Math.max(...mounted.map(thickness))
      const beside = turns.flatMap(([a, b]) => (a === side ? [b] : b === side ? [a] : []))
      return Math.min(average(own), ...beside.map((other) => average(alike(other))))
    }
    return [out('right') - out('left'), out('top') - out('bottom'), out('back') - out('front')]
  }

  /** All the sides that meet at a corner of one of them, as you go round it on the outside. */
  const around = (start: Face, corner: Point): Point => {
    const place = placeOf(start.tile).map((value, axis) => value + corner[axis])
    /** The ways from a tile to the edges of a side that end at this corner. */
    const waysAt = ({ tile, side }: Face): Side[] =>
      placeOf(tile).flatMap((value, axis) => (axis === axisOf(side) ? [] : [sideAlong(axis, place[axis] > value)]))
    const meeting: Face[] = []
    const turns: [Side, Side][] = []
    let face = start
    let [way] = waysAt(start)
    do {
      meeting.push(face)
      const next = across(tiles, face, way)
      if (next.turnsAway) turns.push([face.side, next.face.side])
      way = waysAt(next.face).find((other) => other !== next.back)!
      face = next.face
    } while (face.tile !== start.tile || face.side !== start.side)
    return standsOut(meeting, turns)
  }

  const known = new Map<number, Outline>()
  return (face) => {
    const { tile, side } = face
    const key = faceKey(tile, side)
    let outline = known.get(key)
    if (outline) return outline
    const place = placeOf(tile)
    const from = (corner: readonly number[], by: Point): Point => [
      place[0] + corner[0] + by[0],
      place[1] + corner[1] + by[1],
      place[2] + corner[2] + by[2],
    ]
    const corners = CORNERS[side]
    const points = corners.flatMap((corner, i): Point[] => {
      const to = corners[(i + 1) % 4]
      const other = across(tiles, face, EDGES[side][i])
      const halfway = corner.map((value, axis) => (value + to[axis]) / 2)
      const edge = standsOut([face, other.face], other.turnsAway ? [[side, other.face.side]] : [])
      return [from(corner, around(face, corner)), from(halfway, edge)]
    })
    const out = SIDES[side]
    const wall = thickness(face)
    const middle = from(
      [0, 1, 2].map((axis) => 0.5 + out[axis] / 2),
      [out[0] * wall, out[1] * wall, out[2] * wall],
    )
    const axis = axisOf(side)
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
    const plain = points.every((point, i) => {
      if (point[axis] !== middle[axis]) return false
      const [before, after] = [points[(i + 7) % 8], points[(i + 1) % 8]]
      const bend = (point[u] - before[u]) * (after[v] - point[v]) - (point[v] - before[v]) * (after[u] - point[u])
      return i % 2 === 0 || Math.abs(bend) < 1e-9
    })
    known.set(key, (outline = { points, middle, plain }))
    return outline
  }
}

/** The directions to shade the corners of a surface by: the same for all that meet in a round place, and different at an edge. */
export function normalsOf({ points, faces }: Surface): number[] {
  /** The way each triangle looks, as long as it is large. */
  const ways: Point[] = faces.map((_, i) => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = points.slice(9 * i, 9 * i + 9)
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az]
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  })
  const sizes = ways.map((way) => Math.hypot(...way))
  const keyOf = (from: number): number => {
    const [x, y, z] = [0, 1, 2].map((axis) => Math.round((points[from + axis] + 64) * PARTS))
    return (x * 128 * PARTS + y) * 128 * PARTS + z
  }
  const meeting = new Map<number, number[]>()
  for (let from = 0; from < points.length; from += 3) {
    const there = meeting.get(keyOf(from))
    if (there) there.push(Math.floor(from / 9))
    else meeting.set(keyOf(from), [Math.floor(from / 9)])
  }
  const normals: number[] = []
  for (let from = 0; from < points.length; from += 3) {
    const own = Math.floor(from / 9)
    const sum: Point = [0, 0, 0]
    for (const other of meeting.get(keyOf(from))!) {
      const [a, b] = [ways[own], ways[other]]
      const isRound = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > SMOOTH_COS * sizes[own] * sizes[other]
      // Armour on one side of the hull never has an edge, however steep it is.
      if (!isRound && faces[own] % ALL_SIDES.length !== faces[other] % ALL_SIDES.length) continue
      for (const axis of [0, 1, 2]) sum[axis] += b[axis]
    }
    const size = Math.hypot(...sum) || 1
    normals.push(sum[0] / size, sum[1] / size, sum[2] / size)
  }
  return normals
}
