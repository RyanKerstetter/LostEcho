import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { stepFrom } from '../../src/client/panels/autopilot.ts'
import { describeDamage } from '../../src/client/panels/feedback.ts'

describe('the settings of the autopilot', () => {
  const steps = [50, 100, 200, null]

  it('go up and down one step at a time, up to no limit at all', () => {
    assert.equal(stepFrom(steps, 100, 1), 200)
    assert.equal(stepFrom(steps, 200, 1), null)
    assert.equal(stepFrom(steps, null, 1), null)
    assert.equal(stepFrom(steps, null, -1), 200)
    assert.equal(stepFrom(steps, 50, -1), 50)
  })

  it('come back to the list from a value that is not on it', () => {
    assert.equal(stepFrom(steps, 120, 1), 200)
    assert.equal(stepFrom(steps, 120, -1), 100)
  })
})

describe('what a hit has done', () => {
  const entry = (slot: string, lost: number, destroyed = false) => ({ slot, lost, destroyed, faults: [] })

  it('names what is lost first, then the worst damage', () => {
    const text = describeDamage([entry('hull', 0.2), entry('gyro', 0.45), entry('radar', 0.3, true)])
    assert.equal(text, 'RADAR LOST, GYROS \u221245%, HULL \u221220%')
  })

  it('says so when a round did nothing', () => {
    assert.equal(describeDamage([]), 'NO DAMAGE')
    assert.equal(describeDamage([entry('hull', 0.001)]), 'NO DAMAGE')
  })
})
