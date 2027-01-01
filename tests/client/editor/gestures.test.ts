import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sizeText, stepsTo } from '../../../src/client/editor/gestures.ts'

describe('a stroke of the pointer', () => {
  it('leaves no gaps, however fast it is', () => {
    const steps = stepsTo({ x: 10, y: 20 }, { x: 110, y: -30 }, 6)
    assert.deepEqual(steps.at(-1), { x: 110, y: -30 })
    let before = { x: 10, y: 20 }
    for (const step of steps) {
      assert.ok(Math.hypot(step.x - before.x, step.y - before.y) <= 6)
      before = step
    }
  })

  it('gets there in one step if it isn\u2019t far', () => {
    assert.deepEqual(stepsTo({ x: 10, y: 20 }, { x: 12, y: 21 }, 6), [{ x: 12, y: 21 }])
    assert.deepEqual(stepsTo({ x: 10, y: 20 }, { x: 10, y: 20 }, 6), [{ x: 10, y: 20 }])
  })
})

describe('the size of something', () => {
  it('is written across, along and up, like the axes', () => {
    assert.equal(sizeText([3, 2, 5]), '3\u00d75\u00d72')
  })
})
