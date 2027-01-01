import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getPart } from '../../src/sim/components/parts.ts'
import { type Hull, tilesOf } from '../../src/sim/ships/blueprint.ts'
import { buildDesign, hullPart, labelsOf } from '../../src/sim/ships/compile.ts'
import type { ShipDesign } from '../../src/sim/ships/designs.ts'
import { placeOf, type TileAt, tileKey, TILE_M, toRows, type Walls, withWall } from '../../src/sim/ships/tiles.ts'
import { blockRows, smallHull, smallLayout, smallShip } from './blueprints.ts'

const slot = (design: ShipDesign, id: string) => {
  const found = design.slots.find((candidate) => candidate.id === id)
  assert.ok(found, `no ${id}`)
  return found
}
const near = (actual: number, expected: number, within = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= within, `${actual} should be ${expected} ± ${within}`)

describe('the hull of a design', () => {
  it('weighs two tonnes more for every block of slag, and takes more to break', () => {
    const plain = hullPart(smallHull).spec
    const plated: Hull = { ...smallHull, tiles: [...smallHull.tiles, ...blockRows([-1, -1, -5], [3, 3, 1], 'slag')] }
    const { spec, centre } = hullPart(plated)
    // Nine tiles of the hull have no wall in front any more, because the slag is there.
    near(spec.massKg, plain.massKg + 9 * 2000 - 9 * 10 * TILE_M ** 2 * 1.3, 0.001)
    assert.ok(spec.toughnessJ > plain.toughnessJ + 9 * 0.25e6)
    assert.ok(centre[2] < hullPart(smallHull).centre[2] - 2, 'and it makes the nose heavy')
    assert.equal(spec.tiles[2], 9)
  })
})

describe('a finished ship design', () => {
  const design = buildDesign(smallShip)

  it('has the id and name of what was saved, and holds everything that was placed', () => {
    assert.equal(design.id, 'ship-a')
    assert.equal(design.label, 'DART')
    assert.deepEqual(
      design.slots.map(({ id }) => id).sort(),
      [
        ...smallHull.thrusters.map(({ id }) => id),
        ...smallLayout.parts.map(({ id }) => id),
        ...smallLayout.mounts.map(({ id }) => id),
      ].sort(),
    )
  })

  it('has the name of the ship', () => assert.equal(buildDesign({ ...smallShip, name: 'COLD' }).label, 'COLD'))

  it('has everything where it was put, measured from the centre of mass with full tanks', () => {
    const [reactor, computer] = [slot(design, 'reactor-1'), slot(design, 'computer-1')]
    near(reactor.position.z - computer.position.z, 2 * TILE_M)
    assert.deepEqual(reactor.size, { x: 2 * TILE_M, y: 2 * TILE_M, z: 2 * TILE_M })

    const { spec, centre } = hullPart(smallHull)
    const total = { x: spec.massKg * centre[0], y: spec.massKg * centre[1], z: spec.massKg * centre[2] }
    let mass = spec.massKg
    for (const { part, position } of design.slots) {
      const own = getPart(part)
      const kg = own.massKg + (own.kind === 'tank' || own.kind === 'coolant' ? own.capacityKg : 0)
      mass += kg
      total.x += (kg * (position.x - design.hull.originM.x)) / TILE_M
      total.y += (kg * (position.y - design.hull.originM.y)) / TILE_M
      total.z += (kg * (position.z - design.hull.originM.z)) / TILE_M
    }
    near((total.x / mass) * TILE_M, -design.hull.originM.x)
    near((total.y / mass) * TILE_M, -design.hull.originM.y)
    near((total.z / mass) * TILE_M, -design.hull.originM.z)
  })

  it('knows what is behind the walls, and which way everything outside looks', () => {
    assert.equal(slot(design, 'reactor-1').inside, true)
    assert.equal(slot(design, 'reactor-1').outwards, null)
    const ciws = slot(design, 'ciws-1')
    assert.equal(ciws.inside, false)
    assert.deepEqual(ciws.outwards, { x: 0, y: 1, z: 0 })
    assert.deepEqual(ciws.facing, { x: 0, y: 1, z: 0 })
    const autocannon = slot(design, 'autocannon-1')
    assert.deepEqual(autocannon.outwards, { x: 1, y: 0, z: 0 })
    assert.deepEqual(autocannon.facing, { x: 0, y: 0, z: -1 }, 'it only fires forward')
    assert.equal(slot(design, 'thruster-1').inside, false)
  })

  it('folds radiators out from their mounts, and turns them if they are turned', () => {
    const { size, position } = slot(design, 'radiator-1')
    assert.deepEqual(size, { x: 8, y: 0.3, z: 4 })
    near(position.x, design.hull.originM.x - TILE_M - 4)
    const mounts = smallLayout.mounts.map((mount) => ({ ...mount, turned: true }))
    const turned = buildDesign({ ...smallShip, layout: { ...smallLayout, mounts } })
    assert.deepEqual(slot(turned, 'radiator-1').size, { x: 8, y: 4, z: 0.3 })
  })

  it('turns parts inside the hull', () => {
    const parts = smallLayout.parts.map((part) => (part.id === 'tank-1' ? { ...part, axes: 'zyx' as const } : part))
    const turned = buildDesign({ ...smallShip, layout: { ...smallLayout, parts } })
    assert.deepEqual(slot(turned, 'tank-1').size, { x: 2 * TILE_M, y: TILE_M, z: TILE_M })
  })

  it('reaches as far as its furthest corner', () => {
    const furthest = Math.max(
      ...design.slots.map(({ position, size }) =>
        Math.hypot(
          Math.abs(position.x) + size.x / 2,
          Math.abs(position.y) + size.y / 2,
          Math.abs(position.z) + size.z / 2,
        ),
      ),
    )
    assert.ok(design.radiusM >= furthest && design.radiusM < furthest + 3)
  })

  it('looks bigger to a radar from the side than from the front, and a bigger ship looks bigger', () => {
    const { front, left } = design.radarCrossSectionM2
    assert.ok(front < left)
    const longer = buildDesign({ ...smallShip, hull: { ...smallHull, tiles: blockRows([-1, -1, -12], [3, 3, 16]) } })
    assert.ok(longer.radarCrossSectionM2.left > 1.6 * left)
    assert.equal(longer.radarCrossSectionM2.front, front)
  })

  it('takes its settings from the configuration', () => {
    assert.equal(slot(design, 'thruster-1').feedSlot, 'tank-1')
    assert.deepEqual(design.start, smallShip.config.start)
    assert.deepEqual(
      design.lines.map(({ id }) => id),
      ['line-1', 'line-2', 'line-3'],
    )
    // Higher numbers are fed first.
    const priority = (id: string) => slot(design, id).priority
    assert.ok(priority('reactor-1') > priority('gyro-1') && priority('gyro-1') > priority('ciws-1'))
  })
})

describe('the hull of a finished design', () => {
  const withWalls = (wallMm: number): Hull => ({ ...smallHull, wallMm })

  it('gets heavier and tougher with its walls', () => {
    const [sheet, thin, tank] = [1, 10, 200].map((wallMm) => hullPart(withWalls(wallMm)).spec)
    assert.ok(sheet.massKg < thin.massKg && thin.massKg < tank.massKg / 5)
    assert.ok(sheet.toughnessJ < thin.toughnessJ && thin.toughnessJ < tank.toughnessJ)
  })

  it('has no walls on the inside', () => {
    const tiles = new Map(
      blockRows([-1, -1, -4], [3, 3, 8]).flatMap(([x, y, z, count]) =>
        Array.from({ length: count }, (_, i): [number, number | null] => [tileKey([x, y, z + i]), null]),
      ),
    )
    tiles.set(tileKey([0, 0, 0]), 500)
    assert.equal(hullPart({ ...smallHull, tiles: toRows(tiles) }).spec.massKg, hullPart(smallHull).spec.massKg)
    tiles.set(tileKey([1, 0, 0]), 500)
    assert.ok(hullPart({ ...smallHull, tiles: toRows(tiles) }).spec.massKg > hullPart(smallHull).spec.massKg)
  })

  it('gets heavier only by the side that has the armour', () => {
    const plates = (walls: Walls) => {
      const tiles = new Map(tilesOf(smallHull))
      for (const key of tiles.keys()) if (placeOf(key)[2] === -4) tiles.set(key, walls)
      return hullPart({ ...smallHull, tiles: toRows(tiles) }).spec.massKg - hullPart(smallHull).spec.massKg
    }
    // Nine tiles in front, and twelve sides around them.
    const nose = plates(withWall(null, 'front', 210))
    assert.ok(Math.abs(nose - 9 * TILE_M ** 2 * 200 * 1.3) < 1, `${nose}`)
    assert.ok(Math.abs(plates(210) / nose - 21 / 9) < 0.001)
  })

  it('has its centre of mass where the heavy walls are', () => {
    const tiles = new Map<number, number | null>()
    for (const [x, y, z, count] of blockRows([-1, -1, -4], [3, 3, 8]))
      for (let i = 0; i < count; i++) tiles.set(tileKey([x, y, z + i] as TileAt), z + i === -4 ? 200 : null)
    assert.equal(hullPart(smallHull).centre[2], 0)
    assert.ok(hullPart({ ...smallHull, tiles: toRows(tiles) }).centre[2] < -1.5)
  })
})

describe('names of components', () => {
  it('are numbered only when there are more of the same', () => {
    const labels = labelsOf(smallHull, smallLayout)
    assert.equal(labels.get('reactor-1'), 'REACTOR')
    assert.equal(labels.get('coolant-1'), 'COOLANT 1')
    assert.equal(labels.get('coolant-2'), 'COOLANT 2')
    assert.equal(labels.get('thruster-1'), 'THRUSTER')
  })

  it('are the player’s own if they gave one', () => {
    const parts = smallLayout.parts.map((part) => (part.id === 'coolant-1' ? { ...part, label: 'MAIN' } : part))
    const labels = labelsOf(smallHull, { ...smallLayout, parts })
    assert.equal(labels.get('coolant-1'), 'MAIN')
    assert.equal(labels.get('coolant-2'), 'COOLANT')
  })
})
