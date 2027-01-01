import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { nextRound, stepTrip, tripText } from '../../src/client/panels/trip.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { createShip, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { planTrip } from '../../src/sim/systems/trip.ts'

const newShip = (km = 90): Ship => {
  const ship = createShip({ id: 1, team: 0, number: 1, design: BRAWLER, position: vec3(0, 0, 0) })
  ship.nav.waypoint = vec3(0, 0, -1000 * km)
  return ship
}
const planOf = (ship: Ship) => planTrip(ship, ship.nav.waypoint!)!
/** Presses a key a number of times, and gives back the plan after each. */
const press = (ship: Ship, what: 'speed' | 'time' | 'deltaV', by: 1 | -1, times: number) =>
  Array.from({ length: times }, () => {
    const speed = stepTrip(ship, what, by)
    if (speed !== null) ship.nav.settings.topSpeedMps = speed
    return { ...planOf(ship), changed: speed !== null }
  })

describe('round numbers', () => {
  const tens = () => 10

  it('are the next ones up and down', () => {
    assert.deepEqual([nextRound(43, 1, tens), nextRound(43, -1, tens)], [50, 40])
    assert.deepEqual([nextRound(50, 1, tens), nextRound(50, -1, tens)], [60, 40])
  })

  it('are not the one that is on the screen already', () => {
    assert.deepEqual([nextRound(49.8, 1, tens), nextRound(50.2, -1, tens)], [60, 40])
  })

  it('come in small steps for small numbers, whichever way you get there', () => {
    const size = (value: number) => (value < 100 ? 10 : 50)
    assert.deepEqual([nextRound(100, 1, size), nextRound(100, -1, size)], [150, 90])
  })
})

describe('the settings of a trip', () => {
  it('follow from each other: less time is more speed and more delta-v', () => {
    const ship = newShip()
    const first = planOf(ship)
    const [slower, slowest] = press(ship, 'time', 1, 2)
    assert.ok(slower.seconds > first.seconds && slowest.seconds > slower.seconds)
    assert.ok(slowest.speedMps < slower.speedMps && slower.speedMps < first.speedMps)
    assert.ok(slowest.deltaVMps < slower.deltaVMps && slower.deltaVMps < first.deltaVMps)
    const [faster] = press(ship, 'time', -1, 1)
    assert.ok(Math.abs(faster.seconds - slower.seconds) < 1, 'and back again')
  })

  it('go in round steps', () => {
    const ship = newShip()
    for (const { seconds } of press(ship, 'time', 1, 6)) assert.ok(Math.abs((seconds % 10) - 5) > 4, `${seconds} s`)
    for (const { deltaVMps } of press(ship, 'deltaV', -1, 4))
      assert.ok(Math.abs((deltaVMps % 50) - 25) > 22, `${deltaVMps} m/s`)
    const [{ speedMps }] = press(ship, 'speed', 1, 1)
    assert.ok(Math.abs(speedMps - Math.round(speedMps / 50) * 50) < 1, `${speedMps} m/s`)
  })

  it('go beyond what the ship would choose by itself, but not beyond what it can do', () => {
    const ship = newShip(300)
    const first = planOf(ship)
    const steps = press(ship, 'time', -1, 60)
    const last = steps.at(-1)!
    assert.ok(last.seconds < first.seconds - 30 && last.deltaVMps > first.deltaVMps + 300)
    assert.equal(last.changed, false, 'the key does nothing any more')
    assert.equal(stepTrip(ship, 'speed', 1), null)
    assert.equal(stepTrip(ship, 'deltaV', 1), null)
    assert.notEqual(stepTrip(ship, 'time', 1), null)
  })

  it('stop at the slowest speed too', () => {
    const ship = newShip(2)
    const last = press(ship, 'deltaV', -1, 40).at(-1)!
    assert.equal(last.changed, false)
    assert.ok(last.speedMps > 9.9 && last.speedMps < 11)
  })

  it('mean nothing without a waypoint', () => {
    const ship = newShip()
    ship.nav.waypoint = null
    assert.equal(stepTrip(ship, 'time', 1), null)
  })
})

describe('the way to the waypoint', () => {
  it('says how far it is, and how long the autopilot needs for it', () => {
    const ship = newShip()
    const text = tripText(ship, ship.nav.waypoint!)
    assert.match(text, /^90\.0 KM {2}0[23]:\d\d$/)
    for (const component of ship.components) if (component.kind === 'gyro') component.integrity = 0
    assert.equal(tripText(ship, ship.nav.waypoint!), '90.0 KM')
  })
})
