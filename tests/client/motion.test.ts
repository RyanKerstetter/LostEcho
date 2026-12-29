import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMotion } from '../../src/client/motion.ts'
import { IDENTITY } from '../../src/sim/math/quat.ts'
import { distance, vec3 } from '../../src/sim/math/vec3.ts'

const state = (time: number, position = vec3(0, 0, 0)) => ({
  time,
  position,
  velocity: vec3(100, 0, 0),
  acceleration: vec3(0, 0, 0),
  orientation: IDENTITY,
  angularVelocity: vec3(0, 0, 0),
})

describe('motion between updates', () => {
  it('carries a ship on at its speed until the next update arrives', () => {
    const motion = createMotion()
    motion.update(state(10), 10)
    assert.ok(distance(motion.at(10.08).position, vec3(8, 0, 0)) < 1e-9)
  })

  it('never jumps when an update disagrees, and soon settles on the new course', () => {
    const motion = createMotion()
    motion.update(state(10), 10)
    const before = motion.at(10.1).position
    motion.update(state(10.1, vec3(10, 6, 0)), 10.1)
    assert.ok(distance(motion.at(10.1).position, before) < 1e-6, 'no jump')
    assert.ok(distance(motion.at(10.6).position, vec3(60, 6, 0)) < 0.1, 'settled')
  })

  it('stops guessing if updates stop coming', () => {
    const motion = createMotion()
    motion.update(state(10), 10)
    assert.ok(motion.at(100).position.x <= 100)
  })
})
