import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { isFiring } from '../../sim/weapons/guns.ts'
import type { Look } from './looks.ts'
import { createMount, createMuzzleFlash } from './mounts.ts'
import { at, box, materials } from './shapes.ts'

/** How far the rails stand out from the hull, compared with the height of the mount. The rest of them is inside. */
const STANDS_OUT = 2.7
/** The rails go on glowing for a while after a shot: they lose this share of it from one picture to the next. */
const COOLS = 0.012

/** A railgun: two long rails that stand straight out of their mount, held together by clamps, with a gap for the slug. */
export function railgun(component: Component): Look {
  const { armour, dark, frame } = materials()
  const { object, out, across } = createMount(component)
  const size = out / 2.4
  const long = STANDS_OUT * out
  // Everything stands on the hull, which is at half the height of the mount below its middle.
  const base = new THREE.Group()
  base.position.y = -out / 2
  object.add(base)
  base.add(
    at(box(0.86 * across, 0.16 * out, 0.86 * across, dark), 0, 0.08 * out, 0),
    at(box(0.62 * across, 0.42 * out, 0.62 * across, armour), 0, 0.34 * out, 0),
    at(box(0.4 * across, 0.24 * out, 0.4 * across, dark), 0, 0.64 * out, 0),
  )
  const rail = new THREE.MeshStandardMaterial({ color: 0x8b6b4a, roughness: 0.35, metalness: 0.85 })
  for (const side of [-1, 1]) {
    base.add(
      at(box(0.14 * size, long, 0.42 * size, rail), side * 0.2 * size, long / 2, 0),
      at(box(0.2 * size, long * 0.94, 0.62 * size, frame), side * 0.36 * size, long * 0.47, 0),
    )
  }
  const clamps = 5
  for (let i = 0; i < clamps; i++) {
    const height = (0.36 + (0.58 * i) / (clamps - 1)) * long
    for (const side of [-1, 1])
      base.add(at(box(1.1 * size, 0.3 * size, 0.18 * size, armour), 0, height, side * 0.38 * size))
  }
  const flash = createMuzzleFlash(9 * size)
  flash.material.color.set(0xa9c8ff)
  base.add(at(flash, 0, long + 0.6 * size, 0))
  let heat = 0
  return {
    object,
    update: (current) => {
      if (current.kind !== 'railgun') return
      const { state, spec } = current
      heat = isFiring(current) ? 1 : Math.max(0, heat - COOLS)
      rail.emissive.setRGB(1, 0.3 + 0.3 * heat, 0.08 * heat)
      rail.emissiveIntensity = 1.8 * heat ** 2
      // One shot makes it a few rounds a second for a moment. That dies away just like the flash should.
      flash.material.opacity = Math.min(1, Math.max(0, state.roundsPerS - spec.roundsPerMinute / 60))
    },
  }
}
