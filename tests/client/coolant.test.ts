import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { lineState, loopsOf } from '../../src/client/panels/coolant.ts'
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
    // Its water first has to get warmer than the radiators.
    run(20)
    const [main, backup] = loopsOf(game.piloted)
    assert.deepEqual([main.inW, main.outW], [0, 0])
    assert.ok(backup.inW > 20_000, `${backup.inW} W in`)
    assert.ok(backup.outW > 0)
  })
})

describe('the coolant lines as the panel shows them', () => {
  const setUp = () => {
    const match = startMatch(40_000)
    const states = () => {
      match.receive()
      const ship = match.game.piloted
      return Object.fromEntries(ship.design.lines.map((line) => [line.id, lineState(ship, line)[0]]))
    }
    const part = (slot: string) => match.mine.components.find((component) => component.slot === slot)!
    return { ...match, states, part }
  }

  it('are all open at first', () => {
    assert.deepEqual([...new Set(Object.values(setUp().states()))], ['OPEN'])
  })

  it('say when one leaks, when it shut itself, and when the player shut it', () => {
    const { states, part, run, game } = setUp()
    Object.assign(part('gyro'), { faults: ['coolant-leak'], leaksFrom: 'line-6' })
    assert.equal(states()['line-6'], 'LEAK')
    run(0.2)
    assert.equal(states()['line-6'], 'TRIPPED')
    game.order({ type: 'valve', line: 'line-6', open: true })
    assert.equal(states()['line-6'], 'LEAK')
    game.order({ type: 'valve', line: 'line-6', open: false })
    assert.equal(states()['line-6'], 'SHUT')
    assert.equal(states()['line-5'], 'OPEN')
  })

  it('say when there is no water, or no regulator any more', () => {
    const { states, part } = setUp()
    const tank = part('coolant-2')
    assert.ok(tank.kind === 'coolant')
    tank.state.waterKg = 0
    part('regulator-1').integrity = 0
    const now = states()
    assert.deepEqual([now['line-7'], now['line-8']], ['DRY', 'DRY'])
    assert.deepEqual([now['line-1'], now['line-4']], ['LOST', 'LOST'])
  })
})
