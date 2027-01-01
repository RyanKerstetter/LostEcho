import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { FORWARD, rotate } from '../../src/sim/math/quat.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { addScaled, distance, dot, length, normalize, sub, vec3 } from '../../src/sim/math/vec3.ts'
import { type Asteroid, OpenBelt } from '../../src/sim/openBelt.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { spawnShip } from '../../src/sim/fleet.ts'
import { type Component, componentsOf, type Ship } from '../../src/sim/ship.ts'
import { shipProblems } from '../../src/sim/ships/checks.ts'
import { cargoOf, contentsOf, dumpCargo, roomForKg, roundsLeft, storeOre } from '../../src/sim/systems/cargo.ts'
import { cuttingShare, lensOf, metresToRock } from '../../src/sim/systems/mining.ts'
import { createWorld, type World } from '../../src/sim/world.ts'
import { duel, KM, run } from './battlefield.ts'
import { atRock, PROSPECTOR } from './miner.ts'

const oreOf = (ship: Ship, rock: Asteroid) =>
  contentsOf(ship).find((item) => item.type === 'ore' && item.rockId === rock.id) as
    { type: 'ore'; kg: number; mix: object } | undefined
const lasers = (ship: Ship): Component<'miningLaser'>[] => componentsOf(ship, 'miningLaser')

describe('the prospector', () => {
  it('is a ship that can be built, with ammunition and an empty hold', () => {
    assert.deepEqual(shipProblems(PROSPECTOR), [])
    const { ship } = atRock(100)
    assert.ok(roundsLeft(ship, 20) > 0)
    assert.ok(cargoOf(ship).usedM3 < 0.05 * cargoOf(ship).volumeM3)
  })
})

describe('a spectrometer', () => {
  it('finds out what an asteroid is made of, and how heavy it is', () => {
    const { world, rock, order, known } = atRock(100)
    assert.equal(known()!.survey, null)
    assert.equal(order({ type: 'scan', rockId: rock.id }), true)
    run(world, 2)
    assert.equal(known()!.survey, null, 'it takes a few seconds')
    run(world, 3)
    const survey = known()!.survey!
    assert.deepEqual(survey, { mix: rock.mix, massKg: rock.massKg, takenKg: 0 })
    const total = Object.values(survey.mix).reduce((sum, share) => sum + share, 0)
    assert.ok(Math.abs(total - 1) < 1e-9)
  })

  it('finds out the class too, of a rock on a chart from before there were classes', () => {
    const { world, rock, order, known } = atRock(8, 3000)
    const { chart } = world.pictures[0]
    const { class: _, ...old } = known() ?? { ...rock, survey: null, saved: true }
    chart.put({ ...old, survey: null, saved: true })
    order({ type: 'scan', rockId: rock.id })
    run(world, 5)
    assert.ok(known()!.survey)
    assert.equal(known()!.class, rock.class)
    assert.equal(known()!.saved, true)
  })

  it('has to be within 5 km of the surface, all the time', () => {
    const near = atRock(300, 6000)
    assert.ok(metresToRock(near.rock, near.ship.position) > 5000)
    assert.equal(near.order({ type: 'scan', rockId: near.rock.id }), false)
    near.ship.position = addScaled(near.rock.position, vec3(0, 0, 1), 1.4 * near.rock.radiusM + 4000)
    assert.equal(near.order({ type: 'scan', rockId: near.rock.id }), true)
    run(near.world, 1)
    near.ship.position.z += 5000
    run(near.world, 6)
    assert.equal(near.known()!.survey, null)
  })

  it('needs a ship that has one, and an asteroid', () => {
    const { rock, ship, order } = atRock(100)
    assert.equal(order({ type: 'scan', rockId: 'nowhere' }), false)
    hurt(ship, componentsOf(ship, 'spectrometer')[0], 1e9, createRng(1))
    assert.equal(order({ type: 'scan', rockId: rock.id }), false)
  })

  it('has nothing to say about the rocks of a battle', () => {
    const { world, me } = duel(20_000)
    world.pictures[0].chart.see({ id: 'x', position: vec3(0, 3000, 0), radiusM: 100, seed: 1 })
    assert.equal(applyCommand(world, 0, { type: 'scan', shipId: me.id, rockId: 'x' }), false)
  })

  it('notices how a studied asteroid gets poorer, as long as it is near', () => {
    const { world, belt, rock, ship, order, known } = atRock(100)
    order({ type: 'scan', rockId: rock.id })
    run(world, 5)
    belt.mine(rock, 1e6)
    run(world, 1.1)
    assert.deepEqual(known()!.survey, { mix: rock.mix, massKg: rock.massKg, takenKg: 1e6 })
    ship.position.z += 20_000
    belt.mine(rock, 1e6)
    run(world, 1.1)
    assert.equal(known()!.survey!.takenKg, 1e6)
  })
})

describe('mining', () => {
  it('needs nothing but the switch: the lasers find the asteroid in front of them, and cut it up into the hold', () => {
    const { world, rock, ship, order } = atRock(100, 200)
    assert.equal(ship.mining, null)
    const fresh = rock.mix
    run(world, 2)
    assert.equal(oreOf(ship, rock), undefined, 'the laser is still off')
    assert.equal(order({ type: 'laser', on: true }), true)
    run(world, 20)
    const ore = oreOf(ship, rock)!
    const full = lasers(ship).reduce((sum, { spec }) => sum + spec.kgPerS, 0)
    const share = cuttingShare(lasers(ship)[0].spec, metresToRock(rock, lensOf(ship, lasers(ship)[0])))
    assert.ok(share > 0.6 && share < 0.95, `${share}`)
    assert.ok(Math.abs(ore.kg - 20 * full * share) < 0.05 * ore.kg, `${ore.kg} kg`)
    assert.ok(Math.abs(rock.takenKg - ore.kg) < 1, 'all of it came from the asteroid')
    for (const [mineral, part] of Object.entries(ore.mix))
      assert.ok(Math.abs(part - fresh[mineral as 'iron']) < 0.01, `${mineral}`)
    order({ type: 'laser', on: false })
    run(world, 1)
    const after = oreOf(ship, rock)!.kg
    run(world, 2)
    assert.equal(oreOf(ship, rock)!.kg, after)
  })

  it('goes faster the closer the ship is', () => {
    const rateFrom = (awayM: number) => {
      const { world, ship, order } = atRock(100, awayM)
      order({ type: 'laser', on: true })
      run(world, 4)
      return lasers(ship).reduce((sum, { state }) => sum + state.kgPerS, 0)
    }
    const [near, middle, far] = [60, 500, 1300].map(rateFrom)
    assert.ok(near > 1.5 * middle && middle > 2 * far && far > 0, `${near}, ${middle}, ${far} kg/s`)
  })

  it('turns the nose to an asteroid that is picked, and leaves all others alone', () => {
    const { world, rock, ship, order } = atRock(100, 200)
    ship.orientation = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }
    assert.equal(order({ type: 'mine', rockId: rock.id }), true)
    run(world, 25)
    const nose = rotate(ship.orientation, FORWARD)
    assert.ok(dot(nose, normalize(sub(rock.position, ship.position))) > 0.999)
    const { chart } = world.pictures[0]
    chart.put({ ...chart.get(rock.id)!, id: 'other', position: addScaled(rock.position, vec3(0, 0, -1), 9000) })
    order({ type: 'mine', rockId: 'other' })
    order({ type: 'laser', on: true })
    run(world, 3)
    assert.equal(oreOf(ship, rock), undefined)
  })

  it('works only from near by', () => {
    const { world, rock, ship, order } = atRock(100, 4000)
    order({ type: 'laser', on: true })
    run(world, 5)
    assert.equal(oreOf(ship, rock), undefined)
    assert.equal(lasers(ship)[0].state.rockId, null)
  })

  it('stops when the hold is full, and wastes nothing', () => {
    const { world, rock, ship, order } = atRock(150, 200)
    storeOre(ship, 'other', rock.mix, roomForKg(ship, rock.mix) - 5000)
    order({ type: 'laser', on: true })
    run(world, 14)
    assert.ok(Math.abs(oreOf(ship, rock)!.kg - 5000) < 2)
    assert.ok(Math.abs(rock.takenKg - oreOf(ship, rock)!.kg) < 1)
    assert.ok(lasers(ship).every(({ state }) => !state.on))
    const { usedM3, volumeM3 } = cargoOf(ship)
    assert.ok(Math.abs(usedM3 - volumeM3) < 0.001)
  })

  it('leaves an asteroid as big as it was, but with less and less in it that is worth having', () => {
    const { world, rock, ship, order } = atRock(8, 100)
    const { massKg, radiusM, reserveKg, fresh } = rock
    order({ type: 'laser', on: true })
    run(world, 20)
    const { rock: waste } = rock.mix
    assert.ok(waste > fresh.rock)
    for (let i = 0; i < 40 && rock.takenKg < 3 * reserveKg; i++) {
      run(world, 60)
      dumpCargo(ship, `ore-${rock.id}`)
      order({ type: 'laser', on: true })
    }
    assert.ok(rock.takenKg > 3 * reserveKg)
    assert.ok(rock.mix.rock > waste)
    // Ice lasts the longest of all, and even of that less than half is left.
    assert.ok(1 - rock.mix.rock < 0.5 * (1 - fresh.rock), `${fresh.rock} was rock, and now ${rock.mix.rock}`)
    assert.deepEqual([rock.massKg, rock.radiusM], [massKg, radiusM])
  })

  it('can be prepared on the way: the autopilot ends up near enough, with the nose on the rock', () => {
    const { world, rock, ship, order } = atRock(400, 20 * KM)
    order({ type: 'mine', rockId: rock.id })
    order({ type: 'waypoint', position: rock.position })
    order({ type: 'autopilot', mode: 'go' })
    for (let i = 0; i < 40 && ship.nav.autopilot === 'go'; i++) run(world, 10)
    assert.equal(ship.nav.autopilot, 'off')
    assert.ok(length(ship.velocity) < 1)
    assert.ok(metresToRock(rock, ship.position) < 1000, `${metresToRock(rock, ship.position)} m away`)
    order({ type: 'laser', on: true })
    run(world, 30)
    assert.ok(oreOf(ship, rock)!.kg > 5000)
  })

  it('needs a rock that has been seen, and lets go of it again', () => {
    const { rock, ship, order } = atRock(100)
    assert.equal(order({ type: 'mine', rockId: 'nowhere' }), false)
    order({ type: 'mine', rockId: rock.id })
    assert.equal(ship.nav.pointing, 'rock')
    order({ type: 'mine', rockId: null })
    assert.deepEqual([ship.mining, ship.nav.pointing], [null, 'manual'])
  })
})

describe('the navigation system', () => {
  it('keeps the asteroids that the player saves', () => {
    const { rock, order, known } = atRock(100)
    assert.equal(known()!.saved, false)
    assert.equal(order({ type: 'saveRock', rockId: rock.id, saved: true }), true)
    assert.equal(known()!.saved, true)
    order({ type: 'saveRock', rockId: rock.id, saved: false })
    assert.equal(known()!.saved, false)
    assert.equal(order({ type: 'saveRock', rockId: 'nowhere', saved: true }), false)
  })
})

describe('the hold of a ship', () => {
  it('can be emptied by the player', () => {
    const { rock, ship, order } = atRock(100)
    storeOre(ship, rock.id, rock.mix, 1000)
    assert.equal(order({ type: 'dump', item: `ore-${rock.id}` }), true)
    assert.equal(order({ type: 'dump', item: `ore-${rock.id}` }), false)
    assert.equal(oreOf(ship, rock), undefined)
  })
})

describe('new ships in the belt', () => {
  it('start near enough to a rock to see it', () => {
    const world: World = createSandbox(3)
    const ship = spawnShip(world, { plans: PROSPECTOR, team: 0, near: null })!
    run(world, 1.1)
    const { chart } = world.pictures[0]
    assert.ok([...chart].some(({ position }) => distance(position, ship.position) < 5 * KM))
    assert.equal(createWorld(1).rocks instanceof OpenBelt, false)
  })
})
