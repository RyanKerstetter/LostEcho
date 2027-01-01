import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCursor, type HitView, takeSnapshot } from '../../src/net/snapshot.ts'
import { spawnShip } from '../../src/sim/fleet.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { findComponent } from '../../src/sim/ship.ts'
import { startAtOutpost, startMatch, startSandbox } from './match.ts'
import { OUTPOST } from '../sim/stations.ts'

describe('the match as the page knows it', () => {
  it('keeps shells while they fly, and drops them when they hit', () => {
    const { game, run, theirs, lockOn } = startMatch(4000)
    lockOn()
    game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    run(2.5)
    assert.ok(game.shells.size >= 7)
    game.order({ type: 'weapon', weapon: 'autocannon', on: false })
    run(4)
    assert.ok(theirs.lastHit !== null)
    assert.ok(game.shells.size < 6, `${game.shells.size} still flying`)
  })

  it('forgets shells that hit nothing once they are gone', () => {
    const { game, run, theirs, lockOn } = startMatch(1500)
    lockOn()
    game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    run(0.5)
    game.order({ type: 'weapon', weapon: 'autocannon', on: false })
    theirs.position = { x: 30_000, y: 0, z: 0 }
    assert.ok(game.shells.size > 0)
    run(19)
    assert.equal(game.shells.size, 0)
  })

  it('remembers when a target was seen to be destroyed, but not wrecks it finds later', () => {
    const { game, theirs, run, lockOn } = startMatch(3000)
    lockOn()
    const [{ id }] = game.contacts.values()
    assert.equal(game.destroyedAt.size, 0)
    theirs.destroyed = true
    run(1)
    assert.ok(game.contacts.get(id)!.wrecked)
    assert.ok(game.destroyedAt.has(id))
  })

  it('knows the score', () => {
    const { world, game, receive } = startMatch(3000)
    world.score = [3, 7]
    receive()
    assert.deepEqual(game.score, [3, 7])
  })

  it('earns points on the hill only while this team has more ships there', () => {
    const { game, mine, theirs, receive } = startMatch(30_000)
    const earns = () => (receive(), game.earns(game.piloted))
    assert.equal(earns(), null, 'it is not on the hill')
    mine.position = vec3(1000, 0, 0)
    assert.equal(earns(), 1)
    theirs.position = vec3(-1000, 0, 0)
    assert.equal(earns(), 0)
  })
})

describe('enemy ships that are near', () => {
  it('can be drawn: the page builds a whole ship from what can be seen of it', () => {
    const { game, theirs, run } = startMatch(3000)
    findComponent(theirs, 'radiator-1')!.integrity = 0
    run(1)
    const [[id, ship]] = game.seen
    assert.ok(game.contacts.has(id))
    const outside = theirs.components.filter(({ inside }) => !inside)
    assert.deepEqual(ship.components.map(({ slot }) => slot).sort(), outside.map(({ slot }) => slot).sort())
    assert.equal(findComponent(ship, 'radiator-1')!.integrity, 0)
    assert.equal(ship.number, theirs.number)
    assert.ok(distance(game.poseOf(ship).position, theirs.position) < 5)
  })

  it('go away when they are out of sight', () => {
    const { game, theirs, run } = startMatch(3000)
    run(1)
    assert.equal(game.seen.size, 1)
    theirs.position = vec3(0, 0, -30_000)
    run(1)
    assert.equal(game.seen.size, 0)
  })
})

describe('feedback about hits', () => {
  it('adds up what the shells broke, for each enemy by itself', () => {
    const { game, theirs, run, lockOn } = startMatch(1500)
    lockOn()
    const [{ id, name }] = game.contacts.values()
    assert.equal(game.damageDone.size, 0)
    game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    for (let i = 0; i < 40 && game.damageDone.size === 0; i++) run(0.1)
    game.order({ type: 'weapon', weapon: 'autocannon', on: false })
    run(3)
    const known = game.damageDone.get(id)!
    for (const { slot, integrity } of theirs.components) {
      const lost = known.lost.get(slot) ?? 0
      assert.ok(Math.abs(1 - lost - integrity) < 0.02, `${slot}: ${lost} lost`)
      if (lost > 0 && slot !== 'hull') assert.ok(known.parts.has(slot), `nobody knows where ${slot} is`)
    }
    assert.equal(known.design?.label, 'BRAWLER')
    assert.ok(game.reports.length > 0)
    assert.ok(game.reports.every((report) => report.name === name && report.weapon === 'autocannon'))
    const damaged = game.reports.flatMap((report) => report.damaged)
    assert.ok(damaged.length > 0)
    for (const { slot, label } of damaged) assert.equal(label, findComponent(theirs, slot)!.label)
  })
})

describe('the log of hits', () => {
  const hit = (time: number, lost: number, weapon: HitView['weapon'] = 'ciws'): HitView => ({
    ...{ shellId: null, contactId: 't1', victim: null, position: vec3(0, 0, 0), outcome: 'penetrated' },
    ...{ weapon, time, damaged: lost > 0 ? [{ slot: 'hull', lost, destroyed: false, faults: [] }] : [] },
    ...{ design: null, parts: [] },
  })
  const logOf = (...hits: HitView[]) => {
    const { game, world } = startMatch(3000)
    game.receive({ ...takeSnapshot(world, 0, createCursor()), hits })
    return game.reports
  }

  it('leaves out CIWS rounds that did nothing', () => {
    assert.equal(logOf(hit(1, 0), hit(1.1, 0)).length, 0)
    assert.equal(logOf(hit(1, 0, 'autocannon')).length, 1, 'a shell that did nothing is worth knowing')
  })

  it('has one line for a burst of the CIWS, though not every round of it hits', () => {
    const log = logOf(hit(1, 0.05), hit(3, 0), hit(4, 0.05), hit(20, 0.05))
    assert.deepEqual(
      log.map(({ time, damaged }) => [time, damaged[0].lost]),
      [
        [20, 0.05],
        [1, 0.1],
      ],
    )
  })
})

describe('a ship that blows up', () => {
  it('is drawn once, where it was: your own, and an enemy near or far', () => {
    for (const rangeM of [3000, 9000]) {
      const match = startMatch(rangeM)
      match.lockOn()
      const blasts = () => match.game.blasts
      assert.equal(blasts().length, 0)
      match.theirs.destroyed = true
      match.run(2)
      assert.equal(blasts().length, 1, `at ${rangeM} m`)
      assert.ok(distance(blasts()[0].position, match.theirs.position) < 150)
    }
    const match = startMatch(9000)
    match.mine.destroyed = true
    match.run(1)
    assert.equal(match.game.blasts.length, 1)
  })
})

describe('the sandbox as the page knows it', () => {
  it('has nothing to win, and says which ships there are only to a developer', () => {
    const { game, run } = startSandbox()
    assert.deepEqual([game.score, game.roster, game.ships.length], [null, null, 1])
    assert.equal(game.earns(game.piloted), null)
    game.act({ type: 'developer', on: true })
    run(0.2)
    assert.equal(game.roster?.length, 1)
  })

  it('starts over when the player changes sides, with everything the new side knows', () => {
    const { game, run } = startSandbox()
    const { id } = game.piloted
    run(2)
    game.act({ type: 'developer', on: true })
    game.act({ type: 'spawn', designId: 'ship-a', enemy: true, nearId: id })
    run(0.2)
    const enemy = game.roster!.find(({ team }) => team === 1)!
    game.fly(enemy.id)
    run(0.2)
    assert.equal(game.team, 1)
    assert.equal(game.piloted.id, enemy.id)
    assert.equal(game.piloted.design.label, 'DART')
    assert.ok(game.contacts.size < 5, 'the signals of the other side are forgotten')
    assert.ok(game.time > 1)
    game.fly(id)
    run(0.2)
    assert.deepEqual([game.team, game.piloted.id, game.piloted.design.label], [0, id, 'BRAWLER'])
    assert.ok(game.rocks.size > 0, 'the rocks were sent again')
  })

  it('flies the ship that was added last, once it is there', () => {
    const { game, run } = startSandbox()
    const { id } = game.piloted
    game.spawn('ship-a')
    run(0.2)
    assert.equal(game.ships.length, 2)
    assert.notEqual(game.piloted.id, id)
    assert.equal(game.piloted.design.label, 'DART')
  })

  it('goes on with another ship when the one being flown is taken away', () => {
    const { game, run } = startSandbox()
    game.spawn('ship-a')
    run(0.2)
    game.act({ type: 'remove', shipId: game.piloted.id })
    run(0.2)
    assert.equal(game.piloted.design.label, 'BRAWLER')
  })
})

describe('room for more', () => {
  it('is counted apart for ships and stations', () => {
    const { game, receive, world } = startAtOutpost()
    const roomFor = () => [game.hasRoomFor(false), game.hasRoomFor(true)]
    assert.deepEqual([game.ships.length, game.stationsPerTeam], [2, 2])
    assert.deepEqual(roomFor(), [true, true])
    spawnShip(world, { plans: OUTPOST, team: 0, near: null })
    receive()
    assert.deepEqual(roomFor(), [true, false])
  })
})
