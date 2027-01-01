import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { dot } from '../../sim/math/vec3.ts'
import type { Look } from './looks.ts'
import { createMount, createMuzzleFlash, turnTo } from './mounts.ts'
import { at, box, loft, materials, tube, wrapFlat } from './shapes.ts'

/** The looks of what works for a living: mining lasers, solar panels and docks. */

/** These are drawn for the smallest mount, which reaches this far out, and are larger on a larger one. */
const DRAWN_OUT_M = 1.2

function createScaled(component: Component) {
  const mount = createMount(component)
  const made = new THREE.Group()
  made.scale.setScalar(mount.out / DRAWN_OUT_M)
  mount.object.add(made)
  return { ...mount, made }
}

const drum = (radius: number, wide: number, material: THREE.Material, sides = 28) =>
  new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, wide, sides).rotateZ(Math.PI / 2), material)
const disc = (top: number, bottom: number, high: number, material: THREE.Material) =>
  new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, high, 28), material)

/** How far the lens is from the middle of the mount, as drawn. */
const LENS_AT = 1.62

/** How far in front of the middle of its mount the beam of a laser starts, in metres. */
export const lensAheadM = ({ outwards, size }: Pick<Component, 'outwards' | 'size'>): number =>
  (LENS_AT * Math.abs(dot(outwards ?? { x: 0, y: 1, z: 0 }, size))) / DRAWN_OUT_M

/** A heavy gun of a laser between two arms, with claws around its lens. */
export function miningLaser(component: Component): Look {
  const { armour, dark, frame, gun } = materials()
  const { object, made, aimOf } = createScaled(component)
  const lit = new THREE.MeshStandardMaterial({
    color: 0x3a0a04,
    emissive: 0xff2408,
    emissiveIntensity: 0.7,
    roughness: 0.3,
  })

  made.add(at(disc(0.46, 0.56, 0.2, dark), 0, -0.5, 0))
  for (const side of [-1, 1]) made.add(at(box(0.14, 0.66, 0.5, frame), side * 0.45, -0.1, 0.06))

  const head = new THREE.Group()
  made.add(head)
  const body = loft([
    { z: -0.75, width: 0.54, height: 0.54, corner: 0.16 },
    { z: -0.3, width: 0.74, height: 0.74, corner: 0.2 },
    { z: 0.62, width: 0.74, height: 0.74, corner: 0.2 },
  ])
  // One long barrel, with the lens in its end.
  head.add(new THREE.Mesh(body, armour), at(tube(0.17, 0.2, 0.95, gun), 0, 0, -1.02))
  head.add(at(tube(0.3, 0.3, 0.2, dark), 0, 0, -1.4), at(tube(0.21, 0.21, 0.05, lit), 0, 0, -1.51))
  // Two blades that the beam comes out between.
  for (const side of [-1, 1]) {
    const blade = loft([
      { z: -0.42, width: 0.05, height: 0.12, corner: 0.02 },
      { z: 0.12, width: 0.13, height: 0.36, corner: 0.04 },
      { z: 0.42, width: 0.13, height: 0.36, corner: 0.04 },
    ])
    head.add(at(new THREE.Mesh(blade, armour), side * 0.33, 0, -1.7))
  }
  const flash = createMuzzleFlash(1.5)
  flash.material.color.set(0xff5a30)
  head.add(at(flash, 0, 0, -LENS_AT))
  return {
    object,
    update: (current, ship, { time }) => {
      if (current.kind !== 'miningLaser') return
      turnTo(head, aimOf(ship, current.state.aim))
      const cuts = current.state.kgPerS > 0
      const flicker = 0.85 + 0.15 * Math.sin(time * 53)
      flash.material.opacity = cuts ? flicker : 0
      lit.emissiveIntensity = cuts ? 3 * flicker : current.state.on ? 0.7 : 0.15
    },
  }
}

/** A panel is made of sections of about this length, with a gap between them. */
const SECTION_M = 6
const GAP_M = 0.12

const cells = (across: number, high: number, along: number) =>
  new THREE.Mesh(wrapFlat(new THREE.BoxGeometry(across, high, along).toNonIndexed(), 2), materials().cells)

/** Flat over its mount, or a wing on a mast that turns with the sun. */
export function solarPanel(component: Component): Look {
  const { object, across, out, along, aimOf } = createMount(component)
  const { frame, dark } = materials()
  const isWing = component.kind === 'solarPanel' && component.spec.tracks
  const thick = Math.max(0.12, Math.min(across, along) / 60)
  if (!isWing) {
    const top = out / 2
    object.add(at(box(6 * thick, out - thick, 6 * thick, frame), 0, -thick / 2, 0))
    for (const x of [-0.3, 0.3])
      object.add(at(box(2 * thick, 2 * thick, along - 1, frame), x * across, top - 2 * thick, 0))
    const [columns, rows] = [across, along].map((metres) => Math.max(1, Math.round(metres / SECTION_M)))
    for (let j = 0; j < rows; j++) {
      const z = ((j + 0.5) / rows - 0.5) * along
      object.add(at(box(across - 1, 2 * thick, 2 * thick, dark), 0, top - 2 * thick, z))
      for (let i = 0; i < columns; i++)
        object.add(
          at(
            cells(across / columns - GAP_M, thick, along / rows - GAP_M),
            ((i + 0.5) / columns - 0.5) * across,
            top - thick / 2,
            z,
          ),
        )
    }
    return { object }
  }

  const wing = new THREE.Group()
  const foot = Math.min(1.5, out * 0.05)
  object.add(at(disc(4 * thick, 6 * thick, foot, dark), 0, (foot - out) / 2, 0), wing)
  wing.add(at(disc(1.2 * thick, 1.6 * thick, out - foot, frame), 0, foot / 2, 0))
  const [start, end] = [-out / 2 + foot + 1, out / 2]
  const rows = Math.max(1, Math.round((end - start) / SECTION_M))
  const high = (end - start) / rows
  const wide = along / 2 - 3 * thick
  for (let i = 0; i < rows; i++) {
    const y = start + (i + 0.5) * high
    for (const side of [-1, 1]) wing.add(at(cells(thick, high - GAP_M, wide), 0, y, side * (3 * thick + wide / 2)))
    wing.add(at(box(1.6 * thick, 1.6 * thick, along, frame), 0, y - high / 2, 0))
  }
  wing.add(at(box(1.6 * thick, 1.6 * thick, along, frame), 0, end - 0.8 * thick, 0))
  return {
    object,
    update: (_component, ship, { sun }) => {
      const { x, z } = aimOf(ship, sun)
      // Right over the mast, any way round is as good as another.
      if (Math.hypot(x, z) < 0.02) return
      const turned = Math.atan2(-z, x) - wing.rotation.y
      wing.rotation.y += Math.atan2(Math.sin(turned), Math.cos(turned)) * 0.05
    },
  }
}

/** A drum with the cable on it, and the arm that guides it out. */
export function dock(component: Component): Look {
  const { dark, frame, gun, armour, cable } = materials()
  const { object, made } = createScaled(component)
  made.add(at(box(1.06, 0.12, 1.06, frame), 0, -0.54, 0))
  for (const side of [-1, 1]) {
    made.add(
      at(box(0.09, 0.62, 0.34, armour), side * 0.42, -0.24, 0.1),
      at(drum(0.4, 0.05, dark), side * 0.33, -0.05, 0.1),
    )
  }
  made.add(at(drum(0.31, 0.62, cable), 0, -0.05, 0.1), at(drum(0.09, 0.96, gun), 0, -0.05, 0.1))
  // Two rods hold the ring that the cable comes out of.
  for (const side of [-1, 1]) made.add(at(box(0.07, 1.02, 0.07, frame), side * 0.24, 0.03, -0.42))
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 12, 28).rotateX(Math.PI / 2), gun)
  made.add(at(box(0.55, 0.08, 0.3, frame), 0, 0.5, -0.32), at(ring, 0, 0.54, -0.02))
  return { object }
}
