import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { alongAxis, onPlane, pickBox, pickTile, type Ray } from '../../../src/client/editor/pick.ts'
import { normalize, type Vec3 } from '../../../src/sim/math/vec3.ts'
import { fromRows, tileKey } from '../../../src/sim/ships/tiles.ts'
import { blockRows } from '../../sim/blueprints.ts'

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const ray = (from: Vec3, direction: Vec3): Ray => ({ from, direction: normalize(direction) })
const tiles = fromRows(blockRows([0, 0, 0], [3, 3, 3]))

describe('what is under the pointer', () => {
  it('is the first tile, with the side that is seen', () => {
    const hit = pickTile(tiles, ray(vec(1.5, 10, 1.5), vec(0, -1, 0)))!
    assert.deepEqual([hit.tile, hit.side], [tileKey([1, 2, 1]), 'top'])
    assert.ok(Math.abs(hit.distance - 7) < 1e-9)
    assert.equal(pickTile(tiles, ray(vec(5, 10, 1.5), vec(0, -1, 0))), null)
    assert.equal(pickTile(tiles, ray(vec(1.5, 10, 1.5), vec(0, 1, 0))), null)
  })

  it('is a box, with the side that is seen', () => {
    const hit = pickBox({ min: [0, 0, 0], size: [2, 1, 4] }, ray(vec(10, 0.5, 1), vec(-1, 0, 0)))!
    assert.equal(hit.side, 'right')
    assert.ok(Math.abs(hit.distance - 8) < 1e-9)
    assert.equal(pickBox({ min: [0, 0, 0], size: [2, 1, 4] }, ray(vec(10, 1.5, 1), vec(-1, 0, 0))), null)
    assert.equal(pickBox({ min: [0, 0, 0], size: [2, 1, 4] }, ray(vec(10, 0.5, 1), vec(1, 0, 0))), null, 'behind you')
  })

  it('is a place on a plane, if the plane is in front of you', () => {
    const down = ray(vec(0, 10, 0), vec(1, -1, 0))
    assert.ok(Math.abs(onPlane(down, 1, 2)!.x - 8) < 1e-9)
    assert.equal(onPlane(down, 1, 12), null)
    assert.equal(onPlane(ray(vec(0, 10, 0), vec(1, 0, 0)), 1, 2), null)
  })

  it('is how far along an axis the pointer is', () => {
    const from = vec(4, 10, 3)
    assert.ok(Math.abs(alongAxis(ray(from, vec(0, -1, 0)), vec(1, 0, 3), 0)! - 3) < 1e-9)
    assert.equal(
      alongAxis(ray(from, vec(1, 0, 0)), vec(1, 0, 3), 0),
      null,
      'looking straight along it, nobody can tell',
    )
  })
})
