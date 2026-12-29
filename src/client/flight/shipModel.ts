import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { FORWARD, unrotate } from '../../sim/math/quat.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import { createRng } from '../../sim/math/rng.ts'
import type { Ship } from '../../sim/ship.ts'
import { isFiring } from '../../sim/weapons/guns.ts'

/** What a part of the model may need to know besides its own state. */
export interface Surroundings {
  time: number
  /** The direction to the ship's target, in the world's axes. */
  towardsTarget: Vec3 | null
  /** How much of the exhaust can be seen from where the camera is, from 0 to 1. */
  exhaustShows: number
}

/**
 * Builds a ship's 3D model from its design. Each component draws itself in its own slot, so moving a slot in the design moves it
 * on screen too. A new kind of component needs an entry in LOOKS (or none at all, if it is hidden inside the hull). Lights that
 * shine on the hull itself, such as the exhaust, take a lot of drawing, so only the piloted ship has them.
 */
export function createShipModel(ship: Ship, { lights = true } = {}) {
  const model = new THREE.Group()
  const materials = createMaterials()
  const parts = ship.components.map((component) => {
    const look = LOOKS[component.kind]?.(component, materials)
    if (look) {
      look.object.position.set(component.position.x, component.position.y, component.position.z)
      model.add(look.object)
    }
    return look
  })
  model.add(createStructure(materials), createNumber(ship.number))
  model.traverse((object) => {
    if (object instanceof THREE.Mesh && !(object.material instanceof THREE.ShaderMaterial)) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  if (!lights) {
    for (const light of model.getObjectsByProperty('isPointLight', true)) light.removeFromParent()
  }
  return {
    model,
    /** Matches the model to the ship's present state: exhaust, glowing nozzles, turrets, folded radiators, wrecked parts. */
    update(current: Ship, surroundings: Surroundings): void {
      current.components.forEach((component, i) => {
        parts[i]?.update?.(component, current, surroundings)
        if (parts[i] && component.integrity <= 0) char(parts[i].object)
      })
    },
  }
}

interface Look {
  object: THREE.Object3D
  update?(component: Component, ship: Ship, surroundings: Surroundings): void
}

type Materials = ReturnType<typeof createMaterials>

function createMaterials() {
  const plating = platingTexture()
  const metal = (color: number, roughness: number, metalness: number, plated = false) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      ...(plated ? { map: plating.color, bumpMap: plating.bump, bumpScale: 1.5 } : {}),
    })
  return {
    armour: metal(0xb9bec2, 0.62, 0.25, true),
    dark: metal(0x4a4f54, 0.7, 0.4, true),
    frame: metal(0x73797e, 0.55, 0.6),
    gun: metal(0x33373b, 0.5, 0.7),
    foil: metal(0xb98b3c, 0.42, 0.55),
    radiator: metal(0xd9dcdd, 0.8, 0.1),
    glass: metal(0x101418, 0.12, 0.4),
  }
}

let sharedPlating: ReturnType<typeof paintPlating> | null = null
const platingTexture = () => (sharedPlating ??= paintPlating())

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
  const texture = (ctx: CanvasRenderingContext2D, colorSpace: THREE.ColorSpace) => {
    const made = new THREE.CanvasTexture(ctx.canvas)
    made.wrapS = made.wrapT = THREE.RepeatWrapping
    made.colorSpace = colorSpace
    made.anisotropy = 8
    return made
  }
  return { color: texture(color, THREE.SRGBColorSpace), bump: texture(bump, THREE.NoColorSpace) }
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
function wrapFlat(geometry: THREE.BufferGeometry, metres: number): THREE.BufferGeometry {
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

const box = (width: number, height: number, depth: number, material: THREE.Material) =>
  new THREE.Mesh(wrapFlat(new THREE.BoxGeometry(width, height, depth).toNonIndexed(), 6), material)

/** A cylinder lying along the ship's length. */
const tube = (front: number, rear: number, depth: number, material: THREE.Material, sides = 24) =>
  new THREE.Mesh(new THREE.CylinderGeometry(rear, front, depth, sides).rotateX(Math.PI / 2), material)

const at = <T extends THREE.Object3D>(object: T, x: number, y: number, z: number): T => {
  object.position.set(x, y, z)
  return object
}

/** The parts of the hull that aren't components: armoured prow, gun section, reactor housing and the frame between them. */
function createStructure(materials: Materials): THREE.Object3D {
  const structure = new THREE.Group()
  structure.add(
    new THREE.Mesh(
      loft([
        { z: -14, width: 1.5, height: 1, corner: 0.3 },
        { z: -13, width: 2.7, height: 2, corner: 0.6 },
        { z: -9.4, width: 5.2, height: 4.5, corner: 1.3 },
        { z: -8.6, width: 5.4, height: 4.7, corner: 1.3 },
      ]),
      materials.armour,
    ),
    // A dark seam, then the gun section.
    new THREE.Mesh(
      loft([
        { z: -8.6, width: 4.9, height: 4.2, corner: 1.1 },
        { z: -8.2, width: 4.9, height: 4.2, corner: 1.1 },
      ]),
      materials.dark,
    ),
    new THREE.Mesh(
      loft([
        { z: -8.2, width: 5.4, height: 4.7, corner: 1.3 },
        { z: -1.4, width: 5.4, height: 4.7, corner: 1.3 },
        { z: -0.2, width: 4.4, height: 4.2, corner: 1.2 },
      ]),
      materials.armour,
    ),
    // Reactor housing and the plate the thrusters push against.
    new THREE.Mesh(
      loft([
        { z: 5.4, width: 4.6, height: 4.6, corner: 1.2 },
        { z: 8.8, width: 4.6, height: 4.6, corner: 1.2 },
      ]),
      materials.dark,
    ),
    new THREE.Mesh(
      loft([
        { z: 8.8, width: 5.9, height: 5.9, corner: 1.4 },
        { z: 9.4, width: 5.9, height: 5.9, corner: 1.4 },
      ]),
      materials.armour,
    ),
  )
  // Four rails along the tanks, tied together by hoops.
  for (const x of [-1, 1])
    for (const y of [-1, 1]) structure.add(at(box(0.28, 0.28, 6, materials.frame), x * 2.55, y * 2.55, 2.6))
  for (const z of [0.4, 2.7, 5]) {
    for (const side of [-1, 1]) {
      structure.add(
        at(box(5.1, 0.2, 0.24, materials.frame), 0, side * 2.6, z),
        at(box(0.2, 5.1, 0.24, materials.frame), side * 2.6, 0, z),
      )
    }
  }
  // Small boxes, pipes and hatches, so that the eye has something to judge its size by.
  const rng = createRng(5)
  for (let i = 0; i < 46; i++) {
    const z = i % 3 === 0 ? rng.range(5.8, 8.4) : rng.range(-7.8, -1.8)
    const half = z > 0 ? 2.3 : 2.35
    const [w, h, d] = [rng.range(0.15, 0.7), rng.range(0.06, 0.2), rng.range(0.2, 1.1)]
    const across = rng.range(-1.1, 1.1)
    const side = rng.index(4)
    const piece = box(side < 2 ? w : h, side < 2 ? h : w, d, rng.next() < 0.4 ? materials.dark : materials.frame)
    const out = side < 2 ? half : z > 0 ? 2.3 : 2.7
    structure.add(
      at(piece, side < 2 ? across : side === 2 ? out : -out, side < 2 ? (side === 0 ? out : -out) : across, z),
    )
  }
  return structure
}

/** The ship's number, painted on its back. */
function createNumber(number: number): THREE.Object3D {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = "700 120px 'B612 Mono', monospace"
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#23282c'
  ctx.fillText(String(number), 64, 70)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  const paint = new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    roughness: 0.8,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), paint)
  return at(mark, 0, 2.36, -6.5)
}

const LOOKS: Partial<Record<Component['kind'], (component: Component, materials: Materials) => Look>> = {
  tank: ({ size }, { foil, frame }) => {
    const object = new THREE.Group()
    const radius = Math.min(size.x, size.y) / 2 - 0.12
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, size.z - 2 * radius, 8, 28).rotateX(Math.PI / 2),
      foil,
    )
    object.add(body)
    for (const z of [-0.8, 0.8]) object.add(at(tube(radius + 0.04, radius + 0.04, 0.16, frame, 28), 0, 0, z))
    return { object }
  },

  thruster: ({ size }, { gun, frame }) => {
    const object = new THREE.Group()
    const start = -size.z / 2
    object.add(at(tube(0.55, 0.62, 1.1, gun), 0, 0, start + 0.55))
    for (const angle of [0.6, 2.2, 3.9, 5.4]) {
      object.add(at(tube(0.08, 0.08, 1.3, frame, 8), Math.cos(angle) * 0.72, Math.sin(angle) * 0.72, start + 0.6))
    }
    // A bell nozzle: narrow throat, opening out in a curve.
    const profile = [0.62, 0.34, 0.3, 0.42, 0.62, 0.8, 0.94, 1.04, 1.1]
    const length = size.z - 1.1
    const points = profile.map((radius, i) => new THREE.Vector2(radius, (i / (profile.length - 1)) * length))
    const bell = new THREE.MeshStandardMaterial({
      color: 0x5a5754,
      roughness: 0.45,
      metalness: 0.7,
      side: THREE.DoubleSide,
    })
    object.add(at(new THREE.Mesh(new THREE.LatheGeometry(points, 40).rotateX(Math.PI / 2), bell), 0, 0, start + 1.1))
    const flame = createFlame()
    object.add(at(flame.object, 0, 0, size.z / 2))
    return {
      object,
      update: (component, _ship, { time, exhaustShows }) => {
        if (component.kind !== 'thruster') return
        glow(bell, component.temperatureK)
        flame.update(component.state.thrustN / component.spec.maxThrustN, time, exhaustShows)
      },
    }
  },

  radiator: ({ size, position }, { radiator, frame }) => {
    const object = new THREE.Group()
    const outwards = Math.sign(position.x) || 1
    // Folds about the edge that joins the hull.
    const hinge = new THREE.Group()
    hinge.position.x = (-outwards * size.x) / 2
    const panels = 4
    const width = size.x / panels
    for (let i = 0; i < panels; i++)
      hinge.add(at(box(width - 0.12, 0.09, size.z - 0.3, radiator), outwards * width * (i + 0.5), 0, 0))
    for (const z of [-0.36, 0, 0.36])
      hinge.add(at(box(size.x, 0.16, 0.1, frame), (outwards * size.x) / 2, 0, z * size.z))
    hinge.add(at(box(0.5, 0.45, 1.2, frame), 0, 0, 0))
    object.add(hinge)
    let fold = 0
    return {
      object,
      update: (component) => {
        if (component.kind !== 'radiator') return
        fold += ((component.state.deployed ? 0 : 1) - fold) * 0.04
        hinge.rotation.z = outwards * fold * 1.45
        hinge.scale.x = 1 - fold * 0.35
      },
    }
  },

  autocannon: ({ position }, { armour, gun }) => {
    const object = new THREE.Group()
    const outwards = Math.sign(position.x) || 1
    object.add(
      new THREE.Mesh(
        loft([
          { z: -1.1, width: 1.1, height: 0.9, corner: 0.25 },
          { z: -0.4, width: 1.7, height: 1.5, corner: 0.35 },
          { z: 1.4, width: 1.7, height: 1.5, corner: 0.35 },
        ]),
        armour,
      ),
    )
    const barrels = [-0.24, 0.24].map((y) => {
      const flash = createMuzzleFlash(3.4)
      object.add(
        at(tube(0.09, 0.11, 3.2, gun, 14), outwards * 0.1, y, -2.5),
        at(tube(0.15, 0.15, 0.5, gun, 14), outwards * 0.1, y, -4),
        at(flash, outwards * 0.1, y, -4.6),
      )
      return flash
    })
    return {
      object,
      update: (component, _ship, { time }) => {
        if (component.kind !== 'autocannon') return
        // The barrels take turns.
        const shot = time * component.state.roundsPerS + position.x
        barrels.forEach((flash, i) => {
          const lit = isFiring(component) && Math.floor(shot) % 2 === i
          flash.material.opacity = lit ? Math.max(0, 1 - 3 * (shot % 1)) : 0
        })
      },
    }
  },

  ciws: ({ position }, { armour, gun, glass }) => {
    const object = new THREE.Group()
    const outwards = Math.sign(position.y) || 1
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.5, 20), gun)
    const head = new THREE.Group()
    object.add(at(base, 0, -outwards * 0.45, 0), at(head, 0, 0.05 * outwards, 0))
    head.add(at(box(0.95, 0.75, 1.2, armour), 0, 0, 0.1))
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * 2 * Math.PI
      head.add(at(tube(0.035, 0.035, 1.5, gun, 8), Math.cos(angle) * 0.11, Math.sin(angle) * 0.11, -1.15))
    }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.26, 18, 12), glass)
    head.add(at(eye, 0.3, 0.4 * outwards, 0.1))
    const flash = createMuzzleFlash(1.6)
    head.add(at(flash, 0, 0, -2))
    return {
      object,
      update: (component, ship, { time }) => {
        if (component.kind !== 'ciws') return
        turnTo(head, unrotate(ship.orientation, component.state.aim))
        flash.material.opacity = isFiring(component) ? 0.55 + 0.45 * Math.sin(time * 170) : 0
      },
    }
  },

  lockRadar: (_component, { frame, radiator }) => {
    // A small dish under the prow that turns to face the target.
    const object = new THREE.Group()
    const dish = new THREE.Group()
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 28, 8, 0, 2 * Math.PI, 0, 0.95).rotateX(Math.PI / 2).translate(0, 0, -0.75),
      radiator,
    )
    dish.add(bowl, at(tube(0.05, 0.05, 0.6, frame, 8), 0, 0, -0.3), at(tube(0.1, 0.1, 0.12, frame, 12), 0, 0, -0.6))
    object.add(at(box(0.3, 0.7, 0.3, frame), 0, 0.45, 0.15), dish)
    return {
      object,
      update: (component, ship, { towardsTarget }) => {
        if (component.kind !== 'lockRadar') return
        turnTo(dish, component.state.on && towardsTarget ? unrotate(ship.orientation, towardsTarget) : FORWARD)
      },
    }
  },

  radar: (_component, { glass, frame }) => {
    // Flat antenna panels set into the sloping sides of the prow.
    const object = new THREE.Group()
    for (const side of [-1, 1]) {
      const panel = new THREE.Group()
      panel.add(box(1.7, 0.1, 2.1, frame), at(box(1.5, 0.12, 1.9, glass), 0, 0.02, 0))
      // The prow slopes down towards the nose on top, and up towards it below.
      panel.rotation.set(-0.33 * side, 0, 0)
      panel.scale.y = side
      object.add(at(panel, 0, side * 1.62 - 0.4, 0.75))
    }
    return { object }
  },

  passiveRadar: (_component, { frame }) => {
    const object = new THREE.Group()
    for (const x of [-0.45, 0, 0.45]) object.add(at(box(0.05, 0.9, 0.35, frame), x, 0.65, 0))
    return { object }
  },

  infrared: (_component, { glass, frame }) => {
    const object = new THREE.Group()
    object.add(at(tube(0.42, 0.42, 0.5, frame, 20), 0, -0.25, 0.1))
    object.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.38, 22, 14), glass), 0, -0.35, -0.2))
    return { object }
  },
}

/** Swings something that looks along -z to face a direction, smoothly between updates. */
function turnTo(object: THREE.Object3D, { x, y, z }: Vec3): void {
  const wanted = new THREE.Euler(Math.asin(Math.max(-1, Math.min(1, y))), Math.atan2(-x, -z), 0, 'YXZ')
  object.quaternion.slerp(new THREE.Quaternion().setFromEuler(wanted), 0.25)
}

/** The flash at the end of a barrel. It is lit by changing its opacity. */
function createMuzzleFlash(metres: number): THREE.Sprite {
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

/** Hot metal glows: dull red from about 800 K, through orange, to yellow. */
function glow(material: THREE.MeshStandardMaterial, temperatureK: number): void {
  const heat = THREE.MathUtils.clamp((temperatureK - 750) / 650, 0, 1)
  material.emissive.setRGB(1, 0.12 + 0.4 * heat, 0.02 + 0.12 * heat * heat)
  material.emissiveIntensity = 1.6 * heat ** 2.2
}

/** Rocket exhaust in a vacuum: a bright core at the nozzle, spreading at once into a wide, faint, bluish veil. */
function createFlame() {
  const object = new THREE.Group()
  const layers = [
    { radius: 1.0, spread: 7.5, length: 38, strength: 0.13, color: new THREE.Color(0.5, 0.62, 1) },
    { radius: 0.9, spread: 2.6, length: 17, strength: 0.2, color: new THREE.Color(0.72, 0.74, 1) },
    { radius: 0.62, spread: 0.7, length: 6, strength: 0.75, color: new THREE.Color(1, 0.86, 0.74) },
  ].map(({ radius, spread, length, strength, color }) => {
    const geometry = new THREE.CylinderGeometry(spread, radius, length, 40, 24, true)
      .rotateX(Math.PI / 2)
      .translate(0, 0, length / 2)
    const material = new THREE.ShaderMaterial({
      uniforms: { color: { value: color }, strength: { value: 0 }, span: { value: length }, time: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vView;
        varying float vAlong;
        uniform float span;
        void main() {
          vAlong = position.z / span;
          vNormal = normalMatrix * normal;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vView = -view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float strength;
        uniform float time;
        varying vec3 vNormal;
        varying vec3 vView;
        varying float vAlong;
        void main() {
          // Thickest where the line of sight goes through the middle, nothing at the edges.
          float thickness = pow(abs(dot(normalize(vNormal), normalize(vView))), 2.2);
          float fall = pow(1.0 - clamp(vAlong, 0.0, 1.0), 2.4);
          float flutter = 0.94 + 0.06 * sin(time * 47.0 + vAlong * 21.0);
          // Not converted for the screen: overlapping layers would then add up to plain white.
          gl_FragColor = vec4(color * strength * thickness * fall * flutter, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geometry, material)
    object.add(mesh)
    return { material, strength }
  })
  // The fire inside the nozzle, which is all that a camera straight behind the ship would see.
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  )
  glow.scale.setScalar(5)
  glow.position.z = 0.25
  object.add(glow)
  const light = new THREE.PointLight(0xc8ccff, 0, 40, 2)
  light.position.z = 2.5
  object.add(light)
  let power = 0
  return {
    object,
    /** `shows` is how much of it can be seen from the camera's side: nothing at all from in front of the ship. */
    update(thrust: number, time: number, shows: number): void {
      // A light ship needs less thrust for the same push, but the flame should still be easy to see.
      const wanted = thrust > 0 ? 0.55 + 0.45 * thrust : 0
      power += (wanted - power) * 0.2
      object.visible = power * shows > 0.01
      glow.material.opacity = power * shows * (0.97 + 0.03 * Math.sin(time * 61))
      light.intensity = power * shows * 60
      for (const { material, strength } of layers) {
        material.uniforms.strength.value = strength * power * shows
        material.uniforms.time.value = time
      }
    },
  }
}

/** Turns a destroyed part black. */
function char(object: THREE.Object3D): void {
  if (object.userData.charred) return
  object.userData.charred = true
  object.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
      child.material = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 1 })
    }
  })
}

export type ShipModel = ReturnType<typeof createShipModel>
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
