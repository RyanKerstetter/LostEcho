import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawnShip } from '../../src/sim/fleet.ts'
import { add, distance, length, sub, vec3 } from '../../src/sim/math/vec3.ts'
import { mixOf } from '../../src/sim/minerals.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { cargoOf, contentsOf, materialKg, store, storeOre } from '../../src/sim/systems/cargo.ts'
import { cableBetween } from '../../src/sim/systems/docking.ts'
import { fuelLeftKg } from '../../src/sim/systems/fuel.ts'
import type { World } from '../../src/sim/world.ts'
import { run } from './battlefield.ts'
import { PROSPECTOR } from './miner.ts'
import { atOutpost, OUTPOST, tell } from './stations.ts'

const miner = buildDesign(PROSPECTOR)
const ORE = mixOf({ iron: 0.5, rock: 0.5 })

/** A mining ship beside the outpost. */
function visit(awayM = 200, { team = 0, world, station } = {} as { team?: number; world?: World; station?: Ship }) {
  const place = world && station ? { world, station } : atOutpost()
  const ship = createShip({
    ...{ id: 60 + place.world.ships.length, team, number: 5, design: miner },
    position: add(place.station.position, vec3(0, awayM, 0)),
  })
  place.world.ships.push(ship)
  return { ...place, ship }
}
const dockedVisit = (awayM = 200) => {
  const all = visit(awayM)
  assert.ok(tell(all.world, all.ship, { type: 'dock', hostId: all.station.id }))
  return all
}

describe('docking', () => {
  it('connects a ship to a station near by, if one of them has a dock', () => {
    const { ship, station } = dockedVisit()
    assert.equal(componentsOf(ship, 'dock').length, 0)
    assert.equal(ship.docked?.shipId, station.id)
    assert.equal(ship.docked?.name, station.design.label)
  })

  it('works between two ships of one player', () => {
    const { world, station } = atOutpost()
    const { ship } = visit(20_000, { world, station })
    const other = visit(20_100, { world, station }).ship
    assert.equal(tell(world, ship, { type: 'dock', hostId: other.id }), false, 'neither has a dock')
    Object.assign(other, visit().station.components.find(({ kind }) => kind === 'dock') && {})
    const dock = componentsOf(station, 'dock')[0]
    other.components.push({ ...dock, slot: 'dock-x' })
    assert.ok(tell(world, ship, { type: 'dock', hostId: other.id }))
  })

  it('needs the other one to be near, slow, whole and on the same side', () => {
    const far = visit(5000)
    assert.equal(tell(far.world, far.ship, { type: 'dock', hostId: far.station.id }), false)
    const fast = visit()
    fast.ship.velocity = vec3(0, 60, 0)
    assert.equal(tell(fast.world, fast.ship, { type: 'dock', hostId: fast.station.id }), false)
    const enemy = visit(200, { team: 1 })
    assert.equal(tell(enemy.world, enemy.ship, { type: 'dock', hostId: enemy.station.id }), false)
    const broken = visit()
    componentsOf(broken.station, 'dock')[0].integrity = 0
    assert.equal(tell(broken.world, broken.ship, { type: 'dock', hostId: broken.station.id }), false)
    const { world, ship, station } = visit()
    assert.equal(tell(world, ship, { type: 'dock', hostId: ship.id }), false)
    assert.equal(tell(world, station, { type: 'dock', hostId: ship.id }), false, 'a station waits for ships')
  })

  it('uses the better of the two docks', () => {
    const { ship, station } = visit()
    const cable = cableBetween(ship, station)!
    assert.deepEqual([cable.kgPerS, cable.reachM], [5000, 500])
  })

  it('brings the ship to rest beside the station, and lets go when it flies off', () => {
    const { world, ship, station } = visit()
    ship.velocity = vec3(8, 0, 0)
    assert.ok(tell(world, ship, { type: 'dock', hostId: station.id }))
    run(world, 15)
    assert.ok(length(ship.velocity) < 0.01)
    assert.ok(ship.docked)
    const at = ship.position
    run(world, 10)
    assert.ok(distance(at, ship.position) < 0.1)
    tell(world, ship, { type: 'waypoint', position: vec3(0, 9000, 0) })
    assert.ok(tell(world, ship, { type: 'autopilot', mode: 'go' }))
    assert.equal(ship.docked, null)
  })

  it('lets go when told to, when the engines fire, and when the dock breaks', () => {
    const told = dockedVisit()
    assert.ok(tell(told.world, told.ship, { type: 'undock' }))
    assert.equal(told.ship.docked, null)
    const fired = dockedVisit()
    tell(fired.world, fired.ship, { type: 'allThrusters', on: true })
    assert.equal(fired.ship.docked, null)
    const broken = dockedVisit()
    componentsOf(broken.station, 'dock')[0].integrity = 0
    run(broken.world, 0.2)
    assert.equal(broken.ship.docked, null)
  })
})

describe('electricity through a cable', () => {
  it('goes to whoever lacks it, and comes from whoever can spare it', () => {
    const { world, ship, station } = dockedVisit()
    for (const reactor of componentsOf(ship, 'reactor')) reactor.enabled = false
    for (const battery of componentsOf(ship, 'battery')) battery.state.chargeJ = 0
    run(world, 3)
    assert.ok(componentsOf(ship, 'computer')[0].energized)
    assert.ok(ship.power.cableW > 5000)
    assert.ok(Math.abs(ship.power.cableW + station.power.cableW) < 1)
    assert.ok(componentsOf(ship, 'battery')[0].state.chargeJ > 1e5, 'the battery charges too')
    assert.ok(componentsOf(station, 'reactor')[0].state.outputW > ship.power.cableW)
    tell(world, ship, { type: 'undock' })
    for (const battery of componentsOf(ship, 'battery')) battery.state.chargeJ = 0
    run(world, 1)
    assert.equal(ship.power.cableW, 0)
    assert.equal(station.power.cableW, 0)
    assert.equal(componentsOf(ship, 'computer')[0].energized, false)
  })

  it('stays away as long as both have enough', () => {
    const { world, ship, station } = dockedVisit()
    run(world, 2)
    assert.deepEqual([ship.power.cableW, station.power.cableW], [0, 0])
  })
})

describe('moving things through a cable', () => {
  it('takes time, and nothing is lost', () => {
    const { world, ship, station } = dockedVisit()
    storeOre(ship, 'a', ORE, 20_000)
    assert.ok(tell(world, ship, { type: 'transfer', item: 'ore-a', give: true, kg: null }))
    const before = cargoOf(ship).massKg
    run(world, 2)
    const moved = cargoOf(station).massKg
    assert.ok(Math.abs(moved - 10_000) < 1500, `${moved} kg in 2 s`)
    assert.ok(Math.abs(cargoOf(ship).massKg + moved - before) < 0.1)
    run(world, 3)
    assert.ok(Math.abs(cargoOf(station).massKg - 20_000) < 0.1)
    assert.deepEqual(ship.docked!.transfers, [])
  })

  it('can be only a part of it, and the other way', () => {
    const { world, ship, station } = dockedVisit()
    store(station, { type: 'material', material: 'iron', kg: 9000 })
    tell(world, ship, { type: 'transfer', item: 'material-iron', give: false, kg: 3000 })
    run(world, 2)
    assert.ok(Math.abs(materialKg(ship, 'iron') - 3000) < 0.1)
    assert.ok(Math.abs(materialKg(station, 'iron') - 6000) < 0.1)
  })

  it('stops when it is told to, or when there is no room left', () => {
    const { world, ship, station } = dockedVisit()
    storeOre(ship, 'a', ORE, 20_000)
    tell(world, ship, { type: 'transfer', item: 'ore-a', give: true, kg: null })
    run(world, 1)
    tell(world, ship, { type: 'transfer', item: 'ore-a', give: true, kg: 0 })
    const left = cargoOf(ship).massKg
    run(world, 2)
    assert.equal(cargoOf(ship).massKg, left)
    store(station, { type: 'material', material: 'ice', kg: 9e5 })
    tell(world, ship, { type: 'transfer', item: 'material-ice', give: false, kg: null })
    run(world, 120)
    const { usedM3, volumeM3 } = cargoOf(ship)
    assert.ok(usedM3 > volumeM3 - 0.01)
    assert.deepEqual(ship.docked!.transfers, [])
  })

  it('moves ammunition in whole rounds', () => {
    const { world, ship } = dockedVisit()
    store(ship, { type: 'ammo', calibreMm: 100, rounds: 11 })
    tell(world, ship, { type: 'transfer', item: 'ammo-100', give: true, kg: 100 })
    run(world, 2)
    const rounds = contentsOf(ship).find((item) => item.type === 'ammo' && item.calibreMm === 100)
    assert.ok(rounds?.type === 'ammo' && rounds.rounds === 6)
  })

  it('puts fuel in tanks', () => {
    const { world, ship, station } = dockedVisit()
    assert.equal(fuelLeftKg(station), 0, 'a new station has to make its own')
    const before = fuelLeftKg(ship)
    tell(world, ship, { type: 'transfer', item: 'fuel', give: true, kg: 5000 })
    run(world, 3)
    assert.ok(Math.abs(fuelLeftKg(station) - 5000) < 1)
    assert.ok(Math.abs(fuelLeftKg(ship) - (before - 5000)) < 1)
    assert.equal(cargoOf(station).massKg, 0)
    tell(world, ship, { type: 'transfer', item: 'fuel', give: false, kg: null })
    run(world, 3)
    assert.ok(Math.abs(fuelLeftKg(ship) - before) < 1)
  })

  it('needs a cable, and something to move', () => {
    const { world, ship } = visit()
    assert.equal(tell(world, ship, { type: 'transfer', item: 'fuel', give: true, kg: null }), false)
    const docked = dockedVisit()
    assert.equal(tell(docked.world, docked.ship, { type: 'transfer', item: 'ore-b', give: true, kg: null }), false)
  })
})

describe('a new station', () => {
  it('can be docked at with whatever else is around', () => {
    const { world, station } = atOutpost()
    const second = spawnShip(world, { plans: OUTPOST, team: 0, near: station })!
    assert.ok(second)
    assert.ok(length(sub(second.position, station.position)) > 1000)
  })
})
