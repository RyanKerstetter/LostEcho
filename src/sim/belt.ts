import { type Quat, normalizeQuat, unrotate } from './math/quat.ts'
import { createRng, type Rng } from './math/rng.ts'
import { addScaled, distance, dot, scale, sub, type Vec3 } from './math/vec3.ts'

/** An asteroid. It never moves. Its lumps and craters come from its seed, so the server and the screen agree on them. */
export interface Rock {
  id: number
  position: Vec3
  /** Average size. The real surface is between about 0.6 and 1.4 times this. */
  radiusM: number
  seed: number
}

export interface BeltSettings {
  radiusM: number
  thicknessM: number
  /** Closest two mountains can be. The belt is packed until no more fit, so this is also the typical gap. */
  spacingM: number
  smallestRockM: number
  largestRockM: number
  /** How many smaller rocks float between the mountains, and the smallest of them. */
  boulders: number
  smallestBoulderM: number
}

/** Nothing is this close to where a ship starts. */
const CLEAR_SPACE_M = 6000
const CLEAR_OF_BOULDERS_M = 1500
/** Room to fly between any two rocks. */
const GAP_M = 300
const SMALLEST_SURFACE = 0.6
const LARGEST_SURFACE = 1.4

/**
 * Drops rocks at random into a flat disc. First come the mountains: any that land closer together than the spacing are
 * refused, until no more fit. Then come smaller rocks, down to the size of a ship.
 */
export function createBelt(settings: BeltSettings, rng: Rng, keepClear: Vec3[]): Rock[] {
  const rocks: Rock[] = []
  const tryToAdd = (radiusM: number, spacingM: number, clearM: number): boolean => {
    const around = rng.range(0, 2 * Math.PI)
    const out = settings.radiusM * Math.sqrt(rng.next())
    const position = {
      x: out * Math.cos(around),
      y: settings.thicknessM * (rng.next() - 0.5),
      z: out * Math.sin(around),
    }
    const reachM = radiusM * LARGEST_SURFACE
    const crowded = rocks.some(
      (rock) => distance(rock.position, position) < Math.max(spacingM, reachM + rock.radiusM * LARGEST_SURFACE + GAP_M),
    )
    if (crowded || keepClear.some((place) => distance(place, position) < clearM + reachM)) return false
    rocks.push({ id: rocks.length, position, radiusM, seed: rng.index(2 ** 31) })
    return true
  }
  const { spacingM, smallestRockM, largestRockM, boulders, smallestBoulderM } = settings
  for (let attempt = 0; attempt < 30_000; attempt++) {
    tryToAdd(randomSize(smallestRockM, largestRockM, 1.6, rng), spacingM, CLEAR_SPACE_M)
  }
  let left = boulders
  for (let attempt = 0; attempt < 30_000 && left > 0; attempt++) {
    if (tryToAdd(randomSize(smallestBoulderM, smallestRockM, 0.6, rng), 0, CLEAR_OF_BOULDERS_M)) left--
  }
  return rocks
}

/** Mostly small sizes and a few large ones, as in a real belt. The steeper, the rarer the large ones are. */
function randomSize(smallestM: number, largestM: number, steepness: number, rng: Rng): number {
  const share = 1 - (smallestM / largestM) ** steepness
  return smallestM * (1 - rng.next() * share) ** (-1 / steepness)
}

/** The first rock found that blocks the straight line between two points, or null if they can see each other. */
export function blockingRock(rocks: readonly Rock[], from: Vec3, to: Vec3, ignore?: Rock): Rock | null {
  const path = sub(to, from)
  const pathLengthSquared = dot(path, path)
  if (pathLengthSquared === 0) return null
  for (const rock of rocks) {
    if (rock === ignore) continue
    const along = Math.max(0, Math.min(1, dot(sub(rock.position, from), path) / pathLengthSquared))
    const closest = addScaled(from, path, along)
    if (isInsideRock(rock, closest)) return rock
  }
  return null
}

export function isInsideRock(rock: Rock, point: Vec3): boolean {
  const fromCentre = sub(point, rock.position)
  const d = Math.hypot(fromCentre.x, fromCentre.y, fromCentre.z)
  if (d > rock.radiusM * LARGEST_SURFACE) return false
  if (d < rock.radiusM * SMALLEST_SURFACE) return true
  return d < surfaceRadius(rock, scale(fromCentre, 1 / d))
}

/** Seconds until something moving in a straight line hits a rock, or null if it won't. */
export function secondsToImpact(rocks: Iterable<Rock>, position: Vec3, velocity: Vec3): number | null {
  const speedSquared = dot(velocity, velocity)
  if (speedSquared < 1) return null
  let soonest: number | null = null
  for (const rock of rocks) {
    const toRock = sub(rock.position, position)
    const closestAt = dot(toRock, velocity) / speedSquared
    if (closestAt <= 0) continue
    const closest = addScaled(position, velocity, closestAt)
    if (!isInsideRock(rock, closest)) continue
    const miss = distance(closest, rock.position)
    const surface = surfaceRadius(rock, scale(toRock, -1 / Math.sqrt(dot(toRock, toRock))))
    const inside = Math.sqrt(Math.max(0, surface ** 2 - miss ** 2) / speedSquared)
    const seconds = Math.max(0, closestAt - inside)
    if (soonest === null || seconds < soonest) soonest = seconds
  }
  return soonest
}

/** Distance from the rock's centre to its surface in one direction. */
export const surfaceRadius = (rock: Rock, direction: Vec3): number => rock.radiusM * surfaceFactor(rock.seed, direction)

interface RockShape {
  turn: Quat
  stretch: Vec3
  craters: { centre: Vec3; size: number; depth: number }[]
  noiseSeed: number
}

const shapes = new Map<number, RockShape>()

function shapeFor(seed: number): RockShape {
  let shape = shapes.get(seed)
  if (!shape) {
    const rng = createRng(seed)
    shape = {
      turn: normalizeQuat({ x: rng.normal(), y: rng.normal(), z: rng.normal(), w: rng.normal() }),
      stretch: { x: rng.range(1, 1.15), y: rng.range(0.85, 1), z: rng.range(0.8, 0.95) },
      craters: Array.from({ length: 16 }, () => {
        const size = 0.12 + 0.5 * rng.next() ** 2
        return { centre: rng.direction(), size, depth: size * rng.range(0.14, 0.24) }
      }),
      noiseSeed: rng.index(2 ** 31),
    }
    shapes.set(seed, shape)
  }
  return shape
}

/** Surface distance for a rock of size 1: a stretched ball, plus smooth lumps, minus craters. */
export function surfaceFactor(seed: number, direction: Vec3): number {
  const shape = shapeFor(seed)
  const d = unrotate(shape.turn, direction)
  const { stretch, noiseSeed } = shape
  let r = 1 / Math.sqrt((d.x / stretch.x) ** 2 + (d.y / stretch.y) ** 2 + (d.z / stretch.z) ** 2)
  r +=
    0.3 * smoothNoise(d, 1.3, noiseSeed) +
    0.13 * smoothNoise(d, 2.9, noiseSeed + 1) +
    0.05 * smoothNoise(d, 6.7, noiseSeed + 2)
  for (const crater of shape.craters) {
    const fromCentre = distance(d, crater.centre) / crater.size
    if (fromCentre > 1.6) continue
    const bowl = fromCentre < 1 ? fromCentre * fromCentre - 1 : 0
    const fromRim = (fromCentre - 1) / 0.2
    r += crater.depth * (bowl + 0.3 / (1 + fromRim * fromRim))
  }
  return Math.max(SMALLEST_SURFACE, Math.min(LARGEST_SURFACE, r))
}

/** Gradient noise, about -1 to 1. Uses only whole-number hashing and basic arithmetic, so every machine gets the same value. */
function smoothNoise(point: Vec3, frequency: number, seed: number): number {
  const x = point.x * frequency + 100
  const y = point.y * frequency + 100
  const z = point.z * frequency + 100
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = x - ix
  const fy = y - iy
  const fz = z - iz
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  const u = ease(fx)
  const v = ease(fy)
  const w = ease(fz)
  const corner = (cx: number, cy: number, cz: number) => {
    let h = Math.imul(ix + cx, 374761393) ^ Math.imul(iy + cy, 668265263) ^ Math.imul(iz + cz, 2147483647) ^ seed
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    h ^= h >>> 16
    const gx = ((h & 1023) / 511.5 - 1) * (fx - cx)
    const gy = (((h >>> 10) & 1023) / 511.5 - 1) * (fy - cy)
    const gz = (((h >>> 20) & 1023) / 511.5 - 1) * (fz - cz)
    return gx + gy + gz
  }
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  const low = mix(mix(corner(0, 0, 0), corner(1, 0, 0), u), mix(corner(0, 1, 0), corner(1, 1, 0), u), v)
  const high = mix(mix(corner(0, 0, 1), corner(1, 0, 1), u), mix(corner(0, 1, 1), corner(1, 1, 1), u), v)
  return mix(low, high, w) * 1.4
}
