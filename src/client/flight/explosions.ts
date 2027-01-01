import * as THREE from 'three'
import type { HitView } from '../../net/snapshot.ts'
import { createRng } from '../../sim/math/rng.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import { pixelAngle } from './gunfire.ts'
import { softTexture } from './shapes.ts'

/** What one kind of explosion looks like. Sizes are in metres. */
interface Kind {
  lastsS: number
  /** The first flash, and the least it is drawn, in pixels, so that it can be seen from kilometres away. */
  flashM: number
  flashPx: number
  /** Balls of fire that swell, drift apart and burn out. */
  puffs: number
  puffM: number
  spreadMps: number
  sparks: number
  sparkMps: number
}

const KINDS = {
  ciws: { lastsS: 0.35, flashM: 1.6, flashPx: 6, puffs: 0, puffM: 0, spreadMps: 0, sparks: 4, sparkMps: 40 },
  bounced: { lastsS: 0.6, flashM: 5, flashPx: 14, puffs: 1, puffM: 3, spreadMps: 3, sparks: 14, sparkMps: 70 },
  penetrated: { lastsS: 1.1, flashM: 11, flashPx: 26, puffs: 5, puffM: 5.5, spreadMps: 6, sparks: 26, sparkMps: 60 },
  slug: { lastsS: 1.8, flashM: 24, flashPx: 44, puffs: 8, puffM: 8, spreadMps: 14, sparks: 70, sparkMps: 220 },
  ship: { lastsS: 5, flashM: 90, flashPx: 70, puffs: 16, puffM: 34, spreadMps: 17, sparks: 160, sparkMps: 90 },
} satisfies Record<string, Kind>

interface Explosion {
  kind: Kind
  position: Vec3
  velocity: Vec3
  /** When it happened, and how long ago this page heard of it. */
  time: number
  age: number
  seed: number
}

const MOST_SPRITES = 260
const MOST_SPARKS = 2600

function kindOf({ weapon, outcome }: Pick<HitView, 'weapon' | 'outcome'>): keyof typeof KINDS {
  if (weapon === 'ciws') return 'ciws'
  if (weapon === 'railgun') return 'slug'
  return outcome === 'penetrated' ? 'penetrated' : 'bounced'
}

/** Everything that is blowing up right now. */
function explosionsOf(game: Game): Explosion[] {
  const now = game.time
  const hits = game.hits.map(({ hit, seenAt, velocity }) => ({
    kind: KINDS[kindOf(hit)],
    position: hit.position,
    velocity,
    time: hit.time,
    age: now - seenAt,
    seed: Math.round(hit.time * 1000 + hit.position.x * 7 + hit.position.y * 13),
  }))
  const blasts = game.blasts.map(({ position, velocity, seenAt }) => ({
    kind: KINDS.ship,
    position,
    velocity,
    time: seenAt,
    age: now - seenAt,
    seed: Math.round(seenAt * 1000),
  }))
  return [...blasts, ...hits].filter(({ kind, age }) => age >= 0 && age < kind.lastsS)
}

/** Fire: from almost white, through orange, to a dull red. */
function fireColor(color: THREE.Color, burnt: number): THREE.Color {
  return color.setRGB(1, Math.max(0.1, 0.72 - 0.85 * burnt), Math.max(0.01, 0.34 - 0.9 * burnt))
}

/** The explosions in one layer of the view. `isHere` says which belong to it, from how far they are from the camera. */
export function createExplosions(isHere: (rangeM: number) => boolean) {
  const object = new THREE.Group()
  const sprites = Array.from({ length: MOST_SPRITES }, () => {
    const material = new THREE.SpriteMaterial({
      map: softTexture(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
    const sprite = new THREE.Sprite(material)
    object.add(sprite)
    return sprite
  })
  const geometry = new THREE.BufferGeometry()
  const places = new THREE.BufferAttribute(new Float32Array(MOST_SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const colors = new THREE.BufferAttribute(new Float32Array(MOST_SPARKS * 3), 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', places)
  geometry.setAttribute('color', colors)
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      map: softTexture(),
      size: 5,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  points.frustumCulled = false
  object.add(points)

  const centre = new THREE.Vector3()
  const towards = new THREE.Vector3()
  const way = new THREE.Vector3()
  const color = new THREE.Color()
  return {
    object,
    update(game: Game, pose: Pose, camera: THREE.PerspectiveCamera, viewHeight: number): void {
      const pixel = pixelAngle(camera, viewHeight)
      const now = game.time
      let used = 0
      let sparks = 0
      const glow = (x: number, y: number, z: number, size: number, opacity: number, burnt: number) => {
        const sprite = sprites[used]
        if (!sprite || opacity <= 0) return
        used++
        sprite.position.set(x, y, z)
        sprite.scale.setScalar(size)
        sprite.material.opacity = opacity
        fireColor(sprite.material.color, burnt)
      }
      for (const { kind, position, velocity, time, age, seed } of explosionsOf(game)) {
        const since = now - time
        centre.set(
          position.x + velocity.x * since - pose.position.x,
          position.y + velocity.y * since - pose.position.y,
          position.z + velocity.z * since - pose.position.z,
        )
        towards.copy(camera.position).sub(centre)
        const range = towards.length()
        if (!isHere(range)) continue
        // A little nearer than it is, so that the armour it happened on doesn't cut it in half.
        centre.addScaledVector(towards, Math.min(0.5, 2.5 / Math.max(range, 1)))
        const rng = createRng(seed)
        const share = age / kind.lastsS
        const random = () => way.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1))

        const flash = Math.max(0, 1 - share / 0.3)
        glow(centre.x, centre.y, centre.z, Math.max(kind.flashM, range * pixel * kind.flashPx), flash ** 1.2, 0)
        for (let i = 0; i < kind.puffs; i++) {
          random().multiplyScalar(kind.spreadMps * age * (1.2 - 0.6 * share))
          const late = rng.range(0, 0.25)
          const life = (share - late) / (1 - late)
          if (life <= 0) continue
          const size = kind.puffM * rng.range(0.6, 1.2) * (0.35 + 0.65 * Math.sqrt(life))
          glow(centre.x + way.x, centre.y + way.y, centre.z + way.z, size, 0.85 * (1 - life) ** 1.4, life)
        }
        const left = (1 - share) ** 1.5
        for (let i = 0; i < kind.sparks && sparks < MOST_SPARKS; i++) {
          random()
            .normalize()
            .multiplyScalar(kind.sparkMps * rng.range(0.2, 1) * age)
          places.setXYZ(sparks, centre.x + way.x, centre.y + way.y, centre.z + way.z)
          fireColor(color, share * 0.8)
          colors.setXYZ(sparks, color.r * left, color.g * left, color.b * left)
          sparks++
        }
      }
      sprites.forEach((sprite, i) => (sprite.visible = i < used))
      geometry.setDrawRange(0, sparks)
      places.needsUpdate = colors.needsUpdate = true
    },
  }
}
