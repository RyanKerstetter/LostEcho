import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Rock } from '../../src/sim/belt.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { createPicture } from '../../src/sim/computer/picture.ts'
import { moveOn, type Motion } from '../../src/sim/math/motion.ts'
import { getPart } from '../../src/sim/components/parts.ts'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { FORWARD, fromAxisAngle, rotate, UP } from '../../src/sim/math/quat.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { add, addScaled, distance, length, scale, vec3 } from '../../src/sim/math/vec3.ts'
import { type Component, componentsOf, createShip, findComponent, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { infraredSignature } from '../../src/sim/systems/heat.ts'
import type { World } from '../../src/sim/world.ts'
import { aimAt, hitChance } from '../../src/sim/weapons/ballistics.ts'
import { DT, duel, engage, facingSouth, patchUp, run, trackOf } from './battlefield.ts'

const TICK = DT
const guns = <K extends 'autocannon' | 'ciws'>(ship: Ship, kind: K) => componentsOf(ship, kind) as Component<K>[]
const fired = (ship: Ship, kind: 'autocannon' | 'ciws') =>
  guns(ship, kind).reduce((sum, gun) => sum + gun.state.fired, 0)
/** Lets guns fire. When they do is up to them. */
const free = (world: World, ship: Ship, weapon: 'autocannon' | 'ciws', on = true) =>
  applyCommand(world, ship.team, { type: 'weapon', shipId: ship.id, weapon, on })
const noseOn = (world: World, ship: Ship, on = true) =>
  applyCommand(world, ship.team, { type: 'noseOn', shipId: ship.id, on })

describe('aiming', () => {
  const still = (x: number, y: number, z: number): Motion => ({
    position: vec3(x, y, z),
    velocity: vec3(0, 0, 0),
    acceleration: vec3(0, 0, 0),
  })

  it('points ahead of a target that is crossing', () => {
    const target = { ...still(0, 0, -3000), velocity: vec3(200, 0, 0) }
    const aim = aimAt(still(0, 0, 0), target, 1000)!
    assert.ok(aim.direction.x > 0.19 && aim.direction.x < 0.21)
    assert.ok(Math.abs(aim.seconds - 3.06) < 0.02)
  })

  it('sends the shell to meet the target, whatever the speed and acceleration of both ships', () => {
    const rng = createRng(5)
    let solved = 0
    for (let i = 0; i < 200; i++) {
      const shooter = {
        position: scale(rng.direction(), 5000),
        velocity: scale(rng.direction(), rng.range(0, 800)),
        acceleration: scale(rng.direction(), rng.range(0, 20)),
      }
      const target = {
        position: add(shooter.position, scale(rng.direction(), rng.range(500, 8000))),
        velocity: scale(rng.direction(), rng.range(0, 800)),
        acceleration: scale(rng.direction(), rng.range(0, 20)),
      }
      const delay = 0.5
      const aim = aimAt(shooter, target, 1000, delay)
      if (!aim) continue
      solved++
      const gun = moveOn(shooter, delay)
      const shell = addScaled(gun.position, add(gun.velocity, scale(aim.direction, 1000)), aim.seconds)
      const meetsAt = moveOn(target, delay + aim.seconds).position
      assert.ok(distance(shell, meetsAt) < 1, `misses by ${distance(shell, meetsAt)} m`)
    }
    assert.ok(solved > 150, `only solved ${solved} of 200`)
  })

  it('gives up on a target that is running away faster than a shell', () => {
    assert.equal(aimAt(still(0, 0, 0), { ...still(0, 0, -3000), velocity: vec3(0, 0, -1200) }, 1000), null)
  })
})

describe('autocannons', () => {
  it('fire by themselves when they are lined up on a locked target, as fast as they can', () => {
    const { world, me, them } = duel(2000)
    engage(world, me, them)
    run(world, 2)
    assert.equal(fired(me, 'autocannon'), 0, 'not before they are allowed to')
    free(world, me, 'autocannon')
    run(world, 2, () => patchUp(them))
    const before = fired(me, 'autocannon')
    run(world, 6, () => patchUp(them))
    // Two guns at 100 rounds a minute.
    assert.ok(Math.abs(fired(me, 'autocannon') - before - 20) <= 2, `${fired(me, 'autocannon') - before} fired`)
    free(world, me, 'autocannon', false)
    const total = fired(me, 'autocannon')
    run(world, 2)
    assert.equal(fired(me, 'autocannon'), total)
  })

  it('hold their fire off to the side, too far away, or once the target is dead', () => {
    const firedAt = (rangeM: number, setUp: (world: World, me: Ship, them: Ship) => void) => {
      const { world, me, them } = duel(rangeM)
      world.ships.push(createShip({ id: 3, team: 1, number: 2, design: BRAWLER, position: vec3(0, 0, -45_000) }))
      engage(world, me, them)
      setUp(world, me, them)
      run(world, 3)
      free(world, me, 'autocannon')
      run(world, 4)
      return fired(me, 'autocannon')
    }
    assert.ok(firedAt(2000, () => {}) > 10, 'until the target is dead')
    const unlock = (world: World, me: Ship) => applyCommand(world, 0, { type: 'lock', shipId: me.id, on: false })
    assert.ok(firedAt(2000, unlock) > 10, 'from this near, what the crew sees is enough')
    assert.equal(firedAt(8000, unlock), 0, 'without a lock from further away')
    const turnAway = (_: World, me: Ship) => (me.nav.targetOrientation = me.orientation = fromAxisAngle(UP, 0.3))
    assert.equal(firedAt(2000, turnAway), 0, 'off to the side')
    assert.equal(
      firedAt(24_000, () => {}),
      0,
      'too far away',
    )
    const kill = (world: World, _: Ship, them: Ship) => hurt(them, findComponent(them, 'reactor')!, 1e12, world.rng)
    assert.equal(firedAt(2000, kill), 0, 'at a wreck')
  })

  it('swing their barrels a little to follow the target, but no further than they can', () => {
    const offNose = (sidewaysM: number) => {
      const { world, me, them } = duel(3000)
      them.position = vec3(sidewaysM, 0, -3000)
      engage(world, me, them)
      free(world, me, 'autocannon')
      run(world, 1)
      const shells = world.gunfire.shells.filter((shell) => shell.shipId === me.id)
      const average = shells.reduce((sum, shell) => sum + shell.velocity.x / 1500, 0) / shells.length
      return { average, onTarget: guns(me, 'autocannon').every((gun) => gun.state.onTarget) }
    }
    const within = offNose(90)
    assert.ok(Math.abs(within.average - 0.03) < 0.008, `${within.average} rad`)
    assert.equal(within.onTarget, true)
    assert.equal(offNose(600).onTarget, false)
  })

  it('fire shells at 1.5 km/s, which keep the speed of the ship that fired them', () => {
    const { world, me, them } = duel(6000)
    me.velocity = vec3(100, 0, 0)
    them.velocity = vec3(100, 0, 0)
    engage(world, me, them)
    free(world, me, 'autocannon')
    run(world, 3)
    assert.ok(world.gunfire.shells.length > 5)
    for (const { velocity } of world.gunfire.shells) {
      assert.ok(Math.abs(length(vec3(velocity.x - 100, velocity.y, velocity.z)) - 1500) < 5)
    }
  })

  it('go through the armour and wreck what is behind it', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    free(world, me, 'autocannon')
    run(world, 4)
    const outcomes = world.gunfire.hits.map((hit) => hit.outcome)
    assert.ok(outcomes.includes('penetrated'), `${outcomes}`)
    const inside = ['computer', 'radar', 'infrared', 'passive', 'gyro', 'battery', 'coolant-1']
    const hurtSlots = inside.filter((slot) => findComponent(them, slot)!.integrity < 0.95)
    assert.ok(hurtSlots.length >= 2, `only ${hurtSlots} hurt`)
  })

  it('stop when the feed is jammed or the power is off', () => {
    const firedAfter = (setUp: (gun: Component<'autocannon'>) => void) => {
      const { world, me, them } = duel(2000)
      engage(world, me, them)
      for (const gun of guns(me, 'autocannon')) setUp(gun)
      free(world, me, 'autocannon')
      run(world, 3)
      return fired(me, 'autocannon')
    }
    assert.ok(firedAfter(() => {}) > 8)
    assert.equal(
      firedAfter((gun) => gun.faults.push('jammed-feed')),
      0,
    )
    assert.equal(
      firedAfter((gun) => (gun.enabled = false)),
      0,
    )
  })

  it('are on from the start, so a target in front of them is all they need', () => {
    const { world, me, them } = duel(2000, { gunsOff: false })
    run(world, 2)
    assert.equal(fired(me, 'autocannon') + fired(me, 'ciws'), 0, 'there is no target yet')
    engage(world, me, them)
    run(world, 3)
    assert.ok(fired(me, 'autocannon') > 0)
    assert.ok(fired(me, 'ciws') > 0)
  })

  it('fire from as far away as the player wants, each kind by itself', () => {
    const firedAt = (rangeM: number, weapon: 'autocannon' | 'ciws', fromM: number | null) => {
      const { world, me, them } = duel(rangeM)
      assert.ok(applyCommand(world, 0, { type: 'fireFrom', shipId: me.id, weapon, rangeM: fromM }))
      engage(world, me, them)
      free(world, me, weapon)
      run(world, 2)
      return fired(me, weapon)
    }
    assert.equal(firedAt(22_000, 'autocannon', null), 0, 'by themselves they wait for a fair chance')
    assert.ok(firedAt(22_000, 'autocannon', 25_000) > 0, 'told to, they fire from further away')
    assert.ok(firedAt(3000, 'autocannon', null) > 0)
    assert.equal(firedAt(3000, 'autocannon', 2000), 0, 'or wait until it is near')
    assert.ok(firedAt(1500, 'ciws', null) > 0)
    assert.equal(firedAt(1500, 'ciws', 1000), 0)
    assert.ok(firedAt(5000, 'ciws', 6000) > 0)

    const { world, me } = duel(3000)
    applyCommand(world, 0, { type: 'fireFrom', shipId: me.id, weapon: 'ciws', rangeM: 1000 })
    assert.deepEqual(me.fireFromM, { autocannon: null, ciws: 1000, railgun: null })
  })

  it('follow the nose when told to: it turns to the target and they fire, all by themselves', () => {
    const { world, me, them } = duel(2000)
    engage(world, me, them)
    me.orientation = fromAxisAngle(UP, 1)
    me.nav.targetOrientation = me.orientation
    assert.equal(noseOn(world, me), true)
    run(world, 10)
    assert.ok(fired(me, 'autocannon') > 8)
    assert.ok(rotate(me.orientation, FORWARD).z < -0.99)
    noseOn(world, me, false)
    assert.equal(me.weaponsFree.autocannon, true, 'only the switch turns them off')
    assert.equal(me.nav.pointing, 'manual')
  })

  it('cannot go nose on without a target', () => {
    const { world, me } = duel(2000)
    assert.equal(noseOn(world, me), false)
  })
})

describe('the chance to hit', () => {
  /** Shoots at a target that isn't dodging, and compares the hits with what was expected of each round. */
  const compare = (rangeM: number, sideOn: boolean) => {
    let expected = 0
    let hits = 0
    for (let seed = 1; seed <= 6; seed++) {
      const { world, me, them } = duel(rangeM, { sideOn, seed })
      them.velocity = vec3(60, 0, 0)
      engage(world, me, them)
      noseOn(world, me)
      const gun = guns(me, 'autocannon')[0]
      const seen = new Set<number>()
      const count = () => {
        patchUp(them)
        for (const hit of world.gunfire.hits) if (!seen.has(hit.id)) seen.add(hit.id) && hits++
      }
      let before = 0
      run(world, 20, () => {
        expected += (fired(me, 'autocannon') - before) * gun.state.hitChance
        before = fired(me, 'autocannon')
        count()
      })
      free(world, me, 'autocannon', false)
      run(world, 12, count)
    }
    return { expected, hits }
  }

  it('is about right, near and far, from the front and from the side', () => {
    for (const [rangeM, sideOn] of [
      [1500, false],
      [1500, true],
      [3500, false],
      [3500, true],
      [15_000, true],
    ] as const) {
      const { expected, hits } = compare(rangeM, sideOn)
      const what = `${hits} hits, ${expected.toFixed(0)} expected at ${rangeM} m ${sideOn ? 'side on' : 'nose on'}`
      assert.ok(hits > expected / 1.7 && hits < expected * 1.7, what)
    }
  })

  /** The average chance to hit a target that drifts and has been locked for a while, from the front and from the side. */
  const averageChance = (
    rangeM: number,
    kind: 'autocannon' | 'ciws',
    part?: 'turret-40' | 'turret-100' | 'autocannon-100',
  ) => {
    let sum = 0
    for (let seed = 1; seed <= 2; seed++) {
      for (const sideOn of [false, true]) {
        const { world, me, them } = duel(rangeM, { seed, sideOn })
        const [gun] = guns(me, kind)
        if (part) Object.assign(gun, { spec: getPart(part) })
        engage(world, me, them)
        run(world, 12)
        sum += gun.state.hitChance / 4
      }
    }
    return sum
  }

  it('is about 10% at 20 km for the autocannons that are fixed to the ship', () => {
    for (const part of [undefined, 'autocannon-100'] as const) {
      const chance = averageChance(20_000, 'autocannon', part)
      assert.ok(chance > 0.085 && chance < 0.115, `${part}: ${chance}`)
    }
  })

  it('is about 10% at 12 km for turrets', () => {
    for (const part of ['turret-40', 'turret-100'] as const) {
      const chance = averageChance(12_000, 'autocannon', part)
      assert.ok(chance > 0.085 && chance < 0.115, `${part}: ${chance}`)
    }
  })

  it('is next to nothing for the CIWS at 10 km', () => {
    const chance = averageChance(10_000, 'ciws')
    assert.ok(chance < 0.02, `${chance}`)
  })

  /** What the gun says ten times a second about a target 12 km away that is locked, and either drifts or burns hard. */
  const watchChance = (seed: number, burns: boolean) => {
    const { world, me, them } = duel(12_000, { sideOn: true, seed })
    engage(world, me, them)
    run(world, 12)
    if (burns) applyCommand(world, them.team, { type: 'allThrusters', shipId: them.id, on: true })
    const [gun] = guns(me, 'autocannon')
    const from = world.time
    const said: { second: number; chance: number }[] = []
    let ticks = 0
    run(world, 15, () => {
      if (ticks++ % 2) said.push({ second: world.time - from, chance: gun.state.hitChance })
    })
    assert.equal(length(them.acceleration) > 10, burns)
    return said
  }

  it('stays low for as long as the target burns, and does not climb again and again', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const said = watchChance(seed, true)
      const highest = Math.max(...said.filter(({ second }) => second > 3).map(({ chance }) => chance))
      assert.ok(highest < 0.03, `${(highest * 100).toFixed(1)}% with seed ${seed}`)
    }
  })

  it('is steady while the target drifts', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const said = watchChance(seed, false).map(({ chance }) => chance)
      const jumps = said.slice(1).filter((chance, i) => Math.abs(Math.log(chance / said[i])) > Math.log(1.2))
      assert.ok(jumps.length <= 2, `${jumps.length} jumps with seed ${seed}`)
    }
  })

  it('goes by how much of an echo the target gives: a boat is hard to hit, and a station is easy', () => {
    const still = { x: 0, y: 0, z: 0 }
    const spread = { pp: 100, pv: 0, pa: 0, vv: 0, va: 0, aa: 0 }
    const target = { time: 0, position: still, velocity: still, acceleration: still, spread, restlessness: 0.03 }
    const chances = [0.25, 2.5, 60, 600].map((echoM2) =>
      hitChance({ seconds: 2 }, { muzzleVelocityMps: 1500, spreadRad: 0.004 }, target, echoM2),
    )
    const [boat, headOn, sideOn, station] = chances
    assert.ok(boat < headOn / 7 && headOn < sideOn && station > sideOn * 2, chances.map((c) => c.toFixed(3)).join(' '))
  })

  it('goes down with distance, and is nothing without a lock', () => {
    const chanceAt = (rangeM: number) => {
      const { world, me, them } = duel(rangeM)
      assert.equal(guns(me, 'autocannon')[0].state.hitChance, 0)
      engage(world, me, them)
      return guns(me, 'autocannon')[0].state.hitChance
    }
    const [near, middle, far] = [chanceAt(1000), chanceAt(5000), chanceAt(20_000)]
    assert.ok(near > 0.5 && near > middle && middle > far && far < 0.12, `${near}, ${middle}, ${far}`)
  })
})

describe('an autocannon that is fixed to the ship', () => {
  it('fires a hundred rounds a minute, as far as 20 km away', () => {
    const { world, me, them } = duel(20_000, { sideOn: true })
    them.safe = true
    engage(world, me, them)
    noseOn(world, me)
    run(world, 10)
    const before = fired(me, 'autocannon')
    run(world, 30)
    // There are two of them.
    const each = (fired(me, 'autocannon') - before) / 2
    assert.ok(each > 47 && each < 52, `${each}`)
  })

  it('counts on a target that drifts, but no longer once it burns', () => {
    const { world, me, them } = duel(12_000, { sideOn: true })
    engage(world, me, them)
    run(world, 12)
    const [gun] = guns(me, 'autocannon')
    const drifting = gun.state.hitChance
    applyCommand(world, them.team, { type: 'allThrusters', shipId: them.id, on: true })
    run(world, 2)
    assert.ok(gun.state.hitChance < drifting / 3, `${drifting}, and then ${gun.state.hitChance}`)
  })
})

describe('the CIWS', () => {
  it('fires by itself at a locked target within reach, once it is allowed to', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    assert.equal(fired(me, 'ciws'), 0)
    free(world, me, 'ciws')
    run(world, 2)
    // Two turrets at 4500 rounds a minute.
    const used = fired(me, 'ciws')
    assert.ok(used > 200 && used <= 310, `${used} rounds in two seconds`)
  })

  it('holds its fire without a lock, or when the target is too far away', () => {
    const near = duel(1500)
    free(near.world, near.me, 'ciws')
    run(near.world, 5)
    assert.equal(fired(near.me, 'ciws'), 0)

    const far = duel(12_000)
    engage(far.world, far.me, far.them)
    free(far.world, far.me, 'ciws')
    run(far.world, 5)
    assert.equal(fired(far.me, 'ciws'), 0)
  })

  it('can shoot at a target beside or behind the ship, unlike the autocannons', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    me.orientation = facingSouth
    me.nav.targetOrientation = facingSouth
    run(world, 2)
    free(world, me, 'ciws')
    run(world, 2)
    assert.ok(fired(me, 'ciws') > 200)
    assert.ok(guns(me, 'autocannon').every((gun) => !gun.state.onTarget))
  })

  it('stops shooting once the target is seen to be dead', () => {
    const { world, me, them } = duel(1200)
    // So that the match goes on without its first ship.
    world.ships.push(createShip({ id: 3, team: 1, number: 2, design: BRAWLER, position: vec3(0, 0, -40_000) }))
    engage(world, me, them)
    free(world, me, 'ciws')
    run(world, 1)
    hurt(them, findComponent(them, 'reactor')!, 1e12, world.rng)
    run(world, 1)
    assert.ok(them.destroyed && world.winner === null)
    const total = fired(me, 'ciws')
    run(world, 2)
    assert.equal(fired(me, 'ciws'), total)
  })

  it('never gets through armour: only what is on the outside is damaged', () => {
    for (const sideOn of [false, true]) {
      const { world, me, them } = duel(1200, { sideOn })
      engage(world, me, them)
      free(world, me, 'ciws')
      run(world, 8)
      for (const component of them.components)
        if (component.inside) assert.equal(component.integrity, 1, `${component.slot} is inside the armour`)
      assert.ok(
        them.components.some((component) => component.kind !== 'hull' && component.integrity < 0.9),
        'but it does strip what sticks out',
      )
      assert.ok(findComponent(them, 'hull')!.integrity > 0.6)
      assert.ok(world.gunfire.hits.every((hit) => hit.outcome !== 'penetrated'))
    }
  })
})

describe('shells', () => {
  it('stop at rocks', () => {
    // It drifts in front of the target just after the first shells are on their way.
    const { world, me, them } = duel(4000)
    engage(world, me, them)
    free(world, me, 'autocannon')
    run(world, 0.5)
    const inTheWay: Rock = { id: '1', position: vec3(0, 0, -2500), radiusM: 800, seed: 5 }
    world.rocks = [inTheWay]
    world.gunfire.shells = []
    const before = them.components.map((component) => component.integrity)
    run(world, 0.5)
    assert.ok(world.gunfire.shells.length > 0)
    for (const shell of world.gunfire.shells) assert.ok(shell.endsAt - shell.firedAt < 1.5)
    run(world, 6)
    assert.deepEqual(
      them.components.map((component) => component.integrity),
      before,
    )
  })

  it('leave the match when they are spent', () => {
    const { world, me, them } = duel(3000)
    engage(world, me, them)
    free(world, me, 'autocannon')
    run(world, 1)
    free(world, me, 'autocannon', false)
    run(world, 30)
    assert.equal(world.gunfire.shells.length, 0)
  })

  it('can destroy a ship, and that ends the match', () => {
    const { world, me, them } = duel(1200)
    engage(world, me, them)
    free(world, me, 'autocannon')
    run(world, 20)
    assert.equal(them.destroyed, true)
    assert.equal(world.winner, 0)
    assert.equal(trackOf(world, them)?.wrecked ?? true, true)
  })

  it('tell the ship they hit where they came from', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    const cameFrom = () => them.lastHit?.from
    assert.equal(cameFrom(), undefined)
    free(world, me, 'autocannon')
    while (!cameFrom() && world.time < 60) run(world, TICK)
    assert.ok((cameFrom()?.z ?? 0) > 0.9, 'the shooter is to the south')
  })

  it('report what they broke, which is just what was lost', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    free(world, me, 'autocannon')
    while (world.gunfire.hits.length === 0 && world.time < 60) run(world, TICK)
    // Both guns fire at once, so two shells may land together.
    const damaged = world.gunfire.hits.flatMap((hit) => hit.damaged)
    assert.ok(damaged.length > 0)
    for (const { slot, integrity } of them.components) {
      const lost = damaged.reduce((sum, entry) => sum + (entry.slot === slot ? entry.lost : 0), 0)
      assert.ok(Math.abs(1 - integrity - lost) < 0.005, slot)
    }
  })
})

describe('gunfire', () => {
  it('is very bright in infrared, from every side', () => {
    const { world, me, them } = duel(2000)
    engage(world, me, them)
    const everySide = [vec3(0, 0, -1), vec3(0, 0, 1), vec3(1, 0, 0), vec3(0, 1, 0)]
    const quiet = everySide.map((direction) => infraredSignature(me, direction))
    free(world, me, 'autocannon')
    run(world, 2)
    everySide.forEach((direction, i) => {
      const watts = infraredSignature(me, direction)
      assert.ok(watts > quiet[i] * 15, `${watts} W against ${quiet[i]} W`)
    })
    free(world, me, 'autocannon', false)
    run(world, 5)
    assert.ok(infraredSignature(me, everySide[0]) < quiet[0] * 3, 'the flash is gone soon after')
  })

  it('is seen by an enemy on the far side of the battle, but not through a rock', () => {
    const heat = (rocks: Rock[]) => {
      const { world, me, them } = duel(2000)
      engage(world, me, them)
      const far = createShip({ id: 3, team: 1, number: 2, design: BRAWLER, position: vec3(32_000, 0, 0) })
      findComponent(them, 'infrared')!.enabled = false
      findComponent(them, 'computer')!.enabled = false
      world.pictures[1] = createPicture(1)
      world.ships.push(far)
      world.rocks = rocks
      free(world, me, 'autocannon')
      run(world, 3)
      return [...world.pictures[1].tracks.values()].some((track) => track.infrared)
    }
    assert.equal(heat([]), true)
    assert.equal(heat([{ id: '1', position: vec3(16_000, 0, 0), radiusM: 1000, seed: 5 }]), false)
  })

  it('heats the guns, which cannot keep firing for long without coolant', () => {
    const afterFiring = (cooled: boolean) => {
      const { world, me, them } = duel(4500)
      them.safe = true
      engage(world, me, them)
      if (!cooled) (findComponent(me, 'coolant-1') as Component<'coolant'>).state.waterKg = 0
      free(world, me, 'autocannon')
      run(world, 150)
      return guns(me, 'autocannon')[0]
    }
    const [cooled, dry] = [afterFiring(true), afterFiring(false)]
    assert.ok(dry.temperatureK > cooled.temperatureK + 300, `${dry.temperatureK} K`)
    assert.ok(dry.state.fired < 0.9 * cooled.state.fired, `${dry.state.fired} and ${cooled.state.fired}`)
  })
})

describe('orders to the gunner', () => {
  it('need a signal the team can see to make it the target', () => {
    const { world, me } = duel(20_000)
    assert.equal(applyCommand(world, 0, { type: 'target', shipId: me.id, contactId: 'S99' }), false)
    assert.equal(applyCommand(world, 0, { type: 'lock', shipId: me.id, on: true }), false, 'nothing to lock on to')
  })

  it('let go of everything when the target is cleared', () => {
    const { world, me, them } = duel(1500)
    engage(world, me, them)
    free(world, me, 'ciws')
    run(world, 1)
    applyCommand(world, 0, { type: 'target', shipId: me.id, contactId: null })
    assert.equal(me.targetId, null)
    assert.equal(componentsOf(me, 'lockRadar')[0].state.on, false)
    run(world, 0.1)
    const total = fired(me, 'ciws')
    run(world, 2)
    assert.equal(fired(me, 'ciws'), total)
  })

  it('never count for the other side', () => {
    const { world, me } = duel(20_000)
    assert.equal(applyCommand(world, 1, { type: 'weapon', shipId: me.id, weapon: 'autocannon', on: true }), false)
    assert.equal(length(me.velocity), 0)
  })
})
