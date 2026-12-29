import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { weaponStates } from '../../src/client/panels/weapons.ts'
import type { Component } from '../../src/sim/components/kinds.ts'
import { startMatch } from './match.ts'

type Match = ReturnType<typeof startMatch>
const texts = ({ game }: Match) => {
  const { target, lock, guns, ciws } = weaponStates(game)
  return [target[0], lock[0], guns[0], ciws[0]]
}
const part = ({ mine }: Match, slot: string): Component => mine.components.find((c) => c.slot === slot)!

describe('the weapons page', () => {
  it('starts with the guns on, waiting for a target', () => {
    assert.deepEqual(texts(startMatch(4000, { gunsOff: false })), ['NO TARGET', 'OFF', 'NO TARGET', 'NO TARGET'])
  })

  it('shows the target by name and distance, and says what the guns are waiting for', () => {
    const match = startMatch(4000)
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.run(0.2)
    assert.equal(texts(match)[2], 'NO TARGET')
    match.pick()
    const [target, lock, guns] = texts(match)
    assert.match(target, /^S\d\d  (3\.9|4\.\d) KM$/)
    assert.equal(lock, 'OFF')
    assert.equal(guns, 'NO LOCK')
  })

  it('goes nose on: from turning, to firing with the chance to hit', () => {
    const match = startMatch(2500)
    match.theirs.position = { x: 1800, y: 0, z: 0 }
    match.lockOn()
    match.game.order({ type: 'noseOn', on: true })
    match.run(0.3)
    assert.equal(texts(match)[1], 'LOCKED')
    assert.match(texts(match)[2], /^TURN \d+°$/)
    for (let i = 0; i < 100 && !/FIRING/.test(texts(match)[2]); i++) match.run(0.2)
    assert.match(texts(match)[2], /^FIRING  HIT \d+%$/)
  })

  it('says when the target is out of range', () => {
    const match = startMatch(12_000)
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.game.order({ type: 'weapon', weapon: 'ciws', on: true })
    match.lockOn()
    assert.deepEqual(texts(match).slice(2), ['OUT OF RANGE', 'OUT OF RANGE'])
  })

  it('goes by the range the player set', () => {
    const match = startMatch(3000)
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.game.order({ type: 'fireFrom', weapon: 'autocannon', rangeM: 2000 })
    match.lockOn()
    assert.equal(texts(match)[2], 'OUT OF RANGE')
    match.game.order({ type: 'fireFrom', weapon: 'autocannon', rangeM: 5000 })
    match.run(0.5)
    assert.match(texts(match)[2], /^FIRING/)
  })

  it('says when the target is dead', () => {
    const match = startMatch(4000)
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.lockOn()
    match.theirs.destroyed = true
    match.run(3)
    assert.match(texts(match)[0], /DESTROYED/)
    assert.equal(texts(match)[2], 'NO TARGET')
  })

  it('says why the lock radar does not work', () => {
    const match = startMatch(4000)
    match.pick()
    const radar = part(match, 'lock-radar')
    radar.enabled = false
    match.run(0.2)
    assert.equal(texts(match)[1], 'SWITCHED OFF')
    radar.integrity = 0
    match.run(0.2)
    assert.equal(texts(match)[1], 'DESTROYED')
  })
})
