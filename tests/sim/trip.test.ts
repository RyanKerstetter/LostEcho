import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Rock } from '../../src/sim/belt.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { runNavigation } from '../../src/sim/systems/navigation.ts'
import { closestTo } from '../../src/sim/systems/steering.ts'
import { deltaVLeft } from '../../src/sim/systems/thrusters.ts'
import { planTrip, speedFor, type TripPlan } from '../../src/sim/systems/trip.ts'
import { createWorld } from '../../src/sim/world.ts'
import { DT, rocksOf } from './battlefield.ts'

const rng = createRng(1)
const newShip = (velocity: Vec3 = vec3(0, 0, 0), fuelShare = 1): Ship => {
  const ship = createShip({ id: 1, team: 0, number: 1, design: BRAWLER, position: vec3(0, 0, 0) })
  ship.velocity = velocity
  for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg *= fuelShare
  return ship
}
const planFor = (ship: Ship): TripPlan => {
  const plan = planTrip(ship, ship.nav.waypoint!)
  assert.ok(plan, 'there is a plan')
  return plan
}
/** Lets the autopilot fly there, and gives back what that really took. `each` runs after every tick. */
const fly = (ship: Ship, rocks: Rock[] = [], each?: (seconds: number, spentMps: number) => void) => {
  const before = deltaVLeft(ship)
  let seconds = 0
  ship.nav.autopilot = 'go'
  while (ship.nav.autopilot === 'go' && seconds < 4000) {
    runNavigation(ship, rocks)
    stepShip(ship, DT, rng)
    seconds += DT
    each?.(seconds, before - deltaVLeft(ship))
  }
  return { seconds, deltaVMps: before - deltaVLeft(ship) }
}
/** What is wrong with a plan, as a line of text, or nothing if it was close enough. */
const compare = (
  name: string,
  plan: TripPlan,
  real: { seconds: number; deltaVMps: number },
  share = 0.05,
): string[] => {
  const isClose = (one: number, other: number, spare: number) => Math.abs(one - other) < share * other + spare
  if (isClose(plan.seconds, real.seconds, 4) && isClose(plan.deltaVMps, real.deltaVMps, 15)) return []
  const text = (trip: typeof real) => `${trip.seconds.toFixed(0)} s and ${trip.deltaVMps.toFixed(0)} m/s`
  return [`${name}: planned ${text(plan)}, took ${text(real)}`]
}

describe('the plan of a trip', () => {
  it('is about what the trip then takes, and costs', () => {
    const wrong: string[] = []
    for (const km of [1, 4, 20, 90, 300])
      for (const topSpeedMps of [null, 60, 250, 900])
        for (const stopAtWaypoint of [true, false]) {
          if (km === 300 && topSpeedMps === 60) continue
          const ship = newShip()
          ship.nav.waypoint = vec3(600 * km, 200 * km, -774 * km)
          Object.assign(ship.nav.settings, { topSpeedMps, stopAtWaypoint })
          const name = `${km} km at ${topSpeedMps}, ${stopAtWaypoint ? 'stopping' : 'flying through'}`
          wrong.push(...compare(name, planFor(ship), fly(ship)))
        }
    assert.deepEqual(wrong, [])
  })

  it('allows for the speed that the ship already has, and for how little fuel is left', () => {
    const wrong: string[] = []
    const ways: [string, Vec3][] = [
      ['towards it', vec3(0, 0, -300)],
      ['away from it', vec3(0, 0, 200)],
      ['sideways', vec3(200, 0, 0)],
      ['too fast to stop', vec3(0, 0, -700)],
    ]
    for (const [name, velocity] of ways)
      for (const topSpeedMps of [null, 150]) {
        const ship = newShip(velocity)
        ship.nav.waypoint = vec3(0, 0, -15_000)
        ship.nav.settings.topSpeedMps = topSpeedMps
        wrong.push(...compare(`${name} at ${topSpeedMps}`, planFor(ship), fly(ship), 0.1))
      }
    const thirsty = newShip(undefined, 0.2)
    thirsty.nav.waypoint = vec3(0, 0, -150_000)
    wrong.push(...compare('nearly empty', planFor(thirsty), fly(thirsty)))
    assert.deepEqual(wrong, [])
  })

  it('counts down on the way', () => {
    for (const topSpeedMps of [null, 300]) {
      const ship = newShip()
      ship.nav.waypoint = vec3(10_000, 0, -50_000)
      ship.nav.settings.topSpeedMps = topSpeedMps
      const first = planFor(ship)
      const wrong: string[] = []
      fly(ship, [], (seconds, spentMps) => {
        if (Math.round(seconds / DT) % 40 !== 0 || ship.nav.autopilot === 'off') return
        const left = planFor(ship)
        const whole = { ...left, seconds: seconds + left.seconds, deltaVMps: spentMps + left.deltaVMps }
        wrong.push(...compare(`after ${seconds.toFixed(0)} s, ${ship.nav.phase}`, whole, first))
      })
      assert.deepEqual(wrong, [])
    }
  })

  it('is nearly right when there are rocks in the way', () => {
    const wrong: string[] = []
    let trips = 0
    for (let seed = 1; seed <= 4; seed++) {
      const rocks = rocksOf(createWorld(seed))
      const random = createRng(seed)
      const clear = (): Vec3 => {
        for (;;) {
          const [x, y, z] = [random.next() - 0.5, random.next() - 0.5, random.next() - 0.5]
          const spot = vec3(x * 30_000, y * 3000, z * 30_000)
          if (rocks.every((rock) => distance(rock.position, spot) > closestTo(rock))) return spot
        }
      }
      const ship = newShip()
      ship.position = clear()
      for (let i = 0; i < 5; i++, trips++) {
        ship.nav.waypoint = clear()
        wrong.push(...compare(`belt ${seed}, trip ${i + 1}`, planFor(ship), fly(ship, rocks), 0.15))
      }
    }
    assert.ok(wrong.length <= trips / 10, wrong.join('\n'))
  })

  it('does not exist for a ship that cannot fly there', () => {
    const goal = vec3(0, 0, -20_000)
    assert.equal(planTrip(newShip(undefined, 0), goal), null)
    const stuck = newShip()
    for (const gyro of componentsOf(stuck, 'gyro')) gyro.integrity = 0
    assert.equal(planTrip(stuck, goal), null)
  })

  it('is over at the waypoint', () => {
    const { seconds, deltaVMps } = planTrip(newShip(), vec3(0, 0, -50))!
    assert.ok(seconds < 1 && deltaVMps < 1, `${seconds} s, ${deltaVMps} m/s`)
  })
})

describe('the speed for a trip', () => {
  const goal = vec3(0, 0, -90_000)
  const at = (ship: Ship, topSpeedMps: number | null) => planTrip(ship, goal, topSpeedMps)!

  it('follows from the time it may take', () => {
    const ship = newShip()
    for (const seconds of [200, 300, 600, 1500]) {
      const plan = at(ship, speedFor(ship, goal, { seconds }))
      assert.ok(Math.abs(plan.seconds - seconds) < 1, `${plan.seconds} s`)
    }
  })

  it('follows from the delta-v it may cost', () => {
    const ship = newShip()
    for (const deltaVMps of [100, 400, 1000, 1500]) {
      const plan = at(ship, speedFor(ship, goal, { deltaVMps }))
      assert.ok(Math.abs(plan.deltaVMps - deltaVMps) < 2, `${plan.deltaVMps} m/s`)
    }
  })

  it('is as near as the ship can get to it', () => {
    const ship = newShip()
    const fastest = at(ship, 10_000)
    assert.ok(at(ship, speedFor(ship, goal, { seconds: 1 })).seconds < fastest.seconds + 1)
    assert.ok(at(ship, speedFor(ship, goal, { deltaVMps: 1e5 })).deltaVMps > fastest.deltaVMps - 2)
    assert.ok(speedFor(ship, goal, { deltaVMps: 0 }) >= 10, 'the slowest that the autopilot can be told to go')
    assert.ok(fastest.seconds < at(ship, null).seconds, 'by itself it saves fuel')
  })
})
