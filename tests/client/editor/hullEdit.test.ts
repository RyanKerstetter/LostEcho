import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  carveBox,
  emptyHull,
  extrude,
  fillBox,
  flatRegion,
  mirrorPlane,
  moveSelection,
  NOTHING,
  putHardpoint,
  putThruster,
  removeSelection,
  selectAll,
  type Selection,
  setWall,
  turnSelection,
} from '../../../src/client/editor/hullEdit.ts'
import type { Spot } from '../../../src/client/editor/pick.ts'
import { type Hull, LARGEST_HULL, tilesOf } from '../../../src/sim/ships/blueprint.ts'
import { hullProblems } from '../../../src/sim/ships/checks.ts'
import { readHull } from '../../../src/sim/ships/read.ts'
import {
  add,
  ALL_SIDES,
  type Box,
  boxAround,
  faceKey,
  facesOf,
  placeOf,
  type Side,
  SIDES,
  type TileAt,
  tileKey,
  wallOn,
} from '../../../src/sim/ships/tiles.ts'
import { smallHull } from '../../sim/blueprints.ts'

const box = (min: TileAt, size: TileAt): Box => ({ min, size })
const count = (hull: Hull) => tilesOf(hull).size
const has = (hull: Hull, at: TileAt) => tilesOf(hull).has(tileKey(at))
const block = (size: TileAt, min: TileAt = [0, 0, 0]) => fillBox(emptyHull(), box(min, size), null)
const select = (tiles: TileAt[], ids: string[] = []): Selection => ({
  tiles: new Set(tiles.map(tileKey)),
  ids: new Set(ids),
})

/** The middle of one side of a tile. */
const on = (tile: TileAt, side: Side): Spot => {
  const [x, y, z] = add([tile[0] + 0.5, tile[1] + 0.5, tile[2] + 0.5], SIDES[side], 0.5)
  return { tile: tileKey(tile), side, point: { x, y, z } }
}

describe('boxes of tiles', () => {
  it('are added and carved out again', () => {
    const hull = block([3, 2, 4])
    assert.equal(count(hull), 24)
    assert.equal(count(carveBox(hull, box([0, 0, 0], [1, 9, 9]), null)), 16)
    assert.equal(count(fillBox(hull, box([2, 1, 3], [2, 1, 1]), null)), 25, 'only what was not there yet')
  })

  it('come on both sides with the mirror on', () => {
    const both = fillBox(emptyHull(), box([1, 0, 0], [2, 1, 1]), 0)
    assert.deepEqual([...tilesOf(both).keys()].map((key) => placeOf(key)[0]).sort(), [-1, -2, 1, 2].sort())
    assert.equal(count(carveBox(both, box([2, 0, 0], [1, 1, 1]), 0)), 2)
  })

  it('stay within the largest hull there can be', () => {
    const { across, along } = LARGEST_HULL
    const hull = block([99, 1, 99], [-50, 0, -50])
    assert.equal(count(hull), (2 * across + 1) * (2 * along + 1))
    const full = block([25, 9, 25], [-12, 0, -12])
    assert.equal(
      count(fillBox(full, box([-12, 9, -12], [25, 3, 25]), null)),
      25 * 9 * 25,
      'too much at once does nothing',
    )
  })

  it('find the middle of a hull for the mirror, which may be between two tiles', () => {
    assert.equal(mirrorPlane(emptyHull()), 0)
    assert.equal(mirrorPlane(block([5, 1, 1], [-2, 0, 0])), 0)
    assert.equal(mirrorPlane(block([4, 1, 1], [-2, 0, 0])), -1)
    const even = fillBox(block([4, 1, 1], [-2, 0, 0]), box([1, 1, 0], [1, 1, 1]), -1)
    assert.ok(has(even, [1, 1, 0]) && has(even, [-2, 1, 0]))
  })
})

describe('extruding', () => {
  const top = select([
    [0, 1, 0],
    [1, 1, 0],
  ])

  it('pulls tiles out of the hull, and selects the new ends', () => {
    const { hull, selection } = extrude(block([2, 2, 2]), top, 'top', 3, null)
    assert.equal(count(hull), 8 + 6)
    assert.deepEqual(
      [...selection.tiles].map((key) => placeOf(key)[1]),
      [4, 4],
    )
  })

  it('pushes them in', () => {
    const { hull, selection } = extrude(block([2, 2, 2]), top, 'top', -1, null)
    assert.equal(count(hull), 6)
    assert.deepEqual(
      [...selection.tiles].map((key) => placeOf(key)[1]),
      [0, 0],
    )
  })

  it('does the same on the other side with the mirror on', () => {
    const hull = block([3, 1, 1], [-1, 0, 0])
    const wide = extrude(hull, select([[1, 0, 0]]), 'right', 2, 0).hull
    assert.ok(has(wide, [3, 0, 0]) && has(wide, [-3, 0, 0]))
  })

  it('gives new tiles the walls of those they came from', () => {
    const thick = setWall(block([1, 1, 1]), facesOf([tileKey([0, 0, 0])]), 80, null)
    const long = extrude(thick, select([[0, 0, 0]]), 'back', 1, null).hull
    assert.equal(tilesOf(long).get(tileKey([0, 0, 1])), 80)
  })
})

describe('moving', () => {
  it('takes tiles along with the hardpoints on them', () => {
    const all = select([...tilesOf(smallHull).keys()].map(placeOf))
    const { hull, selection } = moveSelection(smallHull, all, [0, 2, -1], { copy: false, mirror: null })
    assert.equal(count(hull), count(smallHull))
    assert.deepEqual(hull.hardpoints[0].at, [0, 3, -3])
    assert.deepEqual(hull.thrusters[0].at, smallHull.thrusters[0].at, 'a thruster only moves if it is selected')
    assert.equal(selection.tiles.size, count(smallHull))
  })

  it('makes a copy, with new names for everything', () => {
    const { hull, selection } = moveSelection(smallHull, select([], ['hardpoint-1', 'thruster-1']), [0, 0, 1], {
      copy: true,
      mirror: null,
    })
    assert.equal(hull.hardpoints.length, smallHull.hardpoints.length + 1)
    assert.deepEqual([...selection.ids], ['hardpoint-5', 'thruster-2'])
    assert.ok(readHull(hull))
  })

  it('moves the other side the other way with the mirror on', () => {
    const hull = block([5, 1, 1], [-2, 0, 0])
    const { hull: moved } = moveSelection(hull, select([[2, 0, 0]]), [1, 0, 0], { copy: false, mirror: 0 })
    assert.ok(has(moved, [3, 0, 0]) && has(moved, [-3, 0, 0]) && !has(moved, [2, 0, 0]) && !has(moved, [-2, 0, 0]))
  })

  it('does nothing if it would lead out of bounds', () => {
    const hull = block([1, 1, 1])
    assert.equal(moveSelection(hull, select([[0, 0, 0]]), [99, 0, 0], { copy: false, mirror: null }).hull, hull)
  })
})

describe('turning', () => {
  const plank = fillBox(block([1, 1, 4]), box([0, 1, 0], [1, 1, 1]), null)
  const all = selectAll(plank)

  it('goes a quarter round, and is back where it was after four times', () => {
    const once = turnSelection(plank, all, 1, { copy: false, mirror: null })
    assert.deepEqual(boxAround(tilesOf(once.hull)).size, [4, 2, 1])
    let now = once
    for (let i = 0; i < 3; i++) now = turnSelection(now.hull, now.selection, 1, { copy: false, mirror: null })
    assert.deepEqual(now.hull.tiles, plank.tiles)
  })

  it('takes the hardpoints on it along', () => {
    const { item } = putHardpoint(plank, { size: 'small' }, on([0, 0, 3], 'top'))
    const armed: Hull = { ...plank, hardpoints: [{ ...item, id: 'hardpoint-1' }] }
    const { hull } = turnSelection(armed, all, 2, { copy: false, mirror: null })
    assert.deepEqual(hullProblems(hull), [])
    assert.equal(hull.hardpoints[0].side, 'left')
  })
})

describe('the rest of a selection', () => {
  it('can be deleted, and then nothing is selected', () => {
    const hull = removeSelection(smallHull, select([[1, 1, 3]], ['hardpoint-2', 'thruster-1']), null)
    assert.equal(count(hull), count(smallHull) - 1)
    assert.deepEqual([hull.hardpoints.length, hull.thrusters.length], [3, 0])
    assert.equal(removeSelection(smallHull, NOTHING, null), smallHull)
    const all = removeSelection(smallHull, selectAll(smallHull), null)
    assert.deepEqual([all.tiles.length, all.hardpoints.length, all.thrusters.length], [0, 0, 0])
  })

  it('can be given its own walls, and go back to those of the hull', () => {
    const thick = setWall(smallHull, facesOf([tileKey([0, 0, -4])]), 120, null)
    assert.equal(tilesOf(thick).get(tileKey([0, 0, -4])), 120)
    const back = setWall(thick, facesOf([tileKey([0, 0, -4])]), smallHull.wallMm, null)
    assert.equal(tilesOf(back).get(tileKey([0, 0, -4])), null)
    const other = setWall(thick, null, 20, null)
    assert.equal(other.wallMm, 20)
    assert.equal(tilesOf(other).get(tileKey([0, 0, -4])), 120, 'tiles with their own walls keep them')
  })

  it('can have armour on one side only, which goes along when it is moved, turned or mirrored', () => {
    const row = block([3, 1, 1], [-1, 0, 0])
    const wall = (hull: Hull, at: TileAt, side: Side) => wallOn(tilesOf(hull).get(tileKey(at)) ?? null, side, 8)
    const plated = setWall(row, new Set([faceKey(tileKey([1, 0, 0]), 'right')]), 300, 0)
    assert.deepEqual([wall(plated, [1, 0, 0], 'right'), wall(plated, [1, 0, 0], 'top')], [300, 8])
    assert.deepEqual([wall(plated, [-1, 0, 0], 'left'), wall(plated, [-1, 0, 0], 'right')], [300, 8], 'mirrored')

    const one = setWall(block([1, 1, 1]), new Set([faceKey(tileKey([0, 0, 0]), 'front')]), 300, null)
    const only = select([[0, 0, 0]])
    const moved = moveSelection(one, only, [0, 2, 0], { copy: false, mirror: null }).hull
    assert.equal(wall(moved, [0, 2, 0], 'front'), 300)
    let turned = one
    const sides = new Set<Side>()
    for (let i = 0; i < 4; i++) {
      turned = turnSelection(turned, only, 1, { copy: false, mirror: null }).hull
      const [side, ...more] = ALL_SIDES.filter((way) => wall(turned, [0, 0, 0], way) === 300)
      assert.equal(more.length, 0)
      sides.add(side)
    }
    assert.deepEqual([...sides].sort(), ['back', 'front', 'left', 'right'])
    assert.equal(wall(turned, [0, 0, 0], 'front'), 300, 'back where it was')

    const right = setWall(block([1, 1, 1], [3, 0, 0]), new Set([faceKey(tileKey([3, 0, 0]), 'right')]), 300, null)
    const pair = fillBox(right, box([-3, 0, 0], [1, 1, 1]), null)
    const both = setWall(pair, new Set([faceKey(tileKey([-3, 0, 0]), 'left')]), 200, null)
    const apart = moveSelection(both, select([[3, 0, 0]]), [2, 0, 0], { copy: false, mirror: 0 }).hull
    assert.deepEqual([wall(apart, [5, 0, 0], 'right'), wall(apart, [-5, 0, 0], 'left')], [300, 200])
  })

  it('can be a whole wall at once', () => {
    const step = fillBox(block([4, 1, 4]), box([0, 1, 0], [4, 1, 2]), null)
    const lower = flatRegion(tilesOf(step), tileKey([0, 0, 3]), 'top')
    assert.equal(lower.size, 8)
    assert.equal(flatRegion(tilesOf(step), tileKey([0, 1, 0]), 'top').size, 8)
    assert.equal(flatRegion(tilesOf(step), tileKey([0, 0, 0]), 'left').size, 6)
  })
})

describe('hardpoints', () => {
  const plate = block([7, 1, 7], [-3, 0, -3])

  it('go where the pointer is, or as near to it as they fit', () => {
    const middle = putHardpoint(plate, { size: 'medium' }, on([0, 0, 0], 'top'))
    assert.deepEqual([middle.item.at, middle.problem], [[0, 0, 0], null])
    const corner = putHardpoint(plate, { size: 'medium' }, on([3, 0, 3], 'top'))
    assert.deepEqual([corner.item.at, corner.problem], [[2, 0, 2], null])
    const narrow = putHardpoint(block([2, 1, 2]), { size: 'medium' }, on([0, 0, 0], 'top'))
    assert.equal(narrow.problem, 'NOT ON HULL')
  })

  it('keep out of each other\u2019s way', () => {
    const { item } = putHardpoint(plate, { size: 'small' }, on([0, 0, 0], 'top'))
    const taken: Hull = { ...plate, hardpoints: [{ ...item, id: 'hardpoint-1' }] }
    assert.equal(putHardpoint(taken, { size: 'small' }, on([0, 0, 0], 'top')).problem, 'BLOCKED')
    const moved = putHardpoint(taken, { size: 'small', id: 'hardpoint-1' }, on([0, 0, 0], 'top'))
    assert.equal(moved.problem, null, 'but not out of their own')
  })
})

describe('thrusters', () => {
  const hull = block([4, 4, 6], [-2, -2, 0])

  it('go against the back of the hull, as near to the pointer as they fit', () => {
    const { item, problem } = putThruster(hull, { part: 'thruster-600' }, on([0, 0, 5], 'back'))
    assert.deepEqual([item.at, problem], [[0, 0, 6], null])
    const corner = putThruster(hull, { part: 'thruster-600' }, on([1, 1, 5], 'back'))
    assert.equal(corner.problem, null, 'half of it may hang over the edge')
    assert.ok(corner.item.at.includes(0) && corner.item.at.includes(1))
    const small = putThruster(hull, { part: 'thruster-150' }, on([1, 1, 5], 'back'))
    assert.deepEqual([small.item.at, small.problem], [[1, 1, 6], null])
  })

  it('go beside the hull too, but not where the hull is in their way', () => {
    const beside = putThruster(hull, { part: 'thruster-150' }, on([1, 0, 4], 'right'))
    assert.equal(beside.problem, null)
    assert.equal(beside.item.at[0], 2)
    assert.ok(putThruster(hull, { part: 'thruster-150' }, on([0, 0, 0], 'front')).problem)
  })
})

describe('a hull drawn like this', () => {
  it('is as good as any other', () => {
    let hull = { ...block([3, 3, 6], [-1, -1, 0]), name: 'TUG' }
    const { item } = putThruster(hull, { part: 'thruster-150' }, on([0, 0, 5], 'back'))
    hull = { ...hull, thrusters: [{ ...item, id: 'thruster-1' }] }
    assert.deepEqual(hullProblems(hull), [])
    assert.ok(readHull(hull))
  })
})
