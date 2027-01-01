import { addMat, diagonal, invert, type Mat3, mulVec, scaleMat, trace, widest } from '../math/mat3.ts'
import { distance, dot, sub, type Vec3 } from '../math/vec3.ts'
import type { Bearing, Echo, Sighting } from '../sensors/readings.ts'
import { guessOf } from './classify.ts'
import { directionTo, HARDEST_BURN_MPS2, LONGEST_BURN_S, triangulate } from './estimate.ts'
import type { Track } from './picture.ts'

/**
 * Decides which signal each reading belongs to. A reading says nothing about what it came from, so all there is to go by is
 * where each known signal should be by now, how fast it should be going, and how big its echo was.
 *
 * Each possible pair gets a score: how far off the reading is, in units of the error to be expected, with a handicap for
 * signals that are so uncertain that almost anything would fit them. The pairs with the lowest total win.
 */

/** Furthest off that a position or a direction can be and still belong to a signal, squared, in units of the expected error. */
const FARTHEST = 34
const FARTHEST_AFTER_PAUSE = 16
const FARTHEST_ASIDE = 24
/** What is known about a ship that burns is always a little behind what it does. */
export const LAG_M = 15
const LAG_MPS = 15
/** Swapping partners settles after a few rounds. */
const MOST_SWAPS = 10
/** After this long without a measurement, a dot that was never seen to move must be where it was. There are rocks everywhere. */
const RESTS_AFTER_S = 3
const RESTING_ERROR_M = 40
/** An echo that is hardly coming closer or going away may well be a rock. */
const STILL_MPS = 4
/** A ship that has been out of sight for this long isn't taken for something that keeps still. */
const OUT_OF_SIGHT_S = 4
/** With so many rocks about, an echo that keeps still only belongs to a ship if its place is known better than this. */
const PLACE_KNOWN_M = 250
/** How fast a nearby ship could change direction as seen from another, in radians per second. */
export const DRIFT_RAD_PER_S = 0.012

/**
 * Takes the pairs with the lowest score first, and then swaps partners as long as that makes the total lower: ships that fly
 * side by side would otherwise be given each other's readings. Gives back an item for each reading, or null for those that fit
 * nothing.
 */
function pairUp<R, T>(
  readings: readonly R[],
  items: readonly T[],
  score: (item: T, reading: R, t: number, r: number) => number | null,
  /** The items that could go with a reading, by their place in the list. Every other one fits it too badly for sure. */
  worthTrying: (r: number) => Iterable<number> = () => items.keys(),
) {
  const pairs: { r: number; t: number; cost: number }[] = []
  const costs = readings.map(() => new Map<number, number>())
  readings.forEach((reading, r) => {
    for (const t of worthTrying(r)) {
      const cost = score(items[t], reading, t, r)
      if (cost === null) continue
      pairs.push({ r, t, cost })
      costs[r].set(t, cost)
    }
  })
  pairs.sort((a, b) => a.cost - b.cost)
  const itemOf = new Map<number, number>()
  const readingOf = new Map<number, number>()
  const pair = (r: number, t: number) => {
    itemOf.set(r, t)
    readingOf.set(t, r)
  }
  for (const { r, t } of pairs) if (!itemOf.has(r) && !readingOf.has(t)) pair(r, t)

  let swapped = true
  for (let pass = 0; swapped && pass < MOST_SWAPS; pass++) {
    swapped = false
    for (const { r, t, cost } of pairs) {
      const [mine, other] = [itemOf.get(r), readingOf.get(t)]
      if (mine === undefined || other === undefined || mine === t) continue
      const exchanged = costs[other].get(mine)
      if (exchanged === undefined) continue
      if (cost + exchanged >= costs[r].get(mine)! + costs[other].get(t)! - 1e-9) continue
      pair(r, t)
      pair(other, mine)
      swapped = true
    }
  }
  return readings.map((_, r) => (itemOf.has(r) ? items[itemOf.get(r)!] : null))
}

/** What is known about where a signal is at this moment. Everything must have been moved forward to the present first. */
export function whereabouts(track: Track): { position: Vec3; velocity: Vec3; pp: Mat3; vv: Mat3 } | null {
  if (track.lock) {
    const { position, velocity, spread } = track.lock.estimate
    return { position, velocity, pp: diagonal(spread.pp), vv: diagonal(spread.vv) }
  }
  return track.estimate
}

/** How far a signal could have strayed since its position was last measured, if it was burning all that time. */
function strayed(track: Track, time: number): { metres: number; mps: number } {
  const seconds = Math.min(LONGEST_BURN_S, sinceMeasured(track, time))
  return {
    metres: Math.hypot(LAG_M, 0.5 * HARDEST_BURN_MPS2 * seconds ** 2),
    mps: Math.hypot(LAG_MPS, HARDEST_BURN_MPS2 * seconds),
  }
}

/** Where a dot was left that has never been seen to move, if that is a while ago. */
function restingPlace(track: Track, time: number): Vec3 | null {
  return guessOf(track) !== 'ship' && sinceMeasured(track, time) > RESTS_AFTER_S ? track.seenAt : null
}

/** Seconds since a radar, or two directions that crossed, gave a signal's position. A single direction doesn't count. */
export const sinceMeasured = (track: Track, time: number): number =>
  Math.max(0, time - (track.fix?.time ?? track.lastSeen))

const determinant = ([a, b, c, d, e, f, g, h, i]: Mat3): number =>
  a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)

/** Where to look for a signal, how far off that may be, and how much the error of a new measurement counts on top of that. */
interface Place {
  position: Vec3
  spread: Mat3
  weight: 1 | 2
}

function placeOf(track: Track, time: number): Place | null {
  const known = whereabouts(track)
  if (!known) return null
  const rest = restingPlace(track, time)
  return rest
    ? { position: rest, spread: diagonal(RESTING_ERROR_M ** 2), weight: 2 }
    : { position: known.position, spread: addMat(known.pp, diagonal(strayed(track, time).metres ** 2)), weight: 1 }
}

/** How badly a measured position fits a signal, or null if it can't be the same thing. */
export function fitPosition(
  track: Track,
  position: Vec3,
  uncertainty: Mat3,
  time: number,
  place: Place | null = placeOf(track, time),
): number | null {
  if (!place) return null
  const spread = addMat(place.spread, place.weight === 1 ? uncertainty : scaleMat(uncertainty, place.weight))
  const offBy = sub(position, place.position)
  // Most pairs are nowhere near each other. This is much quicker than working out the exact answer.
  if (dot(offBy, offBy) > FARTHEST * (spread[0] + spread[4] + spread[8])) return null
  const inverse = invert(spread)
  if (!inverse) return null
  const cost = dot(offBy, mulVec(inverse, offBy))
  return cost > (sinceMeasured(track, time) > RESTS_AFTER_S ? FARTHEST_AFTER_PAUSE : FARTHEST)
    ? null
    : cost + Math.log(determinant(spread))
}

/** How badly an echo's speed fits a signal, or null if it can't be the same thing. */
export function fitSpeed(track: Track, echo: Pick<Echo, 'direction' | 'speedAway' | 'breakingUp'>, time: number) {
  const { direction, speedAway } = echo
  const known = whereabouts(track)
  // A wreck never flies again.
  if (!known || (track.wrecked && !echo.breakingUp)) return null
  if (mayBeRock(echo) && track.moved && time - track.lastSeen > OUT_OF_SIGHT_S) return null
  const spread = dot(direction, mulVec(known.vv, direction)) + 1 + strayed(track, time).mps ** 2
  const cost = (speedAway - dot(known.velocity, direction)) ** 2 / spread
  return cost > FARTHEST_ASIDE ? null : cost + Math.log(spread)
}

/** Rocks keep still, and they don't fall apart. */
const mayBeRock = ({ speedAway, breakingUp }: Pick<Echo, 'speedAway' | 'breakingUp'>): boolean =>
  Math.abs(speedAway) < STILL_MPS && !breakingUp

function fitEcho(track: Track, echo: Echo, time: number, expected: Place): number | null {
  const place = fitPosition(track, echo.position, echo.uncertainty, time, expected)
  if (place === null) return null
  const speed = fitSpeed(track, echo, time)
  const known = whereabouts(track)
  if (speed === null || !known) return null
  if (mayBeRock(echo) && guessOf(track) === 'ship' && widest(known.pp).along > PLACE_KNOWN_M) return null
  const size = track.echo ? Math.log(echo.crossSectionM2 / track.echo.crossSectionM2) : 0
  return place + speed + 0.35 * size ** 2
}

/** How far off something with this spread may be and still be the same thing. */
const reachOf = (spread: Mat3): number => Math.sqrt(FARTHEST * trace(spread))
/** Signals are looked up in squares. The smallest are this size, and each larger sort is this many times as large. */
const SQUARE_M = 20_000
const LARGER = 4

/**
 * Finds the signals near a place, because trying thousands of echoes with thousands of signals would take too long. Those that
 * are known less well are kept apart, in larger squares, so that they don't make the search wider for all the others.
 */
function sortByPlace(places: readonly Place[]): (position: Vec3, uncertainty: Mat3) => number[] {
  /** For each size, what is in every square, by its row and then its column. */
  const sorts = new Map<number, Map<number, Map<number, number[]>>>()
  places.forEach(({ position, spread }, t) => {
    const steps = Math.ceil(Math.log(reachOf(spread) / SQUARE_M) / Math.log(LARGER))
    const sizeM = SQUARE_M * LARGER ** Math.max(0, steps)
    const rows = entry(sorts, sizeM, () => new Map<number, Map<number, number[]>>())
    const row = entry(rows, Math.floor(position.x / sizeM), () => new Map<number, number[]>())
    entry(row, Math.floor(position.z / sizeM), () => []).push(t)
  })
  return ({ x, z }, uncertainty) => {
    const near: number[] = []
    const reachM = reachOf(uncertainty) * Math.SQRT2
    for (const [sizeM, rows] of sorts) {
      // Nothing in a square of this size could be further than that from where it is thought to be.
      const [reach, square] = [reachM + sizeM, (metres: number) => Math.floor(metres / sizeM)]
      const [first, last] = [square(z - reach), square(z + reach)]
      for (let i = square(x - reach); i <= square(x + reach); i++) {
        const row = rows.get(i)
        if (row) for (let j = first; j <= last; j++) for (const t of row.get(j) ?? []) near.push(t)
      }
    }
    return near
  }
}

function entry<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key)
  if (value === undefined) map.set(key, (value = create()))
  return value
}

/** Finds the signal that each echo of a radar sweep belongs to. */
export function matchEchoes(tracks: readonly Track[], echoes: readonly Echo[], time: number): (Track | null)[] {
  const located = tracks.filter((track) => whereabouts(track) !== null)
  const places = located.map((track) => placeOf(track, time)!)
  const near = sortByPlace(places)
  const found = pairUp(
    echoes,
    located,
    (track, echo, t) => fitEcho(track, echo, time, places[t]),
    (r) => near(echoes[r].position, echoes[r].uncertainty),
  )

  // Signals of which only the direction is known. A rock may well lie in that direction too, so only take the echo of something
  // that moves. Which of the others it might be takes longer to find out: see `pointsAt`.
  const directions = tracks.filter((track) => whereabouts(track) === null)
  for (const track of directions) {
    let best: { i: number; cost: number } | null = null
    echoes.forEach(({ position, speedAway }, i) => {
      if (found[i] || Math.abs(speedAway) <= STILL_MPS) return
      const cost = fitDirections(track, position, time)
      if (cost !== null && cost < (best?.cost ?? Infinity)) best = { i, cost }
    })
    if (best) found[(best as { i: number }).i] = track
  }
  return found
}

/** No ship gives an echo bigger than this. */
const LARGEST_SHIP_M2 = 600
/**
 * Each time that a source of heat is seen, a dot in the same direction gains some points, and one that is off loses some. The
 * direction to the right one is off by about 2 on average, squared and in units of its error.
 */
const POINTS_PER_LOOK = 6
/** It is the right one when it has this many points, and this many more than any other. That takes eight looks or more. */
const POINTS_NEEDED = 30
const POINTS_AHEAD = 15

/**
 * Finds the dot that a source of heat must be, if only its direction is known. It takes several looks from somewhere, because
 * each is a little off, and because something far behind a dot may be passing by. Gives null as long as that isn't clear.
 */
export function pointsAt(track: Track, bearings: readonly Bearing[], dots: Iterable<Track>): Track | null {
  const points = new Map<string, number>()
  let best: Track | null = null
  let [most, next] = [0, 0]
  for (const dot of dots) {
    if (dot === track || !dot.fix || !dot.echo || dot.echo.crossSectionM2 > LARGEST_SHIP_M2) continue
    if (guessOf(dot) === 'ship') continue
    let sum = points.get(dot.id) ?? track.suspects.get(dot.id) ?? 0
    for (const { origin, direction, errorRad } of bearings) {
      const { direction: expected, range } = directionTo(origin, dot.fix.position)
      const spread = errorRad ** 2 + (dot.fix.errorAcrossM / range) ** 2
      sum += POINTS_PER_LOOK - angleBetween(direction, expected) ** 2 / spread
    }
    if (sum <= 0) continue
    points.set(dot.id, sum)
    if (sum > most) [best, most, next] = [dot, sum, most]
    else next = Math.max(next, sum)
  }
  track.suspects = points
  return most >= POINTS_NEEDED && most - next >= POINTS_AHEAD ? best : null
}

/** How badly a position fits every direction in which a signal was noticed lately, or null if it isn't in one of them. */
export function fitDirections(track: Track, position: Vec3, time: number): number | null {
  if (track.bearings.length === 0) return null
  let total = 0
  for (const bearing of track.bearings) {
    const spread = bearing.errorRad ** 2 + (DRIFT_RAD_PER_S * (time - bearing.time)) ** 2 + 1e-6
    const cost = angleBetween(bearing.direction, directionTo(bearing.origin, position).direction) ** 2 / spread
    if (cost > FARTHEST_ASIDE) return null
    total += cost
  }
  return total / track.bearings.length
}

const angleBetween = (a: Vec3, b: Vec3): number => 2 * Math.asin(Math.min(1, distance(a, b) / 2))

/** A radar's pattern starts with what kind it is. A ship has one of each, so two different ones mean two ships. */
const kindOf = (pattern: string): string => pattern.split(':')[0]
export const cannotBeOne = (patterns: Iterable<string>, others: Iterable<string>): boolean => {
  const all = [...others]
  return [...patterns].some((a) => all.some((b) => a !== b && kindOf(a) === kindOf(b)))
}

/** Where the directions in a sighting cross. Only worked out if anyone asks, and then only once. */
type Crossing = () => ReturnType<typeof triangulate>

function crossingOf(bearings: Bearing[]): Crossing {
  let known: { crossed: ReturnType<typeof triangulate> } | null = null
  return () => (known ??= { crossed: triangulate(bearings) }).crossed
}

/** How badly the directions in a sighting fit a signal, or null if it can't be the same thing. */
export function fitSighting(
  track: Track,
  { bearings, pattern }: Sighting,
  time: number,
  crossing: Crossing = crossingOf(bearings),
): number | null {
  if (bearings.length === 0 || (pattern && cannotBeOne([pattern], track.patterns))) return null
  const known = whereabouts(track)
  if (!known) return fitDirectionOnly(track, bearings, time)
  if (guessOf(track) !== 'ship') return fitCrossing(track, crossing(), time)
  const { metres } = strayed(track, time)
  let total = 0
  for (const { origin, direction, errorRad } of bearings) {
    const { direction: expected, range } = directionTo(origin, known.position)
    const across = (known.pp[0] + known.pp[4] + known.pp[8]) / 3 + metres ** 2
    const spread = errorRad ** 2 + across / range ** 2
    const cost = angleBetween(direction, expected) ** 2 / spread
    if (cost > FARTHEST_ASIDE) return null
    total += cost + 2 * Math.log(spread)
  }
  return total / bearings.length
}

/** With only directions to compare, the same ship must have noticed it before, in about the same direction. */
function fitDirectionOnly(track: Track, bearings: readonly Bearing[], time: number): number | null {
  let total = 0
  let compared = 0
  for (const bearing of bearings) {
    for (const old of track.bearings) {
      if (old.shipId !== bearing.shipId) continue
      const spread = old.errorRad ** 2 + bearing.errorRad ** 2 + (DRIFT_RAD_PER_S * Math.max(0.5, time - old.time)) ** 2
      const cost = angleBetween(old.direction, bearing.direction) ** 2 / spread
      if (cost > FARTHEST_ASIDE) return null
      total += cost + 2 * Math.log(spread)
      compared++
    }
  }
  // Prefer a signal with a position, if one fits as well.
  return compared > 0 ? total / compared + 2 : null
}

/** What seemed to be a rock can only turn out to be a ship if its position is certain: rocks are everywhere. */
function fitCrossing(track: Track, crossed: ReturnType<typeof triangulate>, time: number): number | null {
  if (!crossed || widest(crossed.uncertainty).along > PLACE_KNOWN_M) return null
  return fitPosition(track, crossed.position, crossed.uncertainty, time) === null ? null : 0
}

/** Finds the signal that each sighting belongs to, by nothing but its direction. */
export const matchSightings = (
  tracks: readonly Track[],
  sightings: readonly Sighting[],
  time: number,
): (Track | null)[] => {
  const crossings = sightings.map(({ bearings }) => crossingOf(bearings))
  return pairUp(sightings, tracks, (track, sighting, _, r) => fitSighting(track, sighting, time, crossings[r]))
}
