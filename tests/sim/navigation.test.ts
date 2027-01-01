import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCommander } from '../../src/sim/ai/commander.ts'
import type { Rock } from '../../src/sim/belt.ts'
import { moveOn, type Motion } from '../../src/sim/math/motion.ts'
import { FORWARD, rotate } from '../../src/sim/math/quat.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { forGuns } from '../../src/sim/components/kinds.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { addScaled, distance, dot, length, normalize, scale, sub, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { createWorld } from '../../src/sim/world.ts'
import { planIntercept } from '../../src/sim/systems/intercept.ts'
import { runNavigation } from '../../src/sim/systems/navigation.ts'
import { metresToRock } from '../../src/sim/systems/mining.ts'
import { besideRock, closestTo } from '../../src/sim/systems/steering.ts'
import { deltaVLeft } from '../../src/sim/systems/thrusters.ts'
import { solutionForRock } from '../../src/sim/computer/solution.ts'
import type { TargetView } from '../../src/sim/computer/target.ts'
import { DT, designate, duel, engage, patchUp, rocksOf, run, tracks } from './battlefield.ts'

const newShip = (velocity: Vec3 = vec3(0, 0, 0)) => {
  const ship = createShip({ id: 1, team: 0, number: 1, design: BRAWLER, position: vec3(0, 0, 0) })
  ship.velocity = velocity
  return ship
}
const rng = createRng(1)
/** Flies until the autopilot switches itself off, and returns how long that took. */
const fly = (ship: Ship, rocks: Rock[] = [], each?: () => void): number => {
  let t = 0
  while (ship.nav.autopilot !== 'off' && t < 2000) {
    runNavigation(ship, rocks)
    stepShip(ship, 0.05, rng)
    t += 0.05
    each?.()
  }
  return t
}
const nose = (ship: Ship) => rotate(ship.orientation, FORWARD)
/** What a ship would know about something, if it knew it exactly. */
const view = (ship: Ship, motion: Motion | null, more: Partial<TargetView> = {}): TargetView => ({
  direction: motion ? normalize(sub(motion.position, ship.position)) : vec3(0, 0, -1),
  motion,
  solution: motion && { ...solutionForRock(motion, 0), ...motion },
  guesses: motion ? [{ share: 1, estimate: { ...solutionForRock(motion, 0), ...motion } }] : [],
  changesPerS: 0,
  crossSectionM2: 10,
  wrecked: false,
  ...more,
})

describe('pointing', () => {
  it('follows the direction of travel, or its opposite', () => {
    const ship = newShip(vec3(100, 0, 0))
    ship.nav.pointing = 'retrograde'
    for (let i = 0; i < 600; i++) {
      runNavigation(ship, [])
      stepShip(ship, 0.05, rng)
    }
    assert.ok(nose(ship).x < -0.999)
  })

  it('tracks the waypoint', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 50_000, -50_000)
    ship.nav.pointing = 'waypoint'
    for (let i = 0; i < 600; i++) {
      runNavigation(ship, [])
      stepShip(ship, 0.05, rng)
    }
    assert.ok(dot(nose(ship), normalize(vec3(0, 1, -1))) > 0.999)
  })
})

describe('pointing at the target', () => {
  const still = vec3(0, 0, 0)
  const settle = (ship: Ship, target: TargetView) => {
    ship.nav.pointing = 'target'
    for (let i = 0; i < 600; i++) {
      runNavigation(ship, [], target)
      stepShip(ship, 0.05, rng)
    }
  }

  it('faces the signal while only its direction is known', () => {
    const ship = newShip()
    settle(ship, view(ship, null, { direction: normalize(vec3(1, 1, 0)) }))
    assert.ok(dot(nose(ship), normalize(vec3(1, 1, 0))) > 0.9999)
  })

  it('faces the place where a shell would meet the target once there is a lock', () => {
    const ship = newShip()
    const motion = { position: vec3(0, 0, -4000), velocity: vec3(250, 0, 0), acceleration: still }
    settle(ship, view(ship, motion))
    // A shell at 1500 m/s has to lead a target crossing at 250 m/s by a sixth of its speed.
    assert.ok(Math.abs(nose(ship).x - 1 / 6) < 0.01, `${nose(ship).x}`)
  })

  it('keeps the nose where it is when there is no target', () => {
    const ship = newShip()
    ship.nav.pointing = 'target'
    runNavigation(ship, [], null)
    stepShip(ship, 0.05, rng)
    assert.equal(nose(ship).z, -1)
  })
})

describe('an intercept', () => {
  /** Chases something that moves with a steady acceleration, knowing exactly how it moves. */
  const chase = (
    ship: Ship,
    start: Motion,
    seconds: number,
    rocks: Rock[] = [],
    each?: (them: Motion, time: number) => void,
  ) => {
    let them = start
    ship.nav.autopilot = 'intercept'
    for (let i = 0; i < seconds * 20; i++) {
      them = moveOn(them, 0.05)
      runNavigation(ship, rocks, view(ship, them), i * 0.05)
      stepShip(ship, 0.05, rng)
      each?.(them, i * 0.05)
    }
    return them
  }
  const passingBy: Motion = {
    position: vec3(25_000, 3000, -30_000),
    velocity: vec3(-300, 0, 150),
    acceleration: vec3(0, 0, 0),
  }

  it('catches a ship that is passing by, matches its speed, and faces it', () => {
    const ship = newShip()
    let closest = Infinity
    const them = chase(ship, passingBy, 180, [], (now) => {
      closest = Math.min(closest, distance(ship.position, now.position))
    })
    assert.ok(closest > 1000, `came within ${closest} m on the way`)
    const gap = distance(ship.position, them.position)
    assert.ok(gap > 800 && gap < 3000, `${gap} m apart`)
    assert.ok(distance(ship.velocity, them.velocity) < 20, `${distance(ship.velocity, them.velocity)} m/s apart`)
    assert.equal(ship.nav.phase, 'holding')
    assert.ok(dot(nose(ship), normalize(sub(them.position, ship.position))) > 0.999)
    assert.equal(ship.nav.autopilot, 'intercept', 'it stays with the target')
  })

  it('soon comes to rest beside the target, although the lock radar is never quite exact', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { world, me, them } = duel(6000, { seed })
      them.velocity = vec3(80, 0, -40)
      const until = (ready: () => boolean): number => {
        const start = world.time
        while (!ready() && world.time - start < 200) run(world, DT, () => patchUp(them))
        return world.time - start
      }
      designate(world, me, them)
      assert.ok(applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode: 'intercept' }))
      until(() => distance(me.position, them.position) < 1800 && distance(me.velocity, them.velocity) < 40)
      const waited = until(() => me.nav.phase === 'holding')
      assert.ok(waited < 15, `match ${seed}: ${waited.toFixed(1)} s after it got there`)
      assert.ok(distance(me.velocity, them.velocity) < 8, `${distance(me.velocity, them.velocity)} m/s apart`)
    }
  })

  it('happens about where and when the plan says it will', () => {
    const ship = newShip()
    const plan = planIntercept(ship, passingBy)
    assert.ok(plan)
    let arrivedAfter = Infinity
    let t = 0
    chase(ship, passingBy, 180, [], () => {
      t += 0.05
      if (arrivedAfter === Infinity && ship.nav.phase === 'holding') arrivedAfter = t
    })
    assert.ok(Math.abs(arrivedAfter - plan.seconds) < plan.seconds * 0.2, `${arrivedAfter} s, planned ${plan.seconds}`)
    const expected = moveOn(passingBy, plan.seconds).position
    assert.ok(distance(plan.meetsAt, expected) < 1)
  })

  it('goes round a rock on the way', () => {
    const ship = newShip()
    const start: Motion = { position: vec3(0, 0, -45_000), velocity: vec3(100, 0, 0), acceleration: vec3(0, 0, 0) }
    const rock: Rock = { id: '1', position: vec3(3000, 200, -22_000), radiusM: 2000, seed: 3 }
    let closest = Infinity
    const them = chase(ship, start, 200, [rock], () => {
      closest = Math.min(closest, distance(ship.position, rock.position))
    })
    assert.ok(closest > 2800, `passed ${closest} m from the centre`)
    assert.ok(distance(ship.position, them.position) < 3000)
  })

  it('catches up again with a target that burns to get away for a while', () => {
    const ship = newShip()
    const parked = { position: vec3(0, 0, -5000), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
    const running = chase(ship, chase(ship, parked, 60), 1)
    const gone = chase(ship, { ...running, acceleration: vec3(15, 0, 0) }, 15)
    const caught = chase(ship, { ...gone, acceleration: vec3(0, 0, 0) }, 90)
    assert.ok(distance(ship.position, caught.position) < 3000, `${distance(ship.position, caught.position)} m apart`)
    assert.ok(distance(ship.velocity, caught.velocity) < 20)
  })

  it('has no plan when the ship cannot move', () => {
    const ship = newShip()
    for (const thruster of componentsOf(ship, 'thruster')) thruster.integrity = 0
    assert.equal(planIntercept(ship, passingBy), null)
  })

  it('is over as soon as the ship is beside the target', () => {
    const beside = (closingMps: number): Motion => ({
      position: vec3(0, 0, -1480),
      velocity: vec3(0, 0, closingMps),
      acceleration: vec3(0, 0, 0),
    })
    assert.equal(planIntercept(newShip(), beside(1))?.seconds, 0)
    const drifting = planIntercept(newShip(), beside(8))!.seconds
    assert.ok(drifting > 0 && drifting < 15, `${drifting} s to stop drifting, without flying back a few metres`)
    const tooClose = planIntercept(newShip(), { ...beside(0), position: vec3(0, 0, -200) })!.seconds
    assert.ok(tooClose > 10, `${tooClose} s to back away`)
  })

  it('has no plan when the ship cannot turn', () => {
    const ship = newShip()
    for (const gyro of componentsOf(ship, 'gyro')) gyro.enabled = false
    assert.equal(planIntercept(ship, passingBy), null)
  })

  it('has no plan for a target that is so far ahead that it would take hours', () => {
    const running = { position: vec3(0, 0, -9_000_000), velocity: vec3(0, 0, -9000), acceleration: vec3(0, 0, 0) }
    assert.equal(planIntercept(newShip(), running), null)
  })

  it('stays as far off as it is told to', () => {
    for (const standoffM of [800, 3000]) {
      const ship = newShip()
      ship.nav.settings.standoffM = standoffM
      const parked = { position: vec3(0, 0, -12_000), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
      const them = chase(ship, parked, 120)
      assert.equal(ship.nav.phase, 'holding')
      const gap = distance(ship.position, them.position)
      assert.ok(Math.abs(gap - standoffM) < 350, `${gap} m apart, told ${standoffM} m`)
    }
  })

  it('faces a target that aims at it instead of braking with its tail to it, until the danger is over', () => {
    /** Where the nose is after a while: 1 if it points at the target, and -1 if the tail does. */
    const facing = (distanceM: number, speedMps: number, warnedUntilS: number, seconds = 14) => {
      const ship = newShip(vec3(0, 0, -speedMps))
      const parked = { position: vec3(0, 0, -distanceM), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
      const them = chase(ship, parked, seconds, [], (_, time) => {
        if (time < warnedUntilS) ship.lockWarningS = time
      })
      return dot(nose(ship), normalize(sub(them.position, ship.position)))
    }
    assert.ok(facing(4500, 200, 0) < -0.99, 'it brakes while nobody minds')
    assert.ok(facing(4500, 200, 14) > 0.99, 'it shoots back')
    assert.ok(facing(4500, 100, 1) > 0.99, 'it does not trust the first quiet moment')
    assert.ok(facing(4500, 100, 1, 28) < 0, 'it brakes again when nobody has aimed at it for some time')
    assert.ok(facing(7000, 200, 14) > 0.99, 'it does not turn round just before it gets there')
    assert.ok(facing(12_000, 600, 14) < -0.99, 'at such a speed it would only rush past')
  })

  it('goes on braking when it has nothing to shoot back with', () => {
    const disarm: Record<string, (ship: Ship) => void> = {
      'no rounds': (ship) => componentsOf(ship, 'cargo').forEach(({ state }) => (state.items = [])),
      'guns off': (ship) => (ship.weaponsFree.autocannon = false),
      'guns lost': (ship) => componentsOf(ship, 'autocannon').forEach((gun) => (gun.integrity = 0)),
    }
    for (const [why, take] of Object.entries(disarm)) {
      const ship = newShip(vec3(0, 0, -200))
      take(ship)
      const parked = { position: vec3(0, 0, -4500), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
      const them = chase(ship, parked, 90, [], (_, time) => (ship.lockWarningS = time))
      assert.ok(length(ship.velocity) < 5, `${why}: ${length(ship.velocity)} m/s`)
      assert.ok(distance(ship.position, them.position) > 1000, why)
    }
  })

  it('ends when the target is gone, or dead', () => {
    for (const mode of ['intercept', 'flyby'] as const) {
      const ship = newShip()
      ship.nav.autopilot = mode
      runNavigation(ship, [], null)
      assert.equal(ship.nav.autopilot, 'off')
      ship.nav.autopilot = mode
      runNavigation(ship, [], view(ship, passingBy))
      assert.equal(ship.nav.autopilot, mode)
      runNavigation(ship, [], view(ship, passingBy, { wrecked: true }))
      assert.equal(ship.nav.autopilot, 'off')
    }
  })
})

describe('a flyby', () => {
  it('goes past the target at the chosen speed and distance with the nose on it, and comes back for more', () => {
    for (const [speedMps, distanceM] of [
      [300, 500],
      [150, 1000],
    ]) {
      const ship = newShip()
      Object.assign(ship.nav.settings, { flybySpeedMps: speedMps, flybyDistanceM: distanceM })
      ship.nav.autopilot = 'flyby'
      let them: Motion = { position: vec3(2000, 500, -20_000), velocity: vec3(60, 0, 20), acceleration: vec3(0, 0, 0) }
      const passes: { gapM: number; speedMps: number }[] = []
      let before = Infinity
      let closingIn = true
      let offNose = 0
      for (let t = 0; t < 400; t += DT) {
        them = moveOn(them, DT)
        runNavigation(ship, [], view(ship, them))
        stepShip(ship, DT, rng)
        const gapM = distance(ship.position, them.position)
        const speed = distance(ship.velocity, them.velocity)
        if (closingIn && gapM > before && gapM < 3000) passes.push({ gapM, speedMps: speed })
        closingIn = gapM < before
        before = gapM
        // All the way in from 4 km, the guns can shoot. Right beside the target it goes by too fast to follow.
        if (closingIn && gapM > 1500 && gapM < 4000) {
          offNose = Math.max(offNose, 1 - dot(nose(ship), normalize(sub(them.position, ship.position))))
        }
      }
      assert.ok(passes.length >= 2, `${passes.length} passes`)
      for (const pass of passes) {
        assert.ok(Math.abs(pass.gapM - distanceM) < distanceM * 0.4, `passed at ${pass.gapM} m, told ${distanceM} m`)
        assert.ok(Math.abs(pass.speedMps - speedMps) < speedMps * 0.25, `at ${pass.speedMps} m/s, told ${speedMps}`)
      }
      // The guns lead the target by up to 60 / 1500 rad.
      assert.ok(offNose < 0.01, `${Math.acos(1 - offNose)} rad off`)
    }
  })

  it('does not turn its tail to a target that it is about to reach, only to get its speed exactly right', () => {
    for (const comesAtMps of [0, 60, 120]) {
      const ship = newShip()
      ship.nav.autopilot = 'flyby'
      let them: Motion = { position: vec3(0, 0, -30_000), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
      let furthest = 0
      let closing = 0
      while (them.position.z < ship.position.z - 3000) {
        // It starts to come nearer when it is no longer far away.
        if (distance(ship.position, them.position) < 20_000) them = { ...them, velocity: vec3(0, 0, comesAtMps) }
        them = moveOn(them, DT)
        runNavigation(ship, [], view(ship, them))
        stepShip(ship, DT, rng)
        const towards = normalize(sub(them.position, ship.position))
        closing = dot(sub(ship.velocity, them.velocity), towards)
        if (distance(ship.position, them.position) < 16_000)
          furthest = Math.max(furthest, Math.acos(Math.min(1, dot(nose(ship), towards))))
      }
      assert.ok(furthest < 0.9, `${comesAtMps} m/s: its nose was up to ${furthest} rad off`)
      assert.ok(closing > 250 && closing < 460, `it came in at ${closing} m/s`)
    }
  })

  it('keeps its guns on the target for as long as they can hit it, also when that burns now and then', () => {
    for (const seed of [1, 2, 3]) {
      const { world, me, them } = duel(15_000, { seed, sideOn: true })
      them.safe = true
      them.velocity = vec3(60, 0, 30)
      applyCommand(world, 0, { type: 'radar', shipId: me.id, on: true })
      run(world, 3)
      const located = tracks(world.pictures[0]).find(({ fix }) => fix && distance(fix.position, them.position) < 500)
      assert.ok(applyCommand(world, 0, { type: 'target', shipId: me.id, contactId: located!.id }))
      assert.ok(applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode: 'flyby' }))
      const [gun] = componentsOf(me, 'autocannon')
      let [canHit, isAimed] = [0, 0]
      for (let second = 0; second < 90; second += 0.1) {
        const isBurning = second % 40 < 20
        if (Math.abs((second % 20) - 0.05) < 0.05)
          applyCommand(world, 1, { type: 'allThrusters', shipId: them.id, on: isBurning })
        run(world, 0.1)
        if (gun.state.hitChance < 0.1) continue
        canHit++
        if (gun.state.onTarget) isAimed++
      }
      assert.ok(canHit > 300, `seed ${seed}: the guns could hit it for ${canHit / 10} s`)
      assert.ok(isAimed / canHit > 0.7, `seed ${seed}: aimed for ${isAimed / 10} of ${canHit / 10} s`)
    }
  })
})

describe('the autopilot in a fight', () => {
  it('lets the guns fire and turns on the lock radar by itself, once it is near enough', () => {
    for (const mode of ['intercept', 'flyby'] as const) {
      const { world, me, them } = duel(25_000)
      world.ships.push(createShip({ id: 3, team: 1, number: 2, design: BRAWLER, position: vec3(0, 0, 60_000) }))
      designate(world, me, them)
      assert.ok(applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode }))
      assert.deepEqual(me.weaponsFree, forGuns(true))
      run(world, 5)
      assert.equal(componentsOf(me, 'lockRadar')[0].state.on, false, 'it would give the ship away for nothing')
      run(world, 150)
      assert.ok(them.destroyed, `${mode}: the target is still there`)
      assert.equal(me.destroyed, false)
    }
  })

  it('gets its autocannons to bear on a ship that attacks it, and wins some of those fights', () => {
    let [fired, won] = [0, 0]
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { world, me, them } = duel(8000, { seed })
      applyCommand(world, 0, { type: 'radar', shipId: me.id, on: true })
      run(world, 3)
      const located = tracks(world.pictures[0]).find(({ fix }) => fix && distance(fix.position, them.position) < 500)
      assert.ok(applyCommand(world, 0, { type: 'target', shipId: me.id, contactId: located!.id }))
      world.commanders.push(createCommander(1))
      assert.ok(applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode: 'intercept' }))
      while (!me.destroyed && !them.destroyed && world.time < 150) run(world, 1)
      if (componentsOf(me, 'autocannon').some((gun) => gun.state.fired > 0)) fired++
      if (them.destroyed) won++
    }
    assert.ok(fired >= 5, `it only fired in ${fired} of 6 fights`)
    assert.ok(won >= 3, `it only won ${won} of 6 fights`)
  })

  it('leaves the lock radar and the guns alone after the player has switched them off', () => {
    const { world, me, them } = duel(8000)
    designate(world, me, them)
    applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode: 'intercept' })
    run(world, 1)
    assert.equal(componentsOf(me, 'lockRadar')[0].state.on, true)
    applyCommand(world, 0, { type: 'lock', shipId: me.id, on: false })
    applyCommand(world, 0, { type: 'weapon', shipId: me.id, weapon: 'ciws', on: false })
    run(world, 5)
    assert.equal(componentsOf(me, 'lockRadar')[0].state.on, false)
    assert.equal(me.weaponsFree.ciws, false)
  })
})

describe('evading', () => {
  it('makes a ship much harder to hit, without flying far away', () => {
    const hitsOn = (evades: boolean) => {
      let hits = 0
      let wentM = 0
      for (let seed = 1; seed <= 4; seed++) {
        const { world, me, them } = duel(3500, { seed })
        engage(world, me, them)
        designate(world, them, me)
        if (evades) applyCommand(world, 1, { type: 'autopilot', shipId: them.id, mode: 'evade' })
        run(world, 5, () => patchUp(them))
        applyCommand(world, 0, { type: 'noseOn', shipId: me.id, on: true })
        run(world, 40, () => patchUp(them))
        hits += world.gunfire.hitCount
        wentM = Math.max(wentM, distance(them.position, vec3(0, 0, -3500)))
      }
      return { hits, wentM }
    }
    const [still, moving] = [hitsOn(false), hitsOn(true)]
    assert.ok(moving.hits < still.hits / 4, `${moving.hits} hits instead of ${still.hits}`)
    assert.ok(moving.wentM < 4000, `went ${moving.wentM} m`)
  })
})

describe('the autopilot', () => {
  it('flies to a waypoint as fast as it can still stop from, and stops there', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(30_000, 5000, 50_000)
    ship.nav.autopilot = 'go'
    let fastest = 0
    const seconds = fly(ship, [], () => (fastest = Math.max(fastest, length(ship.velocity))))
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150, `${distance(ship.position, ship.nav.waypoint)} m away`)
    assert.ok(length(ship.velocity) < 0.5)
    // Nothing limits its speed but the need to stop: 59 km at 2 g, less the time it takes to turn round.
    assert.ok(fastest > 850, `only reached ${fastest} m/s`)
    assert.ok(seconds < 135, `took ${seconds} s`)
  })

  it('goes no faster than it is told to', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, -20_000)
    ship.nav.settings.topSpeedMps = 200
    ship.nav.autopilot = 'go'
    let fastest = 0
    const seconds = fly(ship, [], () => (fastest = Math.max(fastest, length(ship.velocity))))
    assert.ok(fastest > 190 && fastest < 205, `${fastest} m/s`)
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150)
    assert.ok(seconds > 100 && seconds < 130, `took ${seconds} s`)
  })

  it('slows down when it is told to on the way', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, -60_000)
    ship.nav.autopilot = 'go'
    for (let i = 0; i < 600; i++) {
      runNavigation(ship, [])
      stepShip(ship, DT, rng)
    }
    assert.ok(length(ship.velocity) > 300)
    ship.nav.settings.topSpeedMps = 150
    for (let i = 0; i < 800; i++) {
      runNavigation(ship, [])
      stepShip(ship, DT, rng)
    }
    assert.ok(Math.abs(length(ship.velocity) - 150) < 10, `${length(ship.velocity)} m/s`)
  })

  it('can fly through a waypoint without slowing down, and then lets go', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(5000, 0, -20_000)
    ship.nav.settings.topSpeedMps = 400
    ship.nav.settings.stopAtWaypoint = false
    ship.nav.autopilot = 'go'
    let closest = Infinity
    fly(ship, [], () => (closest = Math.min(closest, distance(ship.position, ship.nav.waypoint!))))
    assert.ok(closest < 250, `${closest} m away`)
    assert.ok(Math.abs(length(ship.velocity) - 400) < 20, `${length(ship.velocity)} m/s`)
    assert.ok(distance(ship.position, ship.nav.waypoint) < 1000, 'it let go straight away')
  })

  it('copes with starting out at speed in the wrong direction', () => {
    const ship = newShip(vec3(300, 0, 100))
    ship.nav.waypoint = vec3(0, 0, -40_000)
    ship.nav.autopilot = 'go'
    fly(ship)
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150)
    assert.ok(length(ship.velocity) < 0.5)
  })

  it('makes short hops too', () => {
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, 1500)
    ship.nav.autopilot = 'go'
    const seconds = fly(ship)
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150)
    assert.ok(seconds < 120, `took ${seconds} s`)
  })

  it('goes round a rock that is in the way', () => {
    const rock: Rock = { id: '1', position: vec3(100, 0, -30_000), radiusM: 2000, seed: 3 }
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, -60_000)
    ship.nav.autopilot = 'go'
    let closest = Infinity
    fly(ship, [rock], () => (closest = Math.min(closest, distance(ship.position, rock.position))))
    assert.ok(closest > 2800, `passed ${closest} m from the centre`)
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150)
  })

  it('reaches a hiding place right behind a rock without touching the rock, and can leave it again', () => {
    for (const radiusM of [100, 600, 2000]) {
      const rock: Rock = { id: '1', position: vec3(0, 0, -15_000), radiusM, seed: 3 }
      const ship = newShip()
      const behind = vec3(0, 0, -15_000 - closestTo(rock) - 5)
      for (const waypoint of [behind, vec3(0, 0, 0)]) {
        ship.nav.waypoint = waypoint
        ship.nav.autopilot = 'go'
        let closest = Infinity
        const seconds = fly(ship, [rock], () => (closest = Math.min(closest, distance(ship.position, rock.position))))
        assert.ok(closest > radiusM * 1.4, `passed ${closest} m from the centre of a ${radiusM} m rock`)
        assert.ok(distance(ship.position, waypoint) < 150, `ended ${distance(ship.position, waypoint)} m away`)
        assert.ok(seconds < 200, `took ${seconds} s`)
      }
    }
  })

  it('gets near enough to a rock of any size to mine it, on every side of it, without touching it', () => {
    const wrong: string[] = []
    const places = createRng(9)
    for (const radiusM of [30, 300, 900, 2000]) {
      for (let seed = 1; seed <= 4; seed++) {
        const rock: Rock = { id: '1', position: vec3(0, 0, -15_000), radiusM, seed }
        const ship = newShip()
        for (let trip = 0; trip < 2; trip++) {
          const from = addScaled(rock.position, { ...places.direction(), y: 0 }, 10_000)
          const beside = besideRock(rock, from)
          ship.nav.waypoint = beside
          ship.nav.autopilot = 'go'
          let closest = Infinity
          const seconds = fly(ship, [rock], () => (closest = Math.min(closest, metresToRock(rock, ship.position))))
          const endsM = metresToRock(rock, ship.position)
          const what = `${radiusM} m rock ${seed}, trip ${trip + 1}: `
          if (distance(ship.nav.waypoint, beside) > 1) wrong.push(`${what}the waypoint was moved`)
          if (closest < 60) wrong.push(`${what}passed ${Math.round(closest)} m from it`)
          if (endsM > 300) wrong.push(`${what}ended ${Math.round(endsM)} m from it`)
          if (seconds > 200) wrong.push(`${what}took ${Math.round(seconds)} s`)
        }
      }
    }
    assert.deepEqual(wrong, [])
  })

  /** How far a ship goes past its waypoint on the way there. */
  const overshoot = (ship: Ship, waypoint: Vec3, rocks: Rock[] = []): number => {
    ship.nav.waypoint = waypoint
    ship.nav.autopilot = 'go'
    let nearest = Infinity
    let pastM = 0
    fly(ship, rocks, () => {
      const away = distance(ship.position, waypoint)
      nearest = Math.min(nearest, away)
      // Going round a rock may also take it further away for a while, but not this near to the end.
      if (nearest < 2000) pastM = Math.max(pastM, away - nearest)
    })
    return pastM
  }

  it('does not dodge a rock that it will stop in front of', () => {
    for (const radiusM of [300, 1000, 2000]) {
      const rock: Rock = { id: '1', position: vec3(50, 0, -25_000), radiusM, seed: 3 }
      const ship = newShip()
      const pastM = overshoot(ship, vec3(0, 0, -25_000 + closestTo(rock) + 5), [rock])
      assert.ok(pastM < 50, `${pastM} m past, in front of a ${radiusM} m rock`)
      assert.ok(distance(ship.position, ship.nav.waypoint!) < 150)
    }
  })

  it('moves the waypoint clear of a rock that is only found on the way', () => {
    const rock: Rock = { id: '1', position: vec3(300, 0, -21_000), radiusM: 1000, seed: 3 }
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, -20_000)
    ship.nav.autopilot = 'go'
    fly(ship, [], () => {
      if (ship.position.z < -7000) ship.nav.autopilot = 'off'
    })
    ship.nav.autopilot = 'go'
    let furthest = 0
    fly(ship, [rock], () => (furthest = Math.min(furthest, ship.position.z)))
    assert.ok(distance(ship.nav.waypoint, rock.position) >= closestTo(rock, sub(ship.nav.waypoint, rock.position)))
    assert.ok(distance(ship.position, ship.nav.waypoint) < 150)
    assert.ok(furthest > -20_100, `went on to ${furthest}`)
  })

  it('turns towards the waypoint from a fast sideways drift without wavering', () => {
    const ship = newShip(vec3(320, 0, -330))
    ship.nav.waypoint = vec3(0, 0, -19_000)
    ship.nav.autopilot = 'go'
    let changes = 0
    let before = ''
    const seconds = fly(ship, [], () => {
      if (ship.nav.phase !== before) changes++
      before = ship.nav.phase
    })
    assert.ok(changes < 12, `changed its mind ${changes} times`)
    assert.ok(seconds < 100, `took ${seconds} s`)
  })

  it('keeps braking while it moves aside for a rock that it would pass a little too closely', () => {
    const late: number[] = []
    for (const beforeM of [1500, 2500, 3500]) {
      for (const lackingM of [30, 60]) {
        const rock: Rock = { id: '1', position: vec3(0, 0, -25_000 + beforeM), radiusM: 500, seed: 3 }
        rock.position.x = closestTo(rock) - lackingM
        const ship = newShip()
        ship.nav.waypoint = vec3(0, 0, -25_000)
        ship.nav.autopilot = 'go'
        let closest = Infinity
        let furthest = 0
        // The rock is only found once the ship is well on its way.
        fly(ship, [], () => {
          if (ship.nav.phase === 'braking' && ship.position.z < -14_000) ship.nav.autopilot = 'off'
        })
        ship.nav.autopilot = 'go'
        ship.nav.phase = 'braking'
        fly(ship, [rock], () => {
          closest = Math.min(closest, distance(ship.position, rock.position))
          furthest = Math.max(furthest, -25_000 - ship.position.z)
        })
        assert.ok(closest > rock.radiusM * 1.4, `passed ${closest} m from the centre`)
        late.push(Math.round(furthest))
      }
    }
    // It finds the rock so late that it can't always make up for it.
    assert.ok(Math.max(...late) < 300, `metres past: ${late.join(', ')}`)
  })

  it('stops at the waypoint after starting out sideways', () => {
    for (const [sideways, rangeM] of [
      [80, 6000],
      [150, 12_000],
      [300, 25_000],
    ]) {
      const pastM = overshoot(newShip(vec3(sideways, 0, 0)), vec3(0, 0, -rangeM))
      assert.ok(pastM < 50, `${pastM} m past, after starting at ${sideways} m/s, ${rangeM} m away`)
    }
  })

  it('stops at the waypoint after a trip through the belt', () => {
    const late: string[] = []
    for (let seed = 1; seed <= 6; seed++) {
      const rocks = rocksOf(createWorld(seed))
      const random = createRng(seed)
      const place = () =>
        vec3((random.next() - 0.5) * 30_000, (random.next() - 0.5) * 3000, (random.next() - 0.5) * 30_000)
      const clear = () => {
        for (;;) {
          const spot = place()
          if (rocks.every((rock) => distance(rock.position, spot) > closestTo(rock))) return spot
        }
      }
      const ship = newShip()
      ship.position = clear()
      for (let trip = 0; trip < 5; trip++) {
        const pastM = overshoot(ship, clear(), rocks)
        if (pastM > 100) late.push(`belt ${seed}, trip ${trip + 1}: ${Math.round(pastM)} m`)
      }
    }
    assert.deepEqual(late, [])
  })

  it('switches itself off when the ship can no longer turn', () => {
    for (const mode of ['go', 'stop', 'intercept', 'flyby', 'evade'] as const) {
      const ship = newShip(vec3(100, 0, 0))
      ship.nav.waypoint = vec3(0, 0, -40_000)
      ship.nav.autopilot = mode
      const motion: Motion = { position: vec3(0, 0, -9000), velocity: vec3(0, 0, 0), acceleration: vec3(0, 0, 0) }
      const target = view(ship, motion)
      runNavigation(ship, [], target)
      assert.equal(ship.nav.autopilot, mode)
      for (const gyro of componentsOf(ship, 'gyro')) gyro.integrity = 0
      runNavigation(ship, [], target)
      assert.equal(ship.nav.autopilot, 'off', mode)
      assert.ok(Number.isFinite(ship.nav.targetOrientation.w), mode)
    }
  })

  describe('with a change of plan on the way', () => {
    /** Sets out for a place, and changes something once `ready`. Returns the time from then on. */
    const change = (ready: (ship: Ship) => boolean, make: (ship: Ship) => void, first = vec3(0, 0, -25_000)) => {
      const ship = newShip()
      ship.nav.waypoint = first
      ship.nav.autopilot = 'go'
      while (!ready(ship)) {
        runNavigation(ship, [])
        stepShip(ship, DT, rng)
      }
      make(ship)
      let [changes, before] = [0, ship.nav.phase]
      const seconds = fly(ship, [], () => {
        if (ship.nav.phase !== before) changes++
        before = ship.nav.phase
      })
      const missM = distance(ship.position, ship.nav.waypoint)
      assert.ok(missM < 150, `${missM} m away`)
      return { seconds, changes }
    }
    const isBraking = (ship: Ship) => ship.nav.phase === 'braking' && ship.position.z < -16_000

    it('goes on at speed when it gets a waypoint further away while it brakes', () => {
      for (const further of [vec3(0, 0, -45_000), vec3(9000, 0, -40_000), vec3(0, 0, -29_000)]) {
        const go = (ship: Ship) => (ship.nav.waypoint = further)
        const { seconds } = change(isBraking, go)
        const fresh = change(isBraking, (ship) => {
          go(ship)
          ship.nav.phase = 'idle'
        })
        const text = `${seconds.toFixed(0)} s, and ${fresh.seconds.toFixed(0)} s for a ship that wasn't braking`
        assert.ok(seconds < fresh.seconds + 10, text)
      }
    })

    it('settles on a lower top speed at once', () => {
      for (const topSpeedMps of [150, 350, 500, 650]) {
        const isFast = (ship: Ship) => ship.position.z < -20_000
        const slower = (ship: Ship) => (ship.nav.settings.topSpeedMps = topSpeedMps)
        const { changes } = change(isFast, slower, vec3(0, 0, -60_000))
        assert.ok(changes <= 5, `changed its mind ${changes} times at ${topSpeedMps} m/s`)
      }
    })

    it('straightens out once for a new waypoint, not over and over', () => {
      for (const [aside, ahead] of [
        [60_000, -30_000],
        [40_000, -40_000],
        [30_000, -80_000],
        [60_000, 0],
        [20_000, -60_000],
      ]) {
        const isFast = (ship: Ship) => ship.position.z < -5000
        const { changes } = change(isFast, (ship) => (ship.nav.waypoint = vec3(aside, 0, ahead)))
        assert.ok(changes <= 8, `changed its mind ${changes} times on the way to ${aside}, ${ahead}`)
      }
    })
  })

  it('can simply bring the ship to a stop', () => {
    const ship = newShip(scale(normalize(vec3(1, 1, 1)), 250))
    ship.nav.autopilot = 'stop'
    const seconds = fly(ship)
    assert.ok(length(ship.velocity) < 0.5)
    assert.ok(seconds < 40, `took ${seconds} s`)
  })
})

describe('fuel on a long trip', () => {
  const tankUp = (ship: Ship, share: number) => {
    for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg = tank.spec.capacityKg * share
  }
  const trip = (ship: Ship, rangeM: number) => {
    ship.nav.waypoint = vec3(rangeM, 0, 0)
    ship.nav.autopilot = 'go'
    let fastest = 0
    const seconds = fly(ship, [], () => (fastest = Math.max(fastest, length(ship.velocity))))
    return { seconds, fastest }
  }

  it('leaves about half of it for the way back', () => {
    for (const share of [1, 0.3]) {
      const ship = newShip()
      tankUp(ship, share)
      const before = deltaVLeft(ship)
      trip(ship, 400_000)
      assert.ok(distance(ship.position, ship.nav.waypoint!) < 150, 'it got there')
      const left = deltaVLeft(ship) / before
      assert.ok(left > 0.4 && left < 0.62, `${left} left after starting with ${share}`)
    }
  })

  it('goes no faster than it can stop from, whatever the player asks for', () => {
    const ship = newShip()
    tankUp(ship, 0.4)
    ship.nav.settings = { ...ship.nav.settings, topSpeedMps: 5000 }
    trip(ship, 400_000)
    assert.ok(length(ship.velocity) < 1 && distance(ship.position, ship.nav.waypoint!) < 150)
  })

  it('uses the speed that the ship already has', () => {
    const ship = newShip(vec3(1500, 0, 0))
    const before = deltaVLeft(ship)
    const { fastest } = trip(ship, 400_000)
    assert.ok(fastest < 1600)
    assert.ok(before - deltaVLeft(ship) < 1800, 'it only had to slow down')
  })

  it('makes no difference to a short one', () => {
    const [full, plenty] = [1, 0.5].map((share) => {
      const ship = newShip()
      tankUp(ship, share)
      return trip(ship, 5000).seconds
    })
    assert.ok(plenty < full, 'the lighter ship is there first')
  })
})
