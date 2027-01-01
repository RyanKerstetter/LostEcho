import { addScaled, type Vec3, vec3 } from '../../sim/math/vec3.ts'

/** How the map is being looked at. There is no perspective, so distances read the same everywhere on it. */
export interface MapView {
  width: number
  height: number
  /** The place shown in the middle of the map. */
  centre: Vec3
  metresPerPixel: number
  /** How far the map is turned, in radians. 0 has north at the top. */
  turn: number
  /** 0 looks straight down on the belt. Close to a quarter turn looks along it. */
  tilt: number
}

export interface Point {
  x: number
  y: number
}

export const MOST_TILT = 1.35
export const ZOOM_LIMITS = { closest: 2, furthest: 32_000 }

export const createMapView = (): MapView => ({
  width: 1,
  height: 1,
  centre: vec3(0, 0, 0),
  metresPerPixel: 500,
  turn: 0,
  tilt: 0,
})

/** A direction or distance in the world as it appears on the screen, still in metres. */
export function flatten(view: MapView, v: Vec3): Point {
  const cos = Math.cos(view.turn)
  const sin = Math.sin(view.turn)
  const across = v.x * cos - v.z * sin
  const down = v.x * sin + v.z * cos
  return { x: across, y: down * Math.cos(view.tilt) - v.y * Math.sin(view.tilt) }
}

export function toScreen(view: MapView, position: Vec3): Point {
  const flat = flatten(view, addScaled(position, view.centre, -1))
  return { x: view.width / 2 + flat.x / view.metresPerPixel, y: view.height / 2 + flat.y / view.metresPerPixel }
}

/** The place at a given height above the belt that appears at a point on the screen. */
export function toWorld(view: MapView, point: Point, height: number): Vec3 {
  const across = (point.x - view.width / 2) * view.metresPerPixel
  const flatY = (point.y - view.height / 2) * view.metresPerPixel
  const down = (flatY + (height - view.centre.y) * Math.sin(view.tilt)) / Math.cos(view.tilt)
  const cos = Math.cos(view.turn)
  const sin = Math.sin(view.turn)
  return {
    x: view.centre.x + across * cos + down * sin,
    y: height,
    z: view.centre.z - across * sin + down * cos,
  }
}

/** Slides the map so that the place under the pointer follows it. */
export function pan(view: MapView, dx: number, dy: number): void {
  const middle = { x: view.width / 2 - dx, y: view.height / 2 - dy }
  view.centre = toWorld(view, middle, view.centre.y)
}

/** Zooms while keeping the place under the pointer where it is. */
export function zoom(view: MapView, factor: number, at: Point): void {
  const before = toWorld(view, at, view.centre.y)
  view.metresPerPixel = Math.max(ZOOM_LIMITS.closest, Math.min(ZOOM_LIMITS.furthest, view.metresPerPixel * factor))
  const after = toWorld(view, at, view.centre.y)
  view.centre = { x: view.centre.x + before.x - after.x, y: view.centre.y, z: view.centre.z + before.z - after.z }
}
