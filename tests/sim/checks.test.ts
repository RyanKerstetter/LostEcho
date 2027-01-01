import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Hardpoint, Hull, Layout, Mount, PlacedPart, Thruster } from '../../src/sim/ships/blueprint.ts'
import { checklist, hullProblems, layoutProblems, shipProblems } from '../../src/sim/ships/checks.ts'
import type { TileAt } from '../../src/sim/ships/tiles.ts'
import { blockRows, smallHull, smallLayout, smallShip } from './blueprints.ts'
import { lancePlans } from './railguns.ts'

const hullWith = (changes: Partial<Hull>): Hull => ({ ...smallHull, ...changes })
const hardpoint = (at: TileAt, changes: Partial<Hardpoint> = {}): Hardpoint => ({
  id: 'hardpoint-9',
  size: 'small',
  at,
  side: 'top',
  ...changes,
})
const withHardpoint = (at: TileAt, changes: Partial<Hardpoint> = {}, hull: Hull = smallHull) =>
  hullProblems({ ...hull, hardpoints: [...hull.hardpoints, hardpoint(at, changes)] })
const withThruster = (at: TileAt, changes: Partial<Thruster> = {}, hull: Hull = smallHull) =>
  hullProblems({ ...hull, thrusters: [...hull.thrusters, { id: 'thruster-9', part: 'thruster-150', at, ...changes }] })
const about = (id: string, text: string) => ({ text, ids: [id] })

describe('a hull', () => {
  it('has nothing wrong with it if everything fits', () => assert.deepEqual(hullProblems(smallHull), []))

  it('needs tiles, and they have to hang together', () => {
    assert.deepEqual(hullProblems(hullWith({ tiles: [], hardpoints: [], thrusters: [] })), [{ text: 'EMPTY', ids: [] }])
    const tiles = [...smallHull.tiles, ...blockRows([5, 0, 0], [1, 1, 1])]
    assert.deepEqual(hullProblems(hullWith({ tiles })), [{ text: 'IN PIECES', ids: [] }])
  })

  it('needs tiles under all of a hardpoint', () => {
    assert.deepEqual(withHardpoint([0, 1, 1]), [])
    assert.deepEqual(withHardpoint([0, 2, 1]), [about('hardpoint-9', 'NOT ON HULL')])
    assert.deepEqual(withHardpoint([1, 1, 2], { size: 'medium' }), [about('hardpoint-9', 'NOT ON HULL')])
  })

  it('needs free space over a hardpoint', () => {
    assert.deepEqual(withHardpoint([0, 0, 1]), [about('hardpoint-9', 'BLOCKED')], 'under a tile')
    assert.deepEqual(withHardpoint([0, 1, -2]), [about('hardpoint-1', 'BLOCKED'), about('hardpoint-9', 'BLOCKED')])
    assert.deepEqual(withHardpoint([0, 0, 3], { side: 'back' }), [
      about('hardpoint-9', 'BLOCKED'),
      about('thruster-1', 'BLOCKED'),
    ])
  })

  it('holds thrusters by their front or by a side', () => {
    assert.deepEqual(withThruster([1, 1, 4]), [])
    assert.deepEqual(withThruster([1, 2, 2]), [], 'lying on top')
    assert.deepEqual(withThruster([1, 1, 5]), [about('thruster-9', 'LOOSE')])
    // A big one with only a quarter of its front on the hull.
    assert.deepEqual(withThruster([1, 1, 4], { part: 'thruster-600' }), [about('thruster-9', 'LOOSE')])
  })

  it('needs free space for a thruster and behind it', () => {
    assert.deepEqual(withThruster([1, 1, 2]), [about('thruster-9', 'BLOCKED')], 'inside the hull')
    assert.deepEqual(withThruster([1, 1, -6]), [about('thruster-9', 'BLOCKED')], 'burning into the hull')
    assert.deepEqual(withThruster([0, 0, 4]), [about('thruster-1', 'BLOCKED'), about('thruster-9', 'BLOCKED')])
  })
})

describe('slag', () => {
  /** A layer of it in front of the hull, and one in the hull itself. */
  const plated = hullWith({ tiles: [...smallHull.tiles, ...blockRows([-1, -1, -5], [3, 3, 1], 'slag')] })
  const filled = hullWith({
    tiles: [...blockRows([-1, -1, -4], [3, 3, 7]), ...blockRows([-1, -1, 3], [3, 3, 1], 'slag')],
  })

  it('is part of the hull, but nothing else holds on to it', () => {
    assert.deepEqual(hullProblems(plated), [])
    assert.deepEqual(withHardpoint([0, 1, -5], {}, plated), [about('hardpoint-9', 'NOT ON HULL')])
    assert.deepEqual(hullProblems({ ...filled, hardpoints: [] }), [about('thruster-1', 'LOOSE')])
    assert.deepEqual(hullProblems(hullWith({ tiles: blockRows([0, 0, 0], [2, 2, 2], 'slag') })), [
      { text: 'EMPTY', ids: [] },
    ])
  })

  it('has no room for components', () => {
    const block: PlacedPart = { id: 'new', part: 'armour-block', at: [0, 0, -5], axes: 'xyz' }
    assert.deepEqual(layoutProblems(plated, { ...smallLayout, parts: [...smallLayout.parts, block] }), [
      about('new', 'IN SLAG'),
    ])
    assert.deepEqual(layoutProblems(filled, smallLayout), [about('tank-1', 'IN SLAG'), about('hold-1', 'IN SLAG')])
  })
})

describe('a layout', () => {
  const problems = (changes: Partial<Layout>, hull: Hull = smallHull) =>
    layoutProblems(hull, { ...smallLayout, ...changes })
  const withPart = (part: Partial<PlacedPart>) =>
    problems({
      parts: [...smallLayout.parts, { id: 'new', part: 'armour-block', at: [-1, 1, -4], axes: 'xyz', ...part }],
    })
  const withMounts = (...mounts: Partial<Mount>[]) =>
    problems({
      mounts: mounts.map((mount, i) => ({
        id: `new-${i + 1}`,
        part: 'ciws-20',
        hardpoint: 'hardpoint-1',
        turned: false,
        ...mount,
      })),
    })

  it('has nothing wrong with it if everything fits', () => {
    assert.deepEqual(problems({}), [])
    assert.deepEqual(withPart({}), [])
  })

  it('keeps everything inside the hull', () => {
    assert.deepEqual(withPart({ at: [-1, 2, -4] }), [about('new', 'OUTSIDE')])
    assert.deepEqual(withPart({ part: 'tank-2', at: [0, 1, 3] }), [about('new', 'OUTSIDE')])
    assert.deepEqual(withPart({ part: 'tank-2', at: [0, 1, 3], axes: 'zyx' }), [], 'turned, it fits')
  })

  it('has one component in each place', () => {
    assert.deepEqual(withPart({ at: [0, 0, -2] }), [about('reactor-1', 'OVERLAP'), about('new', 'OVERLAP')])
  })

  it('has parts on hardpoints that can carry them', () => {
    assert.deepEqual(withMounts({}, { hardpoint: 'hardpoint-4' }), [], 'a small one also fits on a bigger mount')
    assert.deepEqual(withMounts({ part: 'turret-40' }), [about('new-1', 'TOO BIG')])
    assert.deepEqual(withMounts({ part: 'autocannon-100' }), [about('new-1', 'TOO BIG')])
    assert.deepEqual(withMounts({ hardpoint: 'gone' }), [about('new-1', 'NO HARDPOINT')])
    assert.deepEqual(withMounts({}, {}), [about('new-1', 'OVERLAP'), about('new-2', 'OVERLAP')])
  })

  it('leaves room behind a hardpoint for what reaches into the hull', () => {
    assert.deepEqual(withPart({ at: [0, 1, -2] }), [about('new', 'OVERLAP'), about('ciws-1', 'OVERLAP')])
    assert.deepEqual(withPart({ at: [0, 1, -1] }), [])
    // The turret takes the whole layer that it stands on, 3 by 3 tiles.
    const turret: Mount = { id: 'turret-1', part: 'turret-40', hardpoint: 'hardpoint-4', turned: false }
    const inside = (at: TileAt): PlacedPart[] => [{ id: 'new', part: 'armour-block', at, axes: 'xyz' }]
    assert.deepEqual(problems({ parts: inside([1, 0, 1]), mounts: [turret] }), [])
    for (const at of [
      [0, -1, 0],
      [-1, -1, -1],
      [1, -1, 1],
    ] as const)
      assert.deepEqual(problems({ parts: inside(at), mounts: [turret] }), [
        about('new', 'OVERLAP'),
        about('turret-1', 'OVERLAP'),
      ])
    // Two mounts can also be in each other's way behind the walls.
    const beside: Hardpoint = { id: 'hardpoint-9', size: 'small', at: [1, -1, 0], side: 'right' }
    const hull = hullWith({ hardpoints: [...smallHull.hardpoints, beside] })
    const ciws: Mount = { id: 'ciws-9', part: 'ciws-20', hardpoint: 'hardpoint-9', turned: false }
    assert.deepEqual(problems({ parts: [], mounts: [turret, ciws] }, hull), [
      about('turret-1', 'OVERLAP'),
      about('ciws-9', 'OVERLAP'),
    ])
  })

  it('has room for a large gun two layers deep, without the corners', () => {
    const large: Hardpoint = { id: 'hardpoint-1', size: 'large', at: [0, 2, 0], side: 'top' }
    const big = hullWith({ tiles: blockRows([-3, -2, -4], [7, 5, 8]), hardpoints: [large], thrusters: [] })
    const mounts: Mount[] = [{ id: 'gun', part: 'turret-100', hardpoint: 'hardpoint-1', turned: false }]
    const block = (at: TileAt) =>
      problems({ parts: [{ id: 'new', part: 'armour-block', at, axes: 'xyz' }], mounts }, big)
    assert.deepEqual(block([2, 2, 2]), [], 'in a corner')
    assert.deepEqual(block([-2, 1, 2]), [], 'in a corner below it')
    assert.deepEqual(block([0, 0, 0]), [], 'below the gun')
    const overlap = [about('new', 'OVERLAP'), about('gun', 'OVERLAP')]
    assert.deepEqual(block([0, 1, 0]), overlap)
    assert.deepEqual(block([2, 1, 1]), overlap)
    const thin = hullWith({ tiles: blockRows([-3, 2, -4], [7, 1, 8]), hardpoints: [large], thrusters: [] })
    assert.deepEqual(problems({ parts: [], mounts }, thin), [about('gun', 'TOO SHALLOW')])
  })

  it('has inside parts inside and outside parts outside', () => {
    assert.deepEqual(withPart({ part: 'ciws-20' }), [about('new', 'NOT INSIDE')])
    assert.deepEqual(withMounts({ part: 'reactor-250' }), [about('new-1', 'TOO BIG')])
  })

  it('leaves room for radiators to fold out', () => {
    const wing = hullWith({ tiles: [...smallHull.tiles, ...blockRows([-5, 0, 3], [4, 1, 1])] })
    assert.deepEqual(problems({}, wing), [about('radiator-1', 'BLOCKED')])
  })

  it('leaves guns that fire forward a clear view', () => {
    const wing = hullWith({ tiles: [...smallHull.tiles, ...blockRows([2, 0, -4], [1, 1, 1])] })
    assert.deepEqual(problems({}, wing), [about('autocannon-1', 'BLOCKED')])
  })
})

describe('a ship', () => {
  it('needs a few things to work', () => {
    assert.ok(checklist(smallHull, smallLayout).every(({ done }) => done))
    assert.deepEqual(
      checklist({ ...smallHull, thrusters: [] }, { ...smallLayout, parts: smallLayout.parts.slice(0, 1) }).map(
        ({ label, done }) => [label, done],
      ),
      [
        ['REACTOR', false],
        ['COMPUTER', true],
        ['GYROS', false],
        ['THRUSTER', false],
        ['TANK', false],
      ],
    )
  })

  it('is ready when nothing is wrong and nothing is missing', () => {
    assert.deepEqual(shipProblems(smallShip), [])
    const parts = smallLayout.parts.filter(({ id }) => id !== 'gyro-1')
    assert.deepEqual(shipProblems({ ...smallShip, layout: { ...smallLayout, parts } }), [{ text: 'NO GYROS', ids: [] }])
  })
})

describe('a railgun', () => {
  const { hull, layout } = lancePlans('medium')
  const [railgun] = layout.mounts
  const only = (size: 'medium' | 'large', changes: Partial<Layout>, more: Partial<Hull> = {}) => {
    const plans = lancePlans(size)
    return layoutProblems({ ...plans.hull, ...more }, { ...plans.layout, parts: [], mounts: [], ...changes })
  }
  const block = (at: TileAt): PlacedPart[] => [{ id: 'new', part: 'armour-block', at, axes: 'xyz' }]

  it('fits in a ship that is long enough', () => {
    assert.deepEqual(shipProblems(lancePlans('medium')), [])
    assert.deepEqual(shipProblems(lancePlans('large')), [])
  })

  it('needs a medium or a large hardpoint', () => {
    const on = (part: string, size: 'small' | 'medium' | 'large') =>
      layoutProblems(
        { ...hull, hardpoints: [{ ...hull.hardpoints[0], size }] },
        { ...layout, parts: [], mounts: [{ ...railgun, part }] },
      ).map(({ text }) => text)
    assert.deepEqual(on('railgun-30', 'small'), ['TOO BIG'])
    assert.deepEqual(on('railgun-30', 'medium'), [])
    assert.deepEqual(on('railgun-30', 'large'), [])
    assert.deepEqual(on('railgun-60', 'medium'), ['TOO BIG'])
  })

  it('runs deep into the ship, and nothing else can be there', () => {
    const overlap = ['OVERLAP', 'OVERLAP']
    const texts = (size: 'medium' | 'large', at: TileAt) =>
      only(size, { parts: block(at), mounts: [lancePlans(size).layout.mounts[0]] }).map(({ text }) => text)
    assert.deepEqual(texts('medium', [1, 1, 0]), overlap, 'under the mount')
    assert.deepEqual(texts('medium', [1, 1, 4]), overlap, 'as wide as the mount all the way back')
    assert.deepEqual(texts('medium', [2, 1, 4]), [], 'beside the rails')
    assert.deepEqual(texts('medium', [0, 0, 5]), [], 'behind them')
    assert.deepEqual(texts('large', [1, 1, 8]), overlap)
    assert.deepEqual(texts('large', [2, 1, 8]), [])
    assert.deepEqual(texts('large', [0, 0, 9]), [])
  })

  it('does not fit in a ship that is too short for it', () => {
    const short = { tiles: blockRows([-2, -2, 0], [5, 5, 4]) }
    assert.deepEqual(only('medium', { mounts: [railgun] }, short), [about('railgun-1', 'TOO SHALLOW')])
  })
})
