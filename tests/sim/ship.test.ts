import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { performance } from '../../src/sim/components/condition.ts'
import { FORWARD, fromAxisAngle, rotate, toRotationVector, multiply, conjugate, UP } from '../../src/sim/math/quat.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { length, normalize, vec3 } from '../../src/sim/math/vec3.ts'
import { type Component, componentsOf, createShip, findComponent, massOf, type Ship } from '../../src/sim/ship.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { infraredSignature } from '../../src/sim/systems/heat.ts'
import type { ComponentKind } from '../../src/sim/components/kinds.ts'

const G = 9.80665
const DT = 0.05
const rng = createRng(1)

const newShip = () => createShip({ id: 1, team: 0, number: 1, design: 'brawler', position: vec3(0, 0, 0) })
const run = (ship: Ship, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepShip(ship, DT, rng)
    each?.()
  }
}
const part = <K extends ComponentKind>(ship: Ship, kind: K, slot: string) => {
  const found = findComponent(ship, slot)
  assert.equal(found?.kind, kind)
  return found as Component<K>
}
const turnOn = (ship: Ship, ...numbers: number[]) => {
  for (const n of numbers) part(ship, 'thruster', `thruster-${n}`).state.on = true
}
const near = (actual: number, expected: number, tolerance: number, what = 'value') =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} is not within ${tolerance} of ${expected}`)

describe('thrusters', () => {
  it('each give half a g, along the nose', () => {
    const ship = newShip()
    turnOn(ship, 1)
    run(ship, 10)
    near(ship.velocity.z, -0.5 * G * 10, 0.5, 'speed along the nose')
    near(Math.hypot(ship.velocity.x, ship.velocity.y), 0, 1e-6, 'sideways speed')
  })

  it('still give half a g each when most of the propellant is gone', () => {
    const ship = newShip()
    for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg = 2000
    turnOn(ship, 1, 2, 3, 4)
    run(ship, 1)
    near(length(ship.velocity), 2 * G, 0.1, 'speed after one second at 2 g')
  })

  it('never run out of propellant, however long they burn', () => {
    const ship = newShip()
    near(massOf(ship), 120_000, 1)
    turnOn(ship, 1, 2, 3, 4)
    run(ship, 600)
    near(length(ship.velocity), 2 * G * 600, 5, 'speed after ten minutes at 2 g')
    near(massOf(ship), 120_000, 1)
  })

  it('stop when their own tank has leaked dry, while the others carry on', () => {
    const ship = newShip()
    part(ship, 'tank', 'tank-1').state.propellantKg = 0
    turnOn(ship, 1, 2)
    run(ship, 1)
    near(length(ship.velocity), 0.5 * G, 0.05, 'speed from one working thruster')
  })
})

describe('turning', () => {
  const headingError = (ship: Ship) =>
    length(toRotationVector(multiply(ship.nav.targetOrientation, conjugate(ship.orientation))))

  it('swings a ship round to face where it was told, and stops there', () => {
    const ship = newShip()
    ship.nav.targetOrientation = fromAxisAngle(UP, Math.PI * 0.99)
    let worstAfterArrival = 0
    let arrivedAt = 0
    let t = 0
    run(ship, 60, () => {
      t += DT
      if (!arrivedAt && headingError(ship) < 0.01) arrivedAt = t
      else if (arrivedAt) worstAfterArrival = Math.max(worstAfterArrival, headingError(ship))
    })
    assert.ok(arrivedAt > 5 && arrivedAt < 30, `took ${arrivedAt} s`)
    assert.ok(worstAfterArrival < 0.02, `overshot by ${worstAfterArrival} rad`)
    near(rotate(ship.orientation, FORWARD).z, 1, 0.01, 'nose direction')
  })

  // The tanks are close to the balance point, so emptying them helps a little rather than a lot.
  it('is a little quicker for a light ship than a full one', () => {
    const timeToTurn = (propellantKg: number) => {
      const ship = newShip()
      for (const tank of componentsOf(ship, 'tank')) tank.state.propellantKg = propellantKg
      ship.nav.targetOrientation = fromAxisAngle(UP, 0.5)
      let t = 0
      while (headingError(ship) > 0.01 && t < 100) {
        stepShip(ship, DT, rng)
        t += DT
      }
      return t
    }
    assert.ok(timeToTurn(1000) < timeToTurn(20_000) * 0.97)
  })

  it('is impossible once the gyros are destroyed', () => {
    const ship = newShip()
    part(ship, 'gyro', 'gyro').integrity = 0
    ship.nav.targetOrientation = fromAxisAngle(UP, 1)
    run(ship, 10)
    near(headingError(ship), 1, 1e-6)
  })
})

describe('power', () => {
  it('goes mostly to the radars and the camera, then to the pumps, and not at all to the radiators', () => {
    const ship = newShip()
    part(ship, 'radar', 'radar').state.transmitting = true
    part(ship, 'lockRadar', 'lock-radar').state.on = true
    run(ship, 0.1)
    const inOrder = [...ship.components].sort((a, b) => b.powerUsedW - a.powerUsedW).map(({ slot }) => slot)
    assert.deepEqual(inOrder.slice(0, 3), ['radar', 'lock-radar', 'infrared'])
    assert.ok(part(ship, 'coolant', 'coolant-1').powerUsedW > 0, 'a pump needs power')
    for (const radiator of componentsOf(ship, 'radiator')) assert.equal(radiator.powerUsedW, 0)
  })

  it('sheds the radar before the computer when the reactor is off', () => {
    const ship = newShip()
    part(ship, 'reactor', 'reactor').enabled = false
    part(ship, 'battery', 'battery').state.chargeJ = 0
    run(ship, 0.1)
    assert.equal(part(ship, 'radar', 'radar').energized, false)
    assert.equal(part(ship, 'computer', 'computer').energized, false)

    // Enough battery for everything at first. It must run the essentials even while draining.
    part(ship, 'battery', 'battery').state.chargeJ = 5e6
    part(ship, 'radar', 'radar').state.transmitting = true
    run(ship, 0.1)
    assert.equal(part(ship, 'computer', 'computer').energized, true)
  })

  it('gives scarce power to the most important systems first', () => {
    const ship = newShip()
    const reactor = part(ship, 'reactor', 'reactor')
    part(ship, 'battery', 'battery').integrity = 0
    part(ship, 'radar', 'radar').state.transmitting = true
    // A badly damaged reactor cannot feed the radar, but can feed the computer.
    reactor.integrity = 0.001
    reactor.faults.push('jammed-control-rods', 'jammed-control-rods', 'jammed-control-rods')
    run(ship, 0.1)
    assert.equal(part(ship, 'computer', 'computer').energized, true)
    assert.equal(part(ship, 'radar', 'radar').energized, false)
  })

  it('takes nothing for a component that is switched off', () => {
    const ship = newShip()
    run(ship, 0.1)
    const before = ship.power.usedW
    part(ship, 'infrared', 'infrared').enabled = false
    run(ship, 0.1)
    near(before - ship.power.usedW, part(ship, 'infrared', 'infrared').spec.power.drawW, 1, 'watts saved')
    assert.equal(performance(part(ship, 'infrared', 'infrared')), 0)
  })
})

describe('heat', () => {
  it('starts steady: a ship left alone does not drift in temperature', () => {
    const ship = newShip()
    const before = ship.components.map((component) => component.temperatureK)
    run(ship, 300)
    ship.components.forEach((component, i) => near(component.temperatureK, before[i], 1, component.slot))
  })

  it('makes a transmitting ship far brighter in infrared than a quiet one', () => {
    const ship = newShip()
    const quiet = infraredSignature(ship, vec3(1, 0, 0))
    part(ship, 'radar', 'radar').state.transmitting = true
    run(ship, 240)
    const loud = infraredSignature(ship, vec3(1, 0, 0))
    assert.ok(loud > quiet * 5, `${loud} W against ${quiet} W`)
  })

  it('shows burning thrusters from behind and from the side, and nothing of them from ahead', () => {
    const ship = newShip()
    const ahead = vec3(0, 0, -1)
    const oneSideAhead = normalize(vec3(1, 0, -1))
    const cold = [ahead, oneSideAhead].map((direction) => infraredSignature(ship, direction))
    turnOn(ship, 1, 2, 3, 4)
    run(ship, 5)
    const side = infraredSignature(ship, vec3(1, 0, 0))
    const rear = infraredSignature(ship, vec3(0, 0, 1))
    const front = [ahead, oneSideAhead].map((direction) => infraredSignature(ship, direction))
    front.forEach((watts, i) => near(watts, cold[i], cold[i] * 0.02, 'watts seen from ahead'))
    assert.ok(rear > side * 4 && side > front[0] * 100, `front ${front}, side ${side}, rear ${rear}`)
  })

  it('keeps nozzles glowing for a while after the thrusters stop', () => {
    const ship = newShip()
    const rear = vec3(0, 0, 1)
    const cold = infraredSignature(ship, rear)
    turnOn(ship, 1, 2, 3, 4)
    run(ship, 60)
    for (const thruster of componentsOf(ship, 'thruster')) thruster.state.on = false
    run(ship, 5)
    const justStopped = infraredSignature(ship, rear)
    run(ship, 180)
    const later = infraredSignature(ship, rear)
    assert.ok(justStopped > cold * 20, `just stopped ${justStopped} W, cold ${cold} W`)
    assert.ok(later < justStopped / 5, `three minutes later ${later} W`)
  })

  it('hides heat when the radiators are stowed, at the price of a rising temperature', () => {
    const ship = newShip()
    const water = part(ship, 'coolant', 'coolant-1')
    const before = water.temperatureK
    const shownBefore = infraredSignature(ship, vec3(1, 0, 0))
    for (const radiator of componentsOf(ship, 'radiator')) radiator.state.deployed = false
    run(ship, 180)
    assert.ok(infraredSignature(ship, vec3(1, 0, 0)) < shownBefore / 2)
    assert.ok(water.temperatureK > before + 15, `coolant only rose from ${before} to ${water.temperatureK} K`)
  })

  it('ruins a component that stays too hot', () => {
    const ship = newShip()
    const radar = part(ship, 'radar', 'radar')
    radar.temperatureK = radar.spec.heat.maxTempK * 1.1
    const efficiency = performance(radar)
    run(ship, 2)
    assert.ok(efficiency < 1)
    assert.ok(radar.integrity < 1)
  })
})
