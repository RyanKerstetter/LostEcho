import { cross, dot, normalize, perpendicular, scale, type Vec3 } from './vec3.ts'

/** A 3 by 3 matrix, row by row. */
export type Mat3 = readonly number[]

export const diagonal = (value: number): Mat3 => [value, 0, 0, 0, value, 0, 0, 0, value]
export const addMat = (a: Mat3, b: Mat3): Mat3 => [
  a[0] + b[0], a[1] + b[1], a[2] + b[2],
  a[3] + b[3], a[4] + b[4], a[5] + b[5],
  a[6] + b[6], a[7] + b[7], a[8] + b[8],
] // prettier-ignore
export const subMat = (a: Mat3, b: Mat3): Mat3 => a.map((value, i) => value - b[i])
export const scaleMat = (a: Mat3, s: number): Mat3 => [
  a[0] * s, a[1] * s, a[2] * s,
  a[3] * s, a[4] * s, a[5] * s,
  a[6] * s, a[7] * s, a[8] * s,
] // prettier-ignore
export const transpose = (a: Mat3): Mat3 => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]]
/** Takes out the tiny differences between mirrored numbers that rounding leaves behind, before they can build up. */
export const symmetric = (a: Mat3): Mat3 => scaleMat(addMat(a, transpose(a)), 0.5)
export const trace = (a: Mat3): number => a[0] + a[4] + a[8]
export const outer = (a: Vec3, b: Vec3): Mat3 => [
  a.x * b.x, a.x * b.y, a.x * b.z,
  a.y * b.x, a.y * b.y, a.y * b.z,
  a.z * b.x, a.z * b.y, a.z * b.z,
] // prettier-ignore

export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const out: number[] = []
  for (let row = 0; row < 9; row += 3) {
    for (let col = 0; col < 3; col++) out.push(a[row] * b[col] + a[row + 1] * b[col + 3] + a[row + 2] * b[col + 6])
  }
  return out
}

export const mulVec = (a: Mat3, v: Vec3): Vec3 => ({
  x: a[0] * v.x + a[1] * v.y + a[2] * v.z,
  y: a[3] * v.x + a[4] * v.y + a[5] * v.z,
  z: a[6] * v.x + a[7] * v.y + a[8] * v.z,
})

/** The inverse, or null if the matrix has none. */
export function invert(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (!Number.isFinite(det) || Math.abs(det) < 1e-300) return null
  return [
    (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ] // prettier-ignore
}

/**
 * The inverse of a covariance `m` together with a measurement that is accurate to `across` metres at right angles to a
 * direction, and says nothing at all along it. Working only in the two directions that matter keeps this exact. Writing
 * "nothing at all" as some huge number instead would drown a few metres in rounding errors.
 */
export function invertAcross(m: Mat3, direction: Vec3, across: number): Mat3 | null {
  const u = perpendicular(direction)
  const v = cross(direction, u)
  const [uu, uv, vv] = [dot(u, mulVec(m, u)) + across ** 2, dot(u, mulVec(m, v)), dot(v, mulVec(m, v)) + across ** 2]
  const det = uu * vv - uv ** 2
  if (!Number.isFinite(det) || det < 1e-300) return null
  const mixed = scaleMat(addMat(outer(u, v), outer(v, u)), -uv)
  return scaleMat(addMat(addMat(scaleMat(outer(u, u), vv), scaleMat(outer(v, v), uu)), mixed), 1 / det)
}

/** Uncertainty that is `along` metres in one direction and `across` metres at right angles to it, as a covariance. */
export function cigar(direction: Vec3, along: number, across: number): Mat3 {
  return addMat(scaleMat(outer(direction, direction), along ** 2 - across ** 2), diagonal(across ** 2))
}

/** The direction in which a covariance is widest, and its spread along and across that direction. */
export function widest(m: Mat3): { axis: Vec3; along: number; across: number } {
  let axis: Vec3 = normalize({ x: 0.61, y: 0.52, z: 0.6 })
  for (let i = 0; i < 24; i++) axis = normalize(mulVec(m, axis), axis)
  const image = mulVec(m, axis)
  const largest = Math.max(0, image.x * axis.x + image.y * axis.y + image.z * axis.z)
  return { axis: scale(axis, 1), along: Math.sqrt(largest), across: Math.sqrt(Math.max(0, trace(m) - largest) / 2) }
}
