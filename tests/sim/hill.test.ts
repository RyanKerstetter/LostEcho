import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { holderOf, type Score } from '../../src/sim/hill.ts'
import { vec3 } from '../../src/sim/math/vec3.ts'
import { SETTINGS } from '../../src/sim/settings.ts'
import { createShip, intactShare, type Ship } from '../../src/sim/ship.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { createWorld, type World } from '../../src/sim/world.ts'
import { run } from './battlefield.ts'

const { radiusM, pointsToWin } = SETTINGS.hill

/** A match without rocks, with one team's ships at `ours` metres from the middle and the other's at `theirs`. */
function holdingAt(ours: number[], theirs: number[]) {
  const world = createWorld(1)
  world.rocks = []
  const place = (team: 0 | 1, distances: number[], side: number) =>
    distances.map((x, i) =>
      createShip({
        id: team * 3 + i + 1,
        team,
        number: i + 1,
        design: BRAWLER,
        position: vec3(side * x, i * 500, 0),
      }),
    )
  world.ships = [...place(0, ours, 1), ...place(1, theirs, -1)]
  return world
}
const scoreOf = (world: World): Score => {
  assert.ok(world.score)
  return world.score
}
const break_ = (ship: Ship, share: number) => {
  for (const component of ship.components) component.integrity = component.kind === 'hull' ? 1 : 1 - share
}

describe('the hill', () => {
  it('is a circle 20 km across in the middle', () => {
    assert.equal(radiusM, 10_000)
    const world = holdingAt([9900], [10_100])
    run(world, 10)
    assert.ok(Math.abs(scoreOf(world)[0] - 10) < 0.2, `${scoreOf(world)[0]} points in 10 seconds`)
    assert.equal(scoreOf(world)[1], 0)
  })

  it('gives points only to the team with more ships on it, and more for each ship', () => {
    const world = holdingAt([1000, 2000, 3000], [1000, 2000, 15_000])
    run(world, 10)
    assert.ok(Math.abs(scoreOf(world)[0] - 30) < 0.6, `${scoreOf(world)[0]} points in 10 seconds`)
    assert.equal(scoreOf(world)[1], 0)
  })

  it('gives nobody points while both teams have as many ships on it', () => {
    const world = holdingAt([1000, 2000, 15_000], [1000, 2000, 15_000])
    run(world, 10)
    assert.deepEqual(world.score, [0, 0])
  })

  it('counts a broken ship as a ship, but not a wreck', () => {
    const world = holdingAt([1000], [1000])
    break_(world.ships[1], 0.5)
    assert.equal(holderOf(world.ships), null)
    world.ships[1].destroyed = true
    assert.equal(holderOf(world.ships), 0)
    world.ships[0].destroyed = true
    assert.equal(holderOf(world.ships), null)
  })

  it('gives less for a ship that is broken, and nothing for a wreck', () => {
    const world = holdingAt([1000, 2000], [1000])
    break_(world.ships[1], 0.5)
    assert.equal(intactShare(world.ships[0]), 1)
    assert.ok(Math.abs(intactShare(world.ships[1]) - 0.5) < 0.01)
    run(world, 10)
    assert.ok(Math.abs(scoreOf(world)[0] - 15) < 0.4, `${scoreOf(world)[0]} points in 10 seconds`)
    world.ships[0].destroyed = true
    assert.equal(intactShare(world.ships[0]), 0)
  })

  it('wins the match for the first team with enough points', () => {
    assert.equal(pointsToWin, 600)
    const world = holdingAt([1000], [15_000])
    world.score = [pointsToWin - 1, 0]
    run(world, 0.5)
    assert.equal(world.winner, null)
    run(world, 1)
    assert.equal(world.winner, 0)
    const after = scoreOf(world)[0]
    run(world, 1)
    assert.equal(scoreOf(world)[0], after, 'nobody scores after the end')
  })
})
