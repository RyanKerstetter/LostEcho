import { addScaled, cross, dot, normalize, scale, sub, type Vec3 } from '../../sim/math/vec3.ts'
import type { Box, Side } from '../../sim/ships/tiles.ts'
import type { Axis, Ray } from './pick.ts'

/** The camera of the editor. It turns around a point, like in other 3D programs. Everything here is in tiles. */
export interface Orbit {
  centre: Vec3
  /** 0 is from straight behind the ship, a quarter turn is from its right. */
  yaw: number
  /** Up from the horizon. */
  pitch: number
  distance: number
  /** Without perspective. */
  flat: boolean
}

/** What the shorter side of the picture shows, so that a ship fits into a window of any shape. */
const VIEW_ANGLE = (40 * Math.PI) / 180
const NEAREST = 3
const FURTHEST = 300
/** How much one notch of the wheel changes the distance. */
const PER_NOTCH = 1.12

export const STARTING_ORBIT: Orbit = {
  centre: { x: 0.5, y: 0.5, z: 0.5 },
  yaw: 0.72 * Math.PI,
  pitch: 0.5,
  distance: 26,
  flat: false,
}

export interface Pose {
  position: Vec3
  forward: Vec3
  right: Vec3
  up: Vec3
}

export function poseOf({ centre, yaw, pitch, distance }: Orbit): Pose {
  const out = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) }
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) }
  const forward = scale(out, -1)
  return { position: addScaled(centre, out, distance), forward, right, up: normalize(cross(right, forward)) }
}

/** A place on the screen: -1 to 1 from left to right and from bottom to top. */
export interface ScreenPoint {
  x: number
  y: number
}

/**
 * Half the height of what is in view, one tile away from the camera.
 * `aspect` is the width of the screen divided by its height, here and everywhere below.
 */
export const halfHeight = (aspect: number): number => Math.tan(VIEW_ANGLE / 2) / Math.min(1, aspect)

/** The line of sight through a place on the screen. */
export function rayAt(view: Orbit, { x, y }: ScreenPoint, aspect: number): Ray {
  const { position, forward, right, up } = poseOf(view)
  const half = view.distance * halfHeight(aspect)
  const across = addScaled(scale(right, x * half * aspect), up, y * half)
  if (!view.flat) return { from: position, direction: normalize(addScaled(across, forward, view.distance)) }
  // Without perspective all lines of sight are parallel. They start far enough back to see everything.
  return { from: addScaled(addScaled(position, across, 1), forward, -FURTHEST), direction: forward }
}

/** Where a point is on the screen, and how far in front of the camera. */
export function project(view: Orbit, point: Vec3, aspect: number): ScreenPoint & { depth: number } {
  const { position, forward, right, up } = poseOf(view)
  const from = sub(point, position)
  const depth = dot(from, forward)
  const half = (view.flat ? view.distance : depth) * halfHeight(aspect)
  return { x: dot(from, right) / (half * aspect), y: dot(from, up) / half, depth }
}

export function orbit(view: Orbit, dx: number, dy: number): Orbit {
  const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, view.pitch + dy))
  return { ...view, yaw: view.yaw - dx, pitch, flat: false }
}

/** Moves the picture by this much of the screen. */
export function pan(view: Orbit, by: ScreenPoint, aspect: number): Orbit {
  const { right, up } = poseOf(view)
  const half = view.distance * halfHeight(aspect)
  return { ...view, centre: addScaled(addScaled(view.centre, right, -by.x * half * aspect), up, -by.y * half) }
}

export const zoom = (view: Orbit, notches: number): Orbit => ({
  ...view,
  distance: Math.max(NEAREST, Math.min(FURTHEST, view.distance * PER_NOTCH ** notches)),
})

const DIRECTIONS: Record<Side, { yaw: number; pitch: number }> = {
  back: { yaw: 0, pitch: 0 },
  right: { yaw: Math.PI / 2, pitch: 0 },
  front: { yaw: Math.PI, pitch: 0 },
  left: { yaw: -Math.PI / 2, pitch: 0 },
  top: { yaw: 0, pitch: Math.PI / 2 },
  bottom: { yaw: 0, pitch: -Math.PI / 2 },
}
/** Looks straight at one side of the ship. */
export const lookFrom = (view: Orbit, side: Side): Orbit => ({ ...view, ...DIRECTIONS[side], flat: true })

/** Moves back or closer until all of a box is in view. */
export function frame(view: Orbit, { min, size }: Box): Orbit {
  const radius = Math.max(1, Math.hypot(...size) / 2)
  const [x, y, z] = min.map((value, axis) => value + size[axis] / 2)
  const distance = Math.max(NEAREST, Math.min(FURTHEST, (radius / Math.sin(VIEW_ANGLE / 2)) * 1.05))
  return { ...view, centre: { x, y, z }, distance }
}

/** The axis that the camera looks along most, and whether it is on the side of the higher numbers. */
export function axisInView(view: Orbit): { axis: Axis; up: boolean } {
  const { x, y, z } = poseOf(view).forward
  const way = [x, y, z]
  const axis = ([0, 1, 2] as const).reduce((a, b) => (Math.abs(way[b]) > Math.abs(way[a]) ? b : a))
  return { axis, up: way[axis] < 0 }
}
