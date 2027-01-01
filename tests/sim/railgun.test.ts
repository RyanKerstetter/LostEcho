import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand, type Command } from '../../src/sim/commands.ts'
import { reviveShip, saveShip, spawnShip } from '../../src/sim/fleet.ts'
import { FORWARD, fromAxisAngle, rotate, UP } from '../../src/sim/math/quat.ts'
import { distance, length, scale, vec3 } from '../../src/sim/math/vec3.ts'
import { createSandbox } from '../../src/sim/sandbox.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { roundsLeft } from '../../src/sim/systems/cargo.ts'
import { createWorld, type World } from '../../src/sim/world.ts'
import { KM, patchUp, rock, run, trackOf } from './battlefield.ts'
import { lance, lancePlans } from './railguns.ts'

const gunOf = (ship: Ship) => componentsOf(ship, 'railgun')[0]
type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never
const tell = (world: World, ship: Ship, command: Order) =>
  applyCommand(world, ship.team, { ...command, shipId: ship.id } as Command)

/**
 * A ship with a railgun, and an enemy that drifts, as far away as wanted. A friend drifts along with the enemy, near enough
 * to see it. Nobody sends anything, and the railgun may not fire yet.
 */
function longShot(rangeM: number, { seed = 1, size = 'medium' as 'medium' | 'large', lock = '' } = {}) {
  const world = createWorld(seed)
  const me = createShip({ id: 1, team: 0, number: 1, design: lance(size, lock || undefined), position: vec3(0, 0, 0) })
  const them = createShip({
    ...{ id: 2, team: 1, number: 1, design: BRAWLER },
    position: vec3(0, 0, -rangeM),
    orientation: fromAxisAngle(UP, 2),
  })
  them.velocity = vec3(150, -20, 60)
  world.ships = [me, them]
  const friend = createShip({ id: 3, team: 0, number: 2, design: BRAWLER, position: vec3(2 * KM, 2 * KM, -rangeM) })
  friend.velocity = them.velocity
  friend.weaponsFree.autocannon = friend.weaponsFree.ciws = false
  world.ships.push(friend)
  world.rocks = []
  them.weaponsFree.autocannon = them.weaponsFree.ciws = false
  me.weaponsFree.railgun = false
  return { world, me, them, friend }
}

/** Makes the enemy the target, and turns the nose there. */
function takeAim(world: World, me: Ship, them: Ship, seconds = 30) {
  run(world, 3)
  assert.ok(tell(world, me, { type: 'target', contactId: trackOf(world, them)!.id }))
  assert.ok(tell(world, me, { type: 'pointing', mode: 'target' }))
  run(world, seconds)
}
const allow = (world: World, ship: Ship) => tell(world, ship, { type: 'weapon', weapon: 'railgun', on: true })

describe('a railgun', () => {
  it('fires one slug at many kilometres a second, and then takes a minute to charge', () => {
    const { world, me, them } = longShot(100 * KM)
    them.safe = true
    takeAim(world, me, them)
    assert.equal(world.gunfire.shellCount, 0, 'it isn’t allowed to fire yet')
    const slugs = roundsLeft(me, 30)
    const heading = gunOf(me).state.aim
    allow(world, me)
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 1)
    assert.equal(roundsLeft(me, 30), slugs - 1)
    const [slug] = world.gunfire.shells
    assert.ok(distance(slug.velocity, scale(heading, 15_000)) < 20)
    run(world, 55)
    assert.equal(world.gunfire.shellCount, 1)
    run(world, 8)
    assert.equal(world.gunfire.shellCount, 2)
  })

  it('fires as soon as the nose has come round, however far that was', () => {
    const { world, me, them } = longShot(60 * KM)
    me.orientation = me.nav.targetOrientation = fromAxisAngle(UP, 2)
    allow(world, me)
    takeAim(world, me, them, 0)
    const isTurning = () => length(me.angularVelocity) > 0.003 || rotate(me.orientation, FORWARD).z > -0.99
    while (isTurning() && world.time < 60) run(world, 0.05)
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 1)
  })

  it('needs a lot of power to charge, and waits as long as it doesn’t get any', () => {
    const { world, me, them } = longShot(100 * KM)
    takeAim(world, me, them)
    const gun = gunOf(me)
    const resting = gun.powerUsedW
    allow(world, me)
    run(world, 5)
    assert.ok(gun.powerUsedW > 100 * resting, `${gun.powerUsedW} W`)
    const [reactor] = componentsOf(me, 'reactor')
    reactor.enabled = false
    run(world, 1)
    const left = gun.state.reloadS
    assert.ok(left > 50)
    run(world, 20)
    assert.equal(gun.state.reloadS, left)
    reactor.enabled = true
    run(world, 20)
    assert.ok(gun.state.reloadS < left - 19)
  })

  it('shows in infrared when it fires, from every side', () => {
    const { world, me, them } = longShot(60 * KM)
    takeAim(world, me, them)
    allow(world, me)
    let brightest = 0
    run(world, 3, () => (brightest = Math.max(brightest, gunOf(me).state.roundsPerS * gunOf(me).spec.flashJ)))
    assert.ok(brightest > 5e6, `${brightest} W`)
  })
})

/** Follows the enemy with the ship's own lock radar. A friend has told it where to look, and has been gone for a while. */
function lockAlone(world: World, me: Ship, them: Ship): void {
  takeAim(world, me, them, 2)
  world.ships = [me, them]
  run(world, 5)
  tell(world, me, { type: 'lock', on: true })
}

/** The share of shots that hit a target that goes on drifting, and what the gun thought of its chances. */
function tryOut(shots: number, options: Parameters<typeof longShot>[1] & { rangeM: number; waits?: number }) {
  let hits = 0
  let expected = 0
  for (let seed = 1; seed <= shots; seed++) {
    const { world, me, them } = longShot(options.rangeM, { ...options, seed })
    if (options.lock) {
      lockAlone(world, me, them)
      run(world, options.waits ?? 40)
    } else takeAim(world, me, them, options.waits)
    expected += gunOf(me).state.hitChance / shots
    tell(world, me, { type: 'fireFrom', weapon: 'railgun', rangeM: 1000 * KM })
    allow(world, me)
    run(world, 0.2)
    tell(world, me, { type: 'weapon', weapon: 'railgun', on: false })
    run(world, 45)
    patchUp(them)
    hits += world.gunfire.hitCount
  }
  return { share: hits / shots, expected }
}

describe('a railgun at 500 km', () => {
  it('hits a ship that drifts, if another ship sees it from near by', () => {
    const { share, expected } = tryOut(20, { rangeM: 500 * KM })
    assert.ok(expected > 0.33 && expected < 0.47, `it expects ${expected}`)
    assert.ok(share > 0.2 && share < 0.65, `${share} of the shots hit`)
  })

  it('is about as good for both sizes, and worse further away', () => {
    const { expected } = tryOut(2, { rangeM: 500 * KM, size: 'large' })
    const { expected: further } = tryOut(2, { rangeM: 560 * KM, size: 'large' })
    assert.ok(expected > 0.35 && expected < 0.47, `it expects ${expected}`)
    assert.ok(further < expected * 0.88, `it expects ${further} from further away`)
  })

  it('manages without help if it has the best lock radar', () => {
    const { share, expected } = tryOut(12, { rangeM: 500 * KM, size: 'large', lock: 'lock-radar-3' })
    assert.ok(expected > 0.22, `it expects ${expected}`)
    assert.ok(share > 0.1, `${share} of the shots hit`)
  })

  it('has hardly a chance with a radar that is made for shorter distances', () => {
    const { expected } = tryOut(2, { rangeM: 250 * KM, size: 'large', lock: 'lock-radar-2', waits: 10 })
    const { expected: best } = tryOut(2, {
      ...{ rangeM: 250 * KM, size: 'large', lock: 'lock-radar-3', waits: 10 },
    })
    assert.ok(best > 4 * expected, `${expected} and ${best}`)
  })

  it('has no chance against a ship that burns, and doesn’t waste a slug on it', () => {
    const { world, me, them } = longShot(500 * KM)
    takeAim(world, me, them)
    assert.ok(gunOf(me).state.hitChance > 0.3)
    tell(world, them, { type: 'allThrusters', on: true })
    run(world, 3)
    allow(world, me)
    run(world, 20)
    assert.ok(gunOf(me).state.hitChance < 0.02, `${gunOf(me).state.hitChance}`)
    assert.equal(world.gunfire.shellCount, 0)
  })
})

describe('a railgun holds its fire', () => {
  it('until it is likely to hit, unless the player says how far it may shoot', () => {
    const { world, me, them } = longShot(300 * KM, { size: 'large', lock: 'lock-radar-2' })
    lockAlone(world, me, them)
    allow(world, me)
    let chance = 0
    while (world.gunfire.shellCount === 0 && world.time < 400) {
      chance = gunOf(me).state.hitChance
      run(world, 0.05)
    }
    assert.ok(chance >= 0.19 && chance < 0.3, `it fired at ${chance}`)
  })

  it('while its chance is still getting better by the second, as it does right after it has found a target', () => {
    for (const seed of [1, 2, 3]) {
      const { world, me, them } = longShot(8 * KM, { seed })
      world.ships = [me, them]
      them.velocity = vec3(0, 0, 0)
      them.safe = true
      allow(world, me)
      tell(world, me, { type: 'radar', on: true })
      run(world, 2)
      tell(world, me, { type: 'target', contactId: trackOf(world, them)!.id })
      tell(world, me, { type: 'noseOn', on: true })
      tell(world, me, { type: 'lock', on: true })
      let chance = 0
      while (world.gunfire.shellCount === 0 && world.time < 20) {
        chance = gunOf(me).state.hitChance
        run(world, 0.05)
      }
      assert.ok(chance > 0.6, `it fired at ${chance}`)
      assert.ok(world.time < 12, `it waited for ${world.time} s`)
    }
  })

  it('beyond the range that the player set', () => {
    const { world, me, them } = longShot(300 * KM)
    takeAim(world, me, them)
    tell(world, me, { type: 'fireFrom', weapon: 'railgun', rangeM: 200 * KM })
    allow(world, me)
    run(world, 2)
    assert.equal(world.gunfire.shellCount, 0)
    tell(world, me, { type: 'fireFrom', weapon: 'railgun', rangeM: 400 * KM })
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 1)
  })

  it('while an asteroid is in the way', () => {
    const { world, me, them } = longShot(300 * KM)
    world.rocks = [rock(1, vec3(300, 0, -40 * KM), 1500)]
    world.pictures[0].chart.see(rock(1, vec3(300, 0, -40 * KM), 1500))
    takeAim(world, me, them)
    allow(world, me)
    run(world, 3)
    assert.equal(world.gunfire.shellCount, 0)
    world.rocks = []
    world.pictures[0].chart.delete('1')
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 1)
  })

  it('while a ship of its own is in the way', () => {
    const { world, me, them, friend } = longShot(300 * KM)
    takeAim(world, me, them)
    const other = createShip({ id: 9, team: 0, number: 3, design: BRAWLER, position: vec3(0, 0, -900) })
    world.ships.push(other)
    run(world, 0.1)
    allow(world, me)
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 0)
    other.position = vec3(500, 0, -900)
    run(world, 1)
    assert.equal(world.gunfire.shellCount, 1)
    assert.equal(friend.lastHit, null)
  })
})

describe('a railgun that doesn’t look forward', () => {
  it('is turned to the target all the same', () => {
    const { world, me, them } = longShot(100 * KM)
    // The same ship with its gun looking out of the left side.
    const gun = gunOf(me)
    gun.facing = vec3(-1, 0, 0)
    takeAim(world, me, them, 40)
    assert.ok(gun.state.onTarget)
    assert.ok(gun.state.aim.z < -0.99)
  })
})

describe('ships from before there were railguns', () => {
  it('can still be read', () => {
    const world = createSandbox(3)
    const ship = spawnShip(world, { plans: lancePlans(), team: 0, near: null })!
    ship.weaponsFree.autocannon = false
    const saved = JSON.parse(JSON.stringify(saveShip(world, ship)))
    for (const { weaponsFree, fireFromM } of [saved, saved.plans.config.start]) {
      delete weaponsFree.railgun
      delete fireFromM.railgun
    }
    const back = reviveShip(world, 0, saved)
    assert.deepEqual(back?.weaponsFree, { autocannon: false, ciws: true, railgun: true })
    assert.equal(back?.fireFromM.railgun, null)
    assert.ok(distance(back.position, ship.position) < 1)
  })
})
