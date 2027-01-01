import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ALL_SIDES,
  allTouch,
  boxesOf,
  boxTiles,
  crossTiles,
  fromRows,
  mapWalls,
  overlap,
  placeOf,
  tileKey,
  type Tiles,
  toRows,
  wallOn,
  type Walls,
  withWall,
} from '../../src/sim/ships/tiles.ts'

/** A block of tiles with the same walls. */
const block = (min: [number, number, number], size: [number, number, number], wallMm: number | null = null): Tiles =>
  new Map(boxTiles({ min, size }).map((at) => [tileKey(at), wallMm]))
const merge = (...parts: Tiles[]): Tiles => new Map(parts.flatMap((part) => [...part]))
const round = (value: number) => Math.round(value * 1e6) / 1e6

describe('tiles', () => {
  it('have a key each, which leads back to their place', () => {
    for (const at of [
      [0, 0, 0],
      [-12, 12, -30],
      [5, -7, 29],
    ] as const)
      assert.deepEqual(placeOf(tileKey(at)), at)
    assert.equal(new Set(boxTiles({ min: [-3, -3, -3], size: [6, 6, 6] }).map(tileKey)).size, 216)
  })

  it('are saved as rows, and come back the same', () => {
    const tiles = merge(block([-1, 0, -4], [3, 2, 9]), block([0, 0, 0], [1, 1, 2], 80), block([4, 0, 0], [1, 1, 1]))
    const rows = toRows(tiles)
    assert.deepEqual([...fromRows(rows)].sort(), [...tiles].sort())
    // Six columns of one row each, with one cut in three by its thicker walls, and the tile on its own.
    assert.equal(rows.length, 5 + 3 + 1)
  })

  it('can have other walls on every side', () => {
    const nose = withWall(null, 'front', 300)
    assert.deepEqual([wallOn(nose, 'front', 8), wallOn(nose, 'top', 8)], [300, 8])
    assert.deepEqual([wallOn(80, 'front', 8), wallOn(null, 'front', 8)], [80, 8])
    // Not just any way of saying the same thing, so that tiles that are alike share a row.
    assert.equal(withWall(nose, 'front', null), null)
    assert.equal(
      ALL_SIDES.reduce<Walls>((walls, side) => withWall(walls, side, 50), 20),
      50,
    )
    const turned = mapWalls(nose, (side) => (side === 'front' ? 'left' : side === 'left' ? 'back' : side))
    assert.deepEqual([wallOn(turned, 'left', 8), wallOn(turned, 'front', 8)], [300, 8])

    const tiles = new Map(block([0, 0, 0], [1, 1, 5]))
    for (const z of [1, 2]) tiles.set(tileKey([0, 0, z]), withWall(20, 'top', 300))
    const rows = toRows(tiles)
    assert.equal(rows.length, 3)
    assert.deepEqual(rows[1], [0, 0, 1, 2, [20, 20, 20, 300, 20, 20]])
    assert.deepEqual([...fromRows(rows)].sort(), [...tiles].sort())
  })

  it('can be solid slag, which has no walls and stays what it is', () => {
    assert.equal(wallOn('slag', 'top', 8), 0)
    assert.equal(withWall('slag', 'top', 300), 'slag')
    assert.equal(
      mapWalls('slag', (side) => side),
      'slag',
    )
    const tiles: Tiles = new Map<number, Walls>([
      ...block([0, 0, 0], [1, 1, 3]),
      ...[...block([0, 0, 3], [1, 1, 2]).keys()].map((key): [number, Walls] => [key, 'slag']),
    ])
    assert.deepEqual(toRows(tiles), [
      [0, 0, 0, 3],
      [0, 0, 3, 2, 'slag'],
    ])
    assert.deepEqual([...fromRows(toRows(tiles))], [...tiles])
  })

  it('hang together only if they touch with their sides', () => {
    assert.equal(allTouch(block([0, 0, 0], [2, 2, 2])), true)
    assert.equal(allTouch(merge(block([0, 0, 0], [1, 1, 1]), block([1, 1, 0], [1, 1, 1]))), false, 'only an edge')
    assert.equal(allTouch(new Map()), true)
  })

  it('can be told as a few large boxes', () => {
    const slab = block([-1, 0, -4], [3, 2, 9])
    assert.deepEqual(boxesOf(slab), [{ min: [-1, 0, -4], size: [3, 2, 9] }])
    const tiles = merge(slab, block([5, 0, 0], [1, 1, 1]), block([0, 2, 0], [1, 3, 1]))
    const boxes = boxesOf(tiles)
    assert.equal(boxes.length, 3)
    assert.deepEqual(boxes.flatMap(boxTiles).map(tileKey).sort(), [...tiles.keys()].sort())
    assert.deepEqual(boxesOf(new Map()), [])
  })

  it('know when two boxes are in each other’s way', () => {
    const box = { min: [0, 0, 0], size: [2, 2, 2] } as const
    assert.equal(overlap(box, { min: [1, 1, 1], size: [3, 1, 1] }), true)
    assert.equal(overlap(box, { min: [2, 0, 0], size: [1, 1, 1] }), false)
  })
})

describe('a path through the tiles', () => {
  it('says where it goes in and comes out, and through which sides', () => {
    const tiles = block([0, 0, 0], [3, 2, 4])
    const [through, ...more] = crossTiles(tiles, { x: -5, y: 0.5, z: 1.5 }, { x: 1, y: 0, z: 0 })
    assert.equal(more.length, 0)
    assert.deepEqual([through.enter, through.exit], [5, 8])
    assert.deepEqual([placeOf(through.tile), through.side], [[0, 0, 1], 'left'])
    assert.deepEqual([placeOf(through.lastTile), through.lastSide], [[2, 0, 1], 'right'])
  })

  it('misses what it does not touch, and what lies behind it', () => {
    const tiles = block([0, 0, 0], [3, 2, 4])
    assert.deepEqual(crossTiles(tiles, { x: -5, y: 2.5, z: 1.5 }, { x: 1, y: 0, z: 0 }), [])
    assert.deepEqual(crossTiles(tiles, { x: 5, y: 0.5, z: 1.5 }, { x: 1, y: 0, z: 0 }), [])
    assert.deepEqual(crossTiles(new Map(), { x: 5, y: 0.5, z: 1.5 }, { x: 1, y: 0, z: 0 }), [])
  })

  it('goes in and out again of a hull with a gap in it', () => {
    const tiles = merge(block([0, 0, 0], [1, 1, 1]), block([3, 0, 0], [2, 1, 1]))
    const path = crossTiles(tiles, { x: -1, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 })
    assert.deepEqual(
      path.map(({ enter, exit }) => [enter, exit]),
      [
        [1, 2],
        [4, 6],
      ],
    )
  })

  it('starts at once when it starts inside', () => {
    const [through] = crossTiles(block([0, 0, 0], [3, 3, 3]), { x: 1.5, y: 1.5, z: 1.5 }, { x: 0, y: 0, z: -1 })
    assert.deepEqual([through.enter, through.exit], [0, 1.5])
  })

  it('works at any angle: the way through is as long as sampling it says', () => {
    const tiles = merge(block([-2, -2, -5], [5, 5, 10]), block([3, 0, 0], [2, 1, 2]))
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
    for (let i = 0; i < 200; i++) {
      const to = { x: random() * 3, y: random() * 3, z: random() * 6 }
      const raw = { x: random(), y: random(), z: random() }
      const size = Math.hypot(raw.x, raw.y, raw.z)
      const direction = { x: raw.x / size, y: raw.y / size, z: raw.z / size }
      const from = { x: to.x - 30 * direction.x, y: to.y - 30 * direction.y, z: to.z - 30 * direction.z }
      const inside = crossTiles(tiles, from, direction).reduce((sum, { enter, exit }) => sum + exit - enter, 0)
      let sampled = 0
      for (let d = 0; d < 60; d += 0.01) {
        const at = [from.x + direction.x * d, from.y + direction.y * d, from.z + direction.z * d]
        if (tiles.has(tileKey(at.map(Math.floor) as [number, number, number]))) sampled += 0.01
      }
      assert.ok(Math.abs(inside - sampled) < 0.08, `${round(inside)} against ${round(sampled)}`)
    }
  })
})
