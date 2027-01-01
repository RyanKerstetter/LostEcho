import * as THREE from 'three'
import { createRng } from '../../sim/math/rng.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'

/** What ships are made of: materials, and simple solids to put together. */

export type Materials = ReturnType<typeof createMaterials>

let shared: Materials | null = null
/** All ships share one set. It is made when it is first needed. */
export const materials = (): Materials => (shared ??= createMaterials())

function createMaterials() {
  const plating = platingTexture()
  const metal = (color: number, roughness: number, metalness: number, plated = false) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      ...(plated ? { map: plating.color, bumpMap: plating.bump, bumpScale: 1.5 } : {}),
    })
  const hull = metal(0xb9bec2, 0.62, 0.25, true)
  const crust = slagTexture()
  return {
    hull,
    slag: new THREE.MeshStandardMaterial({
      ...{ color: 0x9c8878, roughness: 0.95, metalness: 0.05 },
      ...{ map: crust.color, bumpMap: crust.bump, bumpScale: 6 },
    }),
    armour: metal(0xb9bec2, 0.62, 0.25, true),
    dark: metal(0x4a4f54, 0.7, 0.4, true),
    frame: metal(0x73797e, 0.55, 0.6),
    gun: metal(0x33373b, 0.5, 0.7),
    radiator: metal(0xd9dcdd, 0.8, 0.1),
    glass: metal(0x101418, 0.12, 0.4),
    dish: Object.assign(metal(0xd9dcdd, 0.8, 0.1), { side: THREE.DoubleSide }),
    cable: metal(0xc27a2c, 0.75, 0.1),
    cells: new THREE.MeshStandardMaterial({ map: paintCells(), roughness: 0.28, metalness: 0.35 }),
  }
}

let sharedPlating: ReturnType<typeof paintPlating> | null = null
const platingTexture = () => (sharedPlating ??= paintPlating())

function pattern(ctx: CanvasRenderingContext2D, colorSpace: THREE.ColorSpace): THREE.CanvasTexture {
  const made = new THREE.CanvasTexture(ctx.canvas)
  made.wrapS = made.wrapT = THREE.RepeatWrapping
  made.colorSpace = colorSpace
  made.anisotropy = 8
  return made
}

/** Slag that has cooled down: a dark crust, full of lumps and holes. */
function slagTexture() {
  const size = 512
  const rng = createRng(31)
  const [color, bump] = [0, 1].map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, size, size)
    return ctx
  })
  // Large lumps first, and then smaller and smaller ones on top of them.
  for (let i = 0; i < 2600; i++) {
    const radius = 46 * (1 - i / 2600) ** 3 + 2
    const [x, y, wide, turn] = [rng.next() * size, rng.next() * size, rng.range(0.6, 1), rng.range(0, Math.PI)]
    const isHole = rng.next() < 0.3
    const shade = Math.round(isHole ? rng.range(28, 70) : rng.range(90, 200))
    // What goes over the edge comes back in on the other side.
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        if (Math.abs(x + dx - size / 2) > size / 2 + radius || Math.abs(y + dy - size / 2) > size / 2 + radius) continue
        for (const [ctx, alpha] of [
          [color, 0.3],
          [bump, 0.55],
        ] as const) {
          ctx.fillStyle = `rgba(${shade},${Math.round(shade * 0.96)},${Math.round(shade * 0.9)},${alpha})`
          ctx.beginPath()
          ctx.ellipse(x + dx, y + dy, radius, radius * wide, turn, 0, 2 * Math.PI)
          ctx.fill()
        }
      }
  }
  return { color: pattern(color, THREE.SRGBColorSpace), bump: pattern(bump, THREE.NoColorSpace) }
}

/** Armour plates: slightly different greys, with dark seams and rivets. */
function paintPlating() {
  const size = 512
  const rng = createRng(77)
  const paint = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas.getContext('2d')!
  }
  const color = paint()
  const bump = paint()
  color.fillStyle = '#e4e4e4'
  color.fillRect(0, 0, size, size)
  bump.fillStyle = '#808080'
  bump.fillRect(0, 0, size, size)
  const split = (x: number, y: number, w: number, h: number, depth: number) => {
    if (depth > 0 && (w > 150 || h > 150 || rng.next() < 0.7)) {
      const cut = rng.range(0.35, 0.65)
      if (w > h) {
        split(x, y, w * cut, h, depth - 1)
        split(x + w * cut, y, w * (1 - cut), h, depth - 1)
      } else {
        split(x, y, w, h * cut, depth - 1)
        split(x, y + h * cut, w, h * (1 - cut), depth - 1)
      }
      return
    }
    const shade = Math.round(rng.range(196, 246))
    color.fillStyle = `rgb(${shade},${shade},${shade})`
    color.fillRect(x, y, w, h)
    const height = Math.round(rng.range(110, 150))
    bump.fillStyle = `rgb(${height},${height},${height})`
    bump.fillRect(x, y, w, h)
    color.strokeStyle = '#6f7376'
    color.lineWidth = 2
    color.strokeRect(x, y, w, h)
    bump.strokeStyle = '#202020'
    bump.lineWidth = 3
    bump.strokeRect(x, y, w, h)
    color.fillStyle = '#8b8f92'
    for (const [cx, cy] of [
      [x + 7, y + 7],
      [x + w - 7, y + 7],
      [x + 7, y + h - 7],
      [x + w - 7, y + h - 7],
    ]) {
      color.fillRect(cx - 1, cy - 1, 2, 2)
    }
  }
  split(0, 0, size, size, 6)
  return { color: pattern(color, THREE.SRGBColorSpace), bump: pattern(bump, THREE.NoColorSpace) }
}

/** Solar cells: nearly black blue, with thin silver lines between them. */
function paintCells(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#8d97a3'
  ctx.fillRect(0, 0, size, size)
  const cell = size / 4
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#16245c' : '#1a2a69'
      ctx.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4)
      ctx.fillStyle = 'rgba(150,165,190,0.35)'
      for (const share of [1 / 3, 2 / 3]) ctx.fillRect((x + share) * cell, y * cell + 2, 1.5, cell - 4)
    }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

interface Section {
  z: number
  width: number
  height: number
  /** How much is cut off each corner. */
  corner: number
}

/** A solid with flat faces, stretched between eight-sided cross sections. */
export function loft(sections: Section[]): THREE.BufferGeometry {
  const ring = ({ z, width: w, height: h, corner: c }: Section): THREE.Vector3[] =>
    [
      [w / 2 - c, h / 2],
      [w / 2, h / 2 - c],
      [w / 2, -h / 2 + c],
      [w / 2 - c, -h / 2],
      [-w / 2 + c, -h / 2],
      [-w / 2, -h / 2 + c],
      [-w / 2, h / 2 - c],
      [-w / 2 + c, h / 2],
    ].map(([x, y]) => new THREE.Vector3(x, y, z))
  const triangles: THREE.Vector3[] = []
  const rings = sections.map(ring)
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < 8; j++) {
      const [a, b] = [rings[i][j], rings[i][(j + 1) % 8]]
      const [c, d] = [rings[i + 1][j], rings[i + 1][(j + 1) % 8]]
      // Corners go anticlockwise as seen from outside. Graphics cards don't draw a face that is seen from behind.
      triangles.push(a, c, b, b, c, d)
    }
  }
  const cap = (corners: THREE.Vector3[], flip: boolean) => {
    for (let j = 1; j + 1 < 8; j++) {
      triangles.push(corners[0], corners[flip ? j + 1 : j], corners[flip ? j : j + 1])
    }
  }
  cap(rings[0], false)
  cap(rings[rings.length - 1], true)
  const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
  geometry.computeVertexNormals()
  // setFromPoints keeps triangles separate, so each face gets its own flat normal. Paint them from whichever side they face.
  return wrapFlat(geometry, 6)
}

/** Texture coordinates by projecting straight onto each face, one repeat every `metres`. */
export function wrapFlat(geometry: THREE.BufferGeometry, metres: number): THREE.BufferGeometry {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const uv: number[] = []
  for (let i = 0; i < position.count; i++) {
    const [nx, ny, nz] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i))]
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
    if (nz > nx && nz > ny) uv.push(x / metres, y / metres)
    else if (nx > ny) uv.push(z / metres, y / metres)
    else uv.push(z / metres, x / metres)
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geometry
}

export const box = (width: number, height: number, depth: number, material: THREE.Material) =>
  new THREE.Mesh(wrapFlat(new THREE.BoxGeometry(width, height, depth).toNonIndexed(), 6), material)

/** A cylinder lying along the ship's length. */
export const tube = (front: number, rear: number, depth: number, material: THREE.Material, sides = 24) =>
  new THREE.Mesh(new THREE.CylinderGeometry(rear, front, depth, sides).rotateX(Math.PI / 2), material)

export const at = <T extends THREE.Object3D>(object: T, x: number, y: number, z: number): T => {
  object.position.set(x, y, z)
  return object
}

export const toVector = ({ x, y, z }: Vec3): THREE.Vector3 => new THREE.Vector3(x, y, z)

/** A soft round light. Each stop is how far out it is, and the colour there. It is painted when it is first needed. */
function createGlow(stops: [number, string][]): () => THREE.CanvasTexture {
  let texture: THREE.CanvasTexture | null = null
  return () => {
    if (texture) return texture
    const size = 128
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    for (const [out, color] of stops) gradient.addColorStop(out, color)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
    texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
  }
}

/** White in the middle, blue further out: exhaust, shells and muzzles. */
export const glowTexture = createGlow([
  [0, 'rgba(255,250,240,1)'],
  [0.22, 'rgba(232,232,255,0.85)'],
  [0.42, 'rgba(130,155,255,0.24)'],
  [1, 'rgba(90,120,255,0)'],
])

/** Plain white, to be given a colour: fire. */
export const softTexture = createGlow([
  [0, 'rgba(255,255,255,1)'],
  [0.3, 'rgba(255,255,255,0.7)'],
  [0.65, 'rgba(255,255,255,0.18)'],
  [1, 'rgba(255,255,255,0)'],
])
