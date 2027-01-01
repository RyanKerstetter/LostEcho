import * as THREE from 'three'
import { blockingRock } from '../../sim/belt.ts'
import { type Quat, unrotate } from '../../sim/math/quat.ts'
import { addScaled, normalize, sub, type Vec3 } from '../../sim/math/vec3.ts'
import { PLUME_HIDDEN_BEYOND } from '../../sim/systems/heat.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import type { Ship } from '../../sim/ship.ts'
import { createBeams } from './beams.ts'
import { createCables } from './cables.ts'
import { createExplosions } from './explosions.ts'
import { createTracers } from './gunfire.ts'
import { createRocks } from './rocks.ts'
import { toVector } from './shapes.ts'
import { createShipModel, type ShipModel } from './shipModel.ts'
import { createSky } from './sky.ts'

const VERTICAL_VIEW_DEG = 50
/** Where the camera sits: behind the ship, above it and to its right. This is how many times the radius of the ship. */
const CAMERA = { back: 3.3, up: 0.63, right: 0.33 }
/** It doesn't come nearer than it would to a ship this big. */
const SMALLEST_RADIUS_M = 6
const SUNLIGHT = 3.6

/** Things nearer to the camera than this are drawn in the near layer, along with the piloted ship. */
const NEAR_LAYER_M = 380
/** Your own ships are drawn from this far. The game itself says which enemies are near enough to see. */
const WINGMAN_VISIBLE_M = 12_000
/** No rock can be seen from further away than this, or keeps the sun off a ship. */
const ROCKS_WITHIN_M = 70_000
const SHADE_WITHIN_M = 60_000

/**
 * The view outside. There are two layers, each with its own scale: far away, the stars, the rocks and other ships, and then the
 * piloted ship on top, with whatever is close to it.
 * Everything is placed relative to the ship, which stays at the centre, because graphics cards lose precision far from it.
 */
export function createFlightScene(game: Game) {
  const sun = toVector(game.sun)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.autoClear = false
  renderer.setClearColor(0x000000)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.domElement.className = 'view'

  const far = new THREE.Scene()
  const rocks = createRocks(sun)
  const tracers = createTracers()
  const farBeams = createBeams('far')
  const nearBeams = createBeams('near')
  const farCables = createCables((furthest) => furthest > NEAR_LAYER_M)
  const nearCables = createCables((furthest) => furthest <= NEAR_LAYER_M)
  const farExplosions = createExplosions((range) => range > NEAR_LAYER_M)
  const farSunlight = new THREE.DirectionalLight(0xfff8ee, SUNLIGHT)
  farSunlight.position.copy(sun)
  far.add(
    farCables.object,
    createSky(sun),
    rocks.group,
    tracers.object,
    farBeams.object,
    farExplosions.object,
    farSunlight,
    starlight(),
  )

  const near = new THREE.Scene()
  const sunlight = new THREE.DirectionalLight(0xfff8ee, SUNLIGHT)
  sunlight.castShadow = true
  sunlight.shadow.mapSize.set(2048, 2048)
  sunlight.shadow.bias = -0.0006
  sunlight.shadow.normalBias = 0.03
  const nearExplosions = createExplosions((range) => range <= NEAR_LAYER_M)
  near.add(nearCables.object, sunlight, starlight(), nearExplosions.object, nearBeams.object)

  const farCamera = new THREE.PerspectiveCamera(VERTICAL_VIEW_DEG, 1, 15, 150_000)
  const nearCamera = new THREE.PerspectiveCamera(VERTICAL_VIEW_DEG, 1, 1, 400)

  /** Ships that were piloted, and those seen from another ship, by their ids. */
  const models = new Map<number, ShipModel>()
  const others = new Map<number, ShipModel>()
  let shown: ShipModel | null = null
  let shownId: number | null = null
  let radiusM = 0
  let sunShare = 1

  const showPiloted = () => {
    const ship = game.piloted
    if (shownId === ship.id) return
    shown?.model.removeFromParent()
    let model = models.get(ship.id)
    if (!model) models.set(ship.id, (model = createShipModel(ship)))
    near.add(model.model)
    shown = model
    shownId = ship.id
    radiusM = Math.max(SMALLEST_RADIUS_M, ship.design.radiusM)
    // The shadows are as sharp as they can be if they cover the ship and nothing else.
    const half = radiusM * 1.3
    sunlight.position.copy(sun).multiplyScalar(4 * radiusM)
    const box = { left: -half, right: half, top: half, bottom: -half, near: radiusM, far: 7 * radiusM }
    Object.assign(sunlight.shadow.camera, box)
    sunlight.shadow.camera.updateProjectionMatrix()
  }

  /** Ships that are gone would only take up memory. */
  const forgetGone = () => {
    const here = new Set([...game.ships, ...game.seen.values()].map(({ id }) => id))
    for (const known of [models, others])
      for (const [id, model] of known) {
        if (here.has(id)) continue
        model.dispose()
        known.delete(id)
      }
  }

  /** Draws the enemies that can be seen, and the player's other ships. */
  const showOthers = (pose: Pose, camera: THREE.Vector3) => {
    const inView = new Set<number>()
    const show = (ship: Ship) => {
      const other = game.poseOf(ship)
      const offset = toVector(sub(other.position, pose.position))
      const range = offset.distanceTo(camera)
      if (range > WINGMAN_VISIBLE_M) return
      inView.add(ship.id)
      let shipModel = others.get(ship.id)
      if (!shipModel) others.set(ship.id, (shipModel = createShipModel(ship, { lights: false })))
      const { model } = shipModel
      // Adding it to one layer takes it out of the other.
      ;(range < NEAR_LAYER_M ? near : far).add(model)
      model.position.copy(offset)
      model.quaternion.copy(toQuaternion(other.orientation))
      const fromCamera = toVec3(camera.clone().sub(offset))
      shipModel.update(ship, {
        time: game.time,
        sun: game.sun,
        towardsTarget: null,
        exhaustShows: exhaustShows(other, fromCamera),
      })
    }
    for (const ship of game.seen.values()) show(ship)
    for (const ship of game.ships) if (ship.id !== game.piloted.id) show(ship)
    for (const [id, { model }] of others) if (!inView.has(id)) model.removeFromParent()
  }

  return {
    canvas: renderer.domElement,
    camera: nearCamera,
    /** `towardsTarget` is the direction to the ship's target, if it has one. */
    draw(pose: Pose, view: Quat, towardsTarget: Vec3 | null, width: number, height: number, dt: number): void {
      showPiloted()
      forgetGone()
      shown!.model.quaternion.copy(toQuaternion(pose.orientation))
      nearCamera.quaternion.copy(toQuaternion(view))
      nearCamera.position
        .set(CAMERA.right, CAMERA.up, CAMERA.back)
        .multiplyScalar(radiusM)
        .applyQuaternion(nearCamera.quaternion)
      farCamera.position.copy(nearCamera.position)
      farCamera.quaternion.copy(nearCamera.quaternion)
      const time = game.time
      shown!.update(game.piloted, {
        time,
        sun: game.sun,
        towardsTarget,
        exhaustShows: exhaustShows(pose, nearCamera.position),
      })
      showOthers(pose, nearCamera.position)

      const ratio = Math.min(2, window.devicePixelRatio || 1)
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
      const size = renderer.getSize(new THREE.Vector2())
      if (size.x !== width || size.y !== height) {
        renderer.setSize(width, height, false)
        for (const camera of [nearCamera, farCamera]) {
          camera.aspect = width / height
          camera.updateProjectionMatrix()
        }
      }

      rocks.update(game.rocks.near(pose.position, ROCKS_WITHIN_M), pose.position)
      farBeams.update(game, pose, farCamera, height)
      nearBeams.update(game, pose, nearCamera, height)
      farCables.update(game, pose, farCamera, height)
      nearCables.update(game, pose, nearCamera, height)
      tracers.update(game, pose, farCamera, height)
      farExplosions.update(game, pose, farCamera, height)
      nearExplosions.update(game, pose, nearCamera, height)
      sunShare += ((inShade(game, pose.position) ? 0 : 1) - sunShare) * (1 - Math.exp(-dt / 0.6))
      sunlight.intensity = SUNLIGHT * sunShare

      renderer.clear()
      renderer.render(far, farCamera)
      renderer.clearDepth()
      renderer.render(near, nearCamera)
    },
    dispose(): void {
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

/**
 * How much of the exhaust can be seen from where the camera is: all of it from the side or behind, and nothing from ahead. The
 * same rule decides what infrared sensors see.
 */
function exhaustShows({ orientation }: Pose, camera: Vec3): number {
  const towardsExhaust = unrotate(orientation, normalize(camera)).z
  return THREE.MathUtils.clamp((towardsExhaust + PLUME_HIDDEN_BEYOND) / PLUME_HIDDEN_BEYOND, 0, 1)
}

/** Far more light than stars really give, so that the dark side of a ship can be told from space. */
const starlight = () => new THREE.AmbientLight(0x9fb2d4, 0.32)

/** Whether a rock is between the ship and the sun. */
const inShade = (game: Game, position: Vec3): boolean =>
  blockingRock(game.rocks.near(position, SHADE_WITHIN_M), position, addScaled(position, game.sun, SHADE_WITHIN_M)) !==
  null

export const toQuaternion = ({ x, y, z, w }: Quat): THREE.Quaternion => new THREE.Quaternion(x, y, z, w)
const toVec3 = ({ x, y, z }: THREE.Vector3): Vec3 => ({ x, y, z })
