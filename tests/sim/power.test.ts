import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { rotate } from '../../src/sim/math/quat.ts'
import { addScaled, dot, vec3 } from '../../src/sim/math/vec3.ts'
import { bestReceiver } from '../../src/sim/sensors/receivers.ts'
import { componentsOf, createShip, type Ship } from '../../src/sim/ship.ts'
import type { Mount } from '../../src/sim/ships/blueprint.ts'
import { buildDesign } from '../../src/sim/ships/compile.ts'
import { materialKg, store } from '../../src/sim/systems/cargo.ts'
import { reactorMostW, URANIUM_J_PER_KG } from '../../src/sim/systems/power.ts'
import { mostSolarW } from '../../src/sim/systems/solar.ts'
import { createWorld, type World } from '../../src/sim/world.ts'
import { smallLayout, smallShip } from './blueprints.ts'
import { rock, run } from './battlefield.ts'

/** The small ship in an empty world, with these on its mounts: 1 is on top, 2 on the left, 3 on the right, 4 underneath. */
function alone(mounts: Mount[] = [], reactor = true): { world: World; ship: Ship } {
  const world = createWorld(1)
  world.rocks = []
  world.score = null
  const radiator = smallLayout.mounts.find(({ id }) => id === 'radiator-1')!
  const parts = reactor ? smallLayout.parts : smallLayout.parts.filter(({ id }) => id !== 'reactor-1')
  const taken = mounts.some(({ hardpoint }) => hardpoint === radiator.hardpoint)
  const layout = { ...smallLayout, parts, mounts: [...(taken ? [] : [radiator]), ...mounts] }
  const design = buildDesign({ ...smallShip, name: 'SUNNY', layout })
  const ship = createShip({ id: 1, team: 0, number: 1, design, position: vec3(0, 0, 0) })
  world.ships = [ship]
  return { world, ship }
}
const mount = (id: string, part: string, hardpoint: number): Mount => ({
  ...{ id, part, turned: false },
  hardpoint: `hardpoint-${hardpoint}`,
})
const solarW = (ship: Ship) => componentsOf(ship, 'solarPanel').reduce((sum, { state }) => sum + state.outputW, 0)

describe('solar panels', () => {
  it('give the most when they face the sun, and nothing from behind', () => {
    const { world, ship } = alone([mount('solar-1', 'solar-40', 1)])
    const [panel] = componentsOf(ship, 'solarPanel')
    const facing = (sun: World['sun']) => {
      world.sun = sun
      run(world, 0.1)
      return solarW(ship) / mostSolarW(panel.spec)
    }
    assert.ok(Math.abs(facing(vec3(0, 1, 0)) - 1) < 1e-6)
    assert.ok(Math.abs(facing(vec3(0, Math.SQRT1_2, Math.SQRT1_2)) - Math.SQRT1_2) < 0.01)
    assert.equal(facing(vec3(0, -1, 0)), 0)
    // About as much as real ones would give in the asteroid belt.
    assert.ok(mostSolarW(panel.spec) > 1000 && mostSolarW(panel.spec) < 3000)
  })

  it('on a mast follow the sun, unless it stands right over the mast', () => {
    const { world, ship } = alone([mount('solar-1', 'solar-300t', 4)])
    const [panel] = componentsOf(ship, 'solarPanel')
    for (const [sun, share] of [
      [vec3(1, 0, 0), 1],
      [vec3(0, 0, -1), 1],
      [vec3(0, 1, 0), 0],
    ] as const) {
      world.sun = sun
      run(world, 0.1)
      assert.ok(Math.abs(solarW(ship) / mostSolarW(panel.spec) - share) < 0.001, `${share}`)
    }
  })

  it('give nothing in the shadow of a rock', () => {
    const { world, ship } = alone([mount('solar-1', 'solar-40', 1)])
    world.sun = vec3(0, 1, 0)
    world.rocks = [rock(1, vec3(0, 3000, 0), 500)]
    run(world, 1.1)
    assert.equal(solarW(ship), 0)
    world.rocks = []
    run(world, 1.1)
    assert.ok(solarW(ship) > 0)
  })

  it('are turned to the sun by the ship when it is told to', () => {
    const { world, ship } = alone([mount('solar-1', 'solar-40', 1)])
    assert.equal(applyCommand(world, 0, { type: 'pointing', shipId: ship.id, mode: 'sun' }), true)
    run(world, 30)
    assert.ok(dot(rotate(ship.orientation, vec3(0, 1, 0)), world.sun) > 0.999)
    const without = alone()
    assert.equal(applyCommand(without.world, 0, { type: 'pointing', shipId: 1, mode: 'sun' }), false)
  })

  it('take work off the reactor', () => {
    const burned = (mounts: Mount[]) => {
      const { world, ship } = alone(mounts)
      world.sun = vec3(0, 1, 0)
      run(world, 10)
      return componentsOf(ship, 'reactor')[0].state.outputW
    }
    assert.ok(burned([]) - burned([mount('solar-1', 'solar-40', 1)]) > 1500)
  })
})

describe('a reactor', () => {
  it('burns uranium as it works, and lasts for about ten hours at full power', () => {
    const { world, ship } = alone()
    const [{ state, spec }] = componentsOf(ship, 'reactor')
    const before = state.uraniumKg
    assert.equal(before, spec.coreKg)
    run(world, 5)
    const settled = state.uraniumKg
    run(world, 20)
    const heatJ = (20 * state.outputW) / spec.efficiency
    assert.ok(state.outputW > 0)
    assert.ok(Math.abs(settled - state.uraniumKg - heatJ / URANIUM_J_PER_KG) < 0.1 * (settled - state.uraniumKg))
    const hours = (spec.coreKg * URANIUM_J_PER_KG * spec.efficiency) / spec.maxOutputW / 3600
    assert.ok(hours > 8 && hours < 12, `${hours} h`)
  })

  it('is topped up from the hold, and gives nothing without uranium', () => {
    const { world, ship } = alone()
    const [reactor] = componentsOf(ship, 'reactor')
    store(ship, { type: 'material', material: 'uranium', kg: 12 })
    reactor.state.uraniumKg = 1
    run(world, 0.1)
    assert.ok(Math.abs(reactor.state.uraniumKg - reactor.spec.coreKg) < 0.01)
    assert.ok(Math.abs(materialKg(ship, 'uranium') - 3) < 0.01)
    reactor.state.uraniumKg = 0
    for (const hold of componentsOf(ship, 'cargo')) hold.state.items = []
    run(world, 0.1)
    assert.deepEqual([reactorMostW(reactor), reactor.state.outputW], [0, 0])
    assert.equal(componentsOf(ship, 'computer')[0].energized, false)
  })
})

describe('radars', () => {
  it('listen as well, but a passive radar does it better', () => {
    const { ship } = alone()
    const [passive] = componentsOf(ship, 'passiveRadar')
    assert.equal(passive, undefined)
    assert.equal(bestReceiver(ship), null)
    const world = createWorld(1)
    const brawler = world.ships[0]
    run(world, 0.1)
    assert.equal(bestReceiver(brawler)?.kind, 'passiveRadar')
    componentsOf(brawler, 'passiveRadar')[0].integrity = 0
    assert.equal(bestReceiver(brawler)?.kind, 'radar')
    brawler.position = addScaled(brawler.position, vec3(0, 1, 0), 1)
  })
})
