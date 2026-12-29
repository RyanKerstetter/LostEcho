import { addMat, diagonal, invert, type Mat3, mulVec, scaleMat, widest } from '../math/mat3.ts'
import { distance, dot, sub, type Vec3 } from '../math/vec3.ts'
import type { Bearing, Echo, Sighting } from '../sensors/readings.ts'
import { classify } from './classify.ts'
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
function pairUp<R, T>(readings: readonly R[], items: readonly T[], score: (item: T, reading: R) => number | null) {
  const pairs: { r: number; t: number; cost: number }[] = []
  const costs = readings.map(() => new Map<number, number>())
  readings.forEach((reading, r) =>
    items.forEach((item, t) => {
      const cost = score(item, reading)
      if (cost === null) return
      pairs.push({ r, t, cost })
      costs[r].set(t, cost)
    }),
  )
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
  return classify(track).guess !== 'ship' && sinceMeasured(track, time) > RESTS_AFTER_S ? track.seenAt : null
}

/** Seconds since a radar, or two directions that crossed, gave a signal's position. A single direction doesn't count. */
export const sinceMeasured = (track: Track, time: number): number =>
  Math.max(0, time - (track.fix?.time ?? track.lastSeen))

const determinant = ([a, b, c, d, e, f, g, h, i]: Mat3): number =>
  a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)

/** How badly a measured position fits a signal, or null if it can't be the same thing. */
export function fitPosition(track: Track, position: Vec3, uncertainty: Mat3, time: number): number | null {
  const known = whereabouts(track)
  if (!known) return null
  const rest = restingPlace(track, time)
  const spread = rest
    ? addMat(scaleMat(uncertainty, 2), diagonal(RESTING_ERROR_M ** 2))
    : addMat(addMat(known.pp, uncertainty), diagonal(strayed(track, time).metres ** 2))
  const offBy = sub(position, rest ?? known.position)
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

function fitEcho(track: Track, echo: Echo, time: number): number | null {
  const place = fitPosition(track, echo.position, echo.uncertainty, time)
  const speed = fitSpeed(track, echo, time)
  const known = whereabouts(track)
  if (place === null || speed === null || !known) return null
  if (mayBeRock(echo) && classify(track).guess === 'ship' && widest(known.pp).along > PLACE_KNOWN_M) return null
  const size = track.echo ? Math.log(echo.crossSectionM2 / track.echo.crossSectionM2) : 0
  return place + speed + 0.35 * size ** 2
}

/** Finds the signal that each echo of a radar sweep belongs to. */
export function matchEchoes(tracks: readonly Track[], echoes: readonly Echo[], time: number): (Track | null)[] {
  const located = tracks.filter((track) => whereabouts(track) !== null)
  const found = pairUp(echoes, located, (track, echo) => fitEcho(track, echo, time))

  // Signals of which only the direction is known. A rock may well lie in that direction too, so take the echo of something
  // that moves. Without one, take an echo that doesn't move only if there is no other, and the direction is exact enough.
  const directions = tracks.filter((track) => whereabouts(track) === null)
  const spare = (moving: boolean) =>
    echoes.flatMap((echo, i) => (found[i] === null && Math.abs(echo.speedAway) > STILL_MPS === moving ? [i] : []))
  for (const track of directions) {
    const inLine = (moving: boolean) =>
      spare(moving).flatMap((i) => {
        const cost = fitDirections(track, echoes[i].position, time)
        return cost === null ? [] : [{ i, cost }]
      })
    const moving = inLine(true).sort((a, b) => a.cost - b.cost)
    const still = inLine(false)
    const onlyOne = moving.length === 0 && still.length === 1 && track.infrared !== null
    const best = moving[0] ?? (onlyOne ? still[0] : undefined)
    if (best) found[best.i] = track
  }
  return found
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

/** How badly the directions in a sighting fit a signal, or null if it can't be the same thing. */
export function fitSighting(track: Track, { bearings, pattern }: Sighting, time: number): number | null {
  if (bearings.length === 0 || (pattern && cannotBeOne([pattern], track.patterns))) return null
  const known = whereabouts(track)
  if (!known) return fitDirectionOnly(track, bearings, time)
  if (classify(track).guess !== 'ship') return fitCrossing(track, bearings, time)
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
function fitCrossing(track: Track, bearings: Bearing[], time: number): number | null {
  const crossed = triangulate(bearings)
  if (!crossed || widest(crossed.uncertainty).along > PLACE_KNOWN_M) return null
  return fitPosition(track, crossed.position, crossed.uncertainty, time) === null ? null : 0
}

/** Finds the signal that each sighting belongs to, by nothing but its direction. */
export const matchSightings = (
  tracks: readonly Track[],
  sightings: readonly Sighting[],
  time: number,
): (Track | null)[] => pairUp(sightings, tracks, (track, sighting) => fitSighting(track, sighting, time))
