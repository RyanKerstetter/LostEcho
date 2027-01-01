import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { addScaled, distance, normalize, sub, type Vec3 } from '../../sim/math/vec3.ts'
import { componentsOf } from '../../sim/ship.ts'
import { lensOf, surfaceFrom } from '../../sim/systems/mining.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import { lensAheadM } from './equipment.ts'
import { pixelAngle } from './gunfire.ts'
import { glowTexture, toVector } from './shapes.ts'

const MOST_BEAMS = 32
/** How thick a beam is with the glow around it, and how big the glow where it cuts, in metres. */
const WIDTH_M = 0.7
const GLOW_M = 7
/** The view has two layers. Beams are cut here, so that the start of each is in the near one, along with the ship. */
const CUT_M = 250

/**
 * The beams of the mining lasers that are cutting, and the glowing rock at the end of each. One of these draws the first part of
 * every beam and another one the rest.
 */
export function createBeams(layer: 'near' | 'far') {
  const geometry = new THREE.BufferGeometry()
  const corners = new THREE.BufferAttribute(new Float32Array(MOST_BEAMS * 4 * 3), 3)
  const across = Array.from({ length: MOST_BEAMS }, () => [0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5]).flat()
  geometry.setAttribute('position', corners.setUsage(THREE.DynamicDrawUsage))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(across, 2))
  geometry.setIndex(Array.from({ length: MOST_BEAMS }, (_, i) => [0, 1, 2, 2, 1, 3].map((j) => 4 * i + j)).flat())
  const glowing = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
  const material = new THREE.MeshBasicMaterial({ ...glowing, map: beamTexture(), side: THREE.DoubleSide })
  const beams = new THREE.Mesh(geometry, material)
  beams.frustumCulled = false
  const spots = Array.from({ length: MOST_BEAMS }, () => {
    const spot = new THREE.Sprite(new THREE.SpriteMaterial({ ...glowing, color: 0xffa060, map: glowTexture() }))
    spot.visible = false
    return spot
  })
  const object = new THREE.Group()
  object.add(beams, ...spots)

  const side = new THREE.Vector3()
  const along = new THREE.Vector3()
  return {
    object,
    /** Places every beam relative to the ship. */
    update(game: Game, pose: Pose, camera: THREE.PerspectiveCamera, viewHeight: number): void {
      const pixel = pixelAngle(camera, viewHeight)
      const flicker = 0.88 + 0.12 * Math.sin(game.time * 53)
      material.opacity = flicker
      const found = findBeams(game).slice(0, MOST_BEAMS)
      spots.forEach((spot) => (spot.visible = false))
      let count = 0
      for (const { from, to } of found) {
        const [lens, end] = [toVector(sub(from, pose.position)), toVector(sub(to, pose.position))]
        const long = lens.distanceTo(end)
        const isShort = long < CUT_M
        if (isShort && layer === 'far') continue
        along.subVectors(end, lens).divideScalar(long)
        const cut = lens.clone().addScaledVector(along, Math.min(CUT_M, long))
        const [start, stop] = layer === 'near' ? [lens, cut] : [cut, end]
        ;[start, stop].forEach((point, i) => {
          const width = Math.max(WIDTH_M, point.distanceTo(camera.position) * pixel * 5)
          side
            .copy(camera.position)
            .sub(point)
            .cross(along)
            .setLength(width / 2)
          corners.setXYZ(4 * count + 2 * i, point.x + side.x, point.y + side.y, point.z + side.z)
          corners.setXYZ(4 * count + 2 * i + 1, point.x - side.x, point.y - side.y, point.z - side.z)
        })
        if (isShort || layer === 'far') {
          // A little in front of the ground, which would hide half of it.
          const glow = Math.max(GLOW_M, end.distanceTo(camera.position) * pixel * 14) * flicker
          spots[count].visible = true
          spots[count].position.copy(end).add(toCamera(camera, end).multiplyScalar(glow / 3))
          spots[count].scale.setScalar(glow)
        }
        count++
      }
      geometry.setDrawRange(0, 6 * count)
      corners.needsUpdate = true
    },
  }
}

/** Across a beam: nearly white in the middle, and red around it. */
function beamTexture(): THREE.DataTexture {
  const size = 64
  const pixels = new Uint8Array(size * 4)
  for (let i = 0; i < size; i++) {
    const off = Math.abs((i + 0.5) / size - 0.5) * 2
    const core = Math.exp(-((off / 0.16) ** 2))
    const glow = Math.max(0, 1 - off) ** 2.2
    pixels.set(
      [255 * Math.min(1, core + 0.75 * glow), 255 * (0.75 * core + 0.1 * glow), 255 * (0.55 * core + 0.04 * glow), 255],
      4 * i,
    )
  }
  const texture = new THREE.DataTexture(pixels, size, 1)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

const toCamera = (camera: THREE.Camera, from: THREE.Vector3): THREE.Vector3 =>
  new THREE.Vector3().subVectors(camera.position, from).normalize()

interface Beam {
  from: Vec3
  to: Vec3
}

/** Where every beam starts and ends, of the player's own ships and of those that can be seen. */
export function findBeams(game: Game): Beam[] {
  const own = game.ships.flatMap((ship) => {
    const now = { ...ship, ...game.poseOf(ship) }
    return componentsOf(ship, 'miningLaser').flatMap((laser): Beam[] => {
      const rock = laser.state.rockId === null ? undefined : game.rocks.get(laser.state.rockId)
      if (!rock || laser.state.kgPerS <= 0) return []
      const from = lensOf(now, laser)
      return [beamOf(laser, from, surfaceFrom(rock, from))]
    })
  })
  const others = [...game.seen].flatMap(([id, ship]) => {
    const ends = game.beams.get(id) ?? []
    const now = { ...ship, ...game.poseOf(ship) }
    return componentsOf(ship, 'miningLaser').flatMap((laser, i): Beam[] => {
      const to = ends[i]
      return to ? [beamOf(laser, lensOf(now, laser), to)] : []
    })
  })
  return [...own, ...others]
}

/** The beam comes out of the front of the laser, and not out of its middle. */
function beamOf(laser: Component, middle: Vec3, to: Vec3): Beam {
  const long = distance(middle, to)
  return { from: addScaled(middle, normalize(sub(to, middle)), Math.min(long / 2, lensAheadM(laser))), to }
}
