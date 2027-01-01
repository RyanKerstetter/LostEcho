import { blockingRock, type Rock } from '../belt.ts'
import { addScaled, distance, normalize, sub, type Vec3 } from '../math/vec3.ts'
import { SETTINGS } from '../settings.ts'
import { closestTo } from '../systems/steering.ts'

/** Places to wait at. A good one has a rock between it and the enemy. */

/** Smaller rocks than this don't hide a ship from much. */
const HIDES_BEHIND_M = 60
const APART_M = 1500

/** The place right behind a rock, as seen from `from`. */
export function behind(rock: Rock, from: Vec3): Vec3 {
  const away = normalize(sub(rock.position, from))
  return addScaled(rock.position, away, closestTo(rock, away) + 10)
}

/**
 * Where a ship can best hold the hill: behind a rock on it, near the middle, and away from the others. One that shoots from far
 * away needs a clear view instead.
 */
export function placeOnHill(
  near: Vec3,
  threat: Vec3,
  rocks: readonly Rock[],
  taken: readonly Vec3[],
  needsView = false,
): Vec3 {
  const { radiusM } = SETTINGS.hill
  const places = rocks.filter((rock) => rock.radiusM > HIDES_BEHIND_M).map((rock) => behind(rock, threat))
  // Without any rocks it has to stand in the open.
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3
    places.push({ x: 0.5 * radiusM * Math.cos(angle), y: 0, z: 0.5 * radiusM * Math.sin(angle) })
  }
  const inside = places.filter(({ x, y, z }) => Math.hypot(x, z) < 0.9 * radiusM && Math.abs(y) < 0.9 * radiusM)
  const free = inside.filter((place) => taken.every((other) => distance(other, place) > APART_M))
  const cost = (place: Vec3) =>
    distance(place, near) + ((blockingRock(rocks, threat, place) !== null) === needsView ? 6000 : 0)
  return (free.length > 0 ? free : inside).reduce((a, b) => (cost(b) < cost(a) ? b : a))
}

/** The nearest place that is out of sight of every enemy, or a place far away from them if there is none. */
export function hideout(from: Vec3, enemies: readonly Vec3[], rocks: readonly Rock[]): Vec3 {
  const nearest = enemies.reduce((a, b) => (distance(b, from) < distance(a, from) ? b : a))
  const hidden = rocks
    .filter((rock) => rock.radiusM > HIDES_BEHIND_M && distance(rock.position, from) < 15_000)
    .map((rock) => behind(rock, nearest))
    .filter((place) => enemies.every((enemy) => blockingRock(rocks, enemy, place)))
    // Never past the enemy to get there.
    .filter((place) => distance(place, from) < distance(place, nearest) * 1.2)
  if (hidden.length === 0) return addScaled(from, normalize(sub(from, nearest)), 12_000)
  return hidden.reduce((a, b) => (distance(b, from) < distance(a, from) ? b : a))
}
