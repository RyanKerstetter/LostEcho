import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mixOf } from '../../src/sim/minerals.ts'
import { loadSandbox, saveSandbox } from '../../src/sim/sandbox.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { cargoOf, contentsOf, materialKg, storeOre } from '../../src/sim/systems/cargo.ts'
import { fuelLeftKg } from '../../src/sim/systems/fuel.ts'
import { freeLanes } from '../../src/sim/systems/industry.ts'
import { run } from './battlefield.ts'
import { atOutpost, tell } from './stations.ts'

const ORE = mixOf({ iron: 0.3, nickel: 0.1, ice: 0.2, rock: 0.4 })
const oreKg = (ship: Ship) => contentsOf(ship).reduce((sum, item) => sum + (item.type === 'ore' ? item.kg : 0), 0)
const works = () => {
  const all = atOutpost()
  storeOre(all.station, 'a', ORE, 100_000)
  return all
}
const refine = { type: 'job', recipe: 'refine', input: 'ore-a', kg: null } as const

describe('refining', () => {
  it('turns ore into what is in it, and its rock into slag', () => {
    const { world, station } = works()
    const before = cargoOf(station)
    assert.ok(tell(world, station, { ...refine, lanes: 1, kg: 10_000 }))
    run(world, 20)
    assert.ok(Math.abs(oreKg(station) - 90_000) < 1)
    assert.ok(Math.abs(materialKg(station, 'iron') - 3000) < 1)
    assert.ok(Math.abs(materialKg(station, 'nickel') - 1000) < 1)
    assert.ok(Math.abs(materialKg(station, 'ice') - 2000) < 1)
    assert.ok(Math.abs(materialKg(station, 'slag') - 4000) < 1)
    assert.ok(Math.abs(cargoOf(station).massKg - before.massKg) < 5, 'nothing is lost')
    assert.ok(cargoOf(station).usedM3 < before.usedM3, 'and it always fits')
    assert.deepEqual(station.jobs, [])
  })

  it('turns bare rock into nothing but slag', () => {
    const { world, station } = atOutpost()
    storeOre(station, 'a', mixOf({ rock: 1 }), 4000)
    tell(world, station, { ...refine, lanes: 1 })
    run(world, 10)
    assert.ok(Math.abs(materialKg(station, 'slag') - 4000) < 1)
    assert.ok(Math.abs(cargoOf(station).massKg - 4000) < 1)
  })

  it('goes twice as fast with two lanes', () => {
    const done = [1, 2].map((lanes) => {
      const { world, station } = works()
      tell(world, station, { ...refine, lanes })
      run(world, 50)
      return 100_000 - oreKg(station)
    })
    assert.ok(done[0] > 36_000 && done[0] < 41_000, `${done[0]} kg in 50 s`)
    assert.ok(Math.abs(done[1] / done[0] - 2) < 0.05)
  })

  it('takes on whatever ore there is, if that is wanted', () => {
    const { world, station } = atOutpost()
    storeOre(station, 'a', ORE, 4000)
    storeOre(station, 'b', mixOf({ gold: 0.5, rock: 0.5 }), 4000)
    tell(world, station, { ...refine, input: 'ore', lanes: 2 })
    run(world, 30)
    assert.equal(oreKg(station), 0)
    assert.ok(Math.abs(materialKg(station, 'gold') - 2000) < 1)
    assert.deepEqual(station.jobs, [])
  })

  it('needs ore, and a free lane', () => {
    const { world, station } = works()
    assert.equal(tell(world, station, { ...refine, input: 'ore-z', lanes: 1 }), false)
    assert.equal(tell(world, station, { ...refine, lanes: 0 }), false)
    assert.equal(freeLanes(station, 'refinery'), 2)
    assert.ok(tell(world, station, { ...refine, lanes: 9 }))
    assert.equal(station.jobs[0].lanes, 2)
    assert.equal(freeLanes(station, 'refinery'), 0)
    assert.equal(tell(world, station, { ...refine, lanes: 1 }), false)
  })
})

describe('the power of a machine', () => {
  it('is only used while it works', () => {
    const { world, station } = works()
    run(world, 2)
    const idleW = station.power.usedW
    tell(world, station, { ...refine, lanes: 1, kg: 16_000 })
    run(world, 3)
    assert.ok(Math.abs(station.power.usedW - idleW - 2e6) < 1e5)
    run(world, 30)
    assert.ok(Math.abs(station.power.usedW - idleW) < 1e5)
  })

  it('has to be there, or nothing happens', () => {
    const { world, station } = works()
    for (const reactor of componentsOf(station, 'reactor')) reactor.enabled = false
    tell(world, station, { ...refine, lanes: 2 })
    run(world, 10)
    assert.equal(oreKg(station), 100_000)
  })
})

describe('making fuel', () => {
  it('turns ice into rocket fuel in the tanks', () => {
    const { world, station } = works()
    tell(world, station, { ...refine, lanes: 2, kg: 20_000 })
    run(world, 60)
    assert.ok(tell(world, station, { type: 'job', recipe: 'fuel', input: 'material-ice', lanes: 2, kg: null }))
    run(world, 30)
    assert.ok(Math.abs(fuelLeftKg(station) - 4000) < 1)
    assert.equal(materialKg(station, 'ice'), 0)
  })

  it('waits while the tanks are full, without using power', () => {
    const { world, station } = works()
    tell(world, station, { ...refine, lanes: 2, kg: 20_000 })
    run(world, 60)
    const idleW = station.power.usedW
    for (const tank of componentsOf(station, 'tank')) tank.state.propellantKg = tank.spec.capacityKg
    tell(world, station, { type: 'job', recipe: 'fuel', input: 'material-ice', lanes: 1, kg: null })
    run(world, 5)
    assert.equal(station.jobs.length, 1)
    assert.ok(Math.abs(station.power.usedW - idleW) < 1e5)
    componentsOf(station, 'tank')[0].state.propellantKg = 0
    run(world, 40)
    assert.equal(station.jobs.length, 0)
  })
})

describe('jobs', () => {
  it('can get more lanes, or be called off', () => {
    const { world, station } = works()
    tell(world, station, { ...refine, lanes: 1 })
    const [{ id }] = station.jobs
    assert.ok(tell(world, station, { type: 'jobLanes', jobId: id, lanes: 2 }))
    run(world, 2)
    assert.equal(componentsOf(station, 'refinery').filter(({ state }) => state.working).length, 2)
    assert.ok(tell(world, station, { type: 'jobLanes', jobId: id, lanes: 0 }))
    run(world, 1)
    assert.deepEqual(station.jobs, [])
    assert.ok(componentsOf(station, 'refinery').every(({ state }) => state.job === null && !state.working))
    assert.equal(tell(world, station, { type: 'jobLanes', jobId: id, lanes: 1 }), false)
  })

  it('go on with the lanes that are left when a machine breaks', () => {
    const { world, station } = works()
    tell(world, station, { ...refine, lanes: 2 })
    run(world, 2)
    componentsOf(station, 'refinery')[0].integrity = 0
    const before = oreKg(station)
    run(world, 10)
    assert.ok(before - oreKg(station) > 7000)
    assert.ok(before - oreKg(station) < 9000)
  })

  it('are saved', () => {
    const { world, station } = works()
    tell(world, station, { ...refine, lanes: 2 })
    run(world, 5)
    const again = loadSandbox(JSON.parse(JSON.stringify(saveSandbox(world))))!
    const [same] = again.ships
    assert.deepEqual(same.jobs, station.jobs)
    const before = oreKg(same)
    run(again, 10)
    assert.ok(before - oreKg(same) > 14_000)
  })
})
