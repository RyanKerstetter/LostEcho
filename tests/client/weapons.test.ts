import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { weaponStates } from '../../src/client/panels/weapons.ts'
import { type Component, forGuns } from '../../src/sim/components/kinds.ts'
import { findTarget } from '../../src/client/targeting.ts'
import { IDENTITY } from '../../src/sim/math/quat.ts'
import { createShip } from '../../src/sim/ship.ts'
import { designFor } from '../../src/sim/ships/compile.ts'
import { smallShip } from '../sim/blueprints.ts'
import { lance } from '../sim/railguns.ts'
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
    const match = startMatch(8000)
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.run(0.2)
    assert.equal(texts(match)[2], 'NO TARGET')
    match.pick()
    const [target, lock, guns] = texts(match)
    assert.match(target, /^(S\d\d|ROCK)  (7\.9|8\.\d) KM$/)
    assert.equal(lock, 'OFF')
    assert.match(guns, /^HIT [1-4]%$/)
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
    const match = startMatch(35_000)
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

describe('a ship with a turret', () => {
  /** The small ship with a turret under it in place of its gun. */
  const plans = {
    ...smallShip,
    layout: {
      ...smallShip.layout,
      mounts: [
        { id: 'turret-1', part: 'turret-40', hardpoint: 'hardpoint-4', turned: false },
        { id: 'lock-radar-1', part: 'lock-radar-1', hardpoint: 'hardpoint-1', turned: false },
      ],
      parts: [...smallShip.layout.parts, { id: 'radar-1', part: 'radar-x10', at: [-1, 1, -4], axes: 'xyz' } as const],
    },
  }
  const setUp = (theirs: { x: number; y: number; z: number }) => {
    const match = startMatch(3000)
    const { id, position } = match.mine
    const ship = createShip({ id, team: 0, number: 1, design: designFor(plans), position, orientation: IDENTITY })
    ship.weaponsFree = forGuns(false)
    match.world.ships[0] = ship
    match.theirs.position = theirs
    match.receive()
    match.lockOn()
    match.game.order({ type: 'weapon', weapon: 'autocannon', on: true })
    match.run(0.1)
    return match
  }

  it('fires to the side without turning', () => {
    const match = setUp({ x: 1500, y: -400, z: 1500 })
    for (let i = 0; i < 40 && !/^FIRING/.test(texts(match)[2]); i++) match.run(0.1)
    assert.match(texts(match)[2], /^FIRING/)
    assert.equal(findTarget(match.game)?.turnRad, 0)
  })

  it('has to turn when the target is over the ship', () => {
    const match = setUp({ x: 0, y: 1500, z: 1500 })
    assert.match(texts(match)[2], /^TURN \d+°$/)
    assert.ok(findTarget(match.game)!.turnRad! > 1)
  })
})

describe('a ship with a railgun', () => {
  const setUp = (theirs = { x: 0, y: 0, z: -2500 }) => {
    const match = startMatch(3000)
    const { id, position } = match.mine
    const ship = createShip({ id, team: 0, number: 1, design: lance(), position, orientation: IDENTITY })
    ship.weaponsFree = forGuns(false)
    match.world.ships[0] = ship
    match.theirs.position = theirs
    match.theirs.safe = true
    match.receive()
    const allow = () => match.game.order({ type: 'weapon', weapon: 'railgun', on: true })
    return { ...match, ship, allow, state: () => weaponStates(match.game).railgun[0] }
  }

  it('says what the railgun waits for, and how long it still has to charge', () => {
    const { state, allow, run, pick } = setUp()
    assert.equal(state(), 'OFF')
    allow()
    run(0.1)
    assert.equal(state(), 'NO TARGET')
    pick()
    for (let i = 0; i < 50 && !/^FIRING/.test(state()); i++) run(0.1)
    assert.match(state(), /^FIRING {2}HIT \d+%$/)
    run(5)
    assert.match(state(), /^CHARGING {2}5\d S$/)
  })

  it('says that it is still aiming while the chance gets better', () => {
    const { state, allow, run, lockOn, theirs } = setUp({ x: 0, y: 0, z: -9000 })
    theirs.safe = true
    allow()
    const said: string[] = []
    lockOn()
    for (let i = 0; i < 150 && !/^FIRING/.test(state()); i++) {
      run(0.1)
      said.push(state())
    }
    const aiming = said.filter((text) => /^AIMING {2}HIT \d+%$/.test(text))
    assert.ok(aiming.length > 5, said.join(', '))
    assert.match(said.at(-1)!, /^FIRING/)
  })

  it('says how far the ship has to turn', () => {
    const { state, allow, pick, game, run } = setUp({ x: 1500, y: 0, z: 0 })
    pick()
    allow()
    run(0.1)
    assert.match(state(), /^TURN [4-6]\d°$/)
    const target = findTarget(game)!
    assert.ok(target.turnRad! > 0.7 && target.turnRad! < 1.1)
    assert.ok(target.aim!.seconds < 1, 'it aims with the railgun')
  })

  it('says when something is in the way', () => {
    const { state, allow, pick, run, world } = setUp()
    pick()
    run(3)
    const friend = createShip({ id: 77, team: 0, number: 2, design: lance(), position: { x: 0, y: 0, z: -900 } })
    world.ships.push(friend)
    run(0.2)
    allow()
    run(0.5)
    assert.equal(state(), 'BLOCKED')
  })

  it('is out of range where the player says so', () => {
    const { state, allow, pick, run, game } = setUp()
    pick()
    game.order({ type: 'fireFrom', weapon: 'railgun', rangeM: 1000 })
    allow()
    run(1)
    assert.equal(state(), 'OUT OF RANGE')
  })
})
