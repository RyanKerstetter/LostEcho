/**
 * Positions, velocities and directions. Metres and metres per second, in 64-bit numbers.
 *
 * Axes: +x is east, +y is up out of the belt, -z is north. A ship's own axes match: its nose points along -z.
 */
export interface Vec3 {
  x: number
  y: number
  z: number
}

export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
export const ZERO: Readonly<Vec3> = { x: 0, y: 0, z: 0 }

export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s })
/** a + b * s */
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
  z: a.z + b.z * s,
})
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
/** Part of the way from one to the other. */
export const lerp = (from: Vec3, to: Vec3, share: number): Vec3 => addScaled(scale(from, 1 - share), to, share)
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z)
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** The same direction with length 1. A zero vector gives `fallback`, because it has no direction. */
export function normalize(a: Vec3, fallback: Vec3 = { x: 0, y: 0, z: -1 }): Vec3 {
  const size = length(a)
  return size > 1e-12 ? scale(a, 1 / size) : fallback
}

/** Any unit vector at right angles to `a`. */
export function perpendicular(a: Vec3): Vec3 {
  const other = Math.abs(a.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }
  return normalize(cross(a, other))
}

export const isFiniteVec3 = (a: Vec3): boolean => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)
