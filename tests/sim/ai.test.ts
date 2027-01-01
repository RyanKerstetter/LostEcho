import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCommander } from '../../src/sim/ai/commander.ts'
import { assess } from '../../src/sim/ai/situation.ts'
import { blockingRock } from '../../src/sim/belt.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { isOnHill } from '../../src/sim/hill.ts'
import { distance, normalize, scale, sub, vec3 } from '../../src/sim/math/vec3.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import type { Blueprint } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { shipProblems } from '../../src/sim/ships/checks.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'
import { duel, patchUp, rock, rocksOf, run } from './battlefield.ts'
import { smallShip } from './blueprints.ts'
import { PROSPECTOR } from './miner.ts'
import { lancePlans } from './railguns.ts'

/** Lets the AI play team 1, and team 0 as well if `both` is set, until time is up or `until` comes true. */
function play(world: World, seconds: number, { both = false, until = () => false as boolean } = {}): void {
  const commanders = both ? [createCommander(0), createCommander(1)] : [createCommander(1)]
  const end = world.time + seconds
  while (world.time < end && world.winner === null && !until()) {
    for (const commander of commanders) commander.think(world)
    stepWorld(world)
  }
}
/** The same ship without any component of one sort. */
function withoutPart(plans: Blueprint, part: string): Blueprint {
  const { layout, config } = plans
  const gone = [...layout.parts, ...layout.mounts].filter((each) => each.part === part).map(({ id }) => id)
  const left = <T>(of: readonly T[], idOf: (each: T) => string) => of.filter((each) => !gone.includes(idOf(each)))
  return {
    ...plans,
    layout: { ...layout, parts: left(layout.parts, ({ id }) => id), mounts: left(layout.mounts, ({ id }) => id) },
    config: {
      ...config,
      powerOrder: left(config.powerOrder, (id) => id),
      lines: config.lines.map((line) => ({ ...line, parts: left(line.parts, (id) => id) })),
    },
  }
}
const team = (world: World, id: number): Ship[] => world.ships.filter((ship) => ship.team === id)

describe('the enemy AI', () => {
  it('goes to the hill and earns points when nobody is in its way', () => {
    const world = createWorld(1)
    for (const ship of team(world, 0)) ship.position.x += 200_000
    play(world, 240)
    const [, points] = world.score!
    assert.ok(points > 200, `${points} points`)
    assert.equal(team(world, 1).filter(isOnHill).length, 2)
  })

  it('finds ships that sit on the hill, and shoots them', () => {
    for (const seed of [1, 2, 3]) {
      const world = createWorld(seed)
      team(world, 0).forEach((ship, i) => (ship.position = vec3(3000 * (i - 1), 0, 2000)))
      world.rocks = rocksOf(world).filter((rock) =>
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
    let [soon, fired] = [0, 0]
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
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
      if (shells > 0) fired++
      if (ours.some((ship) => ship.destroyed)) soon++
    }
    // The others shoot back, so now and then they win.
    assert.ok(fired >= 7, `its autocannons only fired in ${fired} of 10 matches`)
    assert.ok(soon >= 5, `only in ${soon} of 10 matches within a minute after they met`)
  })

  it('looks out for rocks while it keeps its nose on an enemy', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { world, me, them } = duel(4500, { rocks: [rock(1, vec3(700, 0, -2500), 300)], seed })
      const [prey, hunter] = [me, them]
      const [inTheWay] = world.rocks
      world.pictures[1].chart.see(inTheWay)
      hunter.velocity = scale(normalize(sub(inTheWay.position, hunter.position)), 60)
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
          for (const sensor of componentsOf(ship, kind)) sensor.integrity = 0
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

  it('pulls a ship back behind a rock when it is badly damaged, or has nothing left to shoot with', () => {
    const lost = ['autocannon', 'ciws', 'radar', 'battery', 'radiator']
    const weaken: Record<string, (ship: Ship) => void> = {
      'badly damaged': ({ components }) =>
        components.filter(({ kind }) => lost.includes(kind)).forEach((component) => (component.integrity = 0)),
      'out of shells': (ship) =>
        componentsOf(ship, 'cargo').forEach(
          ({ state }) => (state.items = state.items.filter((item) => item.type !== 'ammo' || item.calibreMm !== 40)),
        ),
    }
    for (const [why, take] of Object.entries(weaken)) {
      const world = createWorld(1)
      const [mine] = team(world, 0)
      const [weak] = team(world, 1)
      play(world, 60)
      take(weak)
      mine.position = vec3(weak.position.x, weak.position.y, weak.position.z + 4500)
      mine.velocity = vec3(0, 0, 0)
      world.ships = [mine, weak]
      componentsOf(mine, 'radar')[0].state.transmitting = true
      play(world, 150)
      const hidden = blockingRock(world.rocks, mine.position, weak.position) !== null
      const away = distance(mine.position, weak.position)
      assert.ok(hidden || away > 9000, `${why}: ${away} m away`)
    }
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

  it('keeps what little fuel it has left instead of dodging', () => {
    const world = createWorld(5)
    let evaded = 0
    for (const ship of world.ships) for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg *= 0.08
    play(world, 60, {
      both: true,
      until: () => {
        for (const ship of world.ships) ship.lastHit = { time: world.time, from: vec3(0, 0, 1), weapon: 'ciws' }
        return (evaded += world.ships.filter((ship) => ship.nav.autopilot === 'evade').length) > 0
      },
    })
    assert.equal(evaded, 0)
  })
})

describe('the enemy AI with other ships', () => {
  /** A ship that lies still on the hill with its radar on, and can take any number of hits. */
  const sittingDuck = (world: World): Ship => {
    const [duck, ...others] = team(world, 0)
    world.ships = world.ships.filter((ship) => !others.includes(ship))
    duck.position = vec3(0, 0, 0)
    duck.velocity = vec3(0, 0, 0)
    componentsOf(duck, 'radar').forEach((radar) => (radar.state.transmitting = true))
    return duck
  }

  it('shoots from far away with a railgun, and goes on to the hill while that charges', () => {
    const from: number[] = []
    for (const seed of [1, 2, 3, 4, 5]) {
      const world = createWorld(seed, [lancePlans(), lancePlans()])
      const duck = sittingDuck(world)
      world.score = null
      play(world, 120, { until: () => duck.lastHit !== null })
      if (!duck.lastHit) continue
      assert.equal(duck.lastHit.weapon, 'railgun')
      from.push(Math.min(...team(world, 1).map((ship) => distance(ship.position, duck.position))))
      play(world, 10)
      const shooters = team(world, 1).filter((ship) => componentsOf(ship, 'railgun')[0].state.reloadS > 0)
      assert.ok(shooters.length > 0)
      for (const { nav } of shooters) {
        assert.equal(nav.autopilot, 'go')
        assert.ok(Math.hypot(nav.waypoint!.x, nav.waypoint!.z) < 10_000)
      }
    }
    assert.ok(from.length >= 4, `it hit in ${from.length} of 5 matches`)
    assert.ok(Math.min(...from) > 10_000, `from ${from.map(Math.round)} m`)
  })

  it('gives up on a target that it can not hit from far away, and comes nearer', () => {
    // Without a lock, no railgun hits anything at 20 km.
    const plans = withoutPart(lancePlans(), 'lock-radar-1')
    const world = createWorld(1, [plans, plans])
    sittingDuck(world)
    world.score = null
    play(world, 200)
    for (const ship of team(world, 1)) {
      const outM = Math.hypot(ship.position.x, ship.position.z)
      assert.ok(outM < 16_000, `it is still ${Math.round(outM)} m out`)
    }
  })

  it('fights with a ship that never had a lock radar', () => {
    const plans = withoutPart(BRAWLER_PLANS, 'lock-radar-1')
    assert.equal(shipProblems(plans).length, 0)
    const world = createWorld(2, [plans, plans])
    const duck = sittingDuck(world)
    world.score = null
    const from = { first: Infinity, last: Infinity }
    play(world, 300, {
      until: () => {
        patchUp(duck)
        const near = Math.min(...team(world, 1).map((ship) => distance(ship.position, duck.position)))
        from.first = Math.min(from.first, near)
        return duck.lastHit !== null
      },
    })
    assert.ok(duck.lastHit, `it never hit anything, and came as near as ${from.first} m`)
  })

  it('holds the hill with ships that have no guns, even with an enemy about', () => {
    const world = createWorld(1, [PROSPECTOR, PROSPECTOR, PROSPECTOR])
    const [enemy, ...others] = team(world, 0)
    world.ships = world.ships.filter((ship) => !others.includes(ship))
    enemy.position = vec3(-14_000, 0, 0)
    componentsOf(enemy, 'radar').forEach((radar) => (radar.state.transmitting = true))
    play(world, 300)
    assert.equal(team(world, 1).filter(isOnHill).length, 3)
    assert.ok(world.score![1] > 100, `${world.score![1]} points`)
  })

  it('leaves the radar to the ships that have one', () => {
    const world = createWorld(1, [smallShip, smallShip, BRAWLER_PLANS])
    for (const ship of team(world, 0)) ship.position.x += 200_000
    let on = 0
    play(world, 60, {
      until: () => {
        on += team(world, 1).some((ship) => componentsOf(ship, 'radar').some(({ state }) => state.transmitting)) ? 1 : 0
        return false
      },
    })
    assert.ok(on > 0.25 * 60 * 20, `on for ${on / 20} of 60 s`)
  })

  it('finds an enemy without a search radar, by pointing its lock radar at the warmth of it', () => {
    for (const seed of [1, 2, 3]) {
      const world = createWorld(seed, [withoutPart(BRAWLER_PLANS, 'radar-x10')])
      const [mine, its] = world.ships
      mine.position = vec3(3000, 0, 2000)
      mine.safe = true
      play(world, 200, { until: () => componentsOf(its, 'autocannon').some((gun) => gun.state.fired > 5) })
      assert.ok(world.time < 199, `seed ${seed}: it never found the ship and shot at it`)
    }
  })

  it('switches on what it fights with, if the design leaves that off', () => {
    const { config } = BRAWLER_PLANS
    const start = { ...config.start, radiatorsOut: false, weaponsFree: forGuns(false) }
    const off = BRAWLER_PLANS.layout.parts.filter(({ part }) => part.startsWith('radar')).map(({ id }) => id)
    assert.ok(off.length > 0)
    const world = createWorld(1, [{ ...BRAWLER_PLANS, config: { ...config, start, off } }])
    const [ship] = team(world, 1)
    assert.equal(ship.weaponsFree.autocannon, false)
    assert.equal(componentsOf(ship, 'radar')[0].enabled, false)
    play(world, 3)
    assert.deepEqual(ship.weaponsFree, forGuns(true))
    assert.ok(componentsOf(ship, 'radar')[0].enabled)
    assert.ok(componentsOf(ship, 'radiator').every(({ state }) => state.deployed))
  })

  it('gets through a battle with any mix of ships', () => {
    const mixes = [
      [lancePlans(), BRAWLER_PLANS, PROSPECTOR],
      [smallShip, smallShip, smallShip, BRAWLER_PLANS],
      Array.from({ length: SETTINGS.mostShipsPerTeam }, (_, i) => [BRAWLER_PLANS, PROSPECTOR, smallShip][i % 3]),
    ]
    mixes.forEach((mix, i) => {
      const world = createWorld(20 + i, mix)
      play(world, 200, { both: true })
      const points = Math.max(...world.score!)
      const lost = world.ships.filter((ship) => ship.destroyed).length
      assert.ok(points > 0 || lost > 0, `mix ${i}: nothing happened`)
    })
  })
})
