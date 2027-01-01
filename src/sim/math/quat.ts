import { cross, dot, length, normalize, perpendicular, scale, type Vec3 } from './vec3.ts'

/** A rotation from a ship's own axes to the world's. */
export interface Quat {
  x: number
  y: number
  z: number
  w: number
}

export const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 }
export const FORWARD: Vec3 = { x: 0, y: 0, z: -1 }
export const UP: Vec3 = { x: 0, y: 1, z: 0 }
export const RIGHT: Vec3 = { x: 1, y: 0, z: 0 }

export function normalizeQuat(q: Quat): Quat {
  const size = Math.hypot(q.x, q.y, q.z, q.w)
  return size > 1e-12 ? { x: q.x / size, y: q.y / size, z: q.z / size, w: q.w / size } : IDENTITY
}

/** The rotation that does `b` first and then `a`. */
export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
})

export const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })

export function fromAxisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const t = scale(cross(q, v), 2)
  const u = cross(q, t)
  return { x: v.x + q.w * t.x + u.x, y: v.y + q.w * t.y + u.y, z: v.z + q.w * t.z + u.z }
}

/** The world direction `v`, as seen from a ship turned by `q`. */
export const unrotate = (q: Quat, v: Vec3): Vec3 => rotate(conjugate(q), v)

/** The turn as axis times angle in radians, the short way round. */
export function toRotationVector(q: Quat): Vec3 {
  const sign = q.w < 0 ? -1 : 1
  const axis = { x: q.x * sign, y: q.y * sign, z: q.z * sign }
  const s = length(axis)
  if (s < 1e-12) return { x: 0, y: 0, z: 0 }
  return scale(axis, (2 * Math.atan2(s, q.w * sign)) / s)
}

/** The opposite of toRotationVector. */
export function fromRotationVector(v: Vec3): Quat {
  const angle = length(v)
  return angle < 1e-12 ? IDENTITY : fromAxisAngle(scale(v, 1 / angle), angle)
}

/** The shortest turn that takes unit direction `a` to unit direction `b`. */
export function between(a: Vec3, b: Vec3): Quat {
  const d = dot(a, b)
  if (d < -0.999999) return fromAxisAngle(perpendicular(a), Math.PI)
  const c = cross(a, b)
  return normalizeQuat({ x: c.x, y: c.y, z: c.z, w: 1 + d })
}

const DEG = 180 / Math.PI

/** Compass heading (0 is north, 90 is east) and angle above the belt, in degrees. */
/** The orientation of a ship that points its nose along a direction with its top up. */
export function lookAlong({ x, y, z }: Vec3): Quat {
  const yaw = fromAxisAngle(UP, Math.atan2(-x, -z))
  return multiply(yaw, fromAxisAngle(RIGHT, Math.atan2(y, Math.hypot(x, z))))
}

export function headingOf(direction: Vec3): { headingDeg: number; elevationDeg: number } {
  const d = normalize(direction)
  const headingDeg = (Math.atan2(d.x, -d.z) * DEG + 360) % 360
  return { headingDeg, elevationDeg: Math.asin(Math.max(-1, Math.min(1, d.y))) * DEG }
}
