import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { LayoutMode } from '../../../src/client/editor/layoutMode.ts'
import { layoutPicture } from '../../../src/client/editor/picture.ts'
import type { Hull, Layout } from '../../../src/sim/ships/blueprint.ts'
import { layoutProblems } from '../../../src/sim/ships/checks.ts'
import type { TileAt } from '../../../src/sim/ships/tiles.ts'
import { blockRows, smallHull, smallLayout } from '../../sim/blueprints.ts'
import { frame, newWorkspace, over } from './pointers.ts'

/** An empty box, 6 × 4 × 10. */
const box: Hull = { ...smallHull, tiles: blockRows([0, 0, 0], [6, 4, 10]), hardpoints: [], thrusters: [] }

function start(hull = box, layout: Layout = { ...smallLayout, parts: [], mounts: [] }) {
  const work = newWorkspace()
  work.change({ hull, layout })
  const mode = new LayoutMode(work)
  const click = (at: TileAt, side: Parameters<typeof over>[1] = 'top', held = {}) => {
    mode.move(over(at, side, held))
    mode.down(over(at, side, held))
    mode.up(over(at, side, held))
  }
  const type = (...keys: string[]) => keys.forEach((key) => mode.key(key))
  return { work, mode, click, type, parts: () => work.layout!.parts, mounts: () => work.layout!.mounts }
}

describe('the picture', () => {
  it('names every component, but an armour block only when it is picked or in the wrong place', () => {
    const { work, mode, click } = start(box, {
      ...smallLayout,
      parts: [
        { id: 'reactor-1', part: 'reactor-250', at: [2, 0, 4], axes: 'xyz' },
        { id: 'armour-1', part: 'armour-block', at: [0, 0, 0], axes: 'xyz' },
        { id: 'armour-2', part: 'armour-block', at: [0, 0, 9], axes: 'xyz' },
      ],
      mounts: [],
    })
    const names = () => layoutPicture(work, mode).texts.map(({ text }) => text)
    assert.deepEqual(names(), ['REACTOR', 'FRONT'])
    click([0.5, 0, 0.5])
    assert.deepEqual([...mode.selection], ['armour-1'])
    assert.deepEqual(names(), ['REACTOR', 'ARMOUR 1', 'FRONT'])
    work.change({ layout: { ...work.layout!, parts: work.layout!.parts.map((item) => ({ ...item, at: [9, 0, 9] })) } })
    mode.cancel()
    assert.deepEqual(names(), ['REACTOR', 'ARMOUR 1', 'ARMOUR 2', 'FRONT'])
  })
})

describe('placing components', () => {
  it('shows where a component would go, puts it there with a click, and goes on with the next', () => {
    const { mode, click, parts, work } = start()
    mode.place('reactor-250')
    mode.move(over([3, 0, 5]))
    assert.deepEqual(
      mode.ghosts.map(({ ok }) => ok),
      [true],
    )
    click([3, 0, 5])
    assert.deepEqual(parts(), [{ id: 'reactor-1', part: 'reactor-250', at: [2, 0, 4], axes: 'xyz' }])
    click([3, 0, 5])
    assert.deepEqual(parts()[1].at, [2, 2, 4], 'on top of the first')
    click([3, 0, 5])
    assert.equal(parts().length, 3, 'and then beside them')
    assert.deepEqual([...mode.selection], ['reactor-3'])
    mode.cancel()
    assert.equal(mode.placing, null)
    assert.deepEqual(layoutProblems(work.hull, work.layout!), [])
  })

  it('turns with J, K and L like with the keys for X, Y and Z', () => {
    const { mode, click, type, parts } = start()
    const axesAfter = (turn: () => void) => {
      mode.place('tank-20')
      mode.move(over([3, 0, 5]))
      turn()
      click([3, 0, 5])
      return parts().at(-1)!.axes
    }
    for (const [key, axis] of [
      ['j', 0],
      ['k', 2],
      ['l', 1],
    ] as const) {
      const byKey = axesAfter(() => type(key))
      assert.equal(
        byKey,
        axesAfter(() => mode.turn(axis)),
        key,
      )
    }
    // Also what is selected, and what is on its way somewhere else.
    mode.cancel()
    mode.select([parts()[0].id])
    const before = parts()[0].axes
    type('l')
    assert.notEqual(parts()[0].axes, before)
    type('g', 'l')
    assert.equal(mode.layout.parts[0].axes, before)
    type('Escape')
  })

  it('turns what is being placed with R', () => {
    const { mode, click, parts, type } = start()
    mode.place('tank-20')
    mode.move(over([3, 0, 5]))
    type('r')
    click([3, 0, 5])
    assert.equal(parts()[0].axes, 'zyx')
  })

  it('turns it around any axis with a key', () => {
    const { mode, click, parts } = start()
    mode.place('tank-20')
    mode.move(over([3, 0, 5]))
    assert.equal(mode.canTurn, true)
    mode.turn(0)
    mode.leave()
    click([3, 0, 5])
    assert.equal(parts()[0].axes, 'xzy')
    mode.cancel()
    mode.turn(0)
    assert.equal(parts()[0].axes, 'xyz', 'and later as well')
    mode.cancel()
    assert.equal(mode.canTurn, false)
  })

  it('shows how far something on a hardpoint reaches into the hull', () => {
    const { mode, click, work } = start(smallHull)
    const inside = () => layoutPicture(work, mode).blocks.map(({ box }) => box)
    mode.place('turret-40')
    mode.move(over([0.5, 0, 0.5], 'bottom'))
    const roots = [{ min: [-1, -1, -1], size: [3, 1, 3] }]
    assert.deepEqual(inside(), roots)
    click([0.5, 0, 0.5], 'bottom')
    mode.place(null)
    mode.leave()
    assert.deepEqual(inside(), roots)
    mode.move(over([0, 0, 0]))
    mode.stepLayer(1)
    mode.layer = { axis: 1, index: -1, up: true }
    assert.deepEqual(inside(), roots, 'also in its own layer')
    mode.layer = { axis: 1, index: -1, up: false }
    assert.deepEqual(inside(), roots)
    mode.layer = { axis: 1, index: 0, up: false }
    assert.deepEqual(inside(), [])
  })

  it('puts a component for the outside on a hardpoint', () => {
    const { mode, click, mounts } = start(smallHull)
    mode.place('ciws-20')
    assert.deepEqual([...mode.fitting], ['hardpoint-1', 'hardpoint-2', 'hardpoint-3', 'hardpoint-4'])
    mode.move(over([0.5, 0, -1.5]))
    assert.equal(mode.ghosts[0].ok, true)
    click([0.5, 0, -1.5])
    assert.deepEqual(mounts(), [{ id: 'ciws-1', part: 'ciws-20', hardpoint: 'hardpoint-1', turned: false }])
    assert.ok(![...mode.fitting].includes('hardpoint-1'), 'which is taken now')
    mode.place('turret-40')
    assert.deepEqual([...mode.fitting], ['hardpoint-4'])
  })
})

describe('changing what is there', () => {
  it('selects a component, and moves it by dragging', () => {
    const { mode, click, parts } = start(box, {
      ...smallLayout,
      parts: [{ id: 'a', part: 'reactor-250', at: [0, 0, 0], axes: 'xyz' }],
      mounts: [],
    })
    click([1, 0, 1])
    assert.deepEqual([...mode.selection], ['a'])
    const from = over([1, 0, 1])
    mode.down(from)
    assert.equal(mode.grab(from), true)
    mode.move(over([4, 0, 6]))
    assert.deepEqual(mode.layout.parts[0].at, [3, 0, 5])
    mode.up(over([4, 0, 6]))
    assert.deepEqual(parts()[0].at, [3, 0, 5])
    mode.down(over([4, 0, 6]))
    mode.grab(over([4, 0, 6]))
    mode.move(over([5.2, 0, 6]))
    mode.up(over([5.2, 0, 6]))
    assert.deepEqual(parts()[0].at, [4, 0, 5], 'it slides to where it fits')
    mode.down(over([5, 0, 6]))
    mode.grab(over([5, 0, 6]))
    mode.move(over([20, 0, 6]))
    mode.up(over([20, 0, 6]))
    assert.deepEqual(parts()[0].at, [4, 0, 5], 'and goes back if there is no such place')
  })

  it('turns something with R while it is being dragged', () => {
    const { mode, click, type, parts } = start(box, {
      ...smallLayout,
      parts: [{ id: 'a', part: 'cargo-6', at: [0, 0, 0], axes: 'xyz' }],
      mounts: [],
    })
    click([0.5, 0, 1])
    mode.down(over([0.5, 0, 1]))
    assert.equal(mode.grab(over([0.5, 0, 1])), true)
    mode.move(over([3.5, 0, 5]))
    type('r')
    assert.equal(mode.layout.parts[0].axes, 'zyx')
    mode.up(over([3.5, 0, 5]))
    assert.equal(parts()[0].axes, 'zyx')
    assert.deepEqual(layoutProblems(box, { ...smallLayout, parts: parts(), mounts: [] }), [])
  })

  it('selects something on a hardpoint by the part of it that is inside', () => {
    const { mode, click } = start(smallHull, { ...smallLayout, parts: [] })
    click([1.5, 0, -1.5])
    assert.deepEqual([...mode.selection], ['autocannon-1'])
  })

  it('moves by the keyboard, exactly as told', () => {
    const { click, type, parts } = start(smallHull, smallLayout)
    click([1.5, 0, -1.5])
    type('g', 'z', '-', '1', 'Enter')
    assert.deepEqual(parts().find(({ id }) => id === 'coolant-1')!.at, [1, 0, -2])
  })

  it('takes something to another hardpoint', () => {
    const { mode, type, mounts, click } = start(smallHull, smallLayout)
    click([0.5, 0, -1.5])
    assert.deepEqual([...mode.selection], ['ciws-1'])
    type('g')
    mode.move(over([0.5, 0, 0.5], 'bottom'))
    mode.down(over([0.5, 0, 0.5], 'bottom'))
    mode.up(over([0.5, 0, 0.5], 'bottom'))
    assert.equal(mounts()[0].hardpoint, 'hardpoint-4')
  })

  it('copies, turns and deletes', () => {
    const { mode, click, type, parts, mounts } = start(smallHull, smallLayout)
    click([1.5, 0, -1.5])
    mode.key('d', { shift: true })
    type('y', '-', '3', 'Enter')
    assert.deepEqual(parts().at(-1), { id: 'coolant-3', part: 'coolant-40', at: [1, 1, 1], axes: 'xyz' })
    type('x')
    assert.equal(parts().length, smallLayout.parts.length)
    mode.select(['radiator-1'])
    type('r')
    assert.equal(mounts().find(({ id }) => id === 'radiator-1')!.turned, true)
  })

  it('selects everything, nothing, the rest, or what is in a frame', () => {
    const { mode, type } = start(smallHull, smallLayout)
    type('a')
    assert.equal(mode.selection.size, 11)
    mode.key('a', { alt: true })
    assert.equal(mode.selection.size, 0)
    mode.selectWithin(frame(({ x, z }) => x > 0 && x < 1 && z > 2))
    assert.deepEqual([...mode.selection], ['tank-1'])
    mode.key('i', { ctrl: true })
    assert.equal(mode.selection.size, 10)
  })
})

describe('looking inside', () => {
  it('goes through the hull layer by layer, from the side you look from', () => {
    const { mode, click, parts } = start()
    mode.move(over([3, 0, 5]))
    mode.stepLayer(1)
    assert.deepEqual(mode.layer, { axis: 1, index: 3, up: true })
    mode.stepLayer(1)
    mode.stepLayer(1)
    assert.equal(mode.layer!.index, 1)
    assert.equal(mode.layerText, '3 / 4')
    assert.equal(mode.readout, '')
    mode.place('coolant-100')
    click([3.5, 0, 5.5])
    assert.deepEqual(parts()[0].at, [3, 1, 5])
    for (let i = 0; i < 9; i++) mode.stepLayer(1)
    assert.equal(mode.layer!.index, 0, 'the last one')
    for (let i = 0; i < 4; i++) mode.stepLayer(-1)
    assert.equal(mode.layer, null, 'and back out to all of them')
    assert.equal(mode.layerText, 'ALL')
  })

  it('still knows the side after the pointer has gone to a key beside the picture', () => {
    const { mode } = start()
    mode.move(over([0, 1, 5], 'left'))
    mode.leave()
    mode.stepLayer(1)
    assert.deepEqual(mode.layer, { axis: 0, index: 0, up: false })
  })

  it('never leaves anything in the way that cannot be seen', () => {
    const { mode, work, click, type } = start()
    mode.place('reactor-250')
    click([3, 0, 5])
    // H is right beside the keys that turn what is being placed.
    type('h')
    assert.ok(mode.isShown('reactor-1'), 'nothing is hidden while something is being placed')
    mode.cancel()
    mode.select(['reactor-1'])
    type('h')
    assert.deepEqual([mode.isShown('reactor-1'), mode.hiddenCount], [false, 1])
    const { blocks, wires } = layoutPicture(work, mode)
    assert.equal(blocks.length, 0)
    assert.ok(
      wires.some(({ box, fill }) => fill === 0 && box.min.join() === '2,0,4'),
      'its outline stays',
    )
    mode.showAll()
    assert.deepEqual([mode.isShown('reactor-1'), mode.hiddenCount], [true, 0])
  })

  it('shows a new component even if it has the name of one that was hidden', () => {
    const { mode, work, click, type } = start()
    mode.place('reactor-250')
    click([3, 0, 5])
    mode.cancel()
    type('h')
    work.change({ layout: { ...work.layout!, parts: [] } })
    assert.equal(mode.hiddenCount, 0)
    mode.place('reactor-250')
    click([3, 0, 5])
    assert.ok(mode.isShown('reactor-1'))
  })

  it('hides what is above the layer, and what the player hides', () => {
    const { mode, type } = start(smallHull, smallLayout)
    mode.move(over([0, 0, 0]))
    assert.ok(mode.isShown('coolant-1'))
    for (let i = 0; i < 2; i++) mode.stepLayer(1)
    assert.deepEqual(mode.layer, { axis: 1, index: 0, up: true })
    assert.ok(!mode.isShown('coolant-1') && mode.isShown('reactor-1'))
    assert.ok(!mode.isShown('ciws-1') && mode.isShown('radiator-1'), 'on top and at the side')
    mode.layer = null
    mode.select(['reactor-1'])
    type('h')
    assert.ok(!mode.isShown('reactor-1'))
    assert.equal(mode.selection.size, 0)
    mode.key('h', { alt: true })
    assert.ok(mode.isShown('reactor-1'))
  })
})
