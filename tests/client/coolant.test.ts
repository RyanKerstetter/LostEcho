import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { loopsOf } from '../../src/client/panels/coolant.ts'
import { startMatch } from './match.ts'

describe('the coolant loops as the panel shows them', () => {
  it('take up heat from the components and pass it on to the radiators', () => {
    const { game, run } = startMatch(40_000)
    run(2)
    const [main, backup] = loopsOf(game.piloted)
    assert.equal(main.tank.label, 'MAIN COOLANT')
    assert.ok(main.inW > 50_000, `${main.inW} W in`)
    assert.ok(Math.abs(main.inW - main.outW) < 0.1 * main.inW, 'a ship that has idled for long is in balance')
    assert.deepEqual([backup.inW, backup.outW], [0, 0])
  })

  it('show the reactor and the radiators changing over to the backup when the main loop is lost', () => {
    const { game, mine, run } = startMatch(40_000)
    const tank = mine.components.find((component) => component.slot === 'coolant-1')!
    assert.ok(tank.kind === 'coolant')
    tank.state.waterKg = 0
    run(2)
    const [main, backup] = loopsOf(game.piloted)
    assert.deepEqual([main.inW, main.outW], [0, 0])
    assert.ok(backup.inW > 20_000, `${backup.inW} W in`)
    assert.ok(backup.outW > 0)
  })
})
