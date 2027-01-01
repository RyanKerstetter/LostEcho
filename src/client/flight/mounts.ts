import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { type Quat, unrotate } from '../../sim/math/quat.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import type { Ship } from '../../sim/ship.ts'
import { standOn } from './places.ts'
import { glowTexture } from './shapes.ts'

/** What the models of everything on a hardpoint have in common. */

/** Something that stands on the hull: it stands up along +y, and looks along -z. */
export function createMount({ outwards, size }: Pick<Component, 'outwards' | 'size'>) {
  const way = outwards ?? { x: 0, y: 1, z: 0 }
  const object = new THREE.Group()
  object.quaternion.copy(standOn({ outwards: way, size }))
  const { x, y, z, w } = object.quaternion
  const turn: Quat = { x, y, z, w }
  const { x: across, y: out, z: along } = unrotate(turn, size)
  return {
    object,
    /** Its size: across, out from the hull, and along the way it looks. */
    across: Math.abs(across),
    out: Math.abs(out),
    along: Math.abs(along),
    /** A direction in the world, as seen from the mount. */
    aimOf: (ship: Ship, direction: Vec3): Vec3 => unrotate(turn, unrotate(ship.orientation, direction)),
  }
}

/** Swings something that looks along -z to face a direction, smoothly between updates. */
export function turnTo(object: THREE.Object3D, { x, y, z }: Vec3): void {
  const wanted = new THREE.Euler(Math.asin(Math.max(-1, Math.min(1, y))), Math.atan2(-x, -z), 0, 'YXZ')
  object.quaternion.slerp(new THREE.Quaternion().setFromEuler(wanted), 0.25)
}

/** The flash at the end of a barrel. It is lit by changing its opacity. */
export function createMuzzleFlash(metres: number): THREE.Sprite {
  const flash = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xffc98a,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0,
    }),
  )
  flash.scale.setScalar(metres)
  return flash
}
