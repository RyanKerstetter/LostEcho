import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { echoTexts } from '../../../src/client/editor/echo.ts'

describe('the echo of a ship in the editor', () => {
  it('is given for each side, and once where two sides are alike', () => {
    const echo = { left: 37.2, right: 37.2, bottom: 41, top: 1234, front: 2.52, back: 17.5 }
    assert.deepEqual(echoTexts(echo), {
      front: '2.5 M\u00b2',
      back: '18 M\u00b2',
      sides: '37 M\u00b2',
      top: '1,234 / 41 M\u00b2',
    })
    assert.equal(echoTexts({ ...echo, right: 9.96 }).sides, '37 / 10 M\u00b2')
    assert.equal(echoTexts({ ...echo, right: 37.4 }).sides, '37 M\u00b2', 'the difference is too small to be shown')
  })
})
