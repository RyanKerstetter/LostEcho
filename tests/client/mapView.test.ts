import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMapView, type MapView, toScreen, toWorld } from '../../src/client/radar/mapView.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'

const view = (changes: Partial<MapView> = {}): MapView => ({
  ...createMapView(),
  width: 400,
  height: 300,
  centre: vec3(0, 0, 0),
  metresPerPixel: 100,
  ...changes,
})
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`)

describe('the map', () => {
  it('shows north up and east right when looked at from straight above', () => {
    const north = toScreen(view(), vec3(0, 0, -5000))
    near(north.x, 200)
    near(north.y, 100)
    const east = toScreen(view(), vec3(5000, 0, 0))
    near(east.x, 250)
    near(east.y, 150)
  })

  it('can be turned round so the far team also starts at the bottom', () => {
    const north = toScreen(view({ turn: Math.PI }), vec3(0, 0, -5000))
    near(north.x, 200)
    near(north.y, 200)
  })

  it('lifts things that are above the belt when tilted', () => {
    assert.ok(toScreen(view({ tilt: 0.8 }), vec3(0, 5000, 0)).y < 150)
    near(toScreen(view(), vec3(0, 5000, 0)).y, 150)
  })

  it('finds the place under the pointer, at a chosen height', () => {
    const tilted = view({ turn: 0.7, tilt: 0.6, centre: vec3(1000, 200, -3000) })
    const place = vec3(12_000, 1500, -8000)
    const back = toWorld(tilted, toScreen(tilted, place), 1500)
    near(back.x, place.x)
    near(back.y, place.y)
    near(back.z, place.z)
  })
})
