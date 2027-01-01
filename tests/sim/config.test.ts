import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Config, Layout } from '../../src/sim/ships/blueprint.ts'
import { canCool, defaultConfig, fitConfig } from '../../src/sim/ships/config.ts'
import { smallConfig, smallHull, smallLayout } from './blueprints.ts'

const made = (layout: Layout = smallLayout): Config => defaultConfig(smallHull, layout)
const lineOf = (config: Config, part: string) => config.lines.filter(({ parts }) => parts.includes(part))

describe('a configuration made automatically', () => {
  it('cools everything that needs it, and pipes the reactor and the radiators to every tank', () => {
    const config = made()
    for (const id of ['computer-1', 'reactor-1', 'gyro-1', 'ciws-1', 'autocannon-1', 'radiator-1', 'thruster-1'])
      assert.ok(lineOf(config, id).length > 0, id)
    assert.deepEqual(new Set(lineOf(config, 'reactor-1').map(({ tank }) => tank)), new Set(['coolant-1', 'coolant-2']))
    assert.deepEqual(new Set(lineOf(config, 'radiator-1').map(({ tank }) => tank)), new Set(['coolant-1', 'coolant-2']))
    assert.equal(lineOf(config, 'tank-1').length, 0, 'a fuel tank needs no cooling')
  })

  it('gives each line a regulator of its own as long as there are any', () => {
    const valves = made().lines.flatMap(({ valve }) => (valve ? [`${valve.block} ${valve.number}`] : []))
    assert.equal(valves.length, 4)
    assert.equal(new Set(valves).size, 4)
  })

  it('has one line for each tank if there are no regulators', () => {
    const parts = smallLayout.parts.filter(({ id }) => id !== 'regulator-1')
    const { lines } = made({ ...smallLayout, parts })
    assert.deepEqual(
      lines.map(({ tank, valve }) => [tank, valve]),
      [
        ['coolant-1', null],
        ['coolant-2', null],
      ],
    )
  })

  it('feeds each thruster from a tank, and what matters most gets power first', () => {
    const config = made()
    assert.deepEqual(config.feeds, { 'thruster-1': 'tank-1' })
    assert.equal(config.powerOrder[0], 'computer-1')
    assert.ok(!config.powerOrder.includes('tank-1'), 'a fuel tank uses no power')
  })

  it('works without any tanks at all', () => {
    const config = made({ ...smallLayout, parts: [], mounts: [] })
    assert.deepEqual([config.lines, config.feeds], [[], {}])
  })
})

describe('a configuration for a layout that has changed', () => {
  it('stays the same if everything is still there', () => {
    assert.deepEqual(fitConfig(smallHull, smallLayout, smallConfig), smallConfig)
  })

  it('forgets what is gone', () => {
    const gone = ['computer-1', 'coolant-2', 'regulator-1', 'tank-1']
    const layout = { ...smallLayout, parts: smallLayout.parts.filter(({ id }) => !gone.includes(id)) }
    const fitted = fitConfig(smallHull, layout, { ...smallConfig, off: ['computer-1', 'gyro-1'] })
    assert.deepEqual(
      fitted.lines.map(({ id, valve }) => [id, valve]),
      [
        ['line-1', null],
        ['line-2', null],
      ],
    )
    assert.deepEqual(fitted.lines[1].parts, ['gyro-1', 'ciws-1', 'autocannon-1'])
    assert.ok(!fitted.powerOrder.includes('computer-1'))
    assert.deepEqual(fitted.off, ['gyro-1'])
    assert.deepEqual(fitted.feeds, {})
  })

  it('puts what is new in the queue for power behind what usually comes before it', () => {
    const mounts = [
      ...smallLayout.mounts,
      { id: 'lock-radar-1', part: 'lock-radar-1', hardpoint: 'hardpoint-4', turned: false },
    ]
    const { powerOrder } = fitConfig(smallHull, { ...smallLayout, mounts }, smallConfig)
    assert.equal(powerOrder.indexOf('lock-radar-1'), powerOrder.indexOf('autocannon-1') + 1)
  })

  it('lets no two lines share a regulator', () => {
    const lines = smallConfig.lines.map((line) => ({ ...line, valve: { block: 'regulator-1', number: 1 } }))
    const fitted = fitConfig(smallHull, smallLayout, { ...smallConfig, lines })
    assert.deepEqual(
      fitted.lines.map(({ valve }) => valve?.number ?? null),
      [1, null, null],
    )
  })

  it('feeds a new thruster from the tank that feeds the fewest', () => {
    const hull = {
      ...smallHull,
      thrusters: [...smallHull.thrusters, { id: 'thruster-2', part: 'thruster-150', at: [1, 1, 4] as const }],
    }
    const layout = {
      ...smallLayout,
      parts: [...smallLayout.parts, { id: 'tank-2', part: 'tank-2', at: [0, 1, 2] as const, axes: 'xyz' as const }],
    }
    assert.deepEqual(fitConfig(hull, layout, smallConfig).feeds, { 'thruster-1': 'tank-1', 'thruster-2': 'tank-2' })
  })
})

describe('what can be on a coolant line', () => {
  it('is anything that exchanges heat with the coolant, except the tanks themselves', () => {
    const cooled = [...smallHull.thrusters, ...smallLayout.parts, ...smallLayout.mounts].filter(({ part }) =>
      canCool(part),
    )
    assert.deepEqual(
      cooled.map(({ id }) => id),
      ['thruster-1', 'computer-1', 'reactor-1', 'gyro-1', 'ciws-1', 'radiator-1', 'autocannon-1'],
    )
  })
})
