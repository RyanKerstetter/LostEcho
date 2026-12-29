import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { performance } from '../../src/sim/components/condition.ts'
import type { FaultId } from '../../src/sim/components/faults.ts'
import { getPartOfKind } from '../../src/sim/components/parts.ts'
import { applyCrash, applyHit, type Hit } from '../../src/sim/damage/hits.ts'
import { createRng, type Rng } from '../../src/sim/math/rng.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { type Component, createShip, findComponent, type Ship } from '../../src/sim/ship.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { heatFlow } from '../../src/sim/systems/heat.ts'

const newShip = () => createShip({ id: 1, team: 0, number: 1, design: 'brawler', position: vec3(0, 0, 0) })
const part = (ship: Ship, slot: string): Component => {
  const found = findComponent(ship, slot)
  assert.ok(found, `no slot ${slot}`)
  return found
}
const run = (ship: Ship, seconds: number) => {
  const rng = createRng(9)
  for (let i = 0; i < seconds * 20; i++) stepShip(ship, 0.05, rng)
}
const giveFault = (ship: Ship, slot: string, id: FaultId) => part(ship, slot).faults.push(id)

// A weak shell, which the front armour can just stop.
const shell = (from: Hit['from'], direction: Hit['direction']): Hit => ({
  from,
  direction,
  energyJ: 0.8e6,
  burstJ: 0,
  penetrationMm: 25,
})
/** One autocannon shell aimed somewhere at the ship from one side, as the guns fire it. */
const autocannonHit = (rng: Rng, side: 'front' | 'side'): Hit => {
  const { roundKg, muzzleVelocityMps, burstJ, penetrationMm } = getPartOfKind('autocannon-40', 'autocannon')
  const [across, up] = [rng.range(-3, 3), rng.range(-3, 3)]
  return {
    from: side === 'front' ? vec3(across, up, -100) : vec3(-100, up, rng.range(-13, 13)),
    direction: side === 'front' ? vec3(0, 0, 1) : vec3(1, 0, 0),
    energyJ: 0.5 * roundKg * muzzleVelocityMps ** 2,
    burstJ,
    penetrationMm,
  }
}

describe('hits', () => {
  it('are stopped by the thick front armour but not by the thin sides', () => {
    const rng = createRng(1)
    const front = newShip()
    assert.equal(applyHit(front, shell(vec3(1, -2.2, -50), vec3(0, 0, 1)), rng).outcome, 'stopped')
    assert.equal(part(front, 'computer').integrity, 1)

    const side = newShip()
    assert.equal(applyHit(side, shell(vec3(-50, 0, -7.2), vec3(1, 0, 0)), rng).outcome, 'penetrated')
    assert.ok(part(side, 'computer').integrity < 1)
  })

  it('burst just behind where they went in, and hurt what is near that place', () => {
    const ship = newShip()
    // It goes in low on the left, beside the reactor, on a line that touches nothing but the skin.
    const hit: Hit = {
      from: vec3(-50, -2.7, 5.3),
      direction: vec3(1, 0, 0),
      energyJ: 0.2e6,
      burstJ: 1.2e6,
      penetrationMm: 90,
    }
    const { damaged } = applyHit(ship, hit, createRng(5))
    const lost = (slot: string) => damaged.find((entry) => entry.slot === slot)?.lost ?? 0
    assert.ok(lost('tank-3') > 0.1, `the tank beside it lost ${lost('tank-3')}`)
    assert.ok(lost('tank-3') > lost('tank-2'), 'the far tank is hurt less')
    for (const slot of ['radar', 'computer', 'passive']) assert.equal(lost(slot), 0, `${slot} is far away`)
  })

  it('from an autocannon always go in, and break something almost every time', () => {
    const rng = createRng(21)
    for (const side of ['front', 'side'] as const) {
      let broke = 0
      for (let i = 0; i < 200; i++) {
        const { outcome, damaged } = applyHit(newShip(), autocannonHit(rng, side), rng)
        assert.ok(outcome === 'penetrated' || outcome === 'outer', outcome)
        if (damaged.some(({ slot, lost }) => slot !== 'hull' && lost > 0.3)) broke++
      }
      assert.ok(broke > 130, `from the ${side}, only ${broke} of 200 did real harm to a component`)
    }
  })

  it('finish a ship within a handful of autocannon shells', () => {
    const rng = createRng(22)
    for (const side of ['front', 'side'] as const) {
      const needed = Array.from({ length: 101 }, () => {
        const ship = newShip()
        let hits = 0
        while (!ship.destroyed) {
          applyHit(ship, autocannonHit(rng, side), rng)
          hits++
        }
        return hits
      }).sort((a, b) => a - b)
      assert.ok(needed[50] >= 3 && needed[50] <= 7, `typically ${needed[50]} hits from the ${side}`)
      assert.ok(needed[90] <= 12, `a tenth of the ships took more than ${needed[90]} hits from the ${side}`)
    }
  })

  it('hurt what is in their path, most of all the first thing they reach', () => {
    const ship = newShip()
    applyHit(ship, shell(vec3(-50, 1.5, 11.6), vec3(1, 0, 0)), createRng(2))
    const first = part(ship, 'thruster-1').integrity
    const second = part(ship, 'thruster-2').integrity
    assert.ok(first < second && second < 1, `${first} then ${second}`)
    assert.equal(part(ship, 'computer').integrity, 1, 'the far end of the ship is untouched')
  })

  it('glance off at a shallow angle', () => {
    const ship = newShip()
    const report = applyHit(ship, shell(vec3(-3.5, 0.5, -30), vec3(0.03, 0, 1)), createRng(3))
    // It clips the gun on the outside, or skips along the hull. Either way nothing inside is reached.
    assert.notEqual(report.outcome, 'penetrated')
    assert.equal(part(ship, 'reactor').integrity, 1)
  })

  it('can hit parts that stick out without touching the hull', () => {
    const ship = newShip()
    const report = applyHit(ship, shell(vec3(-8, 20, 6.8), vec3(0, -1, 0)), createRng(4))
    assert.ok(part(ship, 'radiator-1').integrity < 1)
    assert.equal(part(ship, 'hull').integrity, 1)
    assert.deepEqual(
      report.damaged.map((entry) => entry.slot),
      ['radiator-1'],
    )
  })

  it('tear up the hull once there is nothing left inside to stop them', () => {
    const throughTheTanks = shell(vec3(-50, 1.4, 2.8), vec3(1, 0, 0))
    const hullLost = (gutted: boolean) => {
      const ship = newShip()
      for (const slot of ['tank-1', 'tank-2']) if (gutted) part(ship, slot).integrity = 0
      const before = part(ship, 'hull').integrity
      applyHit(ship, throughTheTanks, createRng(12))
      return before - part(ship, 'hull').integrity
    }
    assert.ok(hullLost(true) > hullLost(false) * 2, `${hullLost(true)} gutted, ${hullLost(false)} whole`)
  })

  it('miss when the ship is not in the way', () => {
    const ship = newShip()
    assert.equal(applyHit(ship, shell(vec3(-50, 30, 0), vec3(1, 0, 0)), createRng(5)).outcome, 'missed')
    assert.ok(ship.components.every((component) => component.integrity === 1))
  })
})

describe('destroyed components', () => {
  it('that hold propellant blow up and hurt their neighbours', () => {
    const damageNextTo = (propellantKg: number) => {
      const ship = newShip()
      const tank = part(ship, 'tank-1') as Component<'tank'>
      tank.state.propellantKg = propellantKg
      tank.integrity = 0.01
      applyHit(ship, { ...shell(vec3(-50, 1.4, 2.8), vec3(1, 0, 0)), energyJ: 0.3e6 }, createRng(6))
      assert.equal(tank.integrity, 0)
      return 1 - part(ship, 'tank-3').integrity
    }
    assert.ok(damageNextTo(20_000) > damageNextTo(0) + 0.1)
  })

  it('end the ship when it is the reactor, but not when it is the computer: nobody is on board', () => {
    for (const [slot, z] of [
      ['reactor', 7.4],
      ['computer', -7.2],
    ] as const) {
      const ship = newShip()
      part(ship, slot).integrity = 0.001
      applyHit(ship, shell(vec3(-50, 0.8, z), vec3(1, 0, 0)), createRng(7))
      assert.equal(part(ship, slot).integrity, 0)
      assert.equal(ship.destroyed, slot === 'reactor')
    }
  })
})

describe('faults', () => {
  it('come from hits, and make a component work worse', () => {
    const ship = newShip()
    const rng = createRng(8)
    applyHit(ship, { ...shell(vec3(-50, 0.4, -12), vec3(1, 0, 0)), energyJ: 0.5e6 }, rng)
    const radar = part(ship, 'radar')
    assert.ok(radar.faults.length > 0)
    assert.ok(performance(radar) > 0 && performance(radar) < 0.7)
  })

  it('drain a leaking tank', () => {
    const ship = newShip()
    giveFault(ship, 'tank-2', 'slow-leak')
    run(ship, 10)
    const tank = part(ship, 'tank-2') as Component<'tank'>
    assert.ok(Math.abs(tank.state.propellantKg - (20_000 - 250)) < 2, `${tank.state.propellantKg} kg left`)
  })

  it('can jam a thruster on when nobody asked for it', () => {
    const ship = newShip()
    giveFault(ship, 'thruster-1', 'valve-stuck-open')
    run(ship, 2)
    assert.ok(ship.velocity.z < -9)
  })

  it('can short-circuit a component, which wastes power as heat until it is switched off', () => {
    const ship = newShip()
    run(ship, 1)
    const before = ship.power.usedW
    giveFault(ship, 'infrared', 'short-circuit')
    run(ship, 1)
    assert.ok(ship.power.usedW > before + 5000, `${ship.power.usedW} W after ${before} W`)
    part(ship, 'infrared').enabled = false
    run(ship, 1)
    assert.ok(ship.power.usedW < before)
    assert.equal(heatFlow(ship, part(ship, 'infrared')).madeW, 0)
  })

  it('can burn a component until it is gone', () => {
    const ship = newShip()
    giveFault(ship, 'battery', 'burning-cells')
    run(ship, 200)
    assert.equal(part(ship, 'battery').integrity, 0)
  })
})

describe('damage', () => {
  it('stays: nobody repairs anything during a match', () => {
    const ship = newShip()
    part(ship, 'radar').integrity = 0.4
    giveFault(ship, 'radar', 'dead-elements')
    giveFault(ship, 'autocannon-1', 'jammed-feed')
    run(ship, 600)
    assert.equal(part(ship, 'radar').integrity, 0.4)
    assert.deepEqual(part(ship, 'radar').faults, ['dead-elements'])
    assert.deepEqual(part(ship, 'autocannon-1').faults, ['jammed-feed'])
  })
})

describe('crashes', () => {
  it('do nothing at a crawl, hurt at 10 m/s and destroy at 100 m/s', () => {
    const crashAt = (speed: number) => {
      const ship = newShip()
      applyCrash(ship, speed, vec3(0, 0, -1), createRng(10))
      return ship
    }
    assert.equal(part(crashAt(1), 'hull').integrity, 1)
    const hard = crashAt(10)
    assert.ok(part(hard, 'hull').integrity < 1 && !hard.destroyed)
    assert.equal(crashAt(100).destroyed, true)
  })
})
