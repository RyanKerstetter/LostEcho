import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { creases } from '../../../src/client/editor/creases.ts'
import { fromRows } from '../../../src/sim/ships/tiles.ts'
import { blockRows } from '../../sim/blueprints.ts'

/** How long all the lines are together. Each is one tile long. */
const count = (...rows: Parameters<typeof blockRows>[]) =>
  creases(fromRows(rows.flatMap(([min, size]) => blockRows(min, size)))).length / 6

describe('the edges of a hull', () => {
  it('are the twelve of a box, whatever its size', () => {
    assert.equal(
      count([
        [0, 0, 0],
        [1, 1, 1],
      ]),
      12,
    )
    assert.equal(
      count([
        [0, 0, 0],
        [3, 2, 5],
      ]),
      4 * (3 + 2 + 5),
    )
  })

  it('are drawn once where two boxes meet, and also where they only touch', () => {
    assert.equal(
      count(
        [
          [0, 0, 0],
          [1, 1, 1],
        ],
        [
          [0, 0, 1],
          [1, 1, 1],
        ],
      ),
      16,
      'they are one longer box',
    )
    assert.equal(
      count(
        [
          [0, 0, 0],
          [1, 1, 1],
        ],
        [
          [1, 1, 0],
          [1, 1, 1],
        ],
      ),
      23,
    )
    // An L has the edges of a box, and one more on the inside for each that is gone.
    assert.equal(
      count(
        [
          [0, 0, 0],
          [2, 1, 1],
        ],
        [
          [0, 1, 0],
          [1, 1, 1],
        ],
      ),
      6 * 1 + 2 * 8,
    )
  })
})
