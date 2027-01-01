import * as THREE from 'three'
import type { Component } from '../../sim/components/kinds.ts'
import { createRng } from '../../sim/math/rng.ts'
import type { Vec3 } from '../../sim/math/vec3.ts'
import { frameOf, tilesOf, wallAt } from '../../sim/ships/blueprint.ts'
import type { HullShape } from '../../sim/ships/designs.ts'
import {
  ALL_SIDES,
  axisOf,
  type Box,
  boxAround,
  boxTiles,
  faceKey,
  placeOf,
  type Side,
  SIDES,
  STEP,
  type TileAt,
  tileKey,
  TILE_M,
} from '../../sim/ships/tiles.ts'
import { toVector } from './shapes.ts'

/** Where things go on the outside of a hull, in the ship's own axes. */

type Hull = Pick<HullShape, 'tiles' | 'originM' | 'wallMm'>
/** Something that takes up room. */
type Block = Pick<Component, 'position' | 'size'>

/** Turns something that stands up along +y and looks along -z, so that it stands on its side of the hull. */
export function standOn({ outwards, size }: { outwards: Vec3; size: Vec3 }): THREE.Quaternion {
  const up = toVector(outwards)
  // The two directions along the wall: the one it lies in unless it was turned, and the other.
  const [along, across] =
    Math.abs(outwards.z) > 0.5
      ? [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)]
      : [
          new THREE.Vector3(0, 0, -1),
          Math.abs(outwards.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0),
        ]
  const reach = (way: THREE.Vector3) => Math.abs(way.dot(toVector(size)))
  const back = (reach(across) > reach(along) + 0.01 ? across : along).clone().negate()
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, back), up, back),
  )
}

const inMetres = ({ originM }: Hull, at: TileAt): Vec3 => ({
  x: originM.x + at[0] * TILE_M,
  y: originM.y + at[1] * TILE_M,
  z: originM.z + at[2] * TILE_M,
})

const isIn = ({ position, size }: Block, { x, y, z }: Vec3): boolean =>
  Math.abs(x - position.x) < size.x / 2 &&
  Math.abs(y - position.y) < size.y / 2 &&
  Math.abs(z - position.z) < size.z / 2

export interface Face {
  position: Vec3
  outwards: Vec3
}

/** The middle of one side of a tile, on top of its armour. */
function faceOf(hull: Hull, tile: number, side: Side): Face {
  const [x, y, z] = SIDES[side]
  const place = placeOf(tile)
  const out = 0.5 + wallAt(hull, tile, side) / 1000 / TILE_M
  const position = inMetres(hull, [place[0] + 0.5 + x * out, place[1] + 0.5 + y * out, place[2] + 0.5 + z * out])
  return { position, outwards: { x, y, z } }
}

type Mounted = Block & Pick<Component, 'outwards'>

/** The side of the hull that something outside stands on, and the tiles behind it: the one under its middle, and all of them. */
function ground(hull: Hull, { position, size, outwards }: Mounted): { side: Side; middle: TileAt; tiles: Box } | null {
  const side = ALL_SIDES.find((one) => outwards && SIDES[one].every((way, axis) => way === toArray(outwards)[axis]))
  if (!side) return null
  const axis = axisOf(side)
  const [origin, centre, reach] = [hull.originM, position, size].map(toArray)
  const inTiles = (at: (i: number) => number): TileAt => {
    const [x, y, z] = [0, 1, 2].map((i) => {
      const under = centre[i] - SIDES[side][i] * (reach[i] / 2 + TILE_M / 2)
      return ((i === axis ? under : at(i)) - origin[i]) / TILE_M
    })
    return [x, y, z]
  }
  const down = ([x, y, z]: TileAt): TileAt => [Math.floor(x + 1e-6), Math.floor(y + 1e-6), Math.floor(z + 1e-6)]
  const min = down(inTiles((i) => centre[i] - reach[i] / 2))
  // Something that ends right between two tiles isn't on the second of them.
  const last = down(inTiles((i) => centre[i] + reach[i] / 2 - 0.001))
  return {
    side,
    middle: down(inTiles((i) => centre[i])),
    tiles: { min, size: [last[0] - min[0] + 1, last[1] - min[1] + 1, last[2] - min[2] + 1] },
  }
}

/** How thick the armour is that something outside stands on, in metres. Nothing if it isn't held from below. */
export function armourUnder(hull: Hull, item: Mounted): number {
  const on = ground(hull, item)
  const tile = on && tileKey(on.middle)
  return on && tile !== null && tilesOf(hull).has(tile) ? wallAt(hull, tile, on.side) / 1000 : 0
}

/** The sides of the tiles that it stands on. The armour stays flat there. */
export function facesUnder(hull: Hull, item: Mounted): Set<number> {
  const on = ground(hull, item)
  if (!on) return new Set()
  const tiles = boxTiles(on.tiles).map(tileKey)
  return new Set(tiles.filter((tile) => tilesOf(hull).has(tile)).map((tile) => faceKey(tile, on.side)))
}
const toArray = ({ x, y, z }: Vec3): number[] => [x, y, z]

const isTaken = ({ position, outwards }: Face, taken: readonly Block[]): boolean => {
  const { x, y, z } = position
  const outside = { x: x + outwards.x * 0.1, y: y + outwards.y * 0.1, z: z + outwards.z * 0.1 }
  return taken.some((block) => isIn(block, outside))
}

/** Sensors look out of the front if they can. The exhaust would blind them at the back. */
const LOOKOUTS: readonly Side[] = ['front', 'top', 'bottom', 'left', 'right']

/** The nearest free spot on the outside to something inside the hull. */
export function faceNear(hull: Hull, { x, y, z }: Vec3, taken: readonly Block[]): Face | null {
  const tiles = tilesOf(hull)
  const { originM } = hull
  const start = tileKey([
    Math.floor((x - originM.x) / TILE_M - 1e-6),
    Math.floor((y - originM.y) / TILE_M - 1e-6),
    Math.floor((z - originM.z) / TILE_M - 1e-6),
  ])
  let nearest = Infinity
  let best: Face | null = null
  for (const side of LOOKOUTS) {
    let tile = start
    let steps = 0
    while (tiles.has(tile + STEP[side])) {
      tile += STEP[side]
      steps++
    }
    const face = faceOf(hull, tile, side)
    if (steps >= nearest || !frameOf(hull).has(tile) || isTaken(face, taken)) continue
    nearest = steps
    best = face
  }
  return best
}

/** Whether a side of a tile is open and lies in one plane with everything around it. */
function isFlat(hull: Hull, tile: number, side: Side): boolean {
  const tiles = tilesOf(hull)
  if (!frameOf(hull).has(tile)) return false
  const wallMm = wallAt(hull, tile, side)
  const steps = ALL_SIDES.filter((other) => axisOf(other) !== axisOf(side)).map((other) => STEP[other])
  const isWall = (place: number) =>
    tiles.has(place) && !tiles.has(place + STEP[side]) && wallAt(hull, place, side) === wallMm
  return isWall(tile) && steps.every((one) => steps.every((other) => isWall(tile + one) && isWall(tile + one + other)))
}

/** The best place for the ship's number: a flat square on top, large if possible, near the middle line and the nose. */
export function flatSpot(hull: Hull, taken: readonly Block[]): (Vec3 & { sizeM: number }) | null {
  const tiles = tilesOf(hull)
  const { min, size } = boxAround(tiles)
  const middle = min[0] + size[0] / 2
  for (const across of [3, 2, 1]) {
    let best: TileAt | null = null
    let least = Infinity
    for (const key of tiles.keys()) {
      const [x, y, z] = placeOf(key)
      const cells = Array.from({ length: across ** 2 }, (_, i) =>
        tileKey([x + (i % across), y, z + Math.floor(i / across)]),
      )
      const armourMm = wallAt(hull, key, 'top')
      const isFree = (cell: number) =>
        frameOf(hull).has(cell) &&
        !tiles.has(cell + STEP.top) &&
        wallAt(hull, cell, 'top') === armourMm &&
        !isTaken(faceOf(hull, cell, 'top'), taken)
      const score = Math.abs(x + across / 2 - middle) * 10 + z
      if (score >= least || !cells.every(isFree)) continue
      least = score
      best = [x + across / 2, y + 1 + armourMm / 1000 / TILE_M, z + across / 2]
    }
    if (best) return { ...inMetres(hull, best), sizeM: (across === 1 ? 0.5 : 1.45) * TILE_M }
  }
  return null
}

/** Small boxes and hatches here and there on the flat parts, so that the eye has something to judge the size of a ship by. */
export function detailsOn(hull: Hull, taken: readonly Block[]): (Face & { size: Vec3; dark: boolean })[] {
  const tiles = tilesOf(hull)
  const rng = createRng(5)
  const details: (Face & { size: Vec3; dark: boolean })[] = []
  for (const tile of tiles.keys())
    for (const side of ALL_SIDES) {
      if (!isFlat(hull, tile, side) || rng.next() > 0.22) continue
      const face = faceOf(hull, tile, side)
      const size = { x: rng.range(0.15, 0.8), y: rng.range(0.05, 0.18), z: rng.range(0.2, 1) }
      if (!isTaken(face, taken)) details.push({ ...face, size, dark: rng.next() < 0.4 })
    }
  return details
}
