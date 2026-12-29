import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCommand } from '../../src/sim/commands.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, findComponent, type Ship } from '../../src/sim/ship.ts'
import { createWorld, stepWorld, type World } from '../../src/sim/world.ts'
import { createCursor, takeSnapshot, unpackShip } from '../../src/net/snapshot.ts'
import { duel, engage, trackOf } from '../sim/battlefield.ts'

const run = (world: World, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) stepWorld(world)
}
const everyoneTransmits = (world: World) => {
  for (const ship of world.ships) applyCommand(world, ship.team, { type: 'radar', shipId: ship.id, on: true })
}

describe('what a player is sent', () => {
  it('holds only their own ships', () => {
    const world = createWorld(1)
    const snapshot = takeSnapshot(world, 1, createCursor())
    assert.equal(snapshot.ships.length, 2)
    assert.ok(snapshot.ships.every((ship) => ship.team === 1))
  })

  it('never gives away what a signal really is, or exactly where', () => {
    const world = createWorld(1)
    everyoneTransmits(world)
    // Close enough together that both sides get radar echoes from the enemy ships themselves.
    for (const ship of world.ships) if (ship.team === 1) ship.position.z = 0
    run(world, 10)
    const { contacts } = takeSnapshot(world, 0, createCursor())
    const located = contacts.filter((contact) => contact.fix && contact.evidence.radar)
    assert.ok(located.length >= 2, 'expected to have located some enemy ships')
    for (const contact of contacts) {
      assert.deepEqual(Object.keys(contact).sort(), [
        'bearings',
        'crossSectionM2',
        'evidence',
        'firstSeen',
        'fix',
        'guess',
        'id',
        'lastSeen',
        'lock',
        'lost',
        'name',
        'seenAt',
        'signal',
        'wrecked',
      ])
    }
    for (const contact of located) {
      for (const enemy of world.ships.filter((ship) => ship.team === 1)) {
        assert.ok(distance(contact.fix!.position, enemy.position) > 1, 'a measured position was exact')
      }
    }
  })

  it('leaves out rocks nobody on the team has seen', () => {
    const world = createWorld(1)
    run(world, 2)
    const { rocks } = takeSnapshot(world, 0, createCursor())
    assert.ok(rocks.length > 0 && rocks.length < world.rocks.length)
  })

  it('sends each rock once, contacts only when they change, and says when one is gone', () => {
    const world = createWorld(1)
    everyoneTransmits(world)
    run(world, 5)
    const cursor = createCursor()
    const first = takeSnapshot(world, 0, cursor)
    const second = takeSnapshot(world, 0, cursor)
    assert.ok(first.rocks.length > 0 && first.contacts.length > 0)
    assert.equal(second.rocks.length, 0)
    assert.equal(second.contacts.length, 0)

    const [id] = world.pictures[0].tracks.keys()
    world.pictures[0].tracks.delete(id)
    assert.deepEqual(takeSnapshot(world, 0, cursor).lostContacts, [id])
  })

  it('hears about a possible ship ten times a second, but about each of the many rocks only now and then', () => {
    const world = createWorld(1)
    everyoneTransmits(world)
    run(world, 20)
    const cursor = createCursor()
    takeSnapshot(world, 0, cursor)
    const counts = new Map<string, number>()
    const guesses = new Map<string, string>()
    for (let i = 0; i < 40; i++) {
      run(world, 0.1)
      for (const { id, guess } of takeSnapshot(world, 0, cursor).contacts) {
        counts.set(id, (counts.get(id) ?? 0) + 1)
        guesses.set(id, guess)
      }
    }
    const busiest = (guess: string) =>
      Math.max(0, ...[...counts].flatMap(([id, n]) => (guesses.get(id) === guess ? [n] : [])))
    assert.ok(busiest('ship') > 5)
    assert.ok(busiest('rock') <= 3, `a rock was sent ${busiest('rock')} times`)
  })

  it('includes the score, with the player first', () => {
    const world = createWorld(1)
    world.score = [12, 34]
    assert.deepEqual(takeSnapshot(world, 0, createCursor()).score, [12, 34])
    assert.deepEqual(takeSnapshot(world, 1, createCursor()).score, [34, 12])
  })

  it('says which team is earning points on the hill', () => {
    const world = createWorld(1)
    assert.equal(takeSnapshot(world, 0, createCursor()).holder, null)
    world.ships.find((ship) => ship.team === 1)!.position = vec3(0, 0, 0)
    assert.equal(takeSnapshot(world, 0, createCursor()).holder, 1)
    assert.equal(takeSnapshot(world, 1, createCursor()).holder, 1)
  })

  describe('about enemy ships', () => {
    it('is nothing while they are far away, or behind a rock', () => {
      const { world, me, them } = duel(9000)
      run(world, 2)
      assert.deepEqual(takeSnapshot(world, 0, createCursor()).seen, [])
      them.position = vec3(0, 0, -4000)
      world.rocks = [{ id: 1, position: vec3(0, 0, -2000), radiusM: 700, seed: 5 }]
      run(world, 2)
      assert.deepEqual(takeSnapshot(world, 0, createCursor()).seen, [])
      assert.equal(me.destroyed, false)
    })

    it('is what they look like from outside once they are near, and nothing about what is inside', () => {
      const { world, me, them } = duel(3000)
      findComponent(them, 'radiator-1')!.integrity = 0
      findComponent(them, 'computer')!.integrity = 0
      findComponent(them, 'reactor')!.integrity = 0.5
      applyCommand(world, 1, { type: 'allThrusters', shipId: them.id, on: true })
      run(world, 1)
      const { seen, contacts } = takeSnapshot(world, 0, createCursor())
      assert.equal(seen.length, 1)
      const [view] = seen
      assert.deepEqual(Object.keys(view).sort(), [
        'acceleration',
        'aims',
        'angularVelocity',
        'broken',
        'contactId',
        'design',
        'destroyed',
        'firing',
        'number',
        'orientation',
        'position',
        'radiatorsOut',
        'thrust',
        'velocity',
      ])
      assert.ok(distance(view.position, them.position) < 1)
      assert.ok(contacts.some(({ id, evidence }) => id === view.contactId && evidence.seen))
      assert.deepEqual(view.broken, ['radiator-1'])
      assert.ok(view.thrust.every((share) => share > 0.9))
      assert.equal(me.destroyed, false)
    })
  })

  describe('about shells', () => {
    const shoot = (world: World, ship: Ship, on = true) =>
      applyCommand(world, ship.team, { type: 'weapon', shipId: ship.id, weapon: 'autocannon', on })

    it('tells a player about each of their own shells once, wherever it is', () => {
      const { world, me, them } = duel(4000)
      engage(world, me, them)
      const cursor = createCursor()
      shoot(world, me)
      run(world, 1)
      const first = takeSnapshot(world, 0, cursor)
      assert.ok(first.shells.length >= 9)
      assert.ok(first.shells.every((shell) => shell.own && shell.weapon === 'autocannon'))
      assert.equal(takeSnapshot(world, 0, cursor).shells.length, 0)
    })

    it('shows enemy shells only once they come close, and never where they were fired from', () => {
      const { world, me, them } = duel(5700)
      engage(world, them, me)
      const cursor = createCursor()
      takeSnapshot(world, 0, cursor)
      shoot(world, them)
      let shown = 0
      for (let i = 0; i < 60; i++) {
        run(world, 0.1)
        for (const shell of takeSnapshot(world, 0, cursor).shells) {
          shown++
          assert.equal(shell.own, false)
          assert.ok(distance(shell.position, them.position) > 600)
          assert.deepEqual(Object.keys(shell).sort(), ['at', 'endsAt', 'id', 'own', 'position', 'velocity', 'weapon'])
        }
      }
      assert.ok(shown > 0)
    })

    it('reports hits to both sides, once each', () => {
      const { world, me, them } = duel(1500)
      engage(world, me, them)
      const [shooter, victim] = [createCursor(), createCursor()]
      takeSnapshot(world, 0, shooter)
      shoot(world, me)
      const seen = { shooter: 0, victim: 0 }
      for (let i = 0; i < 80; i++) {
        run(world, 0.1)
        const [a, b] = [takeSnapshot(world, 0, shooter), takeSnapshot(world, 1, victim)]
        seen.shooter += a.hits.length
        seen.victim += b.hits.length
        for (const hit of a.hits) assert.equal(hit.victim, null, 'the shooter is not told which ship it was')
        for (const hit of b.hits) assert.equal(hit.victim, them.number)
      }
      assert.ok(seen.shooter >= 3)
      assert.equal(seen.shooter, seen.victim)
      assert.equal(seen.shooter, world.gunfire.hitCount)
    })

    it('tells the shooter which signal was hit and what that broke', () => {
      const { world, me, them } = duel(1500)
      engage(world, me, them)
      const { id } = trackOf(world, them)!
      const cursor = createCursor()
      shoot(world, me)
      while (world.gunfire.hits.length === 0 && world.time < 60) stepWorld(world)
      const { hits } = takeSnapshot(world, 0, cursor)
      assert.ok(hits.length > 0)
      for (const hit of hits) {
        assert.equal(hit.contactId, id)
        assert.ok(
          hit.damaged.length > 0 && hit.damaged.every(({ slot, lost }) => findComponent(them, slot) && lost > 0),
        )
      }
      assert.ok(takeSnapshot(world, 1, createCursor()).hits.every((hit) => hit.contactId === null))
    })
  })

  it('survives the trip: the ship the player gets back is in the same state', () => {
    const world = createWorld(1)
    const ship = world.ships[0]
    componentsOf(ship, 'tank')[0].state.propellantKg = 1234
    componentsOf(ship, 'radar')[0].faults.push('dead-elements')
    applyCommand(world, 0, { type: 'waypoint', shipId: ship.id, position: vec3(1, 2, 3) })
    const sent = JSON.parse(JSON.stringify(takeSnapshot(world, 0, createCursor()))) as ReturnType<typeof takeSnapshot>
    const received = unpackShip(sent.ships[0])
    assert.equal(componentsOf(received, 'tank')[0].state.propellantKg, 1234)
    assert.deepEqual(componentsOf(received, 'radar')[0].faults, ['dead-elements'])
    assert.equal(componentsOf(received, 'radar')[0].label, 'RADAR')
    assert.deepEqual(received.nav.waypoint, vec3(1, 2, 3))
  })
})
