import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as THREE from 'three'
import { armourUnder, detailsOn, faceNear, facesUnder, flatSpot, standOn } from '../../src/client/flight/places.ts'
import { loft } from '../../src/client/flight/shapes.ts'
import type { Vec3 } from '../../src/sim/math/vec3.ts'
import type { HullShape } from '../../src/sim/ships/designs.ts'
import { BRAWLER } from '../../src/sim/ships/brawler.ts'
import { tilesOf } from '../../src/sim/ships/blueprint.ts'
import { faceKey, SIDES, type TileAt, tileKey, TILE_M, toRows, withWall } from '../../src/sim/ships/tiles.ts'
import { blockRows } from '../sim/blueprints.ts'

/** Positive when every face of a closed solid points outwards, and negative when they all point inwards. */
function volumeInside(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position')
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i)
  let volume = 0
  for (let i = 0; i < position.count; i += 3) volume += corner(i).dot(corner(i + 1).cross(corner(i + 2))) / 6
  return volume
}

describe('a solid between cross sections', () => {
  it('faces outwards, so that you see its near side and not through it to the far side', () => {
    const box = loft([
      { z: -1, width: 2, height: 3, corner: 0 },
      { z: 1, width: 2, height: 3, corner: 0 },
    ])
    assert.ok(Math.abs(volumeInside(box) - 12) < 1e-6, `volume ${volumeInside(box)}`)
    const nose = loft([
      { z: -14, width: 1.5, height: 1, corner: 0.3 },
      { z: -9, width: 5.2, height: 4.5, corner: 1.3 },
      { z: -8, width: 5.4, height: 4.7, corner: 1.3 },
    ])
    assert.ok(volumeInside(nose) > 0)
  })

  it('is lit from the side it can be seen from', () => {
    const box = loft([
      { z: -1, width: 2, height: 2, corner: 0.4 },
      { z: 1, width: 2, height: 2, corner: 0.4 },
    ])
    const [position, normal] = [box.getAttribute('position'), box.getAttribute('normal')]
    for (let i = 0; i < position.count; i += 3) {
      const middle = new THREE.Vector3()
      for (let j = 0; j < 3; j++) middle.add(new THREE.Vector3().fromBufferAttribute(position, i + j))
      const facing = new THREE.Vector3().fromBufferAttribute(normal, i)
      assert.ok(facing.length() < 0.5 || middle.dot(facing) > 0, `face ${i / 3} points inwards`)
    }
  })
})

const vector = ([x, y, z]: TileAt): Vec3 => ({ x, y, z })
const near = (actual: THREE.Vector3, [x, y, z]: TileAt, what: string) =>
  assert.ok(actual.distanceTo(new THREE.Vector3(x, y, z)) < 1e-9, `${what}: ${actual.toArray().join(', ')}`)

describe('something on the outside of a ship', () => {
  const cube = { x: 1.2, y: 1.2, z: 1.2 }

  it('stands on its side of the hull, and looks along the ship, or up if it is at the front or back', () => {
    for (const [side, outwards] of Object.entries(SIDES)) {
      const turn = standOn({ outwards: vector(outwards), size: cube })
      near(new THREE.Vector3(0, 1, 0).applyQuaternion(turn), outwards, `${side}, out`)
      const along: TileAt = outwards[2] === 0 ? [0, 0, -1] : [0, 1, 0]
      near(new THREE.Vector3(0, 0, -1).applyQuaternion(turn), along, `${side}, along`)
    }
  })

  it('lies across the ship when it was turned', () => {
    const along = (size: Vec3, outwards: TileAt) =>
      new THREE.Vector3(0, 0, -1)
        .applyQuaternion(standOn({ outwards: vector(outwards), size }))
        .toArray()
        .map(Math.abs)
    assert.deepEqual(along({ x: 0.3, y: 8, z: 4 }, SIDES.top).map(Math.round), [0, 0, 1])
    assert.deepEqual(along({ x: 4, y: 8, z: 0.3 }, SIDES.top).map(Math.round), [1, 0, 0])
    assert.deepEqual(along({ x: 8, y: 4, z: 0.3 }, SIDES.left).map(Math.round), [0, 1, 0])
  })
})

describe('places on a hull', () => {
  /** A block of 3 x 3 x 6 tiles, with its first tile at the middle of the ship's axes. */
  const hull: Pick<HullShape, 'tiles' | 'originM' | 'wallMm'> = {
    tiles: blockRows([0, 0, 0], [3, 3, 6]),
    originM: { x: 0, y: 0, z: 0 },
    wallMm: 0,
  }
  const inTiles = ([x, y, z]: TileAt): Vec3 => ({ x: x * TILE_M, y: y * TILE_M, z: z * TILE_M })

  it('are found for the eyes and ears of what is inside, where the way out is shortest', () => {
    const at = (centre: TileAt, taken: { position: Vec3; size: Vec3 }[] = []) => faceNear(hull, inTiles(centre), taken)
    const nose = at([1.5, 1.5, 0.5])!
    assert.deepEqual(nose.outwards, { x: 0, y: 0, z: -1 })
    assert.ok(Math.abs(nose.position.z) < 1e-9)
    assert.deepEqual(at([1.5, 2.5, 3.5])!.outwards, { x: 0, y: 1, z: 0 })
    const gun = { position: inTiles([1.5, 3.5, 3.5]), size: { x: 1.2, y: 1.2, z: 1.2 } }
    assert.notDeepEqual(at([1.5, 2.5, 3.5], [gun])!.outwards, { x: 0, y: 1, z: 0 }, 'something else is there')
  })

  it('are on top of the armour, which stands out from the tiles', () => {
    const armoured = { ...hull, wallMm: 300 }
    assert.ok(Math.abs(faceNear(armoured, inTiles([1.5, 1.5, 0.5]), [])!.position.z + 0.3) < 1e-9)
    assert.ok(Math.abs(flatSpot(armoured, [])!.y - 3 * TILE_M - 0.3) < 1e-9)
    const gun = { position: inTiles([1.5, 3.5, 3.5]), size: { x: 1.2, y: 1.2, z: 1.2 }, outwards: { x: 0, y: 1, z: 0 } }
    assert.equal(armourUnder(armoured, gun), 0.3)
    assert.equal(armourUnder(armoured, { ...gun, position: inTiles([9.5, 3.5, 3.5]) }), 0, 'held by its side')
    // One plate thicker than those around it leaves no room for a large number.
    const tiles = new Map(tilesOf(hull))
    for (const z of [0, 1, 2, 3, 4, 5]) tiles.set(tileKey([1, 2, z]), withWall(null, 'top', 300))
    assert.ok(flatSpot({ ...hull, tiles: toRows(tiles) }, [])!.sizeM < TILE_M)
  })

  it('are the sides of tiles that a mount stands on', () => {
    const under = (at: TileAt, size: Vec3, outwards: TileAt) =>
      [...facesUnder(hull, { position: inTiles(at), size, outwards: vector(outwards) })].sort((a, b) => a - b)
    const tile = { x: 1.2, y: 1.2, z: 1.2 }
    assert.deepEqual(under([1.5, 3.5, 3.5], tile, SIDES.top), [faceKey(tileKey([1, 2, 3]), 'top')])
    assert.equal(under([1.5, 4, 3.5], { x: 3.6, y: 2.4, z: 3.6 }, SIDES.top).length, 9)
    // Half of it is beside the hull.
    assert.equal(under([-0.5, 3.5, 3.5], { x: 2.4, y: 1.2, z: 1.2 }, SIDES.top).length, 1)
    assert.equal(facesUnder(hull, { position: inTiles([1.5, 1.5, 1.5]), size: tile, outwards: null }).size, 0)
  })

  it('are never on slag, for windows, numbers and other small things', () => {
    const slagOnly = (shape: Pick<HullShape, 'tiles'>) =>
      toRows(new Map([...tilesOf(shape).keys()].map((key) => [key, 'slag' as const])))
    const slag = { ...hull, tiles: slagOnly(hull) }
    assert.equal(flatSpot(slag, []), null)
    assert.equal(faceNear(slag, inTiles([1.5, 1.5, 1.5]), []), null)
    const large = { ...hull, tiles: blockRows([0, 0, 0], [6, 6, 6]) }
    assert.ok(detailsOn(large, []).length > 0)
    assert.equal(detailsOn({ ...large, tiles: slagOnly(large) }, []).length, 0)
  })

  it('are found for the number, on top and out of the way of everything else', () => {
    const free = flatSpot(hull, [])!
    assert.ok(Math.abs(free.y - 3 * TILE_M) < 1e-9 && free.sizeM > TILE_M)
    const gun = { position: inTiles([1.5, 3.5, 1.5]), size: { x: 3.6, y: 1.2, z: 3.6 } }
    const spot = flatSpot(hull, [gun])!
    assert.ok(spot.z - spot.sizeM / 2 > 3 * TILE_M - 1e-9, `at ${spot.z}`)
    assert.ok(
      flatSpot(
        BRAWLER.hull,
        BRAWLER.slots.filter(({ inside }) => !inside),
      ),
    )
  })
})
