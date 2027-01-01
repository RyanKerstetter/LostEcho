import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  addLine,
  ammoOf,
  changeLine,
  freeValves,
  movePower,
  moveLine,
  placeOn,
  powerList,
  removeLine,
  setStart,
  stepAmmo,
  toggleOff,
  togglePart,
  useValve,
} from '../../../src/client/editor/configEdit.ts'
import type { Config } from '../../../src/sim/ships/blueprint.ts'
import { fitConfig } from '../../../src/sim/ships/config.ts'
import { readConfig } from '../../../src/sim/ships/read.ts'
import { smallConfig, smallHull, smallLayout } from '../../sim/blueprints.ts'

const line = (config: Config, id: string) => config.lines.find((one) => one.id === id)!
/** Every change has to leave something that can be saved and used just as it is. */
const sound = (config: Config): Config => {
  assert.deepEqual(readConfig(config), config)
  assert.deepEqual(fitConfig(smallHull, smallLayout, config), config)
  return config
}

describe('coolant lines', () => {
  it('can be added, each with a regulator of its own as long as there are any', () => {
    assert.deepEqual(
      freeValves(smallLayout, smallConfig).map(({ number }) => number),
      [3, 4],
    )
    const one = addLine(smallConfig, smallLayout, 'coolant-2')
    assert.equal(one.id, 'line-4')
    assert.deepEqual(line(sound(one.config), 'line-4'), {
      id: 'line-4',
      name: 'LINE 4',
      tank: 'coolant-2',
      valve: { block: 'regulator-1', number: 3 },
      open: true,
      shuts: { onLeak: true, onLowWater: false, onHotWater: false },
      parts: [],
    })
    const three = addLine(addLine(one.config, smallLayout, 'coolant-1').config, smallLayout, 'coolant-1')
    assert.equal(line(sound(three.config), three.id).valve, null)
  })

  it('can be changed and removed', () => {
    const renamed = sound(changeLine(smallConfig, 'line-1', { name: 'HOT', open: false }))
    assert.deepEqual([line(renamed, 'line-1').name, line(renamed, 'line-1').open], ['HOT', false])
    assert.deepEqual(
      sound(removeLine(smallConfig, 'line-2')).lines.map(({ id }) => id),
      ['line-1', 'line-3'],
    )
  })

  it('take their components in order, so the order can be changed', () => {
    assert.deepEqual([placeOn(smallConfig, 'line-1', 'reactor-1'), placeOn(smallConfig, 'line-3', 'reactor-1')], [1, 2])
    assert.equal(placeOn(smallConfig, 'line-2', 'reactor-1'), null)
    const other = sound(moveLine(smallConfig, 'line-3', -2))
    assert.deepEqual(
      other.lines.map(({ id }) => id),
      ['line-3', 'line-1', 'line-2'],
    )
    assert.deepEqual([placeOn(other, 'line-1', 'reactor-1'), placeOn(other, 'line-3', 'reactor-1')], [2, 1])
    assert.equal(moveLine(smallConfig, 'line-1', -1), smallConfig, 'it is already the first')
  })

  it('take components on and off', () => {
    const off = sound(togglePart(smallConfig, 'line-1', 'reactor-1'))
    assert.deepEqual(line(off, 'line-1').parts, ['radiator-1', 'thruster-1'])
    assert.deepEqual(line(togglePart(off, 'line-1', 'reactor-1'), 'line-1').parts, [
      'radiator-1',
      'thruster-1',
      'reactor-1',
    ])
  })

  it('swap regulators, because each can only be on one line', () => {
    const swapped = sound(useValve(smallConfig, 'line-1', { block: 'regulator-1', number: 2 }))
    assert.deepEqual([line(swapped, 'line-1').valve?.number, line(swapped, 'line-2').valve?.number], [2, 1])
    const none = sound(useValve(smallConfig, 'line-1', null))
    assert.equal(line(none, 'line-1').valve, null)
    const taken = sound(useValve(none, 'line-1', { block: 'regulator-1', number: 2 }))
    assert.equal(line(taken, 'line-2').valve, null)
  })
})

describe('electricity', () => {
  it('is handed out in an order that can be changed', () => {
    const first = sound(movePower(smallConfig, 'ciws-1', -99))
    assert.equal(first.powerOrder[0], 'ciws-1')
    assert.equal(first.powerOrder.length, smallConfig.powerOrder.length)
    assert.equal(movePower(smallConfig, smallConfig.powerOrder[0], -1), smallConfig)
  })

  it('runs out somewhere down the list', () => {
    const list = powerList(smallHull, smallLayout, smallConfig)
    assert.ok(!list.some(({ id }) => id === 'reactor-1'), 'the reactor makes it')
    assert.deepEqual(
      list.map(({ id }) => id),
      smallConfig.powerOrder.slice(1),
    )
    assert.deepEqual([list[0].drawW, list[1].totalW], [5000, 11_000])
    assert.ok(list.every(({ enough }) => enough))
    const weak = { ...smallLayout, parts: smallLayout.parts.filter(({ id }) => id !== 'reactor-1') }
    assert.ok(powerList(smallHull, weak, fitConfig(smallHull, weak, smallConfig)).every(({ enough }) => !enough))
  })

  it('can be switched off for a component from the start, which leaves more for the others', () => {
    const off = sound(toggleOff(smallConfig, 'gyro-1'))
    assert.deepEqual(off.off, ['gyro-1'])
    assert.equal(powerList(smallHull, smallLayout, off)[1].totalW, 6000)
    assert.deepEqual(toggleOff(off, 'gyro-1').off, [])
  })
})

describe('the start of a flight', () => {
  it('can be set up', () => {
    const { start } = sound(setStart(smallConfig, { radiatorsOut: false }))
    assert.deepEqual([start.radiatorsOut, start.weaponsFree], [false, smallConfig.start.weaponsFree])
  })

  it('takes along as many rounds as the player wants, if they fit', () => {
    const usual = ammoOf(smallHull, smallLayout, smallConfig)
    assert.deepEqual(
      usual.map(({ calibreMm, rounds, fits }) => [calibreMm, rounds, fits]),
      [
        [20, 6000, true],
        [40, 600, true],
      ],
    )
    const more = sound(stepAmmo(smallHull, smallLayout, smallConfig, 40, 1))
    assert.deepEqual(more.start.ammo, { 20: 6000, 40: 750 })
    let most = smallConfig
    for (let i = 0; i < 20; i++) most = stepAmmo(smallHull, smallLayout, most, 40, 1)
    assert.equal(ammoOf(smallHull, smallLayout, most)[1].fits, false)
    let none = smallConfig
    for (let i = 0; i < 20; i++) none = stepAmmo(smallHull, smallLayout, none, 40, -1)
    assert.equal(ammoOf(smallHull, smallLayout, none)[1].rounds, 0)
  })
})
