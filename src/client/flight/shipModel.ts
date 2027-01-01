import * as THREE from 'three'
import type { Vec3 } from '../../sim/math/vec3.ts'
import type { Ship } from '../../sim/ship.ts'
import { slagOf, tilesOf } from '../../sim/ships/blueprint.ts'
import type { HullShape } from '../../sim/ships/designs.ts'
import { TILE_M, tileOfFace } from '../../sim/ships/tiles.ts'
import { hullSurface, normalsOf, type Surface } from './hullSurface.ts'
import { char, type Look, LOOKS, WINDOWS } from './looks.ts'
import { armourUnder, detailsOn, faceNear, facesUnder, flatSpot, standOn } from './places.ts'
import { at, materials, toVector, wrapFlat } from './shapes.ts'

/** What a part of the model may need to know besides its own state. */
export interface Surroundings {
  time: number
  /** The way to the sun, in the world's axes. */
  sun: Vec3
  /** The direction to the ship's target, in the world's axes. */
  towardsTarget: Vec3 | null
  /** How much of the exhaust can be seen from where the camera is, from 0 to 1. */
  exhaustShows: number
}

/** More lights than this would slow down drawing. */
const MOST_LIGHTS = 4

export type ShipModel = ReturnType<typeof createShipModel>

/**
 * Builds a ship's 3D model from its design: the hull from its tiles, and then every component that shows on the outside, in its
 * own place. A new kind of component needs an entry in LOOKS (or none at all, if it is hidden inside the hull). Lights that
 * shine on the hull itself, such as the exhaust, take a lot of drawing, so only the piloted ship has them.
 */
export function createShipModel(ship: Ship, { lights = true } = {}) {
  const model = new THREE.Group()
  const { hull } = ship.design
  const outside = ship.components.filter(({ inside, kind }) => !inside && kind !== 'hull')
  const windows: { position: Vec3; size: Vec3; outwards: Vec3 }[] = []
  const parts = ship.components.map((component): Look | null => {
    const look = component.inside ? null : LOOKS[component.kind]?.(component)
    if (look) {
      const { position, outwards } = component
      look.object.position.set(position.x, position.y, position.z)
      // It stands on top of the armour.
      if (outwards) look.object.position.addScaledVector(toVector(outwards), armourUnder(hull, component))
      model.add(look.object)
      return look
    }
    const window = component.inside ? WINDOWS[component.kind]?.() : null
    const face = window && faceNear(hull, component.position, [...outside, ...windows])
    if (!face) return null
    const size = { x: TILE_M, y: TILE_M, z: TILE_M }
    window.quaternion.copy(standOn({ outwards: face.outwards, size }))
    window.position.set(face.position.x, face.position.y, face.position.z)
    windows.push({ position: face.position, size, outwards: face.outwards })
    model.add(window)
    return { object: window }
  })
  const taken = [...outside, ...windows]
  model.add(new THREE.Mesh(hullGeometry(hull, taken), [materials().hull, materials().slag]))
  const number = createNumber(ship, taken)
  if (number) model.add(number)
  model.add(...createDetails(hull, number ? [...taken, spaceOf(number)] : taken))

  model.traverse((object) => {
    if (object instanceof THREE.Mesh && !(object.material instanceof THREE.ShaderMaterial)) {
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  model
    .getObjectsByProperty('isPointLight', true)
    .slice(lights ? MOST_LIGHTS : 0)
    .forEach((light) => light.removeFromParent())
  return {
    model,
    /** Matches the model to the ship's present state: exhaust, glowing nozzles, turrets, folded radiators, wrecked parts. */
    update(current: Ship, surroundings: Surroundings): void {
      current.components.forEach((component, i) => {
        const part = parts[i]
        if (!part) return
        part.update?.(component, current, surroundings)
        if (component.integrity <= 0) char(part.object)
      })
    },
    /** Frees what it takes up on the graphics card. The hull and the materials are shared with other ships. */
    dispose(): void {
      model.removeFromParent()
      model.traverse((object) => {
        if (object instanceof THREE.Mesh && object.geometry !== geometries.get(hull)) object.geometry.dispose()
      })
      number?.material.map?.dispose()
      number?.material.dispose()
    },
  }
}

const geometries = new WeakMap<HullShape, THREE.BufferGeometry>()

/** The hull of a ship: first its plates, and then what is slag. Ships of one design share it. */
function hullGeometry(hull: HullShape, mounted: readonly Parameters<typeof facesUnder>[1][]): THREE.BufferGeometry {
  let geometry = geometries.get(hull)
  if (!geometry) {
    const level = new Set(mounted.flatMap((item) => [...facesUnder(hull, item)]))
    const surface = hullSurface(tilesOf(hull), hull.wallMm, level)
    const slag = slagOf(hull)
    const [plates, blocks] = [false, true].map((isSlag) =>
      onlyFaces(surface, (face) => slag.has(tileOfFace(face)) === isSlag),
    )
    const both = { points: [...plates.points, ...blocks.points], faces: [...plates.faces, ...blocks.faces] }
    geometry = surfaceGeometry(both, TILE_M, hull.originM, 6)
    geometry.addGroup(0, plates.points.length / 3, 0)
    geometry.addGroup(plates.points.length / 3, blocks.points.length / 3, 1)
    geometries.set(hull, geometry)
  }
  return geometry
}

/** The part of a surface that belongs to some of its faces. */
function onlyFaces({ points, faces }: Surface, isWanted: (face: number) => boolean): Surface {
  return {
    points: points.filter((_, i) => isWanted(faces[Math.floor(i / 9)])),
    faces: faces.filter(isWanted),
  }
}

/** Turns a surface into something that can be drawn: so many units for a tile, and a pattern that repeats after `every` units. */
export function surfaceGeometry(surface: Surface, tile: number, origin: Vec3, every: number): THREE.BufferGeometry {
  const from = [origin.x, origin.y, origin.z]
  const geometry = new THREE.BufferGeometry()
  const places = surface.points.map((value, i) => from[i % 3] + value * tile)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places, 3))
  // The pattern goes by which way each triangle really looks, and the light by how round the place is.
  geometry.computeVertexNormals()
  wrapFlat(geometry, every)
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normalsOf(surface), 3))
  return geometry
}

function createDetails(hull: HullShape, taken: Parameters<typeof detailsOn>[1]): THREE.Object3D[] {
  const { dark, frame } = materials()
  const details = detailsOn(hull, taken)
  return [true, false].map((isDark) => {
    const own = details.filter((detail) => detail.dark === isDark)
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), isDark ? dark : frame, own.length)
    own.forEach(({ position: p, outwards, size }, i) => {
      const turn = standOn({ outwards, size: { x: 1, y: 1, z: 1 } })
      const place = new THREE.Vector3(p.x, p.y, p.z)
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(place, turn, new THREE.Vector3(size.x, size.y * 2, size.z)))
    })
    return mesh
  })
}

type NumberMark = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>

/** The ship's number, painted on its back. */
function createNumber({ number, design }: Ship, taken: Parameters<typeof flatSpot>[1]): NumberMark | null {
  const spot = flatSpot(design.hull, taken)
  if (!spot) return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.font = `700 ${number > 9 ? 84 : 120}px 'B612 Mono', monospace`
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
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(spot.sizeM, spot.sizeM).rotateX(-Math.PI / 2), paint)
  return at(mark, spot.x, spot.y + 0.01, spot.z)
}

const spaceOf = ({ position, geometry }: NumberMark) => {
  const { width } = geometry.parameters
  return { position, size: { x: width, y: 1, z: width } }
}
