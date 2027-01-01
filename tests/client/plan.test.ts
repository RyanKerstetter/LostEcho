import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { outlineOf } from '../../src/client/ui/plan.ts'
import { fromRows, type TileRow } from '../../src/sim/ships/tiles.ts'

const around = (rows: TileRow[], axis: 'x' | 'y') =>
  outlineOf(fromRows(rows), axis).reduce((sum, [x1, z1, x2, z2]) => sum + Math.abs(x2 - x1) + Math.abs(z2 - z1), 0)

describe('the outline of a hull on the plan', () => {
  const block: TileRow[] = [
    [0, 0, 0, 3],
    [1, 0, 0, 3],
  ]

  it('goes once around it, seen from above and from the side', () => {
    assert.equal(around(block, 'x'), 2 * (2 + 3))
    assert.equal(around(block, 'y'), 2 * (1 + 3))
  })

  it('does not show what is behind something else', () => {
    assert.equal(around([...block, [0, 1, 0, 3], [0, 2, 1, 1]], 'x'), 2 * (2 + 3))
  })

  it('has straight lines in one piece', () => {
    assert.equal(outlineOf(fromRows(block), 'x').length, 4)
  })
})
