import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Rock } from '../../src/sim/belt.ts'
import { moveOn, type Motion } from '../../src/sim/math/motion.ts'
import { FORWARD, rotate } from '../../src/sim/math/quat.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, dot, length, normalize, scale, sub, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { createWorld } from '../../src/sim/world.ts'
import { planIntercept } from '../../src/sim/systems/intercept.ts'
import { runNavigation } from '../../src/sim/systems/navigation.ts'
import { closestTo } from '../../src/sim/systems/steering.ts'
import type { TargetView } from '../../src/sim/computer/target.ts'
import { DT, designate, duel, engage, patchUp, run } from './battlefield.ts'

const newShip = (velocity: Vec3 = vec3(0, 0, 0)) => {
  const ship = createShip({ id: 1, team: 0, number: 1, design: 'brawler', position: vec3(0, 0, 0) })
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
  locked: motion !== null,
  lock: null,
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
  const chase = (ship: Ship, start: Motion, seconds: number, rocks: Rock[] = [], each?: (them: Motion) => void) => {
    let them = start
    ship.nav.autopilot = 'intercept'
    for (let i = 0; i < seconds * 20; i++) {
      them = moveOn(them, 0.05)
      runNavigation(ship, rocks, view(ship, them))
      stepShip(ship, 0.05, rng)
      each?.(them)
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
    const rock: Rock = { id: 1, position: vec3(3000, 200, -22_000), radiusM: 2000, seed: 3 }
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
})

describe('the autopilot in a fight', () => {
  it('lets the guns fire and turns on the lock radar by itself, once it is near enough', () => {
    for (const mode of ['intercept', 'flyby'] as const) {
      const { world, me, them } = duel(25_000)
      world.ships.push(createShip({ id: 3, team: 1, number: 2, design: 'brawler', position: vec3(0, 0, 60_000) }))
      designate(world, me, them)
      assert.ok(applyCommand(world, 0, { type: 'autopilot', shipId: me.id, mode }))
      assert.deepEqual(me.weaponsFree, { autocannon: true, ciws: true })
      run(world, 5)
      assert.equal(componentsOf(me, 'lockRadar')[0].state.on, false, 'it would give the ship away for nothing')
      run(world, 150)
      assert.ok(them.destroyed, `${mode}: the target is still there`)
      assert.equal(me.destroyed, false)
    }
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
    const rock: Rock = { id: 1, position: vec3(100, 0, -30_000), radiusM: 2000, seed: 3 }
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
      const rock: Rock = { id: 1, position: vec3(0, 0, -15_000), radiusM, seed: 3 }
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
      const rock: Rock = { id: 1, position: vec3(50, 0, -25_000), radiusM, seed: 3 }
      const ship = newShip()
      const pastM = overshoot(ship, vec3(0, 0, -25_000 + closestTo(rock) + 5), [rock])
      assert.ok(pastM < 50, `${pastM} m past, in front of a ${radiusM} m rock`)
      assert.ok(distance(ship.position, ship.nav.waypoint!) < 150)
    }
  })

  it('moves the waypoint clear of a rock that is only found on the way', () => {
    const rock: Rock = { id: 1, position: vec3(300, 0, -21_000), radiusM: 1000, seed: 3 }
    const ship = newShip()
    ship.nav.waypoint = vec3(0, 0, -20_000)
    ship.nav.autopilot = 'go'
    fly(ship, [], () => {
      if (ship.position.z < -7000) ship.nav.autopilot = 'off'
    })
    ship.nav.autopilot = 'go'
    let furthest = 0
    fly(ship, [rock], () => (furthest = Math.min(furthest, ship.position.z)))
    assert.ok(distance(ship.nav.waypoint, rock.position) >= closestTo(rock))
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
        const rock: Rock = { id: 1, position: vec3(0, 0, -25_000 + beforeM), radiusM: 500, seed: 3 }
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
      const { rocks } = createWorld(seed)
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

  it('can simply bring the ship to a stop', () => {
    const ship = newShip(scale(normalize(vec3(1, 1, 1)), 250))
    ship.nav.autopilot = 'stop'
    const seconds = fly(ship)
    assert.ok(length(ship.velocity) < 0.5)
    assert.ok(seconds < 40, `took ${seconds} s`)
  })
})
