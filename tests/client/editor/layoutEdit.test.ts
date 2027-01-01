import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addMount,
  addPart,
  EMPTY_LAYOUT,
  hardpointUnder,
  moveParts,
  numbersOf,
  putMount,
  putPart,
  rename,
  removeParts,
  turnParts,
} from '../../../src/client/editor/layoutEdit.ts'
import type { Ray } from '../../../src/client/editor/pick.ts'
import { normalize, type Vec3 } from '../../../src/sim/math/vec3.ts'
import { createShip, massOf } from '../../../src/sim/ship.ts'
import type { Hull, Layout } from '../../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../../src/sim/ships/brawler.ts'
import { layoutProblems } from '../../../src/sim/ships/checks.ts'
import { buildDesign } from '../../../src/sim/ships/compile.ts'
import { readLayout } from '../../../src/sim/ships/read.ts'
import { deltaVLeft, fullAcceleration } from '../../../src/sim/systems/thrusters.ts'
import { blockRows, smallHull, smallLayout, smallShip } from '../../sim/blueprints.ts'

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const ray = (from: Vec3, direction: Vec3): Ray => ({ from, direction: normalize(direction) })
const down = (x: number, z: number) => ray(vec(x, 50, z), vec(0, -1, 0))

/** An empty box, 6 × 4 × 10. */
const box: Hull = { ...smallHull, tiles: blockRows([0, 0, 0], [6, 4, 10]), hardpoints: [], thrusters: [] }
const empty = EMPTY_LAYOUT
const reactor = { part: 'reactor-250', axes: 'xyz' } as const
const tank = { part: 'tank-20', axes: 'xyz' } as const

describe('putting components into a hull', () => {
  it('sets them down on the far wall, with their middle under the pointer', () => {
    const { item, problem } = putPart(box, empty, reactor, down(3, 5), null)!
    assert.deepEqual([item.at, problem], [[2, 0, 4], null])
    const fromBelow = putPart(box, empty, reactor, ray(vec(3, -50, 5), vec(0, 1, 0)), null)!
    assert.deepEqual(fromBelow.item.at, [2, 2, 4])
    assert.equal(putPart(box, empty, reactor, down(30, 5), null), null, 'and nowhere if the pointer is not on the hull')
  })

  it('stacks them on what is already there', () => {
    const one = addPart(empty, putPart(box, empty, reactor, down(3, 5), null)!.item)
    const { item, problem } = putPart(box, one.layout, reactor, down(3, 5), null)!
    assert.deepEqual([item.at, problem], [[2, 2, 4], null])
  })

  it('slides them a little to where they fit', () => {
    const corner = putPart(box, empty, tank, down(0.1, 0.1), null)!
    assert.deepEqual([corner.item.at, corner.problem], [[0, 0, 0], null])
    const full: Layout = { ...empty, parts: [{ id: 'a', part: 'tank-20', at: [2, 0, 3], axes: 'xyz' }] }
    const beside = putPart(box, full, reactor, ray(vec(-50, 1, 5), vec(1, 0, 0)), null)!
    assert.deepEqual([beside.item.at, beside.problem], [[0, 0, 4], null], 'against the side that is seen')
  })

  it('never shows it where it does not fit as long as there is room for it somewhere', () => {
    // A hull with a tall tank on one side of its nose, a reactor behind it, and a free column beside the tank.
    const hull: Hull = { ...box, tiles: blockRows([0, 0, 0], [5, 4, 9]) }
    const full: Layout = {
      ...empty,
      parts: [
        { id: 'tank', part: 'tank-45', at: [2, 0, 0], axes: 'xzy' },
        { id: 'reactor-1', part: 'reactor-800', at: [0, 0, 3], axes: 'xyz' },
        { id: 'reactor-2', part: 'reactor-800', at: [0, 0, 6], axes: 'xyz' },
      ],
    }
    assert.deepEqual(layoutProblems(hull, full), [])
    const hold = { part: 'cargo-25', axes: 'xzy' } as const
    const from = vec(-18, 22, -20)
    let seen = 0
    for (let x = 0.25; x < 5; x += 0.5)
      for (let z = 0.25; z < 9; z += 0.5)
        for (const y of [0, 2, 4]) {
          const put = putPart(hull, full, hold, ray(from, vec(x + 18, y - 22, z + 20)), null)
          if (!put) continue
          seen++
          assert.equal(put.problem, null, `pointing at ${x}, ${y}, ${z}`)
        }
    assert.ok(seen > 300)
    // On top of the reactor there is no room, so it goes into the column and not into the air above.
    const { item } = putPart(hull, full, hold, down(1, 3.5), null)!
    assert.deepEqual(item.at, [0, 0, 1])
  })

  it('takes the free place that is nearest to the pointer', () => {
    const long: Hull = { ...box, tiles: blockRows([0, 0, 0], [6, 4, 14]) }
    const wall = (x: number) =>
      [0, 2].flatMap((y) =>
        [3, 7].map((z) => ({ id: `t${x}${y}${z}`, part: 'tank-20', at: [x, y, z], axes: 'xyz' }) as const),
      )
    const row: Layout = { ...empty, parts: [...wall(0), ...wall(2), ...wall(4)] }
    assert.deepEqual(layoutProblems(long, row), [])
    // Only the first three and the last three tiles along the hull are free.
    for (const [z, wanted] of [
      [6, 1],
      [8, 11],
    ]) {
      const { item, problem } = putPart(long, row, reactor, down(3, z), null)!
      assert.deepEqual([item.at[0], item.at[2], problem], [2, wanted, null])
    }
  })

  it('turns it if it only fits another way', () => {
    const flat: Hull = { ...box, tiles: blockRows([0, 0, 0], [4, 2, 2]) }
    const { item, problem } = putPart(flat, empty, tank, down(2, 1), null)!
    assert.deepEqual([item.at, item.axes, problem], [[0, 0, 0], 'zyx', null])
  })

  it('says so if there is no room, and stays inside the hull', () => {
    const low: Hull = { ...box, tiles: blockRows([0, 0, 0], [6, 2, 6]) }
    const full: Layout = { ...empty, parts: [{ id: 'a', part: 'tank-20', at: [2, 0, 1], axes: 'xyz' }] }
    const { item, problem } = putPart(low, full, { part: 'tank-45', axes: 'xyz' }, down(3, 3), null)!
    assert.ok(problem)
    assert.equal(item.at[1], 0)
  })

  it('says so if the hull is too small', () => {
    const tiny: Hull = { ...box, tiles: blockRows([0, 0, 0], [1, 1, 1]) }
    assert.equal(putPart(tiny, empty, reactor, down(0.5, 0.5), null)!.problem, 'OUTSIDE')
  })

  it('goes to one layer if that is all that shows', () => {
    const layer = { axis: 1, index: 1, up: true } as const
    assert.deepEqual(
      putPart(box, empty, { part: 'coolant-100', axes: 'xyz' }, down(3.5, 5.5), layer)!.item.at,
      [3, 1, 5],
    )
    assert.deepEqual(putPart(box, empty, reactor, down(3, 5), layer)!.item.at, [2, 1, 4])
    const top = putPart(box, empty, reactor, down(3, 5), { ...layer, index: 3 })!
    assert.deepEqual([top.item.at, top.problem], [[2, 2, 4], null], 'a tall one reaches into the next')
  })

  it('gives every component a name of its own', () => {
    const one = addPart(empty, { id: '', part: 'lock-radar-1', at: [0, 0, 0], axes: 'xyz' })
    const two = addPart(one.layout, { id: '', part: 'lock-radar-1', at: [1, 0, 0], axes: 'xyz' })
    assert.deepEqual(
      two.layout.parts.map(({ id }) => id),
      ['lock-radar-1', 'lock-radar-2'],
    )
    assert.equal(two.id, 'lock-radar-2')
    assert.ok(readLayout(two.layout))
  })
})

describe('hardpoints', () => {
  const bare: Layout = { ...smallLayout, mounts: [] }

  it('take what fits on them', () => {
    const { item, problem } = putMount(smallHull, bare, { part: 'ciws-20', turned: false }, 'hardpoint-1')
    assert.equal(problem, null)
    const { layout } = addMount(bare, item)
    assert.deepEqual(layout.mounts, [{ id: 'ciws-1', part: 'ciws-20', hardpoint: 'hardpoint-1', turned: false }])
    assert.equal(putMount(smallHull, bare, { part: 'turret-40', turned: false }, 'hardpoint-1').problem, 'TOO BIG')
  })

  it('turn something that would be in the way of something else', () => {
    const crowded: Hull = {
      ...smallHull,
      hardpoints: [
        { id: 'a', size: 'small', at: [1, 0, -2], side: 'right' },
        { id: 'b', size: 'small', at: [1, 0, 0], side: 'right' },
      ],
    }
    const one = addMount(empty, putMount(crowded, empty, { part: 'radiator-64', turned: false }, 'a').item)
    const other = putMount(crowded, one.layout, { part: 'radiator-64', turned: false }, 'b')
    assert.deepEqual([other.problem, other.item.turned], [null, true])
  })

  it('are easy to hit, and only those that fit count', () => {
    const at = (x: number, z: number, part: string) => hardpointUnder(smallHull, part, down(x, z))
    assert.equal(at(0.5, -1.5, 'ciws-20'), 'hardpoint-1')
    assert.equal(at(1.2, -1.5, 'ciws-20'), 'hardpoint-1', 'a little beside it is near enough')
    assert.equal(at(30, 30, 'ciws-20'), null)
    assert.equal(at(0.5, -1.5, 'turret-40'), 'hardpoint-4', 'on the other side of the ship')
  })
})

describe('changing a layout', () => {
  it('moves components, or copies them', () => {
    const { layout, ids } = moveParts(smallLayout, new Set(['coolant-1']), [0, 0, 3], { copy: false })
    assert.deepEqual(layout.parts.find(({ id }) => id === 'coolant-1')!.at, [1, 1, 1])
    assert.deepEqual([...ids], ['coolant-1'])
    const copied = moveParts(smallLayout, new Set(['coolant-1']), [0, 0, 3], { copy: true })
    assert.deepEqual([...copied.ids], ['coolant-3'])
    assert.equal(copied.layout.parts.length, smallLayout.parts.length + 1)
  })

  it('turns them round their middle, and back again', () => {
    const one = addPart(empty, { id: '', part: 'tank-20', at: [2, 0, 3], axes: 'xyz' }).layout
    const ids = new Set(['tank-1'])
    const turned = turnParts(one, ids, 1)
    assert.deepEqual(turned.parts[0], { id: 'tank-1', part: 'tank-20', at: [1, 0, 4], axes: 'zyx' })
    assert.deepEqual(turnParts(turned, ids, 1), one)
    assert.deepEqual(layoutProblems(box, turned), [])
  })

  it('turns something on a hardpoint where it is', () => {
    const turned = turnParts(smallLayout, new Set(['radiator-1']), 1)
    assert.equal(turned.mounts.find(({ id }) => id === 'radiator-1')!.turned, true)
  })

  it('removes and names components', () => {
    const less = removeParts(smallLayout, new Set(['coolant-1', 'ciws-1']))
    assert.deepEqual([less.parts.length, less.mounts.length], [7, 2])
    const named = rename(smallLayout, 'reactor-1', 'OLD FAITHFUL')
    assert.equal(named.parts.find(({ id }) => id === 'reactor-1')!.label, 'OLD FAITHFUL')
    assert.ok(!('label' in rename(named, 'reactor-1', '').parts.find(({ id }) => id === 'reactor-1')!))
    assert.equal(rename(smallLayout, 'ciws-1', 'BUZZ').mounts[0].label, 'BUZZ')
  })
})

describe('the numbers of a ship', () => {
  it('add up everything on it', () => {
    const { massKg, thrustN, drawW, outputW, freeTiles } = numbersOf(smallHull, smallLayout)
    assert.ok(massKg > 10_000 && massKg < 30_000)
    assert.deepEqual([thrustN, outputW, freeTiles], [150_000, 250_000, 72 - 24 - 2 - 3 - 4 - 3])
    assert.equal(drawW, 15_000)
    const withRadar = { ...smallLayout, parts: [{ id: 'r', part: 'radar-x10', at: [0, 0, 0], axes: 'xyz' } as const] }
    assert.ok(numbersOf(smallHull, withRadar).drawW > 130_000, 'a radar counts as switched on')
    assert.ok(numbersOf(smallHull, EMPTY_LAYOUT).massKg < massKg)
  })

  it('are those it will have in flight', () => {
    for (const plans of [smallShip, BRAWLER_PLANS]) {
      const ship = createShip({ id: 1, team: 0, number: 1, design: buildDesign(plans), position: vec(0, 0, 0) })
      const { massKg, thrustN } = numbersOf(plans.hull, plans.layout)
      assert.ok(Math.abs(massKg - massOf(ship)) < 0.01, `${massKg} kg should be ${massOf(ship)}`)
      assert.ok(Math.abs(numbersOf(plans.hull, plans.layout).deltaVMps - deltaVLeft(ship)) < 0.01)
      const push = fullAcceleration(ship)
      assert.ok(Math.abs(thrustN / massKg - push) < 0.0001, `${thrustN / massKg} m/s² should be ${push}`)
    }
  })
})
