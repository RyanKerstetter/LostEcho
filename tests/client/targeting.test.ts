import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findTarget, nextTarget } from '../../src/client/targeting.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { distance, dot, vec3 } from '../../src/sim/math/vec3.ts'
import { createShip } from '../../src/sim/ship.ts'
import { startMatch } from './match.ts'

describe('what the displays know about the target', () => {
  it('is nothing until a signal has been picked as the target', () => {
    const { game, run } = startMatch(4000)
    game.order({ type: 'radar', on: true })
    run(5)
    assert.equal(findTarget(game), null)
  })

  it('is only a direction for an enemy that is heard but not located', () => {
    const { world, game, theirs, run } = startMatch(20_000)
    applyCommand(world, 1, { type: 'radar', shipId: theirs.id, on: true })
    run(4)
    const [contact] = game.contacts.values()
    game.order({ type: 'target', contactId: contact.id })
    run(0.2)
    const target = findTarget(game)!
    assert.equal(target.contact.id, contact.id)
    assert.ok(target.direction!.z < -0.99)
    assert.equal(target.rangeM, null)
    assert.equal(target.lock, 'off')
    assert.equal(target.aim, null)
  })

  it('has its distance from the search radar, but nothing to shoot by before there is a lock', () => {
    const { game, run } = startMatch(4000)
    game.order({ type: 'radar', on: true })
    run(5)
    const [contact] = game.contacts.values()
    game.order({ type: 'target', contactId: contact.id })
    run(0.2)
    const target = findTarget(game)!
    assert.ok(Math.abs(target.rangeM! - 4000) < 200, `${target.rangeM} m`)
    assert.equal(target.aim, null)
  })

  it('says how far the lock radar has got', () => {
    const { game, run, lockOn } = startMatch(4000)
    game.order({ type: 'radar', on: true })
    run(5)
    const [contact] = game.contacts.values()
    game.order({ type: 'target', contactId: contact.id })
    run(0.2)
    assert.equal(findTarget(game)!.lock, 'off')
    game.order({ type: 'lock', on: true })
    run(0.5)
    assert.equal(findTarget(game)!.lock, 'measuring')
    lockOn()
    assert.equal(findTarget(game)!.lock, 'locked')
  })

  it('has a firing solution, a meeting point and the chance to hit once the target is locked', () => {
    const { game, theirs, lockOn } = startMatch(4000)
    theirs.velocity = { x: 100, y: 0, z: 0 }
    lockOn()
    const target = findTarget(game)!
    assert.ok(target.aim && target.intercept && target.motion)
    assert.ok(target.aim.seconds > 2.5 && target.aim.seconds < 3.5, `${target.aim.seconds} s`)
    assert.ok(target.hitChance > 0.05 && target.hitChance < 0.6, `${target.hitChance}`)
    // The guns must point ahead of where the target is now.
    assert.ok(target.aim.direction.x > target.direction!.x + 0.05)
    assert.ok(target.offRad! > 0.05)
    assert.ok(distance(target.motion.position, theirs.position) < 60)
    assert.ok(target.intercept.meetsAt.x > theirs.position.x)
    assert.ok(dot(target.direction!, target.direction!) > 0.99)
  })

  it('knows whether the target is coming closer', () => {
    const { game, theirs, lockOn } = startMatch(4000)
    theirs.velocity = { x: 0, y: 0, z: 100 }
    lockOn()
    assert.ok(Math.abs(findTarget(game)!.closingMps! - 100) < 10)
  })

  it('gives nowhere to shoot once the target is dead', () => {
    const { game, theirs, run, lockOn } = startMatch(3000)
    lockOn()
    assert.ok(findTarget(game)!.aim)
    theirs.destroyed = true
    run(1)
    const target = findTarget(game)!
    assert.equal(target.lock, 'locked')
    assert.equal(target.aim, null)
    assert.equal(target.hitChance, 0)
  })
})

describe('the next target', () => {
  it('is the nearest enemy ship first, then the ones further away, and then the nearest again', () => {
    const match = startMatch(8000)
    match.theirs.velocity = vec3(120, 0, 0)
    for (const number of [2, 3]) {
      const position = vec3(1500 * number, 0, -4000 - 3000 * number)
      const ship = createShip({ id: 90 + number, team: 1, number, design: 'brawler', position })
      ship.velocity = vec3(120, 0, 0)
      match.world.ships.push(ship)
    }
    assert.equal(nextTarget(match.game), null)
    match.game.order({ type: 'radar', on: true })
    match.run(12)
    const ranges: number[] = []
    for (let i = 0; i < 4; i++) {
      match.game.order({ type: 'target', contactId: nextTarget(match.game) })
      match.run(0.2)
      ranges.push(findTarget(match.game)!.rangeM!)
    }
    assert.ok(ranges[0] < ranges[1] && ranges[1] < ranges[2], ranges.join(', '))
    assert.ok(Math.abs(ranges[3] - ranges[0]) < 500, ranges.join(', '))
  })
})
