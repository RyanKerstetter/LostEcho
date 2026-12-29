import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCommander } from '../../src/sim/ai/commander.ts'
import { assess } from '../../src/sim/ai/situation.ts'
import { blockingRock } from '../../src/sim/belt.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { isOnHill } from '../../src/sim/hill.ts'
import { distance, normalize, scale, sub, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'
import { duel, patchUp, rock, run } from './battlefield.ts'

/** Lets the AI play team 1, and team 0 as well if `both` is set, until time is up or `until` comes true. */
function play(world: World, seconds: number, { both = false, until = () => false as boolean } = {}): void {
  const commanders = both ? [createCommander(0), createCommander(1)] : [createCommander(1)]
  const end = world.time + seconds
  while (world.time < end && world.winner === null && !until()) {
    for (const commander of commanders) commander.think(world)
    stepWorld(world)
  }
}
const team = (world: World, id: number): Ship[] => world.ships.filter((ship) => ship.team === id)

describe('the enemy AI', () => {
  it('goes to the hill and earns points when nobody is in its way', () => {
    const world = createWorld(1)
    for (const ship of team(world, 0)) ship.position.x += 200_000
    play(world, 240)
    assert.ok(world.score[1] > 200, `${world.score[1]} points`)
    assert.equal(team(world, 1).filter(isOnHill).length, 2)
  })

  it('finds ships that sit on the hill, and shoots them', () => {
    for (const seed of [1, 2, 3]) {
      const world = createWorld(seed)
      team(world, 0).forEach((ship, i) => (ship.position = vec3(3000 * (i - 1), 0, 2000)))
      world.rocks = world.rocks.filter((rock) =>
        team(world, 0).every((ship) => distance(ship.position, rock.position) > rock.radiusM * 1.5 + 300),
      )
      // So that the match can't be won by points.
      play(world, 400, { until: () => ((world.score = [0, 0]), team(world, 0).some((ship) => ship.destroyed)) })
      assert.ok(
        team(world, 0).some((ship) => ship.destroyed),
        `match ${seed}: they are all still there`,
      )
    }
  })

  it('soon destroys a ship that comes to fight it, with its autocannons', () => {
    let soon = 0
    for (const seed of [4, 5, 6, 7, 8, 9]) {
      const world = createWorld(seed)
      const commander = createCommander(1)
      const ours = team(world, 0)
      const order = (ship: Ship, command: object) =>
        applyCommand(world, 0, { ...command, shipId: ship.id } as Parameters<typeof applyCommand>[2])
      let nearSince = Infinity
      let shells = 0
      while (world.time < nearSince + 60 && world.time < 200 && !ours.some((ship) => ship.destroyed)) {
        commander.think(world)
        stepWorld(world)
        shells = Math.max(shells, world.gunfire.shells.filter((s) => s.team === 1 && s.weapon === 'autocannon').length)
        const isNear = ours.some((a) => team(world, 1).some((b) => distance(a.position, b.position) < 5000))
        if (isNear) nearSince = Math.min(nearSince, world.time)
        if (world.tick % 20 !== 0) continue
        for (const ship of ours) {
          if (world.tick === 80) {
            order(ship, { type: 'radar', on: true })
            order(ship, { type: 'waypoint', position: vec3((ship.number - 2) * 2000, 0, 0) })
            order(ship, { type: 'autopilot', mode: 'go' })
          }
          const [enemy] = assess(world, 0)
            .enemies.filter(({ position }) => distance(position, ship.position) < 15_000)
            .sort((a, b) => distance(a.position, ship.position) - distance(b.position, ship.position))
          if (!enemy || ship.nav.autopilot === 'intercept') continue
          order(ship, { type: 'target', contactId: enemy.id })
          order(ship, { type: 'autopilot', mode: 'intercept' })
        }
      }
      assert.ok(shells > 0, `match ${seed}: no autocannon fired`)
      if (ours.some((ship) => ship.destroyed)) soon++
    }
    // Now and then the other side wins.
    assert.ok(soon >= 4, `only in ${soon} of 6 matches within a minute after they met`)
  })

  it('looks out for rocks while it keeps its nose on an enemy', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { world, me, them } = duel(4500, { rocks: [rock(1, vec3(700, 0, -2500), 300)], seed })
      const [prey, hunter] = [me, them]
      world.pictures[1].chartedRocks.add(1)
      hunter.velocity = scale(normalize(sub(world.rocks[0].position, hunter.position)), 60)
      applyCommand(world, 0, { type: 'radar', shipId: prey.id, on: true })
      let aimed = false
      const commander = createCommander(1)
      run(world, 60, () => {
        commander.think(world)
        patchUp(prey)
        aimed ||= hunter.nav.pointing === 'target' && hunter.nav.autopilot === 'off'
      })
      assert.ok(aimed, 'it never turned its nose to the enemy')
      assert.ok(!hunter.destroyed, `match ${seed}: it flew into the rock`)
    }
  })

  it('brings a ship without guns back to the hill once the enemy is gone, because it still counts there', () => {
    const world = createWorld(1)
    const [enemy] = team(world, 0)
    const [broken] = team(world, 1)
    world.ships = [enemy, broken]
    for (const gun of componentsOf(broken, 'autocannon')) gun.integrity = 0
    broken.position = vec3(14_000, 0, 0)
    enemy.position = vec3(14_000, 0, 4500)
    const commander = createCommander(1)
    const wait = (seconds: number) => {
      for (let tick = 0; tick < seconds * 20; tick++) {
        commander.think(world)
        stepWorld(world)
      }
    }
    wait(60)
    assert.ok(!isOnHill(broken), 'it hides while the enemy is about')
    enemy.position.x -= 200_000
    wait(200)
    assert.ok(
      isOnHill(broken),
      `it is ${Math.round(Math.hypot(broken.position.x, broken.position.z))} m from the middle`,
    )
  })

  it('only knows what its own sensors have told it', () => {
    const orders = (enemiesAt: number) => {
      const world = createWorld(4)
      team(world, 0).forEach((ship, i) => (ship.position = vec3(enemiesAt, 3000 * i, 60_000)))
      for (const ship of team(world, 1)) {
        for (const kind of ['radar', 'passiveRadar', 'infrared'] as const) {
          for (const sensor of componentsOf(ship, kind)) sensor.enabled = false
        }
      }
      play(world, 60)
      return team(world, 1).map((ship) => ({ waypoint: ship.nav.waypoint, target: ship.targetId, at: ship.position }))
    }
    assert.deepEqual(orders(-20_000), orders(20_000))
  })

  it('uses its radar in short bursts, one ship at a time', () => {
    const world = createWorld(1)
    for (const ship of team(world, 0)) ship.position.x += 200_000
    let most = 0
    let onFor = 0
    const loud = new Set<number>()
    let ticks = 0
    play(world, 120, {
      until: () => {
        const on = team(world, 1).filter((ship) => componentsOf(ship, 'radar')[0].state.transmitting)
        most = Math.max(most, on.length)
        onFor += on.length > 0 ? 1 : 0
        ticks++
        for (const ship of on) loud.add(ship.id)
        return false
      },
    })
    assert.equal(most, 1)
    assert.ok(loud.size >= 2, 'they take turns')
    assert.ok(onFor > 0.1 * ticks && onFor < 0.7 * ticks, `${onFor} of ${ticks}`)
  })

  it('pulls a badly damaged ship back behind a rock', () => {
    const world = createWorld(2)
    const [mine] = team(world, 0)
    const [weak] = team(world, 1)
    play(world, 60)
    for (const component of weak.components) {
      if (['autocannon', 'ciws', 'radar', 'battery', 'radiator'].includes(component.kind)) component.integrity = 0
    }
    mine.position = vec3(weak.position.x, weak.position.y, weak.position.z + 4500)
    mine.velocity = vec3(0, 0, 0)
    world.ships = [mine, weak]
    componentsOf(mine, 'radar')[0].state.transmitting = true
    play(world, 150)
    const hidden = blockingRock(world.rocks, mine.position, weak.position) !== null
    assert.ok(
      hidden || distance(mine.position, weak.position) > 9000,
      `${distance(mine.position, weak.position)} m away`,
    )
  })

  it('dodges when it is shot at', () => {
    const world = createWorld(5)
    let evaded = 0
    play(world, 500, {
      both: true,
      until: () => ((evaded += world.ships.filter((ship) => ship.nav.autopilot === 'evade').length), evaded > 40),
    })
    assert.ok(evaded > 40)
  })
})
