import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NOTHING } from '../../../src/client/editor/hullEdit.ts'
import { HullMode } from '../../../src/client/editor/hullMode.ts'
import { hullPicture, TONE } from '../../../src/client/editor/picture.ts'
import { type Hull, tilesOf } from '../../../src/sim/ships/blueprint.ts'
import { hullProblems } from '../../../src/sim/ships/checks.ts'
import { boxAround, faceKey, placeOf, type TileAt, tileKey, wallOn } from '../../../src/sim/ships/tiles.ts'
import { blockRows, smallHull } from '../../sim/blueprints.ts'
import { frame, newWorkspace, over, raised } from './pointers.ts'

function start(hull?: Hull) {
  const work = newWorkspace()
  if (hull) work.change({ hull })
  const mode = new HullMode(work)
  const click = (at: TileAt, side: Parameters<typeof over>[1] = 'top', held = {}) => {
    mode.move(over(at, side, held))
    mode.down(over(at, side, held))
    mode.up(over(at, side, held))
  }
  const type = (...keys: string[]) => keys.forEach((key) => mode.key(key))
  return { work, mode, click, type, count: () => tilesOf(work.hull).size, box: () => boxAround(tilesOf(work.hull)) }
}
const cube: Hull = { ...smallHull, tiles: blockRows([-1, 0, -1], [3, 3, 3]), hardpoints: [], thrusters: [] }
const middle: TileAt = [0.5, 0.5, 0.5]

describe('drawing boxes', () => {
  it('starts on the ground, with a drag for its floor and then its height', () => {
    const { mode, count, box } = start()
    assert.equal(mode.tool, 'box', 'there is nothing to select yet')
    mode.mirror = null
    mode.move(over([0.5, 0, 0.5]))
    mode.down(over([0.5, 0, 0.5]))
    mode.move(over([2.5, 0, 3.5]))
    mode.up(over([2.5, 0, 3.5]))
    assert.equal(count(), 0, 'nothing is there until the height is set')
    assert.equal(mode.readout, '3\u00d74\u00d71', 'across, along and up')
    mode.move(raised([2.5, 0, 3.5], 1))
    assert.equal(mode.readout, '3\u00d74\u00d72')
    mode.down(raised([2.5, 0, 3.5], 1))
    mode.up(raised([2.5, 0, 3.5], 1))
    assert.deepEqual(box(), { min: [0, 0, 0], size: [3, 2, 4] })
  })

  it('adds one tile with a click, on both sides of the mirror', () => {
    const { click, count, work } = start()
    click([2.5, 0, 0.5])
    assert.equal(count(), 2)
    assert.ok(tilesOf(work.hull).has(tileKey([2, 0, 0])) && tilesOf(work.hull).has(tileKey([-2, 0, 0])))
    click([2.5, 0, 0.5])
    assert.ok(tilesOf(work.hull).has(tileKey([2, 1, 0])), 'on top of what is there')
  })

  it('takes a height from the keyboard', () => {
    const { mode, box, type } = start()
    mode.down(over([0.5, 0, 0.5]))
    mode.move(over([1.5, 0, 0.5]))
    mode.up(over([1.5, 0, 0.5]))
    type('1', '2', 'Backspace', '0', 'Enter')
    assert.deepEqual(box().size, [3, 10, 1])
  })

  it('cuts into the hull when it goes inwards', () => {
    const { mode, count } = start(cube)
    mode.setTool('box')
    mode.mirror = null
    mode.down(over([-0.5, 3, -0.5]))
    mode.move(over([0.5, 3, 1.5]))
    mode.up(over([0.5, 3, 1.5]))
    mode.move(raised([0.5, 3, 1.5], -3))
    assert.equal(mode.ghosts[0].type === 'box' && mode.ghosts[0].cuts, true)
    mode.key('Enter')
    assert.equal(count(), 27 - 2 * 3 * 3)
  })

  it('cuts out one tile with Ctrl and a click', () => {
    const { click, count, mode } = start(cube)
    mode.setTool('box')
    click(middle, 'top', { ctrl: true })
    assert.equal(count(), 26)
  })

  it('can be given up', () => {
    const { mode, count, work } = start(cube)
    mode.setTool('box')
    mode.mirror = null
    mode.down(over(middle))
    mode.move(over([1.5, 0, 1.5]))
    mode.up(over([1.5, 0, 1.5]))
    assert.equal(mode.cancel(), true)
    assert.deepEqual([count(), work.canUndo], [27, true])
    assert.equal(mode.ghosts.length, 1, 'back to showing where the next one goes')
  })
})

describe('slag armour', () => {
  const slagIn = (hull: Hull) => [...tilesOf(hull)].filter(([, walls]) => walls === 'slag').map(([key]) => placeOf(key))

  it('is drawn like a box, against a hull or on its own', () => {
    const { mode, click, work, count } = start(cube)
    mode.setTool('slag')
    assert.equal(mode.ghosts.length, 0)
    click([1.5, 3, 0.5])
    assert.deepEqual(slagIn(work.hull), [
      [-1, 3, 0],
      [1, 3, 0],
    ])
    mode.mirror = null
    mode.down(over([-0.5, 3, -0.5]))
    mode.move(over([0.5, 3, -0.5]))
    mode.up(over([0.5, 3, -0.5]))
    mode.move(raised([0.5, 3, -0.5], 1))
    mode.key('Enter')
    assert.equal(slagIn(work.hull).length, 2 + 4)
    assert.equal(count(), 27 + 6)
    assert.deepEqual(hullProblems(work.hull), [])
  })

  it('stays slag when it is pulled out, moved or painted', () => {
    const { mode, click, work } = start(cube)
    mode.mirror = null
    mode.setTool('slag')
    click(middle)
    mode.setTool('select')
    click([0.5, 4, 0.5])
    mode.key('e')
    mode.key('2')
    mode.key('Enter')
    assert.equal(slagIn(work.hull).length, 3)
    mode.key('a')
    mode.key('g')
    mode.key('x')
    mode.key('1')
    mode.key('Enter')
    assert.deepEqual(slagIn(work.hull)[0], [1, 3, 0])
    mode.coatAll(200)
    mode.setWallOfSelection(80)
    assert.equal(slagIn(work.hull).length, 3)
  })

  it('has no walls, and says so', () => {
    const { mode, click } = start(cube)
    mode.mirror = null
    mode.setTool('slag')
    click(middle)
    mode.setTool('select')
    click([0.5, 4, 0.5])
    assert.equal(mode.wallOfSelection, 0)
    mode.key('a')
    assert.equal(mode.wallOfSelection, 10, 'only the walls of the rest count')
  })

  it('shows inside a hull of glass, as few large blocks', () => {
    const { mode, work } = start({ ...cube, tiles: [...cube.tiles, ...blockRows([-1, 3, -1], [3, 2, 3], 'slag')] })
    mode.xray = true
    const slabs = hullPicture(mode).wires.filter(({ color }) => color === TONE.slag)
    assert.deepEqual(
      slabs.map(({ box }) => box),
      [{ min: [-1, 3, -1], size: [3, 2, 3] }],
    )
    assert.equal(slagIn(work.hull).length, 18)
  })

  it('keeps its own colour while the others show how thick their walls are', () => {
    const { mode } = start({ ...cube, tiles: [...cube.tiles, ...blockRows([-1, 3, -1], [3, 1, 3], 'slag')] })
    mode.setTool('wall')
    const { paint } = hullPicture(mode)
    assert.ok(paint.has(faceKey(tileKey([0, 2, 0]), 'top')))
    assert.ok(!paint.has(faceKey(tileKey([0, 3, 0]), 'top')))
  })
})

describe('selecting', () => {
  it('takes a tile, and more of them with Shift', () => {
    const { mode, click } = start(cube)
    click(middle)
    assert.deepEqual([...mode.selection.tiles].map(placeOf), [[0, 2, 0]])
    click([1.5, 0, 0.5], 'top', { shift: true })
    assert.equal(mode.selection.tiles.size, 2)
    click([1.5, 0, 0.5], 'top', { shift: true })
    assert.equal(mode.selection.tiles.size, 1)
    click([30, 0, 30])
    assert.equal(mode.selection, NOTHING)
  })

  it('takes a whole wall with a double click', () => {
    const { mode } = start(cube)
    mode.doubleClick(over(middle, 'left'))
    assert.equal(mode.selection.tiles.size, 9)
    assert.equal(mode.facing, 'left')
  })

  it('takes everything, nothing, or the rest', () => {
    const { mode, click, type } = start(smallHull)
    type('a')
    assert.deepEqual([mode.selection.tiles.size, mode.selection.ids.size], [72, 5])
    mode.key('a', { alt: true })
    assert.equal(mode.selection, NOTHING)
    click([0.5, 0, 2.5])
    mode.key('i', { ctrl: true })
    assert.deepEqual([mode.selection.tiles.size, mode.selection.ids.size], [71, 5])
  })

  it('takes hardpoints and thrusters by what shows of them', () => {
    const { mode, click } = start(smallHull)
    click([0.5, 0, -1.5])
    assert.deepEqual([...mode.selection.ids], ['hardpoint-1'])
    click([0.5, 0, 5])
    assert.deepEqual([...mode.selection.ids], ['thruster-1'])
  })

  it('takes whatever is inside a frame and can be seen', () => {
    const { mode } = start(smallHull)
    mode.selectWithin(frame(({ z }) => z > 3))
    assert.deepEqual([mode.selection.tiles.size, [...mode.selection.ids]], [3, ['thruster-1']])
    mode.key('z', { alt: true })
    mode.selectWithin(frame(({ z }) => z > 3))
    assert.equal(mode.selection.tiles.size, 9, 'all the way through')
    mode.selectWithin(frame(({ z }) => z < -3, true, 'left'))
    assert.deepEqual([mode.selection.tiles.size, mode.facing], [18, 'left'])
  })

  it('lets go of what isn\u2019t there any more', () => {
    const { mode, work, click, type } = start(cube)
    click(middle)
    type('e', '2', 'Enter')
    assert.equal(mode.selection.tiles.size, 1)
    work.undo()
    assert.equal(mode.selection.tiles.size, 0)
  })
})

describe('extruding', () => {
  it('follows the pointer out from the side that was clicked', () => {
    const { mode, click, count, type } = start(cube)
    mode.mirror = null
    click(middle, 'right')
    mode.move(over([2, 0.5, 0.5]))
    type('e')
    mode.move(over([5, 0.5, 0.5]))
    assert.equal(mode.readout, 'EXTRUDE 3')
    assert.equal(tilesOf(mode.hull).size, 30, 'it shows what it will be')
    assert.equal(count(), 27)
    mode.down(over([5, 0.5, 0.5]))
    mode.up(over([5, 0.5, 0.5]))
    assert.equal(count(), 30)
    assert.deepEqual([...mode.selection.tiles].map(placeOf), [[4, 0, 0]], 'the click did not select anything')
  })

  it('works by pulling the handle on the selection too', () => {
    const { mode, click, count } = start(cube)
    mode.mirror = null
    click(middle, 'right')
    const handle = over([2.9, 0.5, 0.5])
    assert.equal(mode.grab(over([2.9, 0.5, 1.5])), false)
    mode.down(handle)
    assert.equal(mode.grab(handle), true)
    mode.move(over([4.9, 0.5, 0.5]))
    mode.up(over([4.9, 0.5, 0.5]))
    assert.equal(count(), 29)
    assert.equal(mode.isBusy, false)
  })

  it('takes a number, and Escape gives up', () => {
    const { click, count, type, mode } = start(cube)
    click(middle)
    type('e', '-', '1', 'Enter')
    assert.equal(count(), 26)
    type('a', 'e', '4', 'Escape')
    assert.equal(count(), 26)
    assert.equal(mode.readout, '')
  })
})

describe('moving', () => {
  it('goes along with the pointer in the plane of the screen', () => {
    const { mode, box, type } = start(cube)
    type('a')
    mode.move(over([0, 0, 0]))
    type('g')
    mode.move(over([2.2, 0, -3.1]))
    assert.equal(mode.readout, 'MOVE X 2  Y 3  Z 0')
    type('Enter')
    assert.deepEqual(box().min, [1, 0, -4])
  })

  it('keeps to one axis, with letters as in Blender: Y is forwards and Z is up', () => {
    const { mode, box, type } = start(cube)
    type('a')
    mode.move(over([0, 0, 0]))
    type('g', 'x')
    mode.move(over([2, 0, 5]))
    type('Enter')
    assert.deepEqual(box().min, [1, 0, -1])
    type('g', 'z', '4', 'Enter')
    assert.deepEqual(box().min, [1, 4, -1])
    type('g', 'y', '4', 'Enter')
    assert.deepEqual(box().min, [1, 4, -5])
    mode.move(over([0, 4, -5], 'right'))
    type('g')
    mode.key('x', { shift: true })
    mode.move(over([0, 6, -8], 'right'))
    assert.equal(mode.readout, 'MOVE Y 3  Z 2', 'with Shift it stays off that axis')
    type('Escape')
    assert.deepEqual(box().min, [1, 4, -5])
  })

  it('makes a copy with Shift+D', () => {
    const { mode, count, type } = start(cube)
    type('a')
    mode.key('d', { shift: true })
    type('y', '5', 'Enter')
    assert.equal(count(), 54)
  })

  it('turns around each axis with J, K and L', () => {
    for (const [key, size] of [
      ['j', [2, 6, 1]],
      ['k', [1, 2, 6]],
      ['l', [6, 1, 2]],
    ] as const) {
      const { mode, type, box } = start({
        ...smallHull,
        tiles: blockRows([0, 0, 0], [2, 1, 6]),
        hardpoints: [],
        thrusters: [],
      })
      mode.mirror = null
      type('a', key)
      assert.deepEqual(box().size, size, key)
    }
  })

  it('turns a quarter with R', () => {
    const { mode, box, type } = start({ ...cube, tiles: blockRows([0, 0, 0], [1, 1, 5]) })
    mode.mirror = null
    type('a')
    mode.move(over([0, 0, 0]))
    type('r')
    assert.deepEqual(box().size, [5, 1, 1])
  })

  it('takes a hardpoint along the hull', () => {
    const { mode, work, click, type } = start(smallHull)
    mode.mirror = null
    click([0.5, 0, -1.5])
    type('g')
    mode.move(over([1.5, 0, 2.5]))
    mode.down(over([1.5, 0, 2.5]))
    mode.up(over([1.5, 0, 2.5]))
    assert.deepEqual(work.hull.hardpoints[0], { id: 'hardpoint-1', size: 'small', at: [1, 1, 2], side: 'top' })
  })

  it('takes it along by dragging too, and leaves it where it was if it doesn\u2019t fit', () => {
    const { mode, work } = start(smallHull)
    mode.setTool('select')
    const drag = (to: TileAt) => {
      const { at } = work.hull.hardpoints[0]
      const from = over([at[0] + 0.5, 0, at[2] + 0.5])
      mode.move(from)
      mode.down(from)
      assert.equal(mode.grab(from), true)
      mode.move(over(to))
      mode.up(over(to))
    }
    drag([0.5, 0, 0.5])
    assert.deepEqual(work.hull.hardpoints[0].at, [0, 1, 0])
    drag([30, 0, 30])
    assert.deepEqual(work.hull.hardpoints[0].at, [0, 1, 0])
    assert.equal(mode.grab(over([0.5, 0, 2.5])), false, 'a frame starts on anything else')
  })
})

describe('hardpoints and thrusters', () => {
  it('are placed on both sides, and stay ready for the next', () => {
    const { mode, work, click } = start(cube)
    mode.setTool('hardpoint', { size: 'small' })
    mode.move(over([0.5, 0.5, 0.5], 'left'))
    assert.deepEqual(
      mode.ghosts.map((ghost) => ghost.ok),
      [true, true],
    )
    click([0.5, 0.5, 0.5], 'left')
    assert.deepEqual(
      work.hull.hardpoints.map(({ id, side }) => [id, side]),
      [
        ['hardpoint-1', 'left'],
        ['hardpoint-2', 'right'],
      ],
    )
    assert.equal(mode.tool, 'hardpoint')
    click([0.5, 0.5, 0.5], 'left')
    assert.equal(work.hull.hardpoints.length, 2, 'the place is taken')
    click([0.5, 0, 0.5])
    assert.equal(work.hull.hardpoints.length, 3, 'in the middle there is no other side')
    assert.deepEqual(hullProblems(work.hull), [])
  })

  it('go away again with X', () => {
    const { mode, work, click, type } = start(cube)
    mode.setTool('thruster', { part: 'thruster-150' })
    click([1.5, 1.5, 0.5], 'back')
    assert.equal(work.hull.thrusters.length, 2)
    mode.cancel()
    assert.equal(mode.tool, 'select')
    click([1.5, 1.5, 0.5], 'back')
    assert.equal(mode.selection.ids.size, 1)
    type('x')
    assert.equal(work.hull.thrusters.length, 0, 'on both sides')
  })
})

describe('walls', () => {
  it('are painted on the side under the pointer, and on no other', () => {
    const { mode, work } = start(cube)
    mode.setTool('wall')
    mode.wallMm = 200
    mode.mirror = null
    mode.down(over([-0.5, 0, 0.5]))
    mode.up(over([-0.5, 0, 0.5]))
    const walls = [...tilesOf(work.hull).values()].filter((wall) => wall !== null)
    assert.deepEqual(walls, [[null, null, null, 200, null, null]])
    assert.deepEqual(hullPicture(mode).paint.size > 0, true)
    work.undo()
    // A double click takes the whole wall.
    mode.doubleClick(over([-0.5, 0, 0.5]))
    const plated = [...tilesOf(work.hull)].filter(([, wall]) => wallOn(wall, 'top', 0) === 200)
    assert.equal(plated.length, [...tilesOf(work.hull).keys()].filter((key) => placeOf(key)[1] === 2).length)
    assert.ok(plated.every(([, wall]) => wallOn(wall, 'front', 0) === 0))
  })

  it('get thicker on the side that was clicked', () => {
    const { mode, work, click } = start(cube)
    click(middle)
    mode.setWallOfSelection(80)
    assert.deepEqual([...tilesOf(work.hull).values()].filter(Boolean), [[null, null, null, 80, null, null]])
    // Tiles that have nothing in common on that side get it all around.
    mode.key('a')
    mode.setWallOfSelection(50)
    assert.ok([...tilesOf(work.hull).values()].every((wall) => wall === 50))
  })

  it('are painted tile by tile', () => {
    const { mode, work } = start(cube)
    mode.setTool('wall')
    mode.wallMm = 200
    mode.mirror = null
    assert.equal(mode.isStroking, false)
    mode.down(over([-0.5, 0, 0.5]))
    assert.equal(mode.isStroking, true, 'everything on the way counts')
    mode.move(over([0.5, 0, 0.5]))
    mode.move(over([1.5, 0, 0.5]))
    mode.up(over([1.5, 0, 0.5]))
    assert.equal(mode.isStroking, false)
    assert.deepEqual([...tilesOf(work.hull).values()].filter((wall) => wallOn(wall, 'top', 0) === 200).length, 3)
    work.undo()
    assert.ok(
      [...tilesOf(work.hull).values()].every((wallMm) => wallMm === null),
      'in one go',
    )
  })

  it('are the same all over, or as thick as what is selected', () => {
    const { mode, work, click } = start(cube)
    assert.equal(mode.wallOfSelection, smallHull.wallMm)
    click(middle)
    mode.setWallOfSelection(80)
    assert.equal(mode.wallOfSelection, 80)
    mode.key('a')
    assert.equal(mode.wallOfSelection, null, 'some are thicker than others')
    mode.key('a', { alt: true })
    mode.setWallOfSelection(20)
    assert.deepEqual([work.hull.wallMm, wallOn(tilesOf(work.hull).get(tileKey([0, 2, 0]))!, 'top', 0)], [20, 80])
    mode.coatAll(5)
    assert.ok(work.hull.wallMm === 5 && [...tilesOf(work.hull).values()].every((wallMm) => wallMm === null))
  })
})

describe('the mirror', () => {
  it('is in the middle of the hull, if that is the same on both sides', () => {
    assert.equal(start().mode.mirror, 0)
    assert.equal(start({ ...cube, tiles: blockRows([0, 0, 0], [4, 1, 1]) }).mode.mirror, 3)
    const { mode } = start({ ...cube, tiles: [...blockRows([0, 0, 0], [4, 1, 1]), [0, 1, 0, 1]] })
    assert.equal(mode.mirror, null)
    mode.toggleMirror()
    assert.equal(mode.mirror, 3)
    mode.toggleMirror()
    assert.equal(mode.mirror, null)
  })
})
