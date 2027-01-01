import * as THREE from 'three'
import type { GunKind } from '../../sim/components/kinds.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import { glowTexture } from './shapes.ts'

/** A shell is drawn as the line it covers in this time, the way a camera would catch it. */
const EXPOSURE_S = 0.035
const MOST_SHELLS = 1500

/** How thick the streak of a round is, in metres, and how bright it is. */
const LOOKS: Record<GunKind, { widthM: number; brightness: number }> = {
  autocannon: { widthM: 0.16, brightness: 1 },
  ciws: { widthM: 0.07, brightness: 0.6 },
  railgun: { widthM: 0.4, brightness: 1.6 },
}
const OWN = new THREE.Color(1, 0.82, 0.45)
/** A slug is so hot that it shines blue. */
const OWN_SLUG = new THREE.Color(0.62, 0.8, 1)
const ENEMY = new THREE.Color(1, 0.24, 0.14)

/** The angle that one pixel covers, in radians. */
export const pixelAngle = (camera: THREE.PerspectiveCamera, viewHeight: number): number =>
  (2 * Math.tan((camera.fov * Math.PI) / 360)) / viewHeight

/** Every shell in flight: a glowing point with a short streak behind it. */
export function createTracers() {
  const streaks = new THREE.BufferGeometry()
  const corners = new THREE.BufferAttribute(new Float32Array(MOST_SHELLS * 4 * 3), 3)
  const cornerColors = new THREE.BufferAttribute(new Float32Array(MOST_SHELLS * 4 * 3), 3)
  streaks.setAttribute('position', corners.setUsage(THREE.DynamicDrawUsage))
  streaks.setAttribute('color', cornerColors.setUsage(THREE.DynamicDrawUsage))
  streaks.setIndex(Array.from({ length: MOST_SHELLS }, (_, i) => [0, 1, 2, 2, 1, 3].map((j) => 4 * i + j)).flat())
  const heads = new THREE.BufferGeometry()
  const points = new THREE.BufferAttribute(new Float32Array(MOST_SHELLS * 3), 3)
  const pointColors = new THREE.BufferAttribute(new Float32Array(MOST_SHELLS * 3), 3)
  heads.setAttribute('position', points.setUsage(THREE.DynamicDrawUsage))
  heads.setAttribute('color', pointColors.setUsage(THREE.DynamicDrawUsage))

  const glowing = { vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
  const object = new THREE.Group()
  object.add(
    new THREE.Mesh(streaks, new THREE.MeshBasicMaterial({ ...glowing, side: THREE.DoubleSide })),
    new THREE.Points(
      heads,
      new THREE.PointsMaterial({ ...glowing, map: glowTexture(), size: 9, sizeAttenuation: false }),
    ),
  )
  // They are moved every frame, so there is no use in working out which are in view.
  for (const child of object.children) child.frustumCulled = false

  const head = new THREE.Vector3()
  const back = new THREE.Vector3()
  const side = new THREE.Vector3()
  return {
    object,
    /** Places every shell relative to the ship. */
    update(game: Game, pose: Pose, camera: THREE.PerspectiveCamera, viewHeight: number): void {
      const pixel = pixelAngle(camera, viewHeight)
      let count = 0
      for (const shell of game.shells.values()) {
        const flown = game.time - shell.at
        if (count >= MOST_SHELLS || flown < 0 || game.time > shell.endsAt) continue
        const { position: p, velocity: v } = shell
        head.set(
          p.x + v.x * flown - pose.position.x,
          p.y + v.y * flown - pose.position.y,
          p.z + v.z * flown - pose.position.z,
        )
        // Seen from the ship, which is moving too. A shell that has only just left the gun has a shorter streak.
        const exposure = Math.min(EXPOSURE_S, flown)
        back.set(pose.velocity.x - v.x, pose.velocity.y - v.y, pose.velocity.z - v.z).multiplyScalar(exposure)
        const range = head.distanceTo(camera.position)
        const look = LOOKS[shell.weapon]
        const width = Math.max(look.widthM, range * pixel * 1.5)
        side
          .copy(camera.position)
          .sub(head)
          .cross(back)
          .setLength(width / 2)
        const color = !shell.own ? ENEMY : shell.weapon === 'railgun' ? OWN_SLUG : OWN
        const brightness = Math.max(0.35, 1 - range / 9000) * look.brightness
        for (let j = 0; j < 4; j++) {
          const sideways = j % 2 === 0 ? 1 : -1
          const along = j < 2 ? 0 : 1
          corners.setXYZ(
            4 * count + j,
            head.x + side.x * sideways + back.x * along,
            head.y + side.y * sideways + back.y * along,
            head.z + side.z * sideways + back.z * along,
          )
          // It fades out towards the tail.
          const light = brightness * (1 - along)
          cornerColors.setXYZ(4 * count + j, color.r * light, color.g * light, color.b * light)
        }
        points.setXYZ(count, head.x, head.y, head.z)
        pointColors.setXYZ(count, color.r * brightness, color.g * brightness, color.b * brightness)
        count++
      }
      streaks.setDrawRange(0, 6 * count)
      heads.setDrawRange(0, count)
      for (const attribute of [corners, cornerColors, points, pointColors]) attribute.needsUpdate = true
    },
  }
}
