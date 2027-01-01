import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findTarget, nextTarget } from '../../src/client/targeting.ts'
import { applyCommand } from '../../src/sim/commands.ts'
import { moveOn, type Motion } from '../../src/sim/math/motion.ts'
import { distance, dot, vec3 } from '../../src/sim/math/vec3.ts'
import { componentsOf, createShip } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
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

  it('has its distance from the search radar, and shoots better by a lock than without one', () => {
    const { game, run, lockOn } = startMatch(8000)
    game.order({ type: 'radar', on: true })
    run(5)
    const [contact] = game.contacts.values()
    game.order({ type: 'target', contactId: contact.id })
    run(0.2)
    const target = findTarget(game)!
    assert.ok(Math.abs(target.rangeM! - 8000) < 200, `${target.rangeM} m`)
    assert.ok(target.aim)
    lockOn()
    assert.ok(findTarget(game)!.hitChance > 2 * target.hitChance)
  })

  it('says how far the lock radar has got', () => {
    // Too far to see it, or it would be well known before the radar is on.
    const { game, run, lockOn } = startMatch(15_000)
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

  it('says so when the lock radar has been shot off, instead of searching for ever', () => {
    const { game, mine, run, lockOn } = startMatch(15_000)
    lockOn()
    componentsOf(mine, 'lockRadar')[0].integrity = 0
    run(3)
    assert.equal(findTarget(game)!.lock, 'destroyed')
  })

  it('moves smoothly while a ship is only followed by the search radar, however far off each sweep finds it', () => {
    const { world, game, theirs, run, pick } = startMatch(20_000)
    const { id } = pick()
    applyCommand(world, 1, { type: 'allThrusters', shipId: theirs.id, on: true })
    let [corrected, jumped, spedUp] = [0, 0, 0]
    let before: { shown: Motion; fix: Motion } | null = null
    for (let i = 0; i < 200; i++) {
      run(0.1)
      const contact = game.contacts.get(id)!
      const shown = game.motionOf(contact)!
      const fix = { ...contact.fix!, acceleration: vec3(0, 0, 0) }
      if (before) {
        corrected = Math.max(corrected, distance(fix.position, moveOn(before.fix, 0.1).position))
        jumped = Math.max(jumped, distance(shown.position, moveOn(before.shown, 0.1).position))
        spedUp = Math.max(spedUp, distance(shown.velocity, before.shown.velocity))
      }
      before = { shown, fix }
    }
    assert.ok(corrected > 40, `the sweeps only correct it by ${corrected} m`)
    assert.ok(jumped < corrected / 4, `jumps by ${jumped} m`)
    assert.ok(spedUp < 10, `jumps by ${spedUp} m/s`)
    const really = game.motionOf(game.contacts.get(id)!)!
    assert.ok(distance(really.position, theirs.position) < 250, 'it doesn’t lag behind')
  })

  it('has a firing solution, a meeting point and the chance to hit once the target is locked', () => {
    const { game, theirs, lockOn } = startMatch(4000)
    theirs.velocity = { x: 100, y: 0, z: 0 }
    lockOn()
    const target = findTarget(game)!
    assert.ok(target.aim && target.intercept && target.motion)
    assert.ok(target.aim.seconds > 2.5 && target.aim.seconds < 3.5, `${target.aim.seconds} s`)
    assert.ok(target.hitChance > 0.4 && target.hitChance < 0.95, `${target.hitChance}`)
    // The guns must point ahead of where the target is now.
    assert.ok(target.aim.direction.x > target.direction!.x + 0.05)
    assert.ok(target.turnRad! > 0.01)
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
      const ship = createShip({ id: 90 + number, team: 1, number, design: BRAWLER, position })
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
