import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cigar, diagonal, mulVec } from '../../src/sim/math/mat3.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { add, addScaled, distance, dot, normalize, scale, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'
import {
  advance,
  type Estimate,
  measureDirection,
  measurePosition,
  measureSpeedAlong,
  startEstimate,
} from '../../src/sim/computer/estimate.ts'

const CAMERA_ERROR_RAD = 0.005
const observer = vec3(300, -200, 100)
const rng = createRng(3)
const wobble = (size: number): Vec3 => scale(vec3(rng.normal(), rng.normal(), rng.normal()), size)

/** Finds a target that isn't moving with one radar echo, and then watches it with a camera, ten times a second. */
function watch(rangeM: number, looks: number, each?: (estimate: Estimate) => void) {
  const direction = normalize(wobble(1))
  const target = addScaled(observer, direction, rangeM)
  const estimate = startEstimate(add(target, wobble(15)), cigar(direction, 30, 20), 0)
  measureSpeedAlong(estimate, direction, 0, 1)
  for (let i = 1; i <= looks; i++) {
    advance(estimate, i / 10)
    const line = {
      origin: observer,
      direction: normalize(add(direction, wobble(CAMERA_ERROR_RAD))),
      errorRad: CAMERA_ERROR_RAD,
    }
    measureDirection(estimate, line, 0.1)
    each?.(estimate)
  }
  return { estimate, target, direction }
}

describe('measuring for a long time', () => {
  it('does not let rounding errors build up until the doubt turns negative', () => {
    const target = vec3(1000, 100, -3000)
    const estimate = startEstimate(add(target, wobble(2)), diagonal(4), 0)
    const direction = normalize(target)
    for (let i = 1; i < 10_000; i++) {
      advance(estimate, i / 5)
      measurePosition(estimate, add(target, wobble(2)), diagonal(4), 0.2)
      const line = { origin: vec3(0, 0, 0), direction: normalize(add(direction, wobble(0.005))), errorRad: 0.005 }
      if (i % 5 === 0) measureDirection(estimate, line, 0.2)
      if (i % 10 === 0) measureSpeedAlong(estimate, direction, rng.normal(), 1, 0.05)
      for (const doubt of [estimate.pp, estimate.vv])
        for (const j of [0, 4, 8]) assert.ok(doubt[j] > 0, `${doubt} after ${i} measurements`)
    }
    assert.ok(distance(estimate.position, target) < 10)
  })
})

describe('watching a target with a camera', () => {
  it('always leaves some doubt, however close the target is', () => {
    for (const rangeM of [300, 600, 1000, 3000, 20_000]) {
      for (let i = 0; i < 40; i++) {
        watch(rangeM, 20, ({ pp, vv }) => {
          const axis = normalize(wobble(1))
          assert.ok(dot(axis, mulVec(pp, axis)) > 0, `position at ${rangeM} m: ${pp}`)
          assert.ok(dot(axis, mulVec(vv, axis)) > 0, `speed at ${rangeM} m: ${vv}`)
        })
      }
    }
  })

  it('pins the target down sideways', () => {
    const { estimate, target, direction } = watch(2000, 100)
    const offBy = addScaled(estimate.position, target, -1)
    const sideways = addScaled(offBy, direction, -dot(offBy, direction))
    assert.ok(distance(sideways, vec3(0, 0, 0)) < 2000 * CAMERA_ERROR_RAD, `${distance(sideways, vec3(0, 0, 0))} m off`)
  })

  it('says nothing about how far away the target is', () => {
    const direction = vec3(0, 0, -1)
    const estimate = startEstimate(vec3(0, 0, -5000), cigar(direction, 400, 30), 0)
    for (let i = 0; i < 200; i++) measureDirection(estimate, { origin: vec3(0, 0, 0), direction, errorRad: 0.005 }, 0.1)
    assert.ok(Math.abs(Math.sqrt(estimate.pp[8]) - 400) < 0.01, `${Math.sqrt(estimate.pp[8])} m`)
    assert.ok(Math.sqrt(estimate.pp[0]) < 30)
  })
})
