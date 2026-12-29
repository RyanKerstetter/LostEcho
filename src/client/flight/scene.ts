import * as THREE from 'three'
import { blockingRock } from '../../sim/belt.ts'
import { type Quat, unrotate } from '../../sim/math/quat.ts'
import { addScaled, normalize, sub, type Vec3 } from '../../sim/math/vec3.ts'
import { PLUME_HIDDEN_BEYOND } from '../../sim/systems/heat.ts'
import type { Game } from '../game.ts'
import type { Pose } from '../motion.ts'
import type { Ship } from '../../sim/ship.ts'
import { createExplosions } from './explosions.ts'
import { createTracers } from './gunfire.ts'
import { createRocks } from './rocks.ts'
import { createShipModel, type ShipModel, toVector } from './shipModel.ts'
import { createSky } from './sky.ts'

const VERTICAL_VIEW_DEG = 50
/** Where the camera sits, in metres: behind the ship, above it and to its right. */
const CAMERA = { back: 50, up: 9.5, right: 5 }
const SUNLIGHT = 3.6

/** Things nearer to the camera than this are drawn in the near layer, along with the piloted ship. */
const NEAR_LAYER_M = 380
/** Your own ships are drawn from this far. The game itself says which enemies are near enough to see. */
const WINGMAN_VISIBLE_M = 12_000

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
  const farExplosions = createExplosions((range) => range > NEAR_LAYER_M)
  const farSunlight = new THREE.DirectionalLight(0xfff8ee, SUNLIGHT)
  farSunlight.position.copy(sun)
  far.add(createSky(sun), rocks.group, tracers.object, farExplosions.object, farSunlight, starlight())

  const near = new THREE.Scene()
  const sunlight = new THREE.DirectionalLight(0xfff8ee, SUNLIGHT)
  sunlight.position.copy(sun).multiplyScalar(60)
  sunlight.castShadow = true
  sunlight.shadow.mapSize.set(2048, 2048)
  sunlight.shadow.bias = -0.0006
  sunlight.shadow.normalBias = 0.03
  Object.assign(sunlight.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 20, far: 110 })
  const nearExplosions = createExplosions((range) => range <= NEAR_LAYER_M)
  near.add(sunlight, starlight(), nearExplosions.object)

  const farCamera = new THREE.PerspectiveCamera(VERTICAL_VIEW_DEG, 1, 15, 150_000)
  const nearCamera = new THREE.PerspectiveCamera(VERTICAL_VIEW_DEG, 1, 1, 400)

  /** The player's own ships, one of which is piloted, and the other ships in view. */
  const models = new Map<number, ShipModel>()
  const others = new Map<string, ShipModel>()
  let shown: ShipModel | null = null
  let shownId = 0
  let sunShare = 1

  const showPiloted = () => {
    const ship = game.piloted
    if (shownId === ship.id) return
    if (shown) near.remove(shown.model)
    let model = models.get(ship.id)
    if (!model) models.set(ship.id, (model = createShipModel(ship)))
    near.add(model.model)
    shown = model
    shownId = ship.id
  }

  /** Draws the enemies that can be seen, and the player's other ships. */
  const showOthers = (pose: Pose, camera: THREE.Vector3) => {
    const inView = new Set<string>()
    const show = (name: string, ship: Ship) => {
      const other = game.poseOf(ship)
      const offset = toVector(sub(other.position, pose.position))
      const range = offset.distanceTo(camera)
      if (range > WINGMAN_VISIBLE_M) return
      inView.add(name)
      let shipModel = others.get(name)
      if (!shipModel) others.set(name, (shipModel = createShipModel(ship, { lights: false })))
      const { model } = shipModel
      // Adding it to one layer takes it out of the other.
      ;(range < NEAR_LAYER_M ? near : far).add(model)
      model.position.copy(offset)
      model.quaternion.copy(toQuaternion(other.orientation))
      const fromCamera = toVec3(camera.clone().sub(offset))
      shipModel.update(ship, { time: game.time, towardsTarget: null, exhaustShows: exhaustShows(other, fromCamera) })
    }
    for (const [contactId, ship] of game.seen) show(contactId, ship)
    for (const ship of game.ships) if (ship.id !== game.piloted.id) show(`own-${ship.id}`, ship)
    for (const [name, { model }] of others) if (!inView.has(name)) model.removeFromParent()
  }

  return {
    canvas: renderer.domElement,
    camera: nearCamera,
    /** `towardsTarget` is the direction to the ship's target, if it has one. */
    draw(pose: Pose, view: Quat, towardsTarget: Vec3 | null, width: number, height: number, dt: number): void {
      showPiloted()
      shown!.model.quaternion.copy(toQuaternion(pose.orientation))
      nearCamera.quaternion.copy(toQuaternion(view))
      nearCamera.position.set(CAMERA.right, CAMERA.up, CAMERA.back).applyQuaternion(nearCamera.quaternion)
      farCamera.position.copy(nearCamera.position)
      farCamera.quaternion.copy(nearCamera.quaternion)
      const time = game.time
      shown!.update(game.piloted, { time, towardsTarget, exhaustShows: exhaustShows(pose, nearCamera.position) })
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

      rocks.update(game.rocks.values(), pose.position)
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
  blockingRock([...game.rocks.values()], position, addScaled(position, game.sun, 60_000)) !== null

export const toQuaternion = ({ x, y, z, w }: Quat): THREE.Quaternion => new THREE.Quaternion(x, y, z, w)
const toVec3 = ({ x, y, z }: THREE.Vector3): Vec3 => ({ x, y, z })
