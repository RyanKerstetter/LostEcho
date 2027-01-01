import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ConfigMode } from '../../../src/client/editor/configMode.ts'
import { type Picture, configPicture, hullPicture, layoutPicture, TONE } from '../../../src/client/editor/picture.ts'
import { HullMode } from '../../../src/client/editor/hullMode.ts'
import { LayoutMode } from '../../../src/client/editor/layoutMode.ts'
import { smallConfig, smallHull, smallLayout } from '../../sim/blueprints.ts'
import { newWorkspace, over } from './pointers.ts'

const open = () => {
  const work = newWorkspace()
  work.change({ hull: smallHull, layout: smallLayout, config: smallConfig })
  return work
}
const colorOf = ({ blocks }: Picture, id: string) => blocks.find((block) => block.id === id)?.color

describe('configuring by clicking on the ship', () => {
  const start = () => {
    const work = open()
    const mode = new ConfigMode(work)
    const click = (...at: Parameters<typeof over>) => {
      mode.down(over(...at))
      mode.up(over(...at))
    }
    const partsOf = (line: string) => work.config!.lines.find(({ id }) => id === line)!.parts
    return { work, mode, click, partsOf }
  }

  it('puts components on the coolant line that is picked, and takes them off again', () => {
    const { mode, click, partsOf } = start()
    assert.equal(mode.line, 'line-1')
    click([-0.5, 0, -1])
    assert.deepEqual(partsOf('line-1'), ['radiator-1', 'thruster-1'], 'the reactor is off')
    mode.pickLine('line-2')
    click([-0.5, 0, -1])
    assert.ok(partsOf('line-2').includes('reactor-1'))
    click([1.5, 0, 2.5])
    assert.equal(partsOf('line-2').length, 5, 'a regulator can\u2019t be cooled')
    assert.equal(mode.picked, 'regulator-1')
  })

  it('goes to the lines of a tank', () => {
    const { mode, click } = start()
    click([1.5, 0, -0.5])
    assert.equal(mode.line, 'line-3')
    click([1.5, 0, -1.5])
    assert.equal(mode.line, 'line-1')
    click([1.5, 0, -1.5])
    assert.equal(mode.line, 'line-2', 'and on to its next one')
  })

  it('only picks them on the other pages', () => {
    const { mode, click, partsOf } = start()
    mode.show('power')
    click([-0.5, 0, -1])
    assert.deepEqual([mode.picked, partsOf('line-1').length], ['reactor-1', 3])
  })

  it('forgets a line that is gone', () => {
    const { work, mode } = start()
    mode.pickLine('line-3')
    work.change({ config: { ...smallConfig, lines: smallConfig.lines.slice(0, 2) } })
    assert.equal(mode.line, 'line-1')
  })

  it('shows what is on the line, what is on none, and where the coolant comes from', () => {
    const { work, mode } = start()
    let picture = configPicture(work, mode)
    assert.equal(colorOf(picture, 'reactor-1'), TONE.on)
    assert.equal(colorOf(picture, 'coolant-1'), TONE.source)
    assert.equal(colorOf(picture, 'computer-1'), TONE.off)
    mode.pickLine('line-2')
    work.change({ config: { ...smallConfig, lines: smallConfig.lines.slice(1, 2) } })
    picture = configPicture(work, mode)
    assert.equal(colorOf(picture, 'computer-1'), TONE.on)
    assert.equal(colorOf(picture, 'reactor-1'), TONE.missing)
  })

  it('names what is on the line and what the pointer is on, and nothing else', () => {
    const { work, mode } = start()
    const names = () => new Set(configPicture(work, mode).texts.map(({ text }) => text))
    mode.pickLine('line-1')
    assert.ok(names().has('REACTOR'))
    assert.ok(!names().has('COMPUTER'))
    const computer = smallLayout.parts.find(({ id }) => id === 'computer-1')!
    mode.move(over([computer.at[0] + 0.5, 0, computer.at[2] + 0.5]))
    assert.equal(mode.hovered, 'computer-1')
    assert.ok(names().has('COMPUTER'))
  })
})

describe('the picture of a hull', () => {
  it('shows the hull, what is on it, and what a click would do', () => {
    const work = open()
    const mode = new HullMode(work)
    const plain = hullPicture(mode)
    assert.deepEqual([plain.plates.length, plain.fixtures.length, plain.blocks.length], [4, 1, 0])
    assert.ok(plain.texts.some(({ text }) => text === 'FRONT'))
    assert.equal(plain.paint.size, 0)
    mode.key('a')
    assert.equal(hullPicture(mode).paint.size, 6 * 72)
    mode.setTool('hardpoint', { size: 'large' })
    mode.move(over([0.5, 0, 0.5]))
    assert.ok(hullPicture(mode).wires.some(({ color }) => color === TONE.bad))
    mode.setTool('wall')
    assert.equal(hullPicture(mode).paint.size, 6 * 72, 'every wall by its thickness')
  })
})

describe('the picture of a layout', () => {
  it('shows components in a hull of glass, with their names', () => {
    const work = open()
    const mode = new LayoutMode(work)
    const picture = layoutPicture(work, mode)
    assert.equal(picture.glass, true)
    // Each of the three things on hardpoints has one block inside.
    const blocks = smallLayout.parts.length + 3
    assert.equal(picture.blocks.length, blocks)
    assert.equal(picture.fixtures.length, 1 + 3)
    assert.ok(picture.texts.some(({ text }) => text === 'REACTOR'))
    mode.select(['reactor-1'])
    mode.key('h')
    assert.equal(layoutPicture(work, mode).blocks.length, blocks - 1)
  })

  it('leaves out the hardpoints above the layer, unless something is being placed on them', () => {
    const work = open()
    const bare = { ...smallLayout, mounts: [] }
    work.change({ layout: bare })
    const mode = new LayoutMode(work)
    mode.move(over([0.5, 0, 0.5]))
    assert.equal(layoutPicture(work, mode).plates.length, 4)
    mode.stepLayer(1)
    assert.equal(layoutPicture(work, mode).plates.length, 3)
    mode.place('ciws-20')
    assert.equal(layoutPicture(work, mode).plates.length, 4)
  })

  it('marks what is where it can\u2019t be', () => {
    const work = open()
    const parts = smallLayout.parts.map((item) =>
      item.id === 'gyro-1' ? { ...item, at: [-1, -1, -1] as const } : item,
    )
    work.change({ layout: { ...smallLayout, parts } })
    const picture = layoutPicture(work, new LayoutMode(work))
    assert.equal(colorOf(picture, 'gyro-1'), TONE.bad)
  })
})
