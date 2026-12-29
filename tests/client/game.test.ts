import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createCursor, type HitView, takeSnapshot } from '../../src/net/snapshot.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'
import { findComponent } from '../../src/sim/ship.ts'
import { startMatch } from './match.ts'

describe('the match as the page knows it', () => {
  it('keeps shells while they fly, and drops them when they hit', () => {
    const { game, run, theirs, lockOn } = startMatch(1500)
    lockOn()
    game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    run(0.8)
    assert.ok(game.shells.size >= 5)
    game.order({ type: 'weapon', weapon: 'autocannon', on: false })
    run(3)
    assert.ok(theirs.lastHit !== null)
    assert.ok(game.shells.size < 8, `${game.shells.size} still flying`)
  })

  it('forgets shells that hit nothing once they are gone', () => {
    const { game, run, theirs, lockOn } = startMatch(1500)
    lockOn()
    game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    run(0.5)
    game.order({ type: 'weapon', weapon: 'autocannon', on: false })
    theirs.position = { x: 30_000, y: 0, z: 0 }
    assert.ok(game.shells.size > 0)
    run(16)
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
    assert.equal(ship.components.length, theirs.components.length)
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
      assert.ok(Math.abs(1 - (known.get(slot) ?? 0) - integrity) < 0.02, `${slot}: ${known.get(slot)} lost`)
    }
    assert.ok(game.reports.length > 0)
    const [latest] = game.reports
    assert.equal(latest.name, name)
    assert.equal(latest.weapon, 'autocannon')
    assert.ok(latest.damaged.length > 0)
  })
})

describe('the log of hits', () => {
  const hit = (time: number, lost: number, weapon: HitView['weapon'] = 'ciws'): HitView => ({
    ...{ shellId: null, contactId: 't1', victim: null, position: vec3(0, 0, 0), outcome: 'penetrated' },
    ...{ weapon, time, damaged: lost > 0 ? [{ slot: 'hull', lost, destroyed: false, faults: [] }] : [] },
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
