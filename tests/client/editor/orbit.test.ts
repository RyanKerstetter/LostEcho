import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  axisInView,
  frame,
  lookFrom,
  type Orbit,
  orbit,
  pan,
  poseOf,
  project,
  rayAt,
  STARTING_ORBIT,
  zoom,
} from '../../../src/client/editor/orbit.ts'
import { addScaled, distance, dot, sub, type Vec3 } from '../../../src/sim/math/vec3.ts'

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const near = (a: Vec3, b: Vec3, what = '') => assert.ok(distance(a, b) < 1e-6, `${what} ${JSON.stringify(a)}`)

/** Views from everywhere, near and far, with and without perspective. */
const views: Orbit[] = [false, true].flatMap((flat) =>
  [
    [0.4, 0.3],
    [2.5, -0.8],
    [-1, 1.2],
  ].map(([yaw, pitch]) => ({ ...STARTING_ORBIT, yaw, pitch, flat, centre: vec(1, 2, -3) })),
)

describe('the camera of the editor', () => {
  it('sends a ray through whatever is drawn at a place on the screen', () => {
    for (const view of views)
      for (const point of [vec(0, 0, 0), vec(3, 1, -7), vec(-4, 2, 5)]) {
        const at = project(view, point, 1.6)
        const { from, direction } = rayAt(view, at, 1.6)
        const along = dot(sub(point, from), direction)
        near(addScaled(from, direction, along), point, view.flat ? 'flat' : 'deep')
      }
  })

  it('shows its middle in the middle of the screen, with up at the top', () => {
    for (const view of views) {
      const middle = project(view, view.centre, 1.6)
      assert.ok(Math.hypot(middle.x, middle.y) < 1e-9)
      const above = project(view, addScaled(view.centre, vec(0, 1, 0), 1), 1.6)
      assert.ok(above.y > 0 && Math.abs(above.x) < 1e-6)
    }
  })

  it('looks from every side at the press of a key', () => {
    const from = {
      front: vec(0, 0, -1),
      back: vec(0, 0, 1),
      left: vec(-1, 0, 0),
      right: vec(1, 0, 0),
      top: vec(0, 1, 0),
      bottom: vec(0, -1, 0),
    }
    for (const [side, way] of Object.entries(from) as [keyof typeof from, Vec3][]) {
      const view = lookFrom(STARTING_ORBIT, side)
      near(sub(poseOf(view).position, view.centre), addScaled(vec(0, 0, 0), way, view.distance), side)
      assert.equal(view.flat, true)
    }
    const top = lookFrom(STARTING_ORBIT, 'top')
    const nose = project(top, addScaled(top.centre, vec(0, 0, -1), 1), 1)
    assert.ok(nose.y > 0 && Math.abs(nose.x) < 1e-6, 'the nose is up in the view from above')
  })

  it('turns with the pointer, but never over the top', () => {
    const turned = orbit(STARTING_ORBIT, 0.5, 10)
    assert.ok(turned.pitch <= Math.PI / 2)
    assert.notEqual(turned.yaw, STARTING_ORBIT.yaw)
    assert.equal(orbit(lookFrom(STARTING_ORBIT, 'front'), 0.1, 0).flat, false, 'and gets its perspective back')
  })

  it('moves what is under the pointer along with it', () => {
    for (const view of views)
      for (const aspect of [0.5, 1.6]) {
        const before = project(view, view.centre, aspect)
        const after = project(pan(view, { x: 0.2, y: -0.1 }, aspect), view.centre, aspect)
        assert.ok(Math.abs(after.x - before.x - 0.2) < 1e-6 && Math.abs(after.y - before.y + 0.1) < 1e-6)
      }
  })

  it('zooms within reason, and shows all of something', () => {
    let view = STARTING_ORBIT
    for (let i = 0; i < 100; i++) view = zoom(view, -1)
    assert.ok(view.distance >= 2)
    for (let i = 0; i < 200; i++) view = zoom(view, 1)
    assert.ok(view.distance <= 400)
    const all = frame(STARTING_ORBIT, { min: [-2, -2, -11], size: [5, 5, 19] })
    near(all.centre, vec(0.5, 0.5, -1.5))
    for (const aspect of [0.5, 1, 2.4])
      for (const side of [null, 'top', 'right'] as const)
        for (const corner of [vec(-2, -2, -11), vec(3, 3, 8), vec(-2, 3, 8)]) {
          const { x, y } = project(side ? lookFrom(all, side) : all, corner, aspect)
          assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1, `in a window with a shape of ${aspect} from ${side}`)
        }
  })

  it('knows the axis it looks along most', () => {
    assert.deepEqual(axisInView(lookFrom(STARTING_ORBIT, 'top')), { axis: 1, up: true })
    assert.deepEqual(axisInView(lookFrom(STARTING_ORBIT, 'front')), { axis: 2, up: false })
    assert.deepEqual(axisInView(lookFrom(STARTING_ORBIT, 'right')), { axis: 0, up: true })
  })
})
