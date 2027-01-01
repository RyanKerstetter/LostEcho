import * as THREE from 'three'
import type { Component, ComponentKind } from '../../sim/components/kinds.ts'
import { RADIATOR_PANELS } from '../../sim/damage/integrity.ts'
import { FORWARD } from '../../sim/math/quat.ts'
import { dot } from '../../sim/math/vec3.ts'
import type { Ship } from '../../sim/ship.ts'
import { TILE_M } from '../../sim/ships/tiles.ts'
import { isFiring } from '../../sim/weapons/guns.ts'
import { dock, miningLaser, solarPanel } from './equipment.ts'
import { createMount, createMuzzleFlash, turnTo } from './mounts.ts'
import { railgun } from './railgun.ts'
import { at, box, glowTexture, loft, materials, tube } from './shapes.ts'
import type { Surroundings } from './shipModel.ts'

/** What a component looks like. Its object goes to the middle of the component, in the ship's own axes. */
export interface Look {
  object: THREE.Object3D
  update?(component: Component, ship: Ship, surroundings: Surroundings): void
}

/** What shows on the outside of a ship. */
export const LOOKS: Partial<Record<ComponentKind, (component: Component) => Look>> = {
  thruster: ({ size }) => {
    const { gun, frame } = materials()
    // Made in one size, and then stretched to the size of its tiles.
    const [width, long] = [2.4, 4.8]
    const object = new THREE.Group()
    object.scale.set(size.x / width, size.y / width, size.z / long)
    const start = -long / 2
    object.add(at(tube(0.55, 0.62, 1.1, gun), 0, 0, start + 0.55))
    for (const angle of [0.6, 2.2, 3.9, 5.4]) {
      object.add(at(tube(0.08, 0.08, 1.3, frame, 8), Math.cos(angle) * 0.72, Math.sin(angle) * 0.72, start + 0.6))
    }
    // A bell nozzle: narrow throat, opening out in a curve.
    const profile = [0.62, 0.34, 0.3, 0.42, 0.62, 0.8, 0.94, 1.04, 1.1]
    const length = long - 1.1
    const points = profile.map((radius, i) => new THREE.Vector2(radius, (i / (profile.length - 1)) * length))
    const bell = new THREE.MeshStandardMaterial({
      color: 0x5a5754,
      roughness: 0.45,
      metalness: 0.7,
      side: THREE.DoubleSide,
    })
    object.add(at(new THREE.Mesh(new THREE.LatheGeometry(points, 40).rotateX(Math.PI / 2), bell), 0, 0, start + 1.1))
    const flame = createFlame()
    object.add(at(flame.object, 0, 0, long / 2))
    return {
      object,
      update: (component, _ship, { time, exhaustShows }) => {
        if (component.kind !== 'thruster') return
        glow(bell, component.temperatureK)
        flame.update(component.state.thrustN / component.spec.maxThrustN, time, exhaustShows)
      },
    }
  },

  radiator: (component) => {
    const { radiator, frame } = materials()
    const { object, out } = createMount(component)
    const along = Math.max(...Object.values(component.size).filter((metres) => metres !== out)) - 0.3
    // The beams of a large one have to carry more.
    const thick = Math.max(1, out / 16)
    object.add(at(box(0.45 * thick, 0.3 * thick, along, frame), 0, (0.3 * thick - out) / 2, 0))
    // Each panel is hinged to the end of the one before. They fold up like a concertina.
    const panels = RADIATOR_PANELS
    const reach = out / panels
    const hinges: THREE.Group[] = []
    for (let i = 0; i < panels; i++) {
      const hinge = new THREE.Group()
      hinge.position.y = i === 0 ? -out / 2 : reach
      hinge.add(at(box(0.09 * thick, reach - 0.12, along, radiator), 0, reach / 2, 0))
      for (const z of [-0.45, 0, 0.45])
        hinge.add(at(box(0.15 * thick, reach, 0.1 * thick, frame), 0, reach / 2, z * along))
      ;(hinges.at(-1) ?? object).add(hinge)
      hinges.push(hinge)
    }
    let fold = 0
    return {
      object,
      update: (component) => {
        if (component.kind !== 'radiator') return
        fold += ((component.state.deployed ? 0 : 1) - fold) * 0.04
        hinges.forEach((hinge, i) => (hinge.rotation.z = 1.5 * fold * (i === 0 ? 1 : i % 2 === 0 ? 2 : -2)))
        // The stack lies in the middle of its mount.
        hinges[0].position.x = (fold * reach) / 2
      },
    }
  },

  autocannon: (component) =>
    component.spec.kind === 'autocannon' && component.spec.faces === 'forward'
      ? fixedGun(component)
      : turret(component),

  ciws: (component) => {
    const { armour, gun, glass } = materials()
    const { object, out, aimOf } = createMount(component)
    const head = new THREE.Group()
    object.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.36, 20), gun), 0, 0.18 - out / 2, 0), head)
    head.add(at(box(0.68, 0.54, 0.86, armour), 0, 0, 0.08))
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * 2 * Math.PI
      head.add(at(tube(0.026, 0.026, 1.1, gun, 8), Math.cos(angle) * 0.08, Math.sin(angle) * 0.08, -0.84))
    }
    head.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 12), glass), 0.2, 0.3, 0.06))
    const flash = createMuzzleFlash(1.5)
    head.add(at(flash, 0, 0, -1.5))
    return {
      object,
      update: (component, ship, { time }) => {
        if (component.kind !== 'ciws') return
        turnTo(head, aimOf(ship, component.state.aim))
        flash.material.opacity = isFiring(component) ? 0.55 + 0.45 * Math.sin(time * 170) : 0
      },
    }
  },

  railgun,
  miningLaser,
  solarPanel,
  dock,

  lockRadar: (component) => {
    const { frame, dish: metal } = materials()
    // A small dish that turns to face the target.
    const { object, out, aimOf } = createMount(component)
    const dish = new THREE.Group()
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 28, 8, 0, 2 * Math.PI, 0, 0.95).rotateX(Math.PI / 2).translate(0, 0, -0.62),
      metal,
    )
    dish.add(bowl, at(tube(0.04, 0.04, 0.5, frame, 8), 0, 0, -0.25), at(tube(0.08, 0.08, 0.1, frame, 12), 0, 0, -0.5))
    // Made for the smallest mount, and larger on a larger one.
    const made = new THREE.Group()
    made.scale.setScalar(out / 1.2)
    object.add(made)
    made.add(
      at(box(0.6, 0.14, 0.6, frame), 0, -0.53, 0),
      at(box(0.2, 0.6, 0.2, frame), 0, -0.2, 0.1),
      at(dish, 0, 0.15, 0),
    )
    return {
      object,
      update: (component, ship, { towardsTarget }) => {
        if (component.kind !== 'lockRadar') return
        turnTo(dish, component.state.on && towardsTarget ? aimOf(ship, towardsTarget) : FORWARD)
      },
    }
  },
}

/** The antennas and lenses of what is inside. They stand on the nearest free wall, on +y. */
export const WINDOWS: Partial<Record<ComponentKind, () => THREE.Object3D>> = {
  radar: () => {
    const { frame, glass } = materials()
    const object = new THREE.Group()
    object.add(at(box(0.84, 0.08, 0.84, frame), 0, 0.03, 0), at(box(0.72, 0.1, 0.72, glass), 0, 0.05, 0))
    return object
  },

  passiveRadar: () => {
    const { frame } = materials()
    const object = new THREE.Group()
    for (const x of [-0.25, 0, 0.25]) object.add(at(box(0.04, 0.8, 0.26, frame), x, 0.4, 0))
    return object
  },

  infrared: () => {
    const { frame, glass } = materials()
    const object = new THREE.Group()
    object.add(
      at(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.18, 20), frame), 0, 0.09, 0),
      at(new THREE.Mesh(new THREE.SphereGeometry(0.27, 22, 14), glass), 0, 0.2, 0),
    )
    return object
  },

  spectrometer: () => {
    const { frame, glass, armour } = materials()
    const object = new THREE.Group()
    // A short telescope lying on the hull, with its lens to the front.
    object.add(
      at(box(0.3, 0.16, 0.5, frame), 0, 0.08, 0.1),
      at(tube(0.17, 0.17, 0.9, armour, 20), 0, 0.32, 0),
      at(tube(0.21, 0.21, 0.16, frame, 20), 0, 0.32, -0.42),
      at(tube(0.16, 0.16, 0.03, glass, 20), 0, 0.32, -0.51),
    )
    return object
  },
}

/** Two barrels side by side that take turns. They look along -z, from the place that the group is at. */
function createBarrels({ apart, radius, length }: { apart: number; radius: number; length: number }) {
  const { gun } = materials()
  const object = new THREE.Group()
  const flashes = [-1, 1].map((side) => {
    const flash = createMuzzleFlash(radius * 34)
    const x = (side * apart) / 2
    object.add(
      at(tube(radius, radius * 1.25, length, gun, 14), x, 0, -length / 2),
      at(tube(radius * 1.6, radius * 1.6, radius * 5, gun, 14), x, 0, -length + radius * 2),
      at(flash, x, 0, -length - radius * 5),
    )
    return flash
  })
  return {
    object,
    update(component: Component, time: number): void {
      if (component.kind !== 'autocannon') return
      const shot = time * component.state.roundsPerS + component.position.x
      flashes.forEach((flash, i) => {
        const lit = isFiring(component) && Math.floor(shot) % 2 === i
        flash.material.opacity = lit ? Math.max(0, 1 - 3 * (shot % 1)) : 0
      })
    },
  }
}

/** An autocannon that points where the ship does. */
function fixedGun(component: Component): Look {
  const { armour, frame } = materials()
  const { object, out } = createMount(component)
  // Made for the smallest mount, and larger on a larger one.
  const larger = out / TILE_M
  object.add(at(box(0.9 * larger, 0.14 * larger, larger, frame), 0, 0.07 * larger - out / 2, 0))
  const gun = new THREE.Group()
  gun.scale.setScalar(larger)
  // At the front of a ship it has to look straight out from its mount, and at the back straight in.
  const ahead = dot(component.outwards ?? FORWARD, component.facing)
  if (Math.abs(ahead) > 0.5) gun.rotation.x = (Math.sign(ahead) * Math.PI) / 2
  gun.add(
    new THREE.Mesh(
      loft([
        { z: -0.75, width: 0.66, height: 0.5, corner: 0.14 },
        { z: -0.3, width: 0.98, height: 0.92, corner: 0.2 },
        { z: 0.6, width: 0.98, height: 0.92, corner: 0.2 },
      ]),
      armour,
    ),
  )
  const barrels = createBarrels({ apart: 0.3, radius: 0.07, length: 2.6 })
  gun.add(at(barrels.object, 0, 0, -0.5))
  object.add(gun)
  return { object, update: (current, _ship, { time }) => barrels.update(current, time) }
}

/** A gun house that turns, with barrels that go up and down. */
function turret(component: Component): Look {
  const { armour, dark, gun } = materials()
  const { object, out, aimOf } = createMount(component)
  const width = Math.max(component.size.x, component.size.z, component.size.y)
  const heavy = out > 3
  const house = new THREE.Group()
  const cradle = new THREE.Group()
  const [w, tall] = [width * 0.62, out * 0.46]
  object.add(
    at(new THREE.Mesh(new THREE.CylinderGeometry(width * 0.36, width * 0.4, out * 0.16, 32), dark), 0, -out * 0.42, 0),
    at(house, 0, -out * 0.1, 0),
  )
  house.add(
    new THREE.Mesh(
      loft([
        { z: -w * 0.62, width: w * 0.62, height: tall * 0.62, corner: tall * 0.16 },
        { z: -w * 0.2, width: w, height: tall, corner: tall * 0.24 },
        { z: w * 0.34, width: w, height: tall, corner: tall * 0.24 },
        { z: w * 0.6, width: w * 0.7, height: tall * 0.8, corner: tall * 0.2 },
      ]),
      armour,
    ),
    at(
      new THREE.Mesh(new THREE.CylinderGeometry(tall * 0.3, tall * 0.3, w * 0.56, 20).rotateZ(Math.PI / 2), gun),
      0,
      tall * 0.1,
      -w * 0.45,
    ),
    at(cradle, 0, tall * 0.1, -w * 0.45),
  )
  const barrels = createBarrels(
    heavy ? { apart: w * 0.34, radius: 0.15, length: 6.4 } : { apart: w * 0.3, radius: 0.08, length: 3 },
  )
  cradle.add(barrels.object)
  return {
    object,
    update: (current, ship, { time }) => {
      if (current.kind !== 'autocannon') return
      const { x, y, z } = aimOf(ship, current.state.aim)
      // Straight up, any way round is as good as another.
      const turned = Math.hypot(x, z) > 0.05 ? Math.atan2(-x, -z) : house.rotation.y
      house.rotation.y += Math.atan2(Math.sin(turned - house.rotation.y), Math.cos(turned - house.rotation.y)) * 0.2
      cradle.rotation.x += (Math.asin(THREE.MathUtils.clamp(y, -1, 1)) - cradle.rotation.x) * 0.2
      barrels.update(current, time)
    },
  }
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
export function char(object: THREE.Object3D): void {
  if (object.userData.charred) return
  object.userData.charred = true
  object.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) child.material = charred()
  })
}

let soot: THREE.MeshStandardMaterial | null = null
const charred = () => (soot ??= new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 1 }))
