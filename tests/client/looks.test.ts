import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as THREE from 'three'
import { lensAheadM } from '../../src/client/flight/equipment.ts'
import { LOOKS } from '../../src/client/flight/looks.ts'
import type { Component, Part } from '../../src/sim/components/kinds.ts'
import { PARTS } from '../../src/sim/components/parts.ts'
import { installPart } from '../../src/sim/ship.ts'
import { mountedBox } from '../../src/sim/ships/blueprint.ts'
import { slotFor } from '../../src/sim/ships/compile.ts'
import { TILE_M } from '../../src/sim/ships/tiles.ts'

// Textures are painted on a canvas. There is no screen here, so this one takes everything and shows nothing.
const paper: unknown = new Proxy(() => paper, { get: (_, name) => (name === 'canvas' ? {} : paper), set: () => true })
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => paper }) } })

/** Something on a hardpoint on top of a hull, which ends at y = 0. */
function mounted(part: Part): Component {
  const { centre, size } = mountedBox({ at: [0, -1, 0], side: 'top' }, part, false, TILE_M)
  const placed = { id: 'it', label: part.label, part, centre, size, side: 'top' as const, roots: [] }
  return installPart(slotFor(placed, ([x, y, z]) => ({ x: x * TILE_M, y: y * TILE_M, z: z * TILE_M })))
}

/** The boxes around the solid pieces of a model. */
function piecesOf(component: Component): THREE.Box3[] {
  const { object } = LOOKS[component.kind]!(component)
  object.position.set(component.position.x, component.position.y, component.position.z)
  object.updateMatrixWorld(true)
  const pieces: THREE.Box3[] = []
  object.traverse((piece) => {
    if (piece instanceof THREE.Mesh) pieces.push(new THREE.Box3().setFromObject(piece, true))
  })
  return pieces
}

const onHardpoints = PARTS.filter(({ goes }) => goes !== 'inside' && goes !== 'thruster')

describe('the look of what is on a hardpoint', () => {
  for (const part of onHardpoints) {
    it(`stands on the hull in one piece: ${part.id}`, () => {
      assert.ok(LOOKS[part.kind], 'can be seen')
      const pieces = piecesOf(mounted(part)).map((box) => box.expandByScalar(0.02))
      const reached = new Set(pieces.filter((box) => box.min.y <= 0))
      assert.ok(reached.size > 0, 'touches the hull')
      for (const box of reached) for (const other of pieces) if (box.intersectsBox(other)) reached.add(other)
      const loose = pieces.length - reached.size
      assert.equal(loose, 0, `${loose} of ${pieces.length} pieces float in space`)
    })
  }
})

describe('a railgun', () => {
  it('stands far out from the hull, along the way it fires', () => {
    for (const gun of onHardpoints.filter(({ kind }) => kind === 'railgun').map(mounted)) {
      const highest = Math.max(...piecesOf(gun).map(({ max }) => max.y))
      assert.ok(highest > 1.8 * gun.size.y, `${gun.label}: ${highest} m`)
    }
  })
})

describe('a mining laser', () => {
  const lasers = onHardpoints.filter(({ kind }) => kind === 'miningLaser').map(mounted)

  it('is made of a few large pieces', () => {
    for (const laser of lasers) assert.ok(piecesOf(laser).length <= 10, `${laser.label}: ${piecesOf(laser).length}`)
  })

  it('reaches well out over its mount, and its beam starts at its front', () => {
    for (const laser of lasers) {
      const front = Math.min(...piecesOf(laser).map(({ min }) => min.z))
      const ahead = laser.position.z - front
      assert.ok(ahead > laser.size.z / 2 + 0.5, `${laser.label}: ${ahead} m ahead of its middle`)
      const lens = lensAheadM(laser)
      assert.ok(lens > 0.7 * ahead && lens < ahead, `${laser.label}: ${lens} of ${ahead}, between its claws`)
    }
  })
})
