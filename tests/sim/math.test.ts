import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  between,
  FORWARD,
  fromAxisAngle,
  headingOf,
  IDENTITY,
  lookAlong,
  multiply,
  RIGHT,
  rotate,
  toRotationVector,
  UP,
} from '../../src/sim/math/quat.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { type Vec3, vec3 } from '../../src/sim/math/vec3.ts'

const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

const nearVec = (actual: Vec3, expected: Vec3, tolerance = 1e-9) => {
  near(actual.x, expected.x, tolerance)
  near(actual.y, expected.y, tolerance)
  near(actual.z, expected.z, tolerance)
}

describe('rotations', () => {
  it('turns the nose left for a positive quarter turn about up', () => {
    nearVec(rotate(fromAxisAngle(vec3(0, 1, 0), Math.PI / 2), vec3(0, 0, -1)), vec3(-1, 0, 0))
  })

  it('applies the right-hand rotation first when multiplying', () => {
    const yawLeft = fromAxisAngle(vec3(0, 1, 0), Math.PI / 2)
    const pitchUp = fromAxisAngle(vec3(1, 0, 0), Math.PI / 2)
    // Pitching up points the nose at +y. Yawing about y then leaves it there.
    nearVec(rotate(multiply(yawLeft, pitchUp), vec3(0, 0, -1)), vec3(0, 1, 0))
  })

  it('finds the shortest turn between two directions', () => {
    const turn = between(vec3(0, 0, -1), vec3(1, 0, 0))
    nearVec(rotate(turn, vec3(0, 0, -1)), vec3(1, 0, 0))
    nearVec(toRotationVector(turn), vec3(0, -Math.PI / 2, 0))
  })

  it('still finds a half turn between opposite directions', () => {
    nearVec(rotate(between(vec3(0, 0, -1), vec3(0, 0, 1)), vec3(0, 0, -1)), vec3(0, 0, 1))
  })

  it('takes the short way round when a turn is more than half a circle', () => {
    nearVec(toRotationVector(fromAxisAngle(vec3(0, 1, 0), 1.5 * Math.PI)), vec3(0, -Math.PI / 2, 0))
  })

  it('gives no turn for the identity', () => {
    nearVec(toRotationVector(IDENTITY), vec3(0, 0, 0))
  })
})

describe('headings', () => {
  it('reads north, east and up the way a compass does', () => {
    near(headingOf(vec3(0, 0, -1)).headingDeg, 0)
    near(headingOf(vec3(5, 0, 0)).headingDeg, 90)
    near(headingOf(vec3(0, 0, 1)).headingDeg, 180)
    near(headingOf(vec3(-1, 0, 0)).headingDeg, 270)
    near(headingOf(vec3(0, 1, -1)).elevationDeg, 45)
  })
})

describe('looking along a direction', () => {
  it('points the nose that way and keeps the top up', () => {
    for (const [x, y, z] of [
      [0, 0, -1],
      [0, 0, 1],
      [1, 0, 0],
      [-3, 2, 5],
      [0.1, -4, -0.2],
    ]) {
      const length = Math.hypot(x, y, z)
      const orientation = lookAlong(vec3(x, y, z))
      nearVec(rotate(orientation, FORWARD), vec3(x / length, y / length, z / length))
      assert.ok(rotate(orientation, UP).y >= 0, 'it is upside down')
      near(rotate(orientation, RIGHT).y, 0)
    }
  })
})

describe('random numbers', () => {
  it('repeats exactly for the same seed, and differs for another', () => {
    const draw = (seed: number) => {
      const rng = createRng(seed)
      return [rng.next(), rng.next(), rng.next()]
    }
    assert.deepEqual(draw(7), draw(7))
    assert.notDeepEqual(draw(7), draw(8))
  })

  it('makes normal numbers with a mean of 0 and a spread of 1', () => {
    const rng = createRng(3)
    const values = Array.from({ length: 20_000 }, () => rng.normal())
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
    near(mean, 0, 0.03)
    near(variance, 1, 0.05)
  })

  it('picks directions evenly over the whole sphere', () => {
    const rng = createRng(5)
    const directions = Array.from({ length: 6000 }, () => rng.direction())
    for (const direction of directions) near(Math.hypot(direction.x, direction.y, direction.z), 1, 1e-9)
    // A third of a sphere's area is within a third of its height of the equator.
    const nearEquator = directions.filter((direction) => Math.abs(direction.y) < 1 / 3).length / directions.length
    near(nearEquator, 1 / 3, 0.03)
  })
})
