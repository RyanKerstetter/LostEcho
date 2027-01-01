import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hurt } from '../../src/sim/damage/integrity.ts'
import { spawnShip } from '../../src/sim/fleet.ts'
import { fromAxisAngle, lookAlong, rotate, UP } from '../../src/sim/math/quat.ts'
import { distance, dot, length, normalize, scale, vec3 } from '../../src/sim/math/vec3.ts'
import { createSandbox, loadSandbox, saveSandbox } from '../../src/sim/sandbox.ts'
import { componentsOf, createShip, isStation, type Ship } from '../../src/sim/ship.ts'
import { LARGEST_HULL, LARGEST_STATION } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER, BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { checklist, shipProblems } from '../../src/sim/ships/checks.ts'
import { readHull } from '../../src/sim/ships/read.ts'
import { sunnySide } from '../../src/sim/systems/solar.ts'
import type { World } from '../../src/sim/world.ts'
import { rocksOf, run, trackOf } from './battlefield.ts'
import { blockRows, smallShip } from './blueprints.ts'
import { atOutpost, OUTPOST, tell } from './stations.ts'

const wholeness = (ship: Ship) => ship.components.reduce((sum, { integrity }) => sum + integrity, 0)
/** A ship at some distance from the middle, with its nose to it. */
const visitor = (world: World, awayM: number, speedMps = 0, team = 0): Ship => {
  const direction = normalize(vec3(1, 0.1, -0.4))
  const ship = createShip({
    ...{ id: 50 + world.ships.length, team, number: 9, design: BRAWLER },
    position: scale(direction, -awayM),
    orientation: lookAlong(direction),
  })
  ship.velocity = scale(direction, speedMps)
  world.ships.push(ship)
  return ship
}

describe('the design of a station', () => {
  it('needs a computer, power and a dock, but nothing to fly with', () => {
    assert.deepEqual(shipProblems(OUTPOST), [])
    const { hull, layout } = OUTPOST
    assert.deepEqual(
      checklist(hull, layout).map(({ label }) => label),
      ['COMPUTER', 'POWER', 'DOCK'],
    )
    const without = (id: string) => ({
      ...layout,
      parts: layout.parts.filter((part) => part.id !== id),
      mounts: layout.mounts.filter((mount) => mount.id !== id),
    })
    assert.deepEqual(
      shipProblems({ ...OUTPOST, layout: without('dock-1') }).map(({ text }) => text),
      ['NO DOCK'],
    )
    // A solar panel gives power too.
    assert.deepEqual(shipProblems({ ...OUTPOST, layout: without('reactor-1') }), [])
  })

  it('has no thrusters', () => {
    const hull = { ...OUTPOST.hull, thrusters: [{ id: 'thruster-1', part: 'thruster-150', at: [0, 0, 15] as const }] }
    assert.ok(shipProblems({ ...OUTPOST, hull }).some(({ text }) => text === 'NOT ON A STATION'))
  })

  it('may be much larger than a ship', () => {
    const wide = blockRows([-LARGEST_STATION.across, 0, 0], [2 * LARGEST_STATION.across, 4, 30])
    assert.ok(LARGEST_STATION.across > LARGEST_HULL.across)
    assert.ok(readHull({ ...OUTPOST.hull, tiles: wide }))
    assert.equal(readHull({ ...smallShip.hull, tiles: wide }), null)
    const { station, ...ship } = OUTPOST.hull
    assert.equal(station, true)
    assert.ok(readHull(ship), 'this one is small enough for a ship')
    assert.equal(readHull({ ...OUTPOST.hull, station: 'yes' }), null)
  })
})

describe('a station', () => {
  it('stays where it is', () => {
    const { world, station } = atOutpost()
    assert.ok(isStation(station))
    const { position, orientation } = station
    run(world, 20)
    assert.deepEqual(station.position, position)
    assert.ok(Math.abs(station.orientation.w - orientation.w) < 1e-9)
    assert.equal(station.destroyed, false)
    assert.equal(tell(world, station, { type: 'autopilot', mode: 'stop' }), false)
  })

  it('appears beside a ship, in the open, at rest, and with its panels to the sun', () => {
    const world = createSandbox(3)
    const ship = spawnShip(world, { plans: BRAWLER_PLANS, team: 0, near: null })!
    ship.velocity = vec3(500, 0, 0)
    ship.orientation = fromAxisAngle(UP, 1)
    const station = spawnShip(world, { plans: OUTPOST, team: 0, near: ship })!
    assert.ok(station)
    assert.ok(distance(station.position, ship.position) < 8000)
    assert.ok(distance(station.position, ship.position) > 800)
    assert.equal(length(station.velocity), 0)
    for (const rock of rocksOf(world))
      assert.ok(distance(rock.position, station.position) > 1.4 * rock.radiusM + station.design.radiusM + 100)
    assert.ok(dot(rotate(station.orientation, sunnySide(station)!), world.sun) > 0.999)
    run(world, 1.1)
    assert.ok(componentsOf(station, 'solarPanel')[0].state.sunlit > 0.99)
  })

  it('is counted apart from the ships', () => {
    const world = createSandbox(3)
    const ship = spawnShip(world, { plans: BRAWLER_PLANS, team: 0, near: null })!
    world.shipsPerTeam = 1
    world.stationsPerTeam = 1
    assert.equal(spawnShip(world, { plans: BRAWLER_PLANS, team: 0, near: ship }), null)
    assert.ok(spawnShip(world, { plans: OUTPOST, team: 0, near: ship }))
    assert.equal(spawnShip(world, { plans: OUTPOST, team: 0, near: ship }), null)
  })

  it('is saved with a sandbox', () => {
    const { world, station } = atOutpost()
    componentsOf(station, 'refinery')[0].integrity = 0.5
    const again = loadSandbox(JSON.parse(JSON.stringify(saveSandbox(world))))!
    const [same] = again.ships
    assert.ok(isStation(same))
    assert.equal(componentsOf(same, 'refinery')[0].integrity, 0.5)
    assert.deepEqual(same.orientation, station.orientation)
  })
})

describe('running into a station', () => {
  it('wrecks the ship and does nothing to the station', () => {
    for (const speed of [300, 6000]) {
      const { world, station } = atOutpost()
      const whole = wholeness(station)
      const ship = visitor(world, 2000, speed)
      run(world, 2000 / speed + 1)
      assert.ok(ship.destroyed, `at ${speed} m/s`)
      assert.equal(wholeness(station), whole)
      const past = dot(ship.position, normalize(vec3(1, 0.1, -0.4)))
      assert.ok(past < station.design.radiusM + 30, `it went through at ${speed} m/s: ${past}`)
    }
  })

  it('does no harm at walking pace', () => {
    const { world, station } = atOutpost()
    const ship = visitor(world, 60, 1.5)
    run(world, 40)
    assert.equal(ship.destroyed, false)
    assert.ok(wholeness(ship) > ship.components.length - 0.2)
    assert.ok(distance(ship.position, station.position) > 10)
  })

  it('only happens to a ship that touches it', () => {
    const { world, station } = atOutpost()
    const ship = visitor(world, 0, 0)
    ship.position = vec3(0, station.design.radiusM * 0.6 + 40, 300)
    ship.velocity = vec3(0, 0, -300)
    run(world, 2)
    assert.equal(ship.destroyed, false)
  })
})

describe('the autopilot and stations', () => {
  it('goes round the stations it knows', () => {
    const { world, station } = atOutpost()
    const ship = visitor(world, 9000)
    const beyond = scale(ship.position, -1)
    assert.ok(tell(world, ship, { type: 'waypoint', position: beyond }))
    assert.ok(tell(world, ship, { type: 'autopilot', mode: 'go' }))
    let nearest = Infinity
    run(world, 150, () => (nearest = Math.min(nearest, distance(ship.position, station.position))))
    assert.ok(nearest > station.design.radiusM + 50, `came as near as ${nearest}`)
    assert.ok(distance(ship.position, beyond) < 150)
  })

  it('stops beside a station that it is sent to', () => {
    const { world, station } = atOutpost()
    const ship = visitor(world, 9000)
    tell(world, ship, { type: 'waypoint', position: station.position })
    const place = ship.nav.waypoint!
    assert.ok(distance(place, station.position) > station.design.radiusM + 100)
    assert.ok(distance(place, station.position) < station.design.radiusM + 200)
  })
})

describe('a station that is kept safe', () => {
  it('takes no damage from anything', () => {
    const { world, station } = atOutpost()
    station.safe = true
    const whole = wholeness(station)
    for (const component of station.components) hurt(station, component, 1e12, world.rng)
    assert.equal(wholeness(station), whole)
    assert.equal(station.destroyed, false)
    station.safe = false
    hurt(station, station.components[0], 1e12, world.rng)
    assert.equal(station.destroyed, true)
  })
})

describe('a station of somebody else', () => {
  it('is known for what it is once somebody has seen it, and stays known', () => {
    const { world, station } = atOutpost({ team: 1 })
    const ship = visitor(world, 15_000)
    run(world, 5)
    const track = trackOf(world, station)!
    assert.ok(track?.station)
    assert.ok(track.fix!.errorM < 50)
    // Nobody can see it any more, but it can't have gone anywhere.
    ship.position = scale(ship.position, 20)
    run(world, 200)
    const later = trackOf(world, station)!
    assert.ok(later?.fix)
    assert.ok(later.fix.errorM < 50, `error ${later.fix.errorM}`)
  })
})
