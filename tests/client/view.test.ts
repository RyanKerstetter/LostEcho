import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createView, turnWithView } from '../../src/client/flight/view.ts'
import { FORWARD, fromAxisAngle, IDENTITY, multiply, type Quat, rotate, UP } from '../../src/sim/math/quat.ts'
import { distance, normalize, type Vec3, vec3 } from '../../src/sim/math/vec3.ts'

type View = ReturnType<typeof createView>
const ahead = (view: View): Vec3 => rotate(view.orientation(), FORWARD)
const near = (actual: Vec3, expected: Vec3) =>
  assert.ok(distance(actual, expected) < 0.01, `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`)
/** How far the view is turned while looking at something, over its whole way there. */
const settle = (view: View) => {
  let turned = 0
  for (let i = 0; i < 200; i++) {
    const before = ahead(view)
    view.step(0.02)
    turned += distance(before, ahead(view))
  }
  return turned
}

describe('the view outside', () => {
  it('starts behind the ship, and is level however the ship is rolled', () => {
    const view = createView()
    const rolled = multiply(fromAxisAngle(UP, 1), fromAxisAngle(FORWARD, 2))
    view.lookAhead(rolled)
    near(ahead(view), rotate(rolled, FORWARD))
    assert.ok(Math.abs(rotate(view.orientation(), vec3(1, 0, 0)).y) < 1e-9)
  })

  it('turns to something smoothly, the short way round', () => {
    const view = createView()
    view.lookAhead(fromAxisAngle(UP, 3))
    const goal = normalize(vec3(Math.sin(3), 0.4, -Math.cos(3)))
    view.lookAt(goal)
    near(ahead(view), rotate(fromAxisAngle(UP, 3), FORWARD))
    const turned = settle(view)
    near(ahead(view), goal)
    assert.ok(turned < 1, `it turned by ${turned}`)
  })

  it('goes wherever the mouse drags it, and forgets what it was turning to', () => {
    const view = createView()
    view.lookAt(vec3(1, 0, 0))
    view.drag(-0.5, 0)
    near(ahead(view), rotate(fromAxisAngle(UP, 0.5), FORWARD))
    settle(view)
    near(ahead(view), rotate(fromAxisAngle(UP, 0.5), FORWARD))
  })

  it('never tips over backwards', () => {
    const view = createView()
    view.drag(0, -100)
    assert.ok(rotate(view.orientation(), UP).y > 0)
  })
})

describe('turning the ship by hand', () => {
  it('turns the ship and the view together, along the screen', () => {
    const view = createView()
    let ship: Quat = multiply(IDENTITY, fromAxisAngle(FORWARD, 1.2))
    view.lookAhead(ship)
    ship = turnWithView(view, ship, 0.4, -0.2)
    near(rotate(ship, FORWARD), ahead(view))
    assert.ok(ahead(view).x > 0.3 && ahead(view).y > 0.1, 'right and up')
  })
})
