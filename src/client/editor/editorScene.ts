import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { FORWARD } from '../../sim/math/quat.ts'
import { installPart } from '../../sim/ship.ts'
import { type Hull, largestOf, tilesOf } from '../../sim/ships/blueprint.ts'
import { type Placed, slotFor } from '../../sim/ships/compile.ts'
import { axisOf, type Box, SIDES, TILE_M, tileOfFace } from '../../sim/ships/tiles.ts'
import { hullSurface } from '../flight/hullSurface.ts'
import { LOOKS } from '../flight/looks.ts'
import { toVector } from '../flight/shapes.ts'
import { surfaceGeometry } from '../flight/shipModel.ts'
import { creases } from './creases.ts'
import { facesHeld } from './hullMode.ts'
import { halfHeight, type Orbit, poseOf } from './orbit.ts'
import { type Picture, TONE } from './picture.ts'

/** Draws the picture of a ship that is being designed. One tile is one unit of length here. */

const PLAIN = 0xffffff
const GROUND = { line: 0x20272c, strong: 0x343e45, mirror: 0x2f7d4a }
/** Components leave a little room between each other, in tiles. */
const GAP = 0.05
const BEVEL = 0.12

export type EditorScene = ReturnType<typeof createEditorScene>

export function createEditorScene() {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setClearColor(0x000000)
  renderer.domElement.className = 'view'
  const scene = new THREE.Scene()
  // The light comes along with the camera, so that whatever you look at is lit.
  const lamp = new THREE.DirectionalLight(0xffffff, 2.3)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a444c, 1.5), lamp, lamp.target)
  const deep = new THREE.PerspectiveCamera(40, 1, 0.2, 700)
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -400, 800)

  const hull = createHull()
  const fixtures = createFixtures()
  const ground = createGround()
  const loose = new THREE.Group()
  scene.add(hull.object, fixtures.object, ground.object, loose)

  return {
    canvas: renderer.domElement,

    /** Takes over a new picture. It shows after the next `render`. */
    show(picture: Picture): void {
      hull.show(picture)
      fixtures.show(picture.fixtures)
      ground.show(picture.ground, picture.hull)
      loose.clear()
      for (const { box, color } of picture.plates) loose.add(solid(box, color))
      for (const { box, color } of picture.blocks) loose.add(block(box, color))
      for (const { box, color, fill } of picture.wires) {
        loose.add(wire(box, color))
        if (fill > 0) loose.add(solid(box, color, fill))
      }
      for (const { points, color } of picture.lines) loose.add(lines(points, color))
      if (picture.handle) loose.add(arrow(picture.handle))
    },

    render(view: Orbit, width: number, height: number): void {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
      const size = renderer.getSize(new THREE.Vector2())
      if (size.x !== width || size.y !== height) renderer.setSize(width, height, false)
      const { position, forward, right, up } = poseOf(view)
      const camera = view.flat ? flat : deep
      camera.position.copy(toVector(position))
      camera.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(toVector(right), toVector(up), toVector(forward).negate()),
      )
      const half = halfHeight(width / height)
      if (view.flat) {
        flat.top = view.distance * half
        flat.bottom = -flat.top
        flat.right = (flat.top * width) / height
        flat.left = -flat.right
        flat.updateProjectionMatrix()
      } else {
        deep.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half))
        deep.aspect = width / height
        deep.updateProjectionMatrix()
      }
      lamp.position
        .copy(toVector(position))
        .addScaledVector(toVector(up), view.distance * 0.5)
        .addScaledVector(toVector(right), -view.distance * 0.35)
      lamp.target.position.copy(toVector(view.centre))
      renderer.render(scene, camera)
    },

    dispose(): void {
      for (const known of [solids, blocks, wires]) known.clear()
      fixtures.show([])
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

/** The hull itself: metal with a faint grid of tiles on it, or glass with nothing but its edges. */
function createHull() {
  const object = new THREE.Group()
  const metal = new THREE.MeshStandardMaterial({
    map: gridTexture(),
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.12,
  })
  // Behind the lines that are drawn right on it.
  Object.assign(metal, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const glass = new THREE.MeshBasicMaterial({ color: 0x8fb0c4, transparent: true, opacity: 0.05, depthWrite: false })
  const edge = new THREE.LineBasicMaterial({ color: 0x7e8f9a, transparent: true, opacity: 0.55 })
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BufferGeometry(), metal)
  const edges = new THREE.LineSegments(new THREE.BufferGeometry(), edge)
  object.add(mesh, edges)

  let shown = ''
  let shownTiles: Hull['tiles'] | null = null
  let walls: number[] = []
  let painted: Picture['paint'] | null = null
  let hasEdges = false
  return {
    object,
    show({ hull, glass: isGlass, paint: colors }: Picture): void {
      const tiles = tilesOf(hull)
      const level = facesHeld(hull)
      const now = [hull.wallMm, ...level].join()
      if (hull.tiles !== shownTiles || now !== shown) {
        const surface = hullSurface(tiles, hull.wallMm, level)
        mesh.geometry.dispose()
        mesh.geometry = surfaceGeometry(surface, 1, { x: 0, y: 0, z: 0 }, 1)
        walls = surface.faces
        painted = null
        hasEdges = false
        shown = now
        shownTiles = hull.tiles
      }
      if (painted !== colors) {
        const plain = (face: number) => (tiles.get(tileOfFace(face)) === 'slag' ? TONE.slag : PLAIN)
        paint(mesh.geometry, walls, (face, color) => color.set(colors.get(face) ?? plain(face)))
        painted = colors
      }
      if (isGlass && !hasEdges) {
        edges.geometry.dispose()
        edges.geometry = new THREE.BufferGeometry()
        edges.geometry.setAttribute('position', new THREE.Float32BufferAttribute(creases(tiles), 3))
        hasEdges = true
      }
      mesh.material = isGlass ? glass : metal
      edges.visible = isGlass
      mesh.visible = tiles.size > 0
    },
  }
}

/** Gives every triangle the colour of the wall that it belongs to. */
function paint(
  geometry: THREE.BufferGeometry,
  faces: readonly number[],
  colorOf: (face: number, color: THREE.Color) => void,
): void {
  const color = new THREE.Color()
  const known = geometry.getAttribute('color') as THREE.BufferAttribute | undefined
  const colors = known ?? new THREE.Float32BufferAttribute(new Float32Array(faces.length * 9), 3)
  faces.forEach((face, i) => {
    colorOf(face, color)
    for (let corner = 0; corner < 3; corner++) colors.setXYZ(3 * i + corner, color.r, color.g, color.b)
  })
  colors.needsUpdate = true
  if (!known) geometry.setAttribute('color', colors)
}

let sharedGrid: THREE.CanvasTexture | null = null
/** One tile: plain metal with a darker border. */
function gridTexture(): THREE.CanvasTexture {
  if (sharedGrid) return sharedGrid
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#b4bcc1'
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = '#7f898f'
  ctx.lineWidth = 5
  ctx.strokeRect(0, 0, size, size)
  sharedGrid = new THREE.CanvasTexture(canvas)
  sharedGrid.wrapS = sharedGrid.wrapT = THREE.RepeatWrapping
  sharedGrid.colorSpace = THREE.SRGBColorSpace
  sharedGrid.anisotropy = 8
  return sharedGrid
}

/** Components on the outside, which look like they do in flight. Each is kept for as long as it stays where it is. */
function createFixtures() {
  const object = new THREE.Group()
  // They are made in metres.
  object.scale.setScalar(1 / TILE_M)
  const known = new Map<string, THREE.Object3D>()
  const nameOf = ({ part, centre, size, side }: Placed) => [part.id, ...centre, ...size, side].join(' ')
  return {
    object,
    show(items: readonly Placed[]): void {
      const wanted = new Map(items.map((item) => [nameOf(item), item]))
      for (const [name, model] of known) {
        if (wanted.has(name)) continue
        model.removeFromParent()
        model.traverse((part) => part instanceof THREE.Mesh && (part.geometry as THREE.BufferGeometry).dispose())
        known.delete(name)
      }
      for (const [name, item] of wanted) {
        if (known.has(name)) continue
        const model = modelOf(item)
        if (!model) continue
        known.set(name, model)
        object.add(model)
      }
    },
  }
}

function modelOf(item: Placed): THREE.Object3D | null {
  const component = installPart(slotFor(item, ([x, y, z]) => ({ x: x * TILE_M, y: y * TILE_M, z: z * TILE_M })))
  const look = LOOKS[component.kind]?.(component)
  if (!look) return null
  // An engine that isn't burning. Nothing else has to know about a ship here.
  if (component.kind === 'thruster')
    look.update?.(component, undefined as never, { time: 0, sun: FORWARD, towardsTarget: null, exhaustShows: 0 })
  for (const light of look.object.getObjectsByProperty('isPointLight', true)) light.removeFromParent()
  look.object.position.copy(toVector(component.position))
  return look.object
}

/** The ground: a grid as large as a hull can be, with a line where the mirror stands. */
function createGround() {
  const object = new THREE.Group()
  const mirror = new THREE.Group()
  mirror.position.y = 0.01
  let shown: { across: number; along: number } | null = null
  const grid = ({ across, along }: { across: number; along: number }, isStrong: boolean) => {
    const points: number[] = []
    for (let x = -across; x <= across + 1; x++)
      if ((x % 4 === 0) === isStrong) points.push(x, 0, -along, x, 0, along + 1)
    for (let z = -along; z <= along + 1; z++)
      if ((z % 4 === 0) === isStrong) points.push(-across, 0, z, across + 1, 0, z)
    return lines(points, isStrong ? GROUND.strong : GROUND.line)
  }
  return {
    object,
    show(ground: Picture['ground'], hull: Hull): void {
      object.visible = ground !== null
      if (!ground) return
      const largest = largestOf(hull)
      if (largest !== shown) {
        shown = largest
        for (const old of [...object.children, ...mirror.children])
          if (old instanceof THREE.LineSegments) (old.geometry as THREE.BufferGeometry).dispose()
        mirror.clear().add(lines([0, 0, -largest.along, 0, 0, largest.along + 1], GROUND.mirror))
        object.clear().add(grid(largest, false), grid(largest, true), mirror)
      }
      object.position.y = ground.height - 0.01
      mirror.visible = ground.mirror !== null
      mirror.position.x = ((ground.mirror ?? 0) + 1) / 2
    },
  }
}

/** Gives the same thing again when it is asked for again, because it can be shared. */
function shared<K, V>(make: (key: K) => V) {
  const known = new Map<K, V>()
  return Object.assign(
    (key: K): V => {
      let value = known.get(key)
      if (value === undefined) known.set(key, (value = make(key)))
      return value
    },
    { clear: () => known.clear() },
  )
}

const unitBox = new THREE.BoxGeometry()
const unitEdges = new THREE.EdgesGeometry(unitBox)
const unitTip = new THREE.ConeGeometry(0.5, 1, 20)
const unitRod = new THREE.CylinderGeometry(0.5, 0.5, 1, 14)

const solids = shared((key: string) => {
  const [color, opacity] = key.split(' ').map(Number)
  return opacity < 1
    ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 })
})
const blocks = shared((size: string) => {
  const [w, h, l] = size.split(' ').map((tiles) => Number(tiles) - 2 * GAP)
  return new RoundedBoxGeometry(w, h, l, 1, Math.min(BEVEL, w / 4, h / 4, l / 4))
})
const wires = shared((color: number) => new THREE.LineBasicMaterial({ color }))

function placed<T extends THREE.Object3D>(object: T, { min, size }: Box, scale = size): T {
  object.position.set(min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2)
  // Something flat is drawn a little thicker than nothing, because it couldn't be seen otherwise.
  object.scale.set(...(scale.map((value) => Math.max(0.001, value)) as [number, number, number]))
  return object
}

const solid = (box: Box, color: number, opacity = 1) =>
  placed(new THREE.Mesh(unitBox, solids(`${color} ${opacity}`)), box)

const block = (box: Box, color: number) =>
  placed(new THREE.Mesh(blocks(box.size.join(' ')), solids(`${color} 1`)), box, [1, 1, 1])

const wire = (box: Box, color: number) => placed(new THREE.LineSegments(unitEdges, wires(color)), box)

function lines(points: number[], color: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return new THREE.LineSegments(geometry, wires(color))
}

/** The handle for extruding. */
function arrow({ box, side }: NonNullable<Picture['handle']>): THREE.Object3D {
  const object = new THREE.Group()
  const material = solids(`${TONE.free} 1`)
  const length = box.size[axisOf(side)]
  const rod = new THREE.Mesh(unitRod, material)
  rod.scale.set(0.1, length - 0.5, 0.1)
  rod.position.y = -0.25
  const tip = new THREE.Mesh(unitTip, material)
  tip.scale.set(0.42, 0.5, 0.42)
  tip.position.y = length / 2 - 0.25
  object.add(rod, tip)
  placed(object, box, [1, 1, 1])
  object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...SIDES[side]))
  return object
}
