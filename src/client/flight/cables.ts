import * as THREE from 'three'
import { sub } from '../../sim/math/vec3.ts'
import { cablesOf } from '../docking.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import { pixelAngle } from './gunfire.ts'
import { toVector } from './shapes.ts'

const MOST_CABLES = 8
const RADIUS_M = 0.14
const ALONG = new THREE.Vector3(0, 1, 0)

/** The cables between docked ships. The view has two layers, and `isHere` says how far away what this one draws may be. */
export function createCables(isHere: (furthestM: number) => boolean) {
  const shape = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true)
  const material = new THREE.MeshStandardMaterial({ color: 0xd8a02a, roughness: 0.7, metalness: 0.2 })
  const cables = Array.from({ length: MOST_CABLES }, () => new THREE.Mesh(shape, material))
  const object = new THREE.Group()
  object.add(...cables)
  return {
    object,
    /** Places every cable relative to the ship. */
    update(game: Game, pose: Pose, camera: THREE.PerspectiveCamera, viewHeight: number): void {
      const pixel = pixelAngle(camera, viewHeight)
      const found = cablesOf(game)
      cables.forEach((cable, i) => {
        cable.visible = false
        if (!found[i]) return
        const [from, to] = [found[i].from, found[i].to].map((end) => toVector(sub(end, pose.position)))
        const [near, far] = [from, to].map((end) => end.distanceTo(camera.position)).sort((a, b) => a - b)
        if (!isHere(far)) return
        cable.visible = true
        cable.position.addVectors(from, to).divideScalar(2)
        const along = to.clone().sub(from)
        cable.quaternion.setFromUnitVectors(ALONG, along.clone().normalize())
        const radius = Math.max(RADIUS_M, near * pixel)
        cable.scale.set(radius, along.length(), radius)
      })
    },
  }
}
