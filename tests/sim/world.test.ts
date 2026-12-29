import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { FORWARD, rotate } from '../../src/sim/math/quat.ts'
import { distance, length, vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { componentsOf, findComponent, type Ship } from '../../src/sim/ship.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'
import { trackOf } from './battlefield.ts'

const run = (world: World, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) stepWorld(world)
}
const shipOf = (world: World, team: number, number = 1): Ship =>
  world.ships.find((ship) => ship.team === team && ship.number === number)!

describe('a new match', () => {
  const world = createWorld(1)

  it('gives each team two brawlers in a 75 degree wedge, 25 degrees or more apart, all as far out and facing the middle', () => {
    const angles: number[] = []
    for (let seed = 1; seed <= 200; seed++) {
      const { ships } = createWorld(seed)
      for (const team of [0, 1] as const) {
        const own = ships.filter((ship) => ship.team === team)
        assert.equal(own.length, 2)
        const side = team === 0 ? 1 : -1
        const from = own.map(({ position: { x, z } }) => (Math.atan2(side * x, side * z) * 180) / Math.PI)
        assert.ok(from[1] - from[0] >= 25 - 1e-6, `${from}`)
        angles.push(...from)
        for (const { position, orientation } of own) {
          const out = Math.hypot(position.x, position.z)
          assert.ok(Math.abs(out - 20_000) < 1)
          const nose = rotate(orientation, FORWARD)
          assert.ok(-(nose.x * position.x + nose.z * position.z) / out > 0.9999, 'it faces the middle')
        }
      }
    }
    const [least, most] = [Math.min(...angles), Math.max(...angles)]
    assert.ok(least >= -37.5 - 1e-6 && least < -36, `${least}`)
    assert.ok(most <= 37.5 + 1e-6 && most > 36, `${most}`)
  })

  it('fits inside a circle 50 km across, with everyone inside it', () => {
    assert.equal(SETTINGS.battleRadiusM, 25_000)
    for (const ship of world.ships) assert.ok(length(ship.position) < 25_000)
    for (const rock of world.rocks) assert.ok(Math.hypot(rock.position.x, rock.position.z) < 30_000)
  })

  it('starts nobody close enough to a rock to be in danger', () => {
    for (const ship of world.ships)
      for (const rock of world.rocks) {
        const gap = length(
          vec3(ship.position.x - rock.position.x, ship.position.y - rock.position.y, ship.position.z - rock.position.z),
        )
        assert.ok(gap > rock.radiusM * 1.4 + 1000)
      }
  })
})

describe('commands', () => {
  it('only work on your own ships', () => {
    const world = createWorld(1)
    const theirs = shipOf(world, 1)
    assert.equal(applyCommand(world, 0, { type: 'radar', shipId: theirs.id, on: true }), false)
    assert.equal(componentsOf(theirs, 'radar')[0].state.transmitting, false)
    assert.equal(applyCommand(world, 1, { type: 'radar', shipId: theirs.id, on: true }), true)
    assert.equal(componentsOf(theirs, 'radar')[0].state.transmitting, true)
  })

  it('do nothing for a destroyed ship', () => {
    const world = createWorld(1)
    shipOf(world, 0).destroyed = true
    assert.equal(applyCommand(world, 0, { type: 'radar', shipId: shipOf(world, 0).id, on: true }), false)
  })

  it('hand the thrusters back to the player when they touch a switch', () => {
    const world = createWorld(1)
    const ship = shipOf(world, 0)
    applyCommand(world, 0, { type: 'waypoint', shipId: ship.id, position: vec3(0, 0, 0) })
    applyCommand(world, 0, { type: 'autopilot', shipId: ship.id, mode: 'go' })
    run(world, 1)
    assert.equal(ship.nav.autopilot, 'go')
    applyCommand(world, 0, { type: 'thruster', shipId: ship.id, slot: 'thruster-2', on: true })
    run(world, 1)
    assert.equal(ship.nav.autopilot, 'off')
    const pushing = componentsOf(ship, 'thruster').filter((thruster) => thruster.state.thrustN > 0)
    assert.deepEqual(
      pushing.map((thruster) => thruster.slot),
      ['thruster-2'],
    )
  })

  it('go after a target only once its position is known, and point at one only if there is one', () => {
    const world = createWorld(1)
    const [me, them] = [shipOf(world, 0), shipOf(world, 1)]
    world.rocks = []
    const shipId = me.id
    assert.equal(applyCommand(world, 0, { type: 'autopilot', shipId, mode: 'intercept' }), false)
    assert.equal(applyCommand(world, 0, { type: 'pointing', shipId, mode: 'target' }), false)

    them.position = vec3(me.position.x + 2000, me.position.y, me.position.z - 25_000)
    applyCommand(world, 0, { type: 'radar', shipId, on: true })
    run(world, 6)
    const { id } = trackOf(world, them)!
    assert.equal(applyCommand(world, 0, { type: 'target', shipId, contactId: id }), true)
    assert.equal(applyCommand(world, 0, { type: 'pointing', shipId, mode: 'target' }), true)
    assert.equal(applyCommand(world, 0, { type: 'autopilot', shipId, mode: 'flyby' }), true)
    assert.equal(applyCommand(world, 0, { type: 'autopilot', shipId, mode: 'intercept' }), true)
    run(world, 90)
    assert.ok(distance(me.position, them.position) < 3500, `${distance(me.position, them.position)} m apart`)

    applyCommand(world, 0, { type: 'target', shipId, contactId: null })
    run(world, 0.1)
    assert.equal(me.nav.autopilot, 'off')
  })

  it('refuse to fly to a waypoint that has not been set', () => {
    const world = createWorld(1)
    assert.equal(applyCommand(world, 0, { type: 'autopilot', shipId: shipOf(world, 0).id, mode: 'go' }), false)
  })

  it('change how the autopilot flies', () => {
    const world = createWorld(1)
    const ship = shipOf(world, 0)
    const settings = { ...ship.nav.settings, topSpeedMps: 250, stopAtWaypoint: false, standoffM: 2500 }
    assert.equal(applyCommand(world, 0, { type: 'autopilotSettings', shipId: ship.id, settings }), true)
    assert.deepEqual(ship.nav.settings, settings)
  })

  it('move a waypoint placed inside a charted rock to just outside it', () => {
    const world = createWorld(1)
    run(world, 2)
    const ship = shipOf(world, 0)
    const rock = world.rocks.find((candidate) => world.pictures[0].chartedRocks.has(candidate.id))!
    applyCommand(world, 0, { type: 'waypoint', shipId: ship.id, position: { ...rock.position } })
    const { waypoint } = ship.nav
    const gap = length(
      vec3(waypoint!.x - rock.position.x, waypoint!.y - rock.position.y, waypoint!.z - rock.position.z),
    )
    assert.ok(gap > rock.radiusM * 1.4 && gap < rock.radiusM * 1.4 + 300, 'near enough to hide behind it')
  })

  it('can switch a component off', () => {
    const world = createWorld(1)
    const ship = shipOf(world, 0)
    applyCommand(world, 0, { type: 'power', shipId: ship.id, slot: 'infrared', on: false })
    run(world, 0.1)
    assert.equal(findComponent(ship, 'infrared')?.energized, false)
  })
})

describe('rocks', () => {
  it('stop and damage a ship that flies into one', () => {
    const world = createWorld(1)
    const ship = shipOf(world, 0)
    const rock = world.rocks[0]
    ship.position = vec3(rock.position.x, rock.position.y, rock.position.z + rock.radiusM * 1.4 + 200)
    ship.velocity = vec3(0, 0, -30)
    run(world, 60)
    assert.ok(findComponent(ship, 'hull')!.integrity < 1)
    assert.ok(length(ship.velocity) < 15)
    const gap = length(
      vec3(ship.position.x - rock.position.x, ship.position.y - rock.position.y, ship.position.z - rock.position.z),
    )
    assert.ok(gap > rock.radiusM * 0.6, 'it did not sink in')
  })
})

describe('the end of a match', () => {
  it('comes when one side has no ships left', () => {
    const world = createWorld(1)
    run(world, 0.1)
    assert.equal(world.winner, null)
    for (const ship of world.ships) if (ship.team === 1) ship.destroyed = true
    run(world, 0.1)
    assert.equal(world.winner, 0)
  })
})
