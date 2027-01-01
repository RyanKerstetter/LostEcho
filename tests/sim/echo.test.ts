import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { addScaled, vec3 } from '../../src/sim/math/vec3.ts'
import { shipCrossSection } from '../../src/sim/sensors/radar.ts'
import { createShip } from '../../src/sim/ship.ts'
import { tilesOf } from '../../src/sim/ships/blueprint.ts'
import { BRAWLER, BRAWLER_PLANS } from '../../src/sim/ships/brawler.ts'
import { echoOf } from '../../src/sim/ships/echo.ts'
import { boxTiles, SIDES, type TileAt, tileKey, TILE_M, type Tiles } from '../../src/sim/ships/tiles.ts'

const block = (min: TileAt, size: TileAt): TileAt[] => boxTiles({ min, size })
const hull = (...places: TileAt[][]): Tiles => new Map(places.flat().map((at) => [tileKey(at), null]))
/** A square body of 9 x 9, with a nose that gets narrower in steps of so many tiles. */
const nosed = (steps: number): Tiles =>
  hull(...[0, 1, 2, 3, 4].map((i) => block([-i, -i, steps * i], [2 * i + 1, 2 * i + 1, i === 4 ? 10 : steps])))
const brick = hull(block([-4, -4, 0], [9, 9, 14]))

describe('the radar echo of a ship', () => {
  it('is that of a mirror for a flat wall, and much weaker for a slope', () => {
    const [flat, blunt, sharp] = [brick, nosed(1), nosed(3)].map((tiles) => echoOf(tiles, []).front)
    assert.ok(Math.abs(flat - 0.48 * 81 * TILE_M ** 2) < 0.01, `${flat}`)
    assert.ok(blunt < 0.5 * flat && sharp < 0.5 * blunt, `${flat}, ${blunt}, ${sharp}`)
    // From behind they all look the same.
    assert.equal(echoOf(nosed(3), []).back, echoOf(brick, []).back)
  })

  it('is as big on each side as the ship is there', () => {
    const slab = echoOf(hull(block([-6, 0, 0], [13, 1, 14])), [])
    assert.ok(Math.abs(slab.top / slab.left - 13) < 0.01)
    assert.deepEqual([slab.left, slab.top, slab.front], [slab.right, slab.bottom, slab.back])
    const wedge = echoOf(hull(...[0, 1, 2, 3].map((i) => block([i, i, 0], [4 - i, 1, 8]))), [])
    assert.ok(wedge.left < 0.6 * wedge.right, 'it only slopes on the left')
  })

  it('has a little of what stands out from the hull', () => {
    const plain = echoOf(brick, [])
    const mast = echoOf(brick, [{ min: [0, 5, 3], size: [1, 2, 1] }])
    const more = mast.front - plain.front
    assert.ok(more > 0 && more < 0.1 * 2 * TILE_M ** 2)
    assert.equal(mast.top, plain.top, 'from above it stands in front of the hull')
    assert.equal(echoOf(new Map(), []).front, 0)
  })

  it('makes a warship hard to see from ahead', () => {
    const { front, left, back } = echoOf(tilesOf(BRAWLER_PLANS.hull), [])
    assert.ok(front < 3 && back > 6 * front && left > 2 * back, `${front}, ${left}, ${back}`)
  })

  it('goes over from one side to the next as you go round the ship', () => {
    const ship = createShip({ id: 1, team: 0, number: 1, design: BRAWLER, position: vec3(5000, 0, 0) })
    const from = (x: number, y: number, z: number) =>
      shipCrossSection(ship, addScaled(ship.position, vec3(x, y, z), 10_000 / Math.hypot(x, y, z)))
    const all = BRAWLER.radarCrossSectionM2
    for (const [side, [x, y, z]] of Object.entries(SIDES))
      assert.ok(Math.abs(from(x, y, z) - all[side as keyof typeof all]) < 1e-6, side)
    const between = from(1, 0, -1)
    assert.ok(between > all.front && between < all.right)
    assert.ok(Math.abs(between - Math.sqrt(all.front * all.right)) < 1e-6)
  })
})
