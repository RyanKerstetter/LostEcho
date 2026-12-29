import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { loft } from '../../src/client/flight/shipModel.ts'

/** Positive when every face of a closed solid points outwards, and negative when they all point inwards. */
function volumeInside(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position')
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i)
  let volume = 0
  for (let i = 0; i < position.count; i += 3) volume += corner(i).dot(corner(i + 1).cross(corner(i + 2))) / 6
  return volume
}

test('the hull faces outwards, so that you see its near side and not through it to the far side', () => {
  const box = loft([
    { z: -1, width: 2, height: 3, corner: 0 },
    { z: 1, width: 2, height: 3, corner: 0 },
  ])
  assert.ok(Math.abs(volumeInside(box) - 12) < 1e-6, `volume ${volumeInside(box)}`)
  const prow = loft([
    { z: -14, width: 1.5, height: 1, corner: 0.3 },
    { z: -9, width: 5.2, height: 4.5, corner: 1.3 },
    { z: -8, width: 5.4, height: 4.7, corner: 1.3 },
  ])
  assert.ok(volumeInside(prow) > 0)
})

test('every face of the hull is lit from the side it can be seen from', () => {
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
