import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isMoving } from '../../src/sim/computer/classify.ts'
import { isSteady } from '../../src/sim/computer/lock.ts'
import { createPicture } from '../../src/sim/computer/picture.ts'
import { viewTrack } from '../../src/sim/computer/target.ts'
import { moveOn } from '../../src/sim/math/motion.ts'
import { distance, dot, normalize, sub, vec3 } from '../../src/sim/math/vec3.ts'
import type { Battlefield } from '../../src/sim/sensors/runSensors.ts'
import { componentsOf, type Ship } from '../../src/sim/ship.ts'
import { facingSouth, field, KM, rock, ship, trackOf, transmit, watch } from './battlefield.ts'

const dish = (s: Ship) => componentsOf(s, 'lockRadar')[0]

/** A few sweeps of the ordinary radar to find the target, and then only the lock radar. */
const lockOn = (battlefield: Battlefield, me: Ship, them: Ship) => {
  transmit(me)
  watch(battlefield, 10)
  transmit(me, false)
  me.targetId = trackOf(battlefield, them)!.id
  dish(me).state.on = true
}

/** Breaks everything on a ship that can hear radars. */
const deafen = (ship: Ship) => {
  for (const part of [...componentsOf(ship, 'passiveRadar'), ...componentsOf(ship, 'radar')]) part.integrity = 0
}

describe('the lock radar', () => {
  const chase = (seed = 42) => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 6 * KM, 1 * KM, -14 * KM, facingSouth)
    them.velocity = vec3(-150, 20, 60)
    them.acceleration = vec3(3, 0, -9)
    const battlefield = field([me, them], [], seed)
    lockOn(battlefield, me, them)
    return { me, them, battlefield }
  }

  it('measures where its target is, how fast it is going and how hard it is accelerating', () => {
    const { them, battlefield } = chase()
    watch(battlefield, 6)
    const { fix, lock } = trackOf(battlefield, them)!
    assert.ok(lock && isSteady(lock.estimate), 'six seconds should be enough')
    assert.ok(fix?.acceleration, 'only a lock gives an acceleration')
    const now = moveOn({ ...fix, acceleration: fix.acceleration }, battlefield.time - fix.at)
    assert.ok(distance(now.position, them.position) < 25, `${distance(now.position, them.position)} m off`)
    assert.ok(distance(now.velocity, them.velocity) < 8, `${distance(now.velocity, them.velocity)} m/s off`)
    assert.ok(
      distance(now.acceleration, them.acceleration) < 5,
      `${distance(now.acceleration, them.acceleration)} m/s2`,
    )
  })

  it('is never quite exact', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { them, battlefield } = chase(seed)
      watch(battlefield, 6)
      const fix = trackOf(battlefield, them)!.fix!
      const now = moveOn({ ...fix, acceleration: fix.acceleration! }, battlefield.time - fix.at)
      assert.ok(distance(now.position, them.position) > 0.2, `only ${distance(now.position, them.position)} m off`)
      assert.ok(distance(now.velocity, them.velocity) > 0.05)
    }
  })

  it('needs a few seconds before it can be trusted', () => {
    const { them, battlefield } = chase()
    watch(battlefield, 0.6)
    const early = trackOf(battlefield, them)!.lock
    assert.ok(early && !isSteady(early.estimate))
  })

  it('notices within a few seconds when the target starts to burn or stops', () => {
    const offBy = Array.from({ length: 21 }, (_, seed) => {
      const { them, battlefield } = chase(seed)
      watch(battlefield, 8)
      them.acceleration = vec3(0, 0, 18)
      watch(battlefield, 5)
      return distance(trackOf(battlefield, them)!.fix!.acceleration!, them.acceleration)
    }).sort((a, b) => a - b)
    assert.ok(offBy[10] < 9, `typically ${offBy[10]} m/s2 off, after a change of 28`)
  })

  it('stays usable while the target weaves about, though it is less exact', () => {
    const { me, them, battlefield } = chase()
    watch(battlefield, 8)
    let usable = 0
    let unsure = 0
    for (let turn = 0; turn < 4; turn++) {
      them.acceleration = vec3(turn % 2 ? 18 : -18, 0, 0)
      watch(battlefield, 4, () => {
        const track = trackOf(battlefield, them)!
        if (track.lock?.settled && viewTrack(track, me, battlefield.time)!.solution) usable++
        if (!isSteady(track.lock!.estimate)) unsure++
      })
    }
    assert.equal(usable, 4 * 80)
    assert.ok(unsure > 80, 'dodging does make it less sure')
  })

  it('follows a target that switches its engine on and off without jumping about', () => {
    const jumps: number[] = []
    const errors: number[] = []
    for (let seed = 1; seed <= 5; seed++) {
      const { them, battlefield } = chase(seed)
      them.acceleration = vec3(0, 0, 0)
      watch(battlefield, 8)
      for (let turn = 0; turn < 6; turn++) {
        them.acceleration = turn % 2 ? vec3(0, 0, 0) : vec3(17, 0, 5)
        let before = trackOf(battlefield, them)!.fix!.velocity
        watch(battlefield, 5, () => {
          const { velocity } = trackOf(battlefield, them)!.fix!
          jumps.push(distance(velocity, before))
          errors.push(distance(velocity, them.velocity))
          before = velocity
        })
      }
    }
    const share = (values: number[], part: number) => values.sort((a, b) => a - b)[Math.floor(values.length * part)]
    assert.ok(share(errors, 0.9) < 19, `up to ${share(errors, 0.9).toFixed(1)} m/s off`)
    assert.ok(share(jumps, 0.99) < 14, `jumps by ${share(jumps, 0.99).toFixed(1)} m/s`)
  })

  it('knows at once how fast a target comes closer, also when that changes', () => {
    const errors: number[] = []
    for (let seed = 1; seed <= 5; seed++) {
      const { me, them, battlefield } = chase(seed)
      watch(battlefield, 8)
      for (let turn = 0; turn < 4; turn++) {
        them.acceleration = turn % 2 ? vec3(0, 0, 0) : vec3(0, 0, 18)
        watch(battlefield, 5, () => {
          const { velocity } = trackOf(battlefield, them)!.fix!
          const towards = normalize(sub(them.position, me.position))
          errors.push(Math.abs(dot(sub(velocity, them.velocity), towards)))
        })
      }
    }
    const typical = errors.sort((a, b) => a - b)[Math.floor(errors.length * 0.95)]
    assert.ok(typical < 4, `up to ${typical.toFixed(1)} m/s off`)
  })

  it('is heard by the ship it points at and by nobody else, not even one 5 degrees away', () => {
    const me = ship(0, 0, 0, 0)
    const target = ship(1, 0, 0, -20 * KM, facingSouth)
    const nearby = ship(1, 2 * KM, 0, -20 * KM, facingSouth)
    const battlefield = field([me, target, nearby])
    lockOn(battlefield, me, target)
    battlefield.pictures[1] = createPicture(1)
    watch(battlefield, 5)
    const heard = trackOf(battlefield, me)
    assert.ok(heard, 'the target hears it')
    assert.deepEqual(
      heard.bearings.map((bearing) => bearing.shipId),
      [target.id],
    )
    assert.ok(target.lockWarningS !== null && battlefield.time - target.lockWarningS < 1, 'the target is warned')
    assert.equal(nearby.lockWarningS, null)
  })

  it('goes unnoticed by a target that can’t listen any more', () => {
    const { me, them, battlefield } = chase()
    deafen(them)
    them.lockWarningS = null
    battlefield.pictures[1] = createPicture(1)
    watch(battlefield, 5)
    assert.equal(trackOf(battlefield, me), undefined)
    assert.equal(them.lockWarningS, null)
  })

  it('cannot see through a rock, and loses a target that slips behind one', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, -1500, 0, -20 * KM, facingSouth)
    const battlefield = field([me, them], [rock(1, vec3(2 * KM, 0, -15 * KM))])
    lockOn(battlefield, me, them)
    watch(battlefield, 5)
    assert.ok(trackOf(battlefield, them)!.lock, 'locked while there is a clear line')
    them.velocity = vec3(300, 0, 0)
    watch(battlefield, 14)
    assert.ok(Math.abs(them.position.x - 2700) < 1)
    assert.equal(trackOf(battlefield, them)?.lock ?? null, null, 'hidden by the rock')
  })

  it('can find a target from a direction alone, if this ship is the one that heard it', () => {
    const locksWhenHeardBy = (listener: 'me' | 'friend') => {
      const me = ship(0, 0, 0, 0)
      const friend = ship(0, 200, 0, 0)
      const them = ship(1, 5 * KM, 0, -25 * KM, facingSouth)
      componentsOf(them, 'radar')[0].state.transmitting = true
      deafen(listener === 'me' ? friend : me)
      const battlefield = field([me, friend, them])
      watch(battlefield, 3)
      const track = trackOf(battlefield, them)!
      assert.equal(track.fix, null, 'one listener has no position')
      me.targetId = track.id
      dish(me).state.on = true
      watch(battlefield, 2)
      return trackOf(battlefield, them)!.lock !== null
    }
    assert.equal(locksWhenHeardBy('me'), true)
    assert.equal(locksWhenHeardBy('friend'), false)
  })

  it('leaves behind a good position when it is switched off', () => {
    const { me, them, battlefield } = chase()
    them.acceleration = vec3(0, 0, 0)
    watch(battlefield, 8)
    dish(me).state.on = false
    watch(battlefield, 5)
    const track = trackOf(battlefield, them)!
    assert.equal(track.lock, null)
    assert.equal(track.fix!.acceleration, null)
    const now = moveOn({ ...track.fix!, acceleration: vec3(0, 0, 0) }, battlefield.time - track.fix!.at)
    assert.ok(distance(now.position, them.position) < 150, `${distance(now.position, them.position)} m off`)
  })

  it('can be pointed at a rock by mistake, and finds that it is not moving', () => {
    const me = ship(0, 0, 0, 0)
    const battlefield = field([me], [rock(1, vec3(0, 0, -48 * KM), 1200)])
    componentsOf(me, 'radar')[0].state.transmitting = true
    watch(battlefield, 3)
    const [track] = battlefield.pictures[0].tracks.values()
    me.targetId = track.id
    dish(me).state.on = true
    watch(battlefield, 8)
    assert.ok(track.lock)
    assert.equal(track.moved || isMoving(track.estimate!, null), false)
  })
})

describe('a target', () => {
  it('is forgotten once its signal is gone', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -30 * KM, facingSouth)
    const battlefield = field([me, them])
    lockOn(battlefield, me, them)
    battlefield.pictures[0].tracks.clear()
    watch(battlefield, 1.1)
    assert.equal(me.targetId, null)
    assert.equal(dish(me).state.on, false)
  })

  it('is recognised as a wreck once a sensor sees it destroyed', () => {
    const me = ship(0, 0, 0, 0)
    const them = ship(1, 0, 0, -10 * KM, facingSouth)
    const battlefield = field([me, them])
    lockOn(battlefield, me, them)
    watch(battlefield, 3)
    assert.equal(trackOf(battlefield, them)!.wrecked, false)
    them.destroyed = true
    watch(battlefield, 1)
    assert.equal(trackOf(battlefield, them)!.wrecked, true)
  })
})
