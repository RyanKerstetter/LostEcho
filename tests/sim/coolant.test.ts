import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { performance } from '../../src/sim/components/condition.ts'
import { applyHit } from '../../src/sim/damage/hits.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { type Component, componentsOf, createShip, findComponent, massOf, type Ship } from '../../src/sim/ship.ts'
import type { CoolantLine } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER, BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { stepShip } from '../../src/sim/stepShip.ts'
import { isLeaking, isOpen, pipeFor, turnValve } from '../../src/sim/systems/coolant.ts'
import { heatFlow, infraredSignature } from '../../src/sim/systems/heat.ts'
import { duel } from './battlefield.ts'

const DT = 0.05
const newShip = (design = BRAWLER) => createShip({ id: 1, team: 0, number: 1, design, position: vec3(0, 0, 0) })
/** A brawler with other coolant lines. */
const withLines = (change: (line: CoolantLine) => Partial<CoolantLine>) => {
  const { config } = BRAWLER_PLANS
  const lines = config.lines.map((line) => ({ ...line, ...change(line) }))
  return newShip(buildDesign({ ...BRAWLER_PLANS, config: { ...config, lines } }))
}
const never = { onLeak: false, onLowWater: false, onHotWater: false }
/** A brawler whose regulators do nothing by themselves. */
const byHand = () => withLines(() => ({ shuts: never }))
const lineOf = (ship: Ship, slot: string): CoolantLine => {
  const [line] = part(ship, slot).lines
  assert.ok(line, `${slot} is on no line`)
  return line
}
/** Breaks the pipe of a component in the line that cools it. */
const breakPipe = (ship: Ship, slot: string) => {
  const component = part(ship, slot)
  component.faults.push('coolant-leak')
  component.leaksFrom = lineOf(ship, slot).id
}
const full = (ship: Ship, slot: string) => tank(ship, slot).state.waterKg === tank(ship, slot).spec.capacityKg
const part = (ship: Ship, slot: string): Component => {
  const found = findComponent(ship, slot)
  assert.ok(found, `no slot ${slot}`)
  return found
}
const tank = (ship: Ship, slot: string): Component<'coolant'> => {
  const found = part(ship, slot)
  assert.equal(found.kind, 'coolant')
  return found as Component<'coolant'>
}
const run = (ship: Ship, seconds: number, each?: () => void) => {
  const rng = createRng(3)
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepShip(ship, DT, rng)
    each?.()
  }
}
const drain = (ship: Ship, ...slots: string[]) => {
  for (const slot of slots) tank(ship, slot).state.waterKg = 0
}
const transmit = (ship: Ship) => {
  for (const radar of componentsOf(ship, 'radar')) radar.state.transmitting = true
}

describe('the coolant', () => {
  it('takes heat from each component at that component’s own rate', () => {
    const ship = newShip()
    const water = tank(ship, 'coolant-1')
    for (const slot of ['reactor', 'radar', 'autocannon-1']) {
      const component = part(ship, slot)
      component.temperatureK = water.temperatureK + 10
      const expected = component.spec.heat.coolantLinkWPerK * 10
      assert.ok(expected > 0, `${slot} is not cooled at all`)
      assert.ok(Math.abs(heatFlow(ship, component).toCoolantW - expected) < expected * 1e-6, slot)
    }
  })

  it('carries that heat to the radiators, which keeps every component within its limit', () => {
    const ship = newShip()
    transmit(ship)
    run(ship, 900)
    for (const component of ship.components) {
      assert.ok(component.temperatureK < component.spec.heat.maxTempK, `${component.slot} ${component.temperatureK} K`)
    }
    assert.equal(tank(ship, 'coolant-1').state.waterKg, tank(ship, 'coolant-1').spec.capacityKg, 'no water boiled away')
  })

  it('is part of the ship’s weight', () => {
    const ship = newShip()
    const full = massOf(ship)
    const { waterKg } = tank(ship, 'coolant-1').state
    drain(ship, 'coolant-1')
    assert.ok(Math.abs(full - massOf(ship) - waterKg) < 1e-6)
  })

  it('works as a heat battery, even with no radiators in the loop', () => {
    const ship = newShip()
    for (const radiator of componentsOf(ship, 'radiator')) radiator.lines = []
    const water = tank(ship, 'coolant-1')
    const before = water.temperatureK
    transmit(ship)
    let storedJ = 0
    run(ship, 60, () => {
      for (const component of ship.components)
        if (pipeFor(ship, component)?.tank === water) storedJ += heatFlow(ship, component).toCoolantW * DT
    })
    // Water takes 4186 J to warm one kilogram by one kelvin.
    const expected = storedJ / (water.state.waterKg * 4186)
    const rose = water.temperatureK - before
    assert.ok(rose > 10, `only rose by ${rose} K`)
    assert.ok(Math.abs(rose - expected) < expected * 0.1, `rose by ${rose} K instead of about ${expected} K`)
  })

  it('boils off once it is too hot, and stays at that temperature until it is gone', () => {
    const ship = newShip()
    for (const radiator of componentsOf(ship, 'radiator')) radiator.state.deployed = false
    transmit(ship)
    const water = tank(ship, 'coolant-1')
    const full = water.state.waterKg
    while (water.state.waterKg === full) run(ship, 1)
    run(ship, 60)
    assert.ok(water.state.waterKg < full && water.state.waterKg > 0, `${water.state.waterKg} kg left`)
    assert.ok(Math.abs(water.temperatureK - water.spec.heat.maxTempK) < 1, `${water.temperatureK} K`)
  })
})

describe('losing the coolant', () => {
  it('heats a hard-working component until it works badly, then until it shuts itself down', () => {
    const ship = newShip()
    transmit(ship)
    run(ship, 1)
    drain(ship, 'coolant-1')
    const radar = part(ship, 'radar')
    const coolEnough = performance(radar)
    while (radar.temperatureK < radar.spec.heat.maxTempK * 1.1) run(ship, 1)
    assert.ok(performance(radar) < coolEnough * 0.8, 'it works less well when it is too hot')
    assert.equal(radar.enabled, true)
    run(ship, 120)
    assert.equal(radar.enabled, false)
    assert.equal(radar.tripped, true)
    assert.ok(radar.integrity > 0.9, `it saved itself with ${radar.integrity} left`)
  })

  it('does no harm to a component that is switched off in time', () => {
    const ship = newShip()
    transmit(ship)
    run(ship, 1)
    drain(ship, 'coolant-1')
    const radar = part(ship, 'radar')
    while (radar.temperatureK < radar.spec.heat.maxTempK - 5) run(ship, 0.1)
    radar.enabled = false
    run(ship, 300)
    assert.equal(radar.integrity, 1)
    assert.ok(radar.temperatureK < radar.spec.heat.maxTempK - 50, `still ${radar.temperatureK} K`)
  })

  it('leaves the reactor on its backup loop, which keeps it cool', () => {
    const ship = newShip()
    const reactor = part(ship, 'reactor')
    assert.equal(pipeFor(ship, reactor)?.tank.slot, 'coolant-1')
    drain(ship, 'coolant-1')
    assert.equal(pipeFor(ship, reactor)?.tank.slot, 'coolant-2')
    run(ship, 900)
    assert.ok(reactor.temperatureK < reactor.spec.heat.maxTempK - 100, `${reactor.temperatureK} K`)
    assert.equal(reactor.enabled, true)
  })

  it('overheats the reactor when the backup is gone too, unless enough is switched off', () => {
    const reactorAfter = (switchedOff: string[]) => {
      const ship = newShip()
      drain(ship, 'coolant-1', 'coolant-2')
      for (const slot of switchedOff) part(ship, slot).enabled = false
      run(ship, 900)
      return part(ship, 'reactor')
    }
    const careless = reactorAfter([])
    assert.ok(careless.tripped, 'the reactor should have shut itself down')
    assert.ok(careless.integrity > 0.5, `it shut itself down with ${careless.integrity} left`)
    const careful = reactorAfter(['radar', 'passive', 'infrared', 'coolant-1', 'coolant-2', 'gyro'])
    assert.equal(careful.tripped, false)
    assert.ok(careful.temperatureK < careful.spec.heat.maxTempK, `${careful.temperatureK} K`)
  })

  it('sends the heat into the hull instead, where it can be seen in infrared', () => {
    const hullGlow = (ship: Ship) => {
      for (const radiator of componentsOf(ship, 'radiator')) radiator.temperatureK = 3
      return infraredSignature(ship, vec3(0, 0, -1))
    }
    const cooled = newShip()
    const uncooled = newShip()
    drain(uncooled, 'coolant-1', 'coolant-2')
    run(cooled, 300)
    run(uncooled, 300)
    const [cold, warm] = [part(cooled, 'hull').temperatureK, part(uncooled, 'hull').temperatureK]
    assert.ok(warm > cold + 15, `hull at ${warm} K without coolant and ${cold} K with it`)
    const [dim, bright] = [hullGlow(cooled), hullGlow(uncooled)]
    assert.ok(bright > dim * 1.25, `glows ${bright} W without coolant and ${dim} W with it`)
  })
})

describe('coolant lines', () => {
  it('are used in the order the design lists them: a component uses the first that works', () => {
    const ship = newShip()
    const reactor = part(ship, 'reactor')
    const [main, backup] = reactor.lines
    assert.deepEqual([main.tank, backup.tank], ['coolant-1', 'coolant-2'])
    assert.equal(pipeFor(ship, reactor)?.line, main)
    drain(ship, 'coolant-1')
    assert.equal(pipeFor(ship, reactor)?.line, backup)
    drain(ship, 'coolant-2')
    assert.equal(pipeFor(ship, reactor), null)
  })

  it('stop when the pump has no power', () => {
    const ship = newShip()
    part(ship, 'coolant-1').enabled = false
    run(ship, 0.1)
    assert.equal(pipeFor(ship, part(ship, 'radar')), null)
    assert.equal(pipeFor(ship, part(ship, 'reactor'))?.tank.slot, 'coolant-2')
  })

  it('cool everything on a brawler, and the reactor and radiators have a backup', () => {
    const ship = newShip()
    for (const component of ship.components) {
      if (component.spec.heat.coolantLinkWPerK === 0 || component.kind === 'coolant') continue
      assert.equal(pipeFor(ship, component)?.tank.slot, 'coolant-1', component.slot)
    }
    for (const slot of ['reactor', 'radiator-1', 'radiator-2'])
      assert.deepEqual(
        part(ship, slot).lines.map(({ tank }) => tank),
        ['coolant-1', 'coolant-2'],
      )
  })

  it('can be shut by their regulator, which cuts off everything on them and nothing else', () => {
    const ship = newShip()
    const sensors = lineOf(ship, 'radar')
    assert.ok(turnValve(ship, sensors.id, false))
    assert.equal(isOpen(ship, sensors), false)
    for (const slot of sensors.parts) assert.equal(pipeFor(ship, part(ship, slot)), null, slot)
    for (const slot of ['computer', 'reactor', 'ciws-1']) assert.ok(pipeFor(ship, part(ship, slot)), slot)
    assert.ok(turnValve(ship, sensors.id, true))
    assert.ok(pipeFor(ship, part(ship, 'radar')))
  })

  it('can be shut and opened by a player', () => {
    const { world, me, them } = duel(20_000)
    const { id } = lineOf(me, 'radar')
    assert.ok(applyCommand(world, 0, { type: 'valve', shipId: me.id, line: id, open: false }))
    assert.equal(isOpen(me, lineOf(me, 'radar')), false)
    assert.equal(isOpen(them, lineOf(them, 'radar')), true)
    assert.equal(applyCommand(world, 0, { type: 'valve', shipId: me.id, line: 'nonsense', open: false }), false)
    assert.equal(applyCommand(world, 1, { type: 'valve', shipId: me.id, line: id, open: true }), false)
  })

  it('leave a component to its backup when they are shut', () => {
    const ship = newShip()
    turnValve(ship, lineOf(ship, 'reactor').id, false)
    assert.equal(pipeFor(ship, part(ship, 'reactor'))?.tank.slot, 'coolant-2')
  })

  it('start as the design says', () => {
    const ship = withLines(({ parts }) => ({ open: !parts.includes('radar') }))
    assert.equal(pipeFor(ship, part(ship, 'radar')), null)
    assert.ok(pipeFor(ship, part(ship, 'computer')))
  })

  it('are always open without a regulator, and can’t be shut', () => {
    const ship = withLines(() => ({ valve: null, open: false }))
    const line = lineOf(ship, 'radar')
    assert.equal(isOpen(ship, line), true)
    assert.equal(turnValve(ship, line.id, false), false)
    assert.equal(isOpen(ship, line), true)
  })

  it('are dead once their regulator is destroyed', () => {
    const ship = newShip()
    const line = lineOf(ship, 'radar')
    part(ship, line.valve!.block).integrity = 0
    assert.equal(isOpen(ship, line), false)
    assert.equal(turnValve(ship, line.id, true), false)
  })

  it('stay as they are once their regulator is stuck', () => {
    const ship = newShip()
    const line = lineOf(ship, 'radar')
    part(ship, line.valve!.block).faults.push('stuck-valves')
    assert.equal(turnValve(ship, line.id, false), false)
    breakPipe(ship, 'radar')
    run(ship, 1)
    assert.equal(isOpen(ship, line), true)
  })
})

describe('coolant leaks', () => {
  it('drain the tank until the regulator is shut. Switching the component off doesn’t help', () => {
    const ship = byHand()
    const water = tank(ship, 'coolant-1')
    breakPipe(ship, 'radar')
    assert.equal(isLeaking(ship, lineOf(ship, 'radar')), true)
    part(ship, 'radar').enabled = false
    run(ship, 60)
    const afterLeak = water.state.waterKg
    assert.ok(afterLeak < water.spec.capacityKg - 5, `${afterLeak} kg left`)
    turnValve(ship, lineOf(ship, 'radar').id, false)
    run(ship, 60)
    assert.equal(water.state.waterKg, afterLeak)
    assert.ok(full(ship, 'coolant-2'))
  })

  it('go on when a component changes over to its backup, until its first line is shut', () => {
    const ship = byHand()
    breakPipe(ship, 'reactor')
    assert.equal(pipeFor(ship, part(ship, 'reactor'))?.tank.slot, 'coolant-2')
    run(ship, 60)
    assert.ok(!full(ship, 'coolant-1') && full(ship, 'coolant-2'))
  })

  it('stop while the pump is off', () => {
    const ship = byHand()
    breakPipe(ship, 'radar')
    part(ship, 'coolant-1').enabled = false
    run(ship, 60)
    assert.ok(full(ship, 'coolant-1'))
  })

  it('make a regulator shut its line by itself, if it is set to', () => {
    const ship = newShip()
    const line = lineOf(ship, 'radar')
    breakPipe(ship, 'radar')
    run(ship, 30)
    assert.equal(isOpen(ship, line), false)
    assert.ok(tank(ship, 'coolant-1').state.waterKg > tank(ship, 'coolant-1').spec.capacityKg - 1)
    assert.ok(pipeFor(ship, part(ship, 'computer')), 'the other lines go on')
  })

  it('are up to the player once they have opened the line again', () => {
    const ship = newShip()
    const line = lineOf(ship, 'radar')
    breakPipe(ship, 'radar')
    run(ship, 1)
    turnValve(ship, line.id, true)
    run(ship, 30)
    assert.equal(isOpen(ship, line), true)
    turnValve(ship, line.id, false)
    turnValve(ship, line.id, true)
    run(ship, 1)
    assert.equal(isOpen(ship, line), true, 'it was opened knowing about the leak')
  })

  it('can shut other lines when their tank runs low, to save what is left for the rest', () => {
    const ship = withLines(({ parts }) => ({ shuts: { ...never, onLowWater: parts.includes('radar') } }))
    tank(ship, 'coolant-1').state.waterKg = tank(ship, 'coolant-1').spec.capacityKg * 0.6
    run(ship, 1)
    assert.ok(isOpen(ship, lineOf(ship, 'radar')))
    tank(ship, 'coolant-1').state.waterKg = tank(ship, 'coolant-1').spec.capacityKg * 0.45
    run(ship, 1)
    assert.equal(isOpen(ship, lineOf(ship, 'radar')), false)
    assert.ok(isOpen(ship, lineOf(ship, 'computer')))
  })

  it('can shut lines before the water boils', () => {
    const ship = withLines(({ parts }) => ({ shuts: { ...never, onHotWater: parts.includes('radar') } }))
    const water = tank(ship, 'coolant-1')
    water.temperatureK = water.spec.heat.maxTempK - 5
    run(ship, 0.1)
    assert.equal(isOpen(ship, lineOf(ship, 'radar')), false)
    assert.ok(isOpen(ship, lineOf(ship, 'computer')))
  })

  it('empty a tank that is holed, and lose everything in one that is destroyed', () => {
    const holed = newShip()
    tank(holed, 'coolant-1').faults.push('water-leak')
    run(holed, 30)
    assert.ok(tank(holed, 'coolant-1').state.waterKg < tank(holed, 'coolant-1').spec.capacityKg - 20)

    const hit = newShip()
    part(hit, 'coolant-1').integrity = 0.001
    applyHit(
      hit,
      {
        from: { ...tank(hit, 'coolant-1').position, x: -50 },
        direction: vec3(1, 0, 0),
        energyJ: 5e6,
        burstJ: 0,
        penetrationMm: 300,
      },
      createRng(1),
    )
    assert.equal(tank(hit, 'coolant-1').integrity, 0)
    assert.equal(tank(hit, 'coolant-1').state.waterKg, 0)
  })
})

describe('the reactor', () => {
  it('ends the ship when it is destroyed', () => {
    const ship = newShip()
    part(ship, 'reactor').integrity = 0.001
    applyHit(
      ship,
      {
        from: { ...part(ship, 'reactor').position, x: -50 },
        direction: vec3(1, 0, 0),
        energyJ: 1.7e6,
        burstJ: 0,
        penetrationMm: 90,
      },
      createRng(2),
    )
    assert.equal(part(ship, 'reactor').integrity, 0)
    assert.equal(ship.destroyed, true)
  })

  it('leaves a dead ship to cool down', () => {
    const ship = newShip()
    part(ship, 'reactor').integrity = 0.001
    applyHit(
      ship,
      {
        from: { ...part(ship, 'reactor').position, x: -50 },
        direction: vec3(1, 0, 0),
        energyJ: 1.7e6,
        burstJ: 0,
        penetrationMm: 90,
      },
      createRng(2),
    )
    const before = infraredSignature(ship, vec3(1, 0, 0))
    run(ship, 900)
    assert.equal(ship.power.usedW, 0)
    assert.ok(infraredSignature(ship, vec3(1, 0, 0)) < before)
  })
})

describe('pumps', () => {
  it('rest while nothing is cooled by their tank, so that a backup doesn’t boil its own water', () => {
    const ship = newShip()
    run(ship, 60)
    const [main, backup] = [tank(ship, 'coolant-1'), tank(ship, 'coolant-2')]
    assert.deepEqual([main.state.pumping, backup.state.pumping], [true, false])
    assert.ok(backup.powerUsedW < 0.2 * main.powerUsedW)
    assert.ok(backup.temperatureK < 400, `the backup is ${backup.temperatureK} K`)
    drain(ship, 'coolant-1')
    run(ship, 1)
    assert.deepEqual([main.state.pumping, backup.state.pumping], [false, true])
    assert.equal(backup.powerUsedW, backup.spec.power.drawW)
  })
})
