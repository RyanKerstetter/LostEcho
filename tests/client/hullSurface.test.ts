import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hullSurface, normalsOf, outlineOfFace, type Surface } from '../../src/client/flight/hullSurface.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { cross, dot, length, scale, sub, type Vec3 } from '../../src/sim/math/vec3.ts'
import { tilesOf } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import {
  ALL_SIDES,
  boxTiles,
  faceKey,
  type Side,
  sideOfFace,
  TILE_M,
  type TileAt,
  tileKey,
  tileOfFace,
  type Tiles,
  type Walls,
  withWall,
} from '../../src/sim/ships/tiles.ts'

const fill = (...places: TileAt[]): Tiles => new Map(places.map((at) => [tileKey(at), null]))
const block = (x: number, y: number, z: number) => fill(...boxTiles({ min: [0, 0, 0], size: [x, y, z] }))

/** A quarter of a tile, which is easy to work with. */
const WALL_MM = 300

type Triangle = [Vec3, Vec3, Vec3]
function trianglesOf({ points }: Surface): Triangle[] {
  const corners = Array.from({ length: points.length / 3 }, (_, i): Vec3 => {
    return { x: points[3 * i], y: points[3 * i + 1], z: points[3 * i + 2] }
  })
  return Array.from({ length: corners.length / 3 }, (_, i) => corners.slice(3 * i, 3 * i + 3) as Triangle)
}

/** Positive when the faces of a closed solid point outwards. */
const volumeOf = (surface: Surface) => trianglesOf(surface).reduce((sum, [a, b, c]) => sum + dot(a, cross(b, c)) / 6, 0)

/** How often a surface goes around a point: once if the point is inside, and not at all if it is outside. */
function turnsAround(triangles: Triangle[], point: Vec3): number {
  let angle = 0
  for (const triangle of triangles) {
    const [a, b, c] = triangle.map((corner) => sub(corner, point))
    const [la, lb, lc] = [length(a), length(b), length(c)]
    angle += 2 * Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb)
  }
  return angle / (4 * Math.PI)
}

/** Checks that every edge has a triangle on both sides, with the same two ends. Then no light can get through between them. */
function checkClosed(surface: Surface, what: string): void {
  const open = new Map<string, number>()
  const name = ({ x, y, z }: Vec3) => `${x} ${y} ${z}`
  for (const triangle of trianglesOf(surface))
    triangle.forEach((from, i) => {
      const [a, b] = [name(from), name(triangle[(i + 1) % 3])]
      const way = a < b ? 1 : -1
      const edge = a < b ? `${a} to ${b}` : `${b} to ${a}`
      open.set(edge, (open.get(edge) ?? 0) + way)
    })
  for (const [edge, count] of open) assert.equal(count, 0, `${what}: open from ${edge}`)
}

/**
 * Checks that every face is lit and seen from outside, and that there is no hole anywhere. In a narrow corner, plates may reach
 * into each other, which can't be seen; `plain` is for hulls without anything like that. `every` skips faces, for a hull with a
 * lot of them.
 */
function checkSolid(tiles: Tiles, what: string, { plain = false, every = 1 } = {}): void {
  // Not a quarter of a tile, or the middles of some faces would lie right on others.
  const surface = hullSurface(tiles, WALL_MM - 13)
  checkClosed(surface, what)
  const triangles = trianglesOf(surface)
  for (let i = 0; i < triangles.length; i += every) {
    const [a, b, c] = triangles[i]
    const across = cross(sub(b, a), sub(c, a))
    const size = length(across)
    assert.ok(size > 1e-7, `${what}: a face without any size`)
    const middle = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 }
    const step = scale(across, 0.0002 / size)
    const [inFront, behind] = [1, -1].map((way) => {
      return turnsAround(triangles, {
        x: middle.x + way * step.x,
        y: middle.y + way * step.y,
        z: middle.z + way * step.z,
      })
    })
    // Around something closed these are whole numbers. A face that can be seen has nothing in front of it.
    const isWhole = [inFront, behind].every((turns) => Math.abs(turns - Math.round(turns)) < 0.02)
    assert.ok(isWhole, `${what}: a hole, with ${inFront.toFixed(2)} in front of a face and ${behind.toFixed(2)} behind`)
    assert.ok(Math.round(inFront) >= 0 && Math.round(behind) >= 1, `${what}: a face the wrong way round`)
    if (plain) assert.ok(Math.abs(inFront) < 0.02 && Math.round(behind) === 1, `${what}: a face inside`)
  }
}

/** How far a surface reaches on each side. */
function reachOf({ points }: Surface): Record<Side, number> {
  const along = (axis: number) => points.filter((_, i) => i % 3 === axis)
  const [x, y, z] = [0, 1, 2].map(along)
  const [left, bottom, front] = [x, y, z].map((values) => 0 - Math.min(...values))
  const [right, top, back] = [x, y, z].map((values) => Math.max(...values))
  return { left, right, bottom, top, front, back }
}

describe('the surface of a hull', () => {
  it('has sharp edges where the walls are all equally thick', () => {
    const cube = hullSurface(block(1, 1, 1), WALL_MM)
    assert.equal(cube.faces.length, 6 * 2)
    assert.ok(Math.abs(volumeOf(cube) - 1.5 ** 3) < 1e-9, `${volumeOf(cube)}`)
    assert.ok(cube.faces.every((face) => tileOfFace(face) === tileKey([0, 0, 0])))
    checkSolid(block(1, 1, 1), 'cube', { plain: true })
  })

  it('is as much bigger than the tiles as the armour is thick', () => {
    for (const wallMm of [1, 12, 120, 500]) {
      const surface = hullSurface(block(3, 3, 3), wallMm)
      const wall = wallMm / 1000 / TILE_M
      for (const [side, reach] of Object.entries(reachOf(surface))) {
        const tiles = ['right', 'top', 'back'].includes(side) ? 3 : 0
        assert.ok(Math.abs(reach - tiles - wall) < 0.001, `${wallMm} mm, ${side}: ${reach}`)
      }
      // Nothing is cut off the tiles themselves.
      const inside = trianglesOf(surface)
        .flat()
        .filter(({ x, y, z }) => [x, y, z].every((value) => value > 0.001 && value < 2.999))
      assert.equal(inside.length, 0)
    }
  })

  it('only grows on the side that has the armour, and comes down to the thin walls beside it', () => {
    const nose = new Map([...block(3, 3, 3).keys()].map((tile): [number, Walls] => [tile, withWall(1, 'front', 480)]))
    const surface = hullSurface(nose, 1)
    const { front, ...others } = reachOf(surface)
    assert.ok(Math.abs(front - 0.4) < 0.001)
    assert.deepEqual(
      Object.values(others).map((reach) => Math.round(reach * 100) / 100),
      [0, 3, 0, 3, 3],
    )
    const points = trianglesOf(surface).flat()
    const ahead = points.filter(({ z }) => z < -0.39)
    assert.deepEqual([Math.min(...ahead.map(({ x }) => x)), Math.max(...ahead.map(({ x }) => x))], [0.5, 2.5])
    assert.ok(
      points.every(({ x, z }) => z > -0.01 || (x > 0.01 && x < 2.99)),
      'no wall stands on the edge',
    )
    checkSolid(nose, 'nose', { plain: true })
    assert.ok(surface.faces.some((face) => sideOfFace(face) === 'front'))
  })

  /** A large flat plate, with one tile in the middle that has more armour on top. */
  const bumped = (mm: number, x = 2, z = 2): Tiles => {
    const tiles = new Map(block(5, 1, 5))
    return tiles.set(tileKey([x, 0, z]), withWall(null, 'top', mm))
  }
  const heights = (surface: Surface, x: number, z: number) =>
    trianglesOf(surface)
      .flat()
      .filter((point) => point.x === x && point.z === z && point.y > 0.9)
      .map(({ y }) => Math.round((y - 1) * TILE_M * 1000))

  it('slopes from thick armour to thin, without a wall between them', () => {
    const surface = hullSurface(bumped(500), 60)
    checkSolid(bumped(500), 'bump', { plain: true })
    for (const [x, z, mm] of [
      [2.5, 2.5, 500],
      [2, 2.5, 280],
      [2, 2, 170],
      [1.5, 2.5, 60],
      [1, 1, 60],
    ]) {
      const found = heights(surface, x, z)
      assert.ok(found.length > 0 && found.every((height) => Math.abs(height - mm) <= 1), `${x} ${z}: ${found}`)
    }
    for (const [i, [a, b, c]] of trianglesOf(surface).entries()) {
      if (sideOfFace(surface.faces[i]) !== 'top') continue
      const across = cross(sub(b, a), sub(c, a))
      assert.ok(across.y / length(across) > Math.cos(Math.PI / 5), 'nowhere steeper than 36 degrees')
    }
  })

  it('stays flat under what is mounted on it', () => {
    const face = faceKey(tileKey([2, 0, 2]), 'top')
    const surface = hullSurface(bumped(500), 60, new Set([face]))
    checkClosed(surface, 'level')
    for (const [x, z] of [
      [2, 2],
      [3, 2],
      [2, 2.5],
      [3, 3],
    ])
      assert.ok(heights(surface, x, z).every((height) => Math.abs(height - 500) <= 1))
    assert.ok(heights(surface, 1.5, 2.5).every((height) => Math.abs(height - 60) <= 1))
  })

  it('goes over from thin walls to thick ones without a gap', () => {
    const rng = createRng(9)
    for (let i = 0; i < 12; i++) {
      const places = boxTiles({ min: [-2, -1, -2], size: [4, 3, 4] }).filter(() => rng.next() < 0.75)
      const wall = () => [null, 1, 50, 500][Math.floor(rng.next() * 4)]
      const tiles: Tiles = new Map(
        places.map((at) => [tileKey(at), rng.next() < 0.2 ? 'slag' : i % 2 ? wall() : ALL_SIDES.map(wall)]),
      )
      checkSolid(tiles, `mixed ${i}`, { every: 3 })
    }
  })

  it('is closed and faces outwards however the tiles around a corner are filled', () => {
    const around = boxTiles({ min: [0, 0, 0], size: [2, 2, 2] })
    for (let filled = 1; filled < 256; filled++)
      checkSolid(fill(...around.filter((_, i) => filled & (1 << i))), `${filled.toString(2)}`)
    checkSolid(block(2, 2, 2), 'block', { plain: true })
    checkSolid(fill([0, 0, 0], [1, 0, 0], [0, 1, 0]), 'step', { plain: true })
  })

  it('is flat where tiles lie side by side, and only as big as it has to be', () => {
    const plate = hullSurface(block(9, 1, 9), WALL_MM)
    const top = trianglesOf(plate).filter((corners) => corners.every(({ y }) => y === 1.25))
    assert.equal(top.length, 9 * 9 * 2)
  })

  it('has plates that meet in a corner where one wall stands on another', () => {
    const step = hullSurface(fill(...boxTiles({ min: [0, 0, 0], size: [2, 1, 1] }), [0, 1, 0]), WALL_MM)
    const inCorner = trianglesOf(step)
      .flat()
      .filter(({ x, y }) => x === 1.25 && y === 1.25)
    assert.ok(inCorner.length > 0)
  })

  it('is closed for any shape, such as the ship that everyone has', () => {
    const rng = createRng(4)
    for (let i = 0; i < 6; i++) {
      const places = boxTiles({ min: [-2, -2, -2], size: [4, 4, 4] }).filter(() => rng.next() < 0.35 + 0.08 * i)
      checkSolid(fill(...places), `random ${i}`)
    }
    const { hull } = BRAWLER_PLANS
    const volume = volumeOf(hullSurface(tilesOf(hull), hull.wallMm))
    assert.ok(volume > 339 && volume < 350, `${volume} of 339 tiles`)
    checkSolid(tilesOf(hull), 'brawler', { every: 11 })
  })

  it('is shaded smoothly over slopes, and keeps its edges', () => {
    const surface = hullSurface(bumped(500), 60)
    const normals = normalsOf(surface)
    assert.equal(normals.length, surface.points.length)
    const at = (x: number, z: number) =>
      surface.faces.flatMap((face, i) =>
        [0, 1, 2].flatMap((corner) => {
          const from = 9 * i + 3 * corner
          const isThere = surface.points[from] === x && surface.points[from + 2] === z && surface.points[from + 1] > 0.9
          return isThere
            ? [{ face, normal: normals.slice(from, from + 3).map((value) => Math.round(value * 1e4) / 1e4 + 0) }]
            : []
        }),
      )
    const slope = at(2, 2.5)
    assert.ok(
      slope.length > 2 && new Set(slope.map(({ normal }) => normal.join())).size === 1,
      'one shade on both sides',
    )
    assert.ok(slope[0].normal[0] < -0.2 && slope[0].normal[1] > 0.8)
    assert.deepEqual(at(2.5, 2.5)[0].normal, [0, 1, 0])
    const cube = hullSurface(block(1, 1, 1), 60)
    assert.ok(normalsOf(cube).every((value) => [0, 1].includes(Math.abs(value))))
  })

  it('tells where the edge of one tile is, for whoever points at it', () => {
    const tiles = bumped(500)
    const lines = outlineOfFace(tiles, 60, faceKey(tileKey([2, 0, 2]), 'top'))
    assert.equal(lines.length, 8 * 6)
    const top = lines.filter((_, i) => i % 3 === 1).map((y) => Math.round((y - 1) * TILE_M * 1000))
    assert.deepEqual([Math.min(...top), Math.max(...top)], [170, 280])
  })
})
