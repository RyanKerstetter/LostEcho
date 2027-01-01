import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isInsideRock } from '../../src/sim/belt.ts'
import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { getPart } from '../../src/sim/components/parts.ts'
import { FORWARD, rotate } from '../../src/sim/math/quat.ts'
import { distance, dot, normalize, sub, vec3 } from '../../src/sim/math/vec3.ts'
import { removeShip, spawnShip } from '../../src/sim/fleet.ts'
import { mixOf, resourcesIn } from '../../src/sim/minerals.ts'
import { LOADED_WITHIN_M, OpenBelt } from '../../src/sim/openBelt.ts'
import { changeTeam, createSandbox, loadSandbox, saveSandbox, SHIPS_PER_TEAM } from '../../src/sim/sandbox.ts'
import { componentsOf, findComponent, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { shipProblems } from '../../src/sim/ships/checks.ts'
import { contentsOf, storeOre, takeRounds } from '../../src/sim/systems/cargo.ts'
import { stepWorld, type World } from '../../src/sim/world.ts'
import { smallShip } from './blueprints.ts'
import { rocksOf, run, trackOf } from './battlefield.ts'

const spawn = (world: World, team: 0 | 1 = 0, near: Ship | null = null, plans = BRAWLER_PLANS): Ship => {
  const ship = spawnShip(world, { plans, team, near })
  assert.ok(ship, 'there was room')
  return ship
}
const nothingNear = (world: World, ship: Ship) => {
  for (const rock of rocksOf(world)) {
    assert.ok(!isInsideRock(rock, ship.position))
    assert.ok(distance(rock.position, ship.position) > rock.radiusM * 1.4 + 100, 'too near a rock')
  }
  for (const other of world.ships)
    if (other !== ship) assert.ok(distance(other.position, ship.position) > 200, 'too near another ship')
}

describe('the sandbox', () => {
  it('has rocks but no hill, no score and no end', () => {
    const world = createSandbox(3)
    assert.deepEqual([world.ships.length, world.score, world.winner], [0, null, null])
    const ship = spawn(world)
    assert.ok(rocksOf(world).length > 100)
    ship.destroyed = true
    run(world, 1)
    assert.equal(world.winner, null)
  })

  it('starts the first ship near a rock that it can mine, with nothing in its way', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const world = createSandbox(seed)
      const ship = spawn(world)
      nothingNear(world, ship)
      const nose = rotate(ship.orientation, FORWARD)
      const inView = rocksOf(world).some(
        ({ radiusM, position }) =>
          radiusM > 80 &&
          distance(position, ship.position) < 2500 &&
          dot(nose, normalize(sub(position, ship.position))) > 0.6,
      )
      assert.ok(inView, 'no rock to be seen')
      assert.ok(distance(ship.position, vec3(0, 0, 0)) < 200_000)
    }
  })

  it('has the rocks round every ship there, however far they are apart', () => {
    const world = createSandbox(3)
    const [here, there] = [spawn(world), spawn(world)]
    there.position = vec3(4e8, 0, -7e8)
    run(world, 0.1)
    const near = (ship: Ship) => rocksOf(world).filter(({ position }) => distance(position, ship.position) < 6e5)
    assert.ok(near(here).length > 100)
    assert.ok(
      rocksOf(world).every(({ position }) => [here, there].some((ship) => distance(position, ship.position) < 1e6)),
    )
  })

  it('shows rocks on radar out to where only the largest are left, without an edge', () => {
    const world = createSandbox(5)
    const ship = spawn(world)
    componentsOf(ship, 'radar').forEach((radar) => (radar.state.transmitting = true))
    run(world, 40)
    const dots = [...world.pictures[0].tracks.values()].flatMap(({ fix, echo, name }) =>
      fix && echo ? [{ name, rangeM: distance(fix.position, ship.position), m2: echo.crossSectionM2 }] : [],
    )
    const between = (fromM: number, toM: number) => dots.filter(({ rangeM }) => rangeM >= fromM && rangeM < toM)
    const [inside, outside] = [
      between(0.8 * LOADED_WITHIN_M, LOADED_WITHIN_M),
      between(LOADED_WITHIN_M, 1.2 * LOADED_WITHIN_M),
    ]
    assert.ok(inside.length > 5 && outside.length > 0.4 * inside.length, `${inside.length}, then ${outside.length}`)
    const far = between(1.8 * LOADED_WITHIN_M, Infinity)
    assert.ok(far.length > 5, `${far.length} far away`)
    const smallest = (some: typeof dots) => Math.min(...some.map(({ m2 }) => m2))
    assert.ok(smallest(far) > 5 * smallest(outside), 'only the large ones')
    assert.deepEqual(dots.filter(({ name }) => name).length, 0, 'and none is taken for a ship')
  })

  it('keeps every dot on radar for as long as the rock is there, however far away and roughly known', () => {
    const world = createSandbox(1)
    const ship = spawn(world)
    const [radar] = componentsOf(ship, 'radar')
    // The strongest one there is, for as little power as the ship has.
    radar.spec = { ...(getPart('radar-long') as typeof radar.spec), transmitDrawW: radar.spec.transmitDrawW }
    radar.state.transmitting = true
    ship.velocity = vec3(500, 0, 0)
    const dots = () => new Set([...world.pictures[0].tracks].flatMap(([id, { fix }]) => (fix ? [id] : [])))
    run(world, 14)
    let gone = 0
    let before = dots()
    run(world, 12, () => {
      const now = dots()
      for (const id of before) if (!now.has(id)) gone++
      before = now
    })
    assert.ok(before.size > 3000, `${before.size} dots`)
    assert.ok(gone < 0.005 * before.size, `${gone} of ${before.size} dots vanished in 12 s`)
  })

  it('puts more ships beside the one you fly, moving along with it', () => {
    const world = createSandbox(4)
    const first = spawn(world)
    first.velocity = vec3(120, 0, -40)
    for (let i = 0; i < 4; i++) {
      const next = spawn(world, 0, first)
      nothingNear(world, next)
      assert.ok(distance(next.position, first.position) < 2500)
      assert.deepEqual([next.velocity, next.orientation], [first.velocity, first.orientation])
    }
  })

  it('puts an enemy some way ahead of you, looking at you', () => {
    const world = createSandbox(5)
    const me = spawn(world)
    const them = spawn(world, 1, me)
    nothingNear(world, them)
    const range = distance(me.position, them.position)
    assert.ok(range > 5000 && range < 12_000, `${range} m away`)
    const looks = dot(rotate(them.orientation, FORWARD), normalize(sub(me.position, them.position)))
    assert.ok(looks > 0.99)
  })

  it('gives each ship of a team the lowest free number', () => {
    const world = createSandbox(6)
    const ships = [spawn(world), spawn(world), spawn(world), spawn(world, 1)]
    assert.deepEqual(
      ships.map(({ number }) => number),
      [1, 2, 3, 1],
    )
    assert.equal(new Set(ships.map(({ id }) => id)).size, 4)
    assert.ok(removeShip(world, ships[1].id))
    assert.equal(world.ships.length, 3)
    assert.equal(spawn(world).number, 2)
    assert.equal(removeShip(world, 999), false)
  })

  it('has room for only so many ships on a side', () => {
    const world = createSandbox(7)
    for (let i = 0; i < SHIPS_PER_TEAM; i++) spawn(world)
    assert.equal(spawnShip(world, { plans: BRAWLER_PLANS, team: 0, near: null }), null)
    spawn(world, 1)
  })

  it('refuses a ship that could not be built', () => {
    const plans = { ...smallShip, hull: { ...smallShip.hull, thrusters: [] } }
    assert.equal(spawnShip(createSandbox(7), { plans, team: 0, near: null }), null)
  })

  it('can fly any design', () => {
    const world = createSandbox(8)
    const ship = spawn(world, 0, null, smallShip)
    applyCommand(world, 0, { type: 'allThrusters', shipId: ship.id, on: true })
    run(world, 5)
    assert.ok(Math.hypot(ship.velocity.x, ship.velocity.y, ship.velocity.z) > 10)
  })
})

describe('changing the team of a ship', () => {
  it('makes both teams forget what they knew, because friend and foe have changed', () => {
    const world = createSandbox(9)
    const [me, wing, them] = [spawn(world), spawn(world), spawn(world, 1)]
    // Close together in the open, so that they see each other.
    world.rocks = []
    them.position = { ...me.position, x: me.position.x + 2500 }
    run(world, 2)
    const track = trackOf(world, them)
    assert.ok(track)
    applyCommand(world, 0, { type: 'target', shipId: me.id, contactId: track.id })
    applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode: 'intercept' })
    assert.equal(me.nav.autopilot, 'intercept')

    assert.ok(changeTeam(world, them.id, 0))
    assert.deepEqual([them.team, them.number], [0, 3])
    assert.deepEqual([me.targetId, me.nav.autopilot], [null, 'off'])
    run(world, 2)
    assert.equal(world.pictures[0].tracks.size, 0, 'there is no enemy left')
    changeTeam(world, wing.id, 1)
    run(world, 2)
    assert.ok(trackOf(world, wing))
    assert.equal(wing.number, 1)
  })

  it('keeps the chart of the rocks', () => {
    const world = createSandbox(10)
    const ship = spawn(world)
    run(world, 2)
    const known = world.pictures[0].chart.size
    assert.ok(known > 0)
    changeTeam(world, ship.id, 1)
    assert.equal(world.pictures[0].chart.size, known)
  })
})

describe('ships of both sides', () => {
  it('do nothing without orders, and carry on with those they have, so that one player can let them fight', () => {
    const world = createSandbox(12)
    const me = spawn(world)
    const them = spawn(world, 1, me)
    run(world, 20)
    assert.deepEqual([me.nav.autopilot, them.nav.autopilot, world.gunfire.shellCount], ['off', 'off', 0])

    // First all orders for the one ship, and then all for the other.
    for (const [ship, enemy] of [
      [me, them],
      [them, me],
    ]) {
      const order = (command: Partial<Command>) =>
        assert.ok(applyCommand(world, ship.team, { ...command, shipId: ship.id } as Command), command.type)
      order({ type: 'radar', on: true })
      run(world, 8)
      order({ type: 'target', contactId: trackOf(world, enemy)!.id })
      order({ type: 'autopilot', mode: 'intercept' })
    }
    const firedAt = new Set<number>()
    for (let seconds = 0; seconds < 180 && firedAt.size < 2; seconds++) {
      run(world, 1)
      for (const { victimId } of world.gunfire.hits) firedAt.add(victimId)
    }
    assert.equal(firedAt.size, 2, 'both were hit by the other')
  })
})

describe('a saved sandbox', () => {
  it('has the same rocks and ships when it is opened again', () => {
    const world = createSandbox(13)
    const [ship, small, enemy] = [spawn(world), spawn(world, 0, null, smallShip), spawn(world, 1)]
    applyCommand(world, 0, { type: 'allThrusters', shipId: ship.id, on: true })
    applyCommand(world, 0, { type: 'radiators', shipId: ship.id, deployed: false })
    findComponent(ship, 'radar')!.integrity = 0.4
    findComponent(ship, 'radar')!.faults.push('dead-elements')
    run(world, 3)
    enemy.destroyed = true

    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    const again = loadSandbox(saved)
    assert.ok(again)
    const near = (world: World) => rocksOf(world).filter(({ position }) => distance(position, ship.position) < 6e5)
    const byId = new Map(near(again).map((rock) => [rock.id, rock]))
    assert.equal(near(world).length, byId.size)
    for (const rock of near(world)) assert.deepEqual(byId.get(rock.id), rock)
    assert.deepEqual([...again.pictures[0].chart], [...world.pictures[0].chart])
    assert.ok(again.pictures[0].chart.size > 0)
    assert.deepEqual(
      again.ships.map(({ team, number, destroyed }) => [team, number, destroyed]),
      [
        [0, 1, false],
        [0, 2, false],
        [1, 1, true],
      ],
    )
    const [ship2, small2] = again.ships
    for (const [old, now] of [
      [ship, ship2],
      [small, small2],
    ]) {
      assert.deepEqual([now.position, now.velocity, now.orientation], [old.position, old.velocity, old.orientation])
      assert.deepEqual(now.design, old.design)
      now.components.forEach((component, i) => {
        const { integrity, faults, enabled, state, temperatureK } = old.components[i]
        assert.deepEqual(
          [component.integrity, component.faults, component.enabled, component.state, component.temperatureK],
          [integrity, faults, enabled, state, temperatureK],
          component.slot,
        )
      })
    }
    run(again, 1)
    assert.ok(spawnShip(again, { plans: smallShip, team: 0, near: ship2 }), 'new ships still find a free id')
    assert.equal(new Set(again.ships.map(({ id }) => id)).size, 4)
  })

  it('has the same things in every hold', () => {
    const world = createSandbox(4)
    const ship = spawn(world)
    const mix = mixOf({ iron: 0.6, nickel: 0.2, rock: 0.2 })
    storeOre(ship, '1,2,3', mix, 750)
    takeRounds(ship, 40, 100)
    const before = contentsOf(ship)
    assert.equal(before.length, 3)
    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    assert.deepEqual(contentsOf(loadSandbox(saved)!.ships[0]), before)
    const hold = Object.values(saved.ships[0].components as Record<string, any>).find(({ state }) => state.items)
    hold.state.items.push({ type: 'gold', kg: 5 }, { type: 'ammo', calibreMm: 3, rounds: 5 })
    assert.deepEqual(contentsOf(loadSandbox(saved)!.ships[0]), before, 'nonsense is left out')
  })

  it('keeps a ship with a part that there is no more, without that part', () => {
    const world = createSandbox(4)
    storeOre(spawn(world), '1,2,3', mixOf({ iron: 1 }), 750)
    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    const [ship] = saved.ships
    const { layout, config } = ship.plans
    layout.parts.push({ id: 'fabricator-1', part: 'fabricator-1', at: [-2, -5, 0], axes: 'xyz' })
    config.powerOrder.push('fabricator-1')
    config.lines[0].parts.push('fabricator-1')
    ship.components['fabricator-1'] = { ...ship.components['computer-1'], state: { job: null, working: false } }
    const [loaded] = loadSandbox(saved)!.ships
    assert.deepEqual(contentsOf(loaded), contentsOf(world.ships[0]))
    assert.deepEqual(
      loaded.components.map(({ label }) => label),
      world.ships[0].components.map(({ label }) => label),
    )
  })

  it('keeps a ship that would not be allowed any more, because the rules have changed', () => {
    const world = createSandbox(4)
    spawn(world)
    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    const [ship] = saved.ships
    ship.plans.layout.parts.push({ id: 'extra', part: 'reactor-800', at: [0, 0, 0], axes: 'xyz' })
    assert.ok(shipProblems(ship.plans).length > 0)
    const back = loadSandbox(saved)!
    assert.equal(back.ships.length, 1)
    run(back, 1)
    assert.equal(spawnShip(back, { plans: ship.plans, team: 0, near: null }), null, 'but no new ones like it')
  })

  it('remembers what was mined', () => {
    const world = createSandbox(16)
    spawn(world)
    const belt = world.rocks as OpenBelt
    const [first] = [...belt].filter(({ radiusM }) => radiusM < 20)
    belt.mine(first, first.reserveKg)
    const again = loadSandbox(JSON.parse(JSON.stringify(saveSandbox(world))))!.rocks as OpenBelt
    assert.deepEqual(again.get(first.id), first)
    assert.equal(first.takenKg, first.reserveKg)
  })

  it('takes one of version 2, in which rocks got smaller and nobody knew their class', () => {
    const world = createSandbox(16)
    const ship = spawn(world)
    const belt = world.rocks as OpenBelt
    const [rock] = [...belt]
    const old = JSON.parse(JSON.stringify(saveSandbox(world)))
    const mix = { iron: 0.2, nickel: 0.1, silicon: 0.2, ice: 0.1, rock: 0.4 }
    old.version = 2
    old.mined = { [rock.id]: 12 }
    const { id, position, seed } = rock
    old.charts = [[{ id, position, radiusM: 1, seed, survey: { mix, massKg: 12 }, saved: true }], []]
    const hold = componentsOf(ship, 'cargo')[0].slot
    old.ships[0].components[hold].state.items = [{ type: 'ore', rockId: id, mix, kg: 500 }]
    const again = loadSandbox(old)!
    assert.equal((again.rocks as OpenBelt).get(id)!.takenKg, 0)
    const known = again.pictures[0].chart.get(id)!
    assert.deepEqual([known.survey, known.saved], [null, true], 'it has to be scanned again, but is still saved')
    const [ore] = contentsOf(again.ships[0]).filter((item) => item.type === 'ore')
    assert.deepEqual(ore.mix, (again.rocks as OpenBelt).get(id)!.fresh, 'and the ore is what the rock has now')
  })

  it('changes what was found out while every asteroid had a bit of everything', () => {
    const world = createSandbox(16)
    const ship = spawn(world)
    const [rock] = [...(world.rocks as OpenBelt)]
    const mix = mixOf({ iron: 0.3, nickel: 0.05, carbon: 0.15, ice: 0.1, rock: 0.4 })
    world.pictures[0].chart.put({ ...rock, survey: { mix, massKg: 12, takenKg: 0 }, saved: true })
    storeOre(ship, 'from nowhere', mix, 400)
    const again = loadSandbox(JSON.parse(JSON.stringify(saveSandbox(world))))!
    const { survey } = again.pictures[0].chart.get(rock.id)!
    assert.deepEqual(survey, { mix: rock.mix, massKg: rock.massKg, takenKg: 0 })
    const ore = contentsOf(again.ships[0]).find((item) => item.type === 'ore')!
    assert.deepEqual(resourcesIn(ore.mix), ['iron', 'carbon'], 'of ore from nowhere, only what there is most of stays')
    assert.ok(Math.abs(ore.mix.rock - 0.55) < 1e-9)
  })

  it('takes the ships from a sandbox of version 1, which had a small belt with other rocks', () => {
    const world = createSandbox(17)
    spawn(world).velocity = vec3(30, 0, 0)
    const { ships, seed } = JSON.parse(JSON.stringify(saveSandbox(world)))
    const old = { version: 1, seed, tick: 4000, charts: [[1, 2, 60], []], ships: [{ ...ships[0], fights: false }] }
    const again = loadSandbox(old)
    assert.ok(again)
    assert.deepEqual([again.ships.length, again.time, again.pictures[0].chart.size], [1, 200, 0])
    assert.deepEqual(again.ships[0].velocity, vec3(30, 0, 0))
    run(again, 1)
  })

  it('is refused if it makes no sense, and a ship in it that can’t be read is left out', () => {
    for (const nonsense of [null, 7, {}, { version: 1, seed: 'x', ships: [] }, { version: 9, seed: 1, ships: [] }])
      assert.equal(loadSandbox(nonsense), null)
    const world = createSandbox(14)
    spawn(world)
    spawn(world)
    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    saved.ships[0].plans.hull.tiles = 'gone'
    assert.equal(loadSandbox(saved)?.ships.length, 1)
    saved.ships[1].position.x = null
    assert.equal(loadSandbox(saved)?.ships.length, 0)
  })

  it('takes what it can from a save by an older version', () => {
    const world = createSandbox(15)
    spawn(world)
    const saved = JSON.parse(JSON.stringify(saveSandbox(world)))
    delete saved.ships[0].components.radar
    saved.ships[0].components.battery.state = { chargeJ: 'full' }
    saved.ships[0].components.reactor.integrity = 99
    const again = loadSandbox(saved)
    assert.ok(again)
    stepWorld(again)
    assert.equal(findComponent(again.ships[0], 'reactor')!.integrity, 1)
    assert.equal(findComponent(again.ships[0], 'radar')!.integrity, 1)
  })
})
