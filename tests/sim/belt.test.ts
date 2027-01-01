import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  blockingRock,
  createBelt,
  reachTowards,
  type Rock,
  secondsToImpact,
  surfaceRadius,
} from '../../src/sim/belt.ts'
import { createRng } from '../../src/sim/math/rng.ts'
import { distance, dot, vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'

const BELT = {
  radiusM: 110_000,
  thicknessM: 60_000,
  spacingM: 20_000,
  smallestRockM: 400,
  largestRockM: 2200,
  boulders: 0,
  smallestBoulderM: 8,
}
const rockAt = (x: number, y: number, z: number, radiusM = 1000, id = 1): Rock => ({
  id: String(id),
  position: vec3(x, y, z),
  radiusM,
  seed: 11,
})

describe('the belt', () => {
  const belt = createBelt(BELT, createRng(1), [])

  it('keeps every rock at least the spacing from every other', () => {
    for (const a of belt) for (const b of belt) if (a !== b) assert.ok(distance(a.position, b.position) >= 20_000)
  })

  it('leaves no big holes: a typical rock has a neighbour not much further than the spacing', () => {
    const nearest = belt.map((a) =>
      Math.min(...belt.filter((b) => b !== a).map((b) => distance(a.position, b.position))),
    )
    const typical = nearest.reduce((sum, value) => sum + value, 0) / nearest.length
    assert.ok(typical < 24_000, `typical spacing was ${typical}`)
  })

  it('keeps rocks away from places that must stay clear', () => {
    const clear = [vec3(0, 0, 80_000), vec3(8000, 0, 80_000)]
    for (const rock of createBelt(BELT, createRng(2), clear))
      for (const place of clear) assert.ok(distance(rock.position, place) > 6000 + rock.radiusM)
  })
})

describe('the belt of a match', () => {
  const belts = [1, 2, 3].map((seed) => createBelt(SETTINGS.belt, createRng(seed), []))

  it('is different every time', () => {
    const [first, second] = belts.map((belt) => belt.map((rock) => rock.position.x))
    assert.notDeepEqual(first, second)
  })

  it('is flat: every rock is within 2 km of the centre line', () => {
    for (const belt of belts) for (const rock of belt) assert.ok(Math.abs(rock.position.y) <= 2000)
  })

  it('has rocks of every size, from as small as a ship to kilometres across', () => {
    for (const belt of belts) {
      const within = (low: number, high: number) =>
        belt.filter(({ radiusM }) => radiusM >= low && radiusM < high).length
      assert.ok(within(0, 20) >= 40, `${within(0, 20)} as small as a ship`)
      assert.ok(within(20, 100) >= 20, `${within(20, 100)} of the size of a house`)
      assert.ok(within(100, 400) >= 5, `${within(100, 400)} of a few hundred metres`)
      assert.ok(within(400, 3000) >= 12, `${within(400, 3000)} mountains`)
      assert.ok(Math.min(...belt.map((rock) => rock.radiusM)) >= 7)
      assert.ok(belt.length < 260, `${belt.length} rocks`)
    }
  })

  it('never has two rocks in one place', () => {
    for (const belt of belts)
      for (const a of belt)
        for (const b of belt)
          if (a !== b) assert.ok(distance(a.position, b.position) > 1.4 * (a.radiusM + b.radiusM) + 200)
  })
})

describe('rock shapes', () => {
  it('are lumpy, but never stray far from the stated size', () => {
    const rng = createRng(4)
    const rock = rockAt(0, 0, 0)
    const radii = Array.from({ length: 500 }, () => surfaceRadius(rock, rng.direction()))
    assert.ok(Math.max(...radii) <= 1400)
    assert.ok(Math.min(...radii) >= 600)
    assert.ok(Math.max(...radii) - Math.min(...radii) > 150, 'expected visible lumps')
  })

  it('reach as far to one side as their highest lump there', () => {
    const rng = createRng(4)
    for (let seed = 0; seed < 40; seed++) {
      const rock = { ...rockAt(0, 0, 0), seed }
      const way = rng.direction()
      const reach = reachTowards(rock, way)
      let highest = 0
      for (let i = 0; i < 4000; i++) {
        const other = rng.direction()
        highest = Math.max(highest, surfaceRadius(rock, other) * dot(other, way))
      }
      assert.ok(reach > highest - 25 && reach < highest + 60, `${reach} m, and a lump at ${highest} m`)
    }
  })

  it('are a plain ball if they stand for something else', () => {
    const ball = { ...rockAt(0, 0, 0), isBall: true as const }
    assert.ok(Math.abs(reachTowards(ball, vec3(0, 1, 0)) - 1400) < 1e-6)
  })
})

describe('line of sight', () => {
  const from = vec3(0, 0, 0)
  const to = vec3(0, 0, -50_000)

  it('is blocked by a rock in between', () => {
    assert.equal(blockingRock([rockAt(0, 0, -20_000, 1000, 9)], from, to)?.id, '9')
  })

  it('is clear when the rock is off to the side, beyond, or behind', () => {
    assert.equal(blockingRock([rockAt(2000, 0, -20_000)], from, to), null)
    assert.equal(blockingRock([rockAt(0, 0, -60_000)], from, to), null)
    assert.equal(blockingRock([rockAt(0, 0, 10_000)], from, to), null)
  })

  it('can ignore the rock being looked at', () => {
    const target = rockAt(0, 0, -50_000)
    assert.equal(blockingRock([target], from, to, target), null)
  })
})

describe('terrain warnings', () => {
  const rock = rockAt(0, 0, -11_000, 1000)

  it('count down to the moment a ship would hit a rock', () => {
    const seconds = secondsToImpact([rock], vec3(0, 0, 0), vec3(0, 0, -100))
    // The near side is 600 to 1400 m from the centre, so 96 to 104 seconds away.
    assert.ok(seconds !== null && seconds >= 96 && seconds <= 104, `${seconds} s`)
  })

  it('stay quiet when the ship will miss, is going away, or is not moving', () => {
    assert.equal(secondsToImpact([rock], vec3(3000, 0, 0), vec3(0, 0, -100)), null)
    assert.equal(secondsToImpact([rock], vec3(0, 0, 0), vec3(0, 0, 100)), null)
    assert.equal(secondsToImpact([rock], vec3(0, 0, 0), vec3(0, 0, 0)), null)
  })
})
