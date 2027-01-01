import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inputsFor, jobRows, machineRows } from '../../src/client/panels/industry.ts'
import { rockName } from '../../src/sim/belt.ts'
import { store, storeOre } from '../../src/sim/systems/cargo.ts'
import { MINERALS, type Mix } from '../../src/sim/minerals.ts'
import { startAtOutpost } from './match.ts'

const mix = Object.fromEntries(
  MINERALS.map((mineral) => [mineral, { rock: 0.5, iron: 0.5 }[mineral as string] ?? 0]),
) as Mix

describe('the industry panel', () => {
  it('counts the machines and those that are free', () => {
    const { game, station, receive } = startAtOutpost()
    storeOre(station, 'a-1', mix, 50_000)
    game.fly(station.id)
    receive()
    assert.deepEqual(
      machineRows(game.piloted).map(({ name, lanes, free }) => [name, lanes, free]),
      [
        ['REFINERY', 2, 2],
        ['ASSEMBLER', 0, 0],
      ],
    )
    game.order({ type: 'job', recipe: 'refine', input: 'ore', lanes: 1, kg: null })
    receive()
    assert.equal(machineRows(game.piloted)[0].free, 1)
  })

  it('offers what is in the holds: ore to refine, and ice to make fuel of', () => {
    const { game, station, receive } = startAtOutpost()
    storeOre(station, 'a-1', mix, 5000)
    store(station, { type: 'material', material: 'ice', kg: 100 })
    game.fly(station.id)
    receive()
    assert.deepEqual(
      inputsFor(game.piloted, 'refine').map(({ name }) => name),
      ['ALL ORE', rockName('a-1')],
    )
    assert.deepEqual(
      inputsFor(game.piloted, 'fuel').map(({ name }) => name),
      ['ICE'],
    )
  })

  it('shows how a job is getting on', () => {
    const { game, station, receive, run } = startAtOutpost()
    storeOre(station, 'a-1', mix, 50_000)
    game.fly(station.id)
    receive()
    game.order({ type: 'job', recipe: 'refine', input: 'ore', lanes: 2, kg: 40_000 })
    run(8)
    const [job] = jobRows(game.piloted)
    assert.equal(job.name, 'REFINE')
    assert.equal(job.lanes, 2)
    assert.equal(job.state[0], 'WORKING')
    assert.ok(job.kgPerS > 1400 && job.kgPerS <= 1600, `${job.kgPerS}`)
    assert.ok(job.share! > 0.05 && job.share! < 0.5, `${job.share}`)
    assert.ok(Math.abs(job.leftKg - 40_000 * (1 - job.share!)) < 1)
  })
})
