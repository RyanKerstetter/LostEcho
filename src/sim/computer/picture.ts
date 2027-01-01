import { diagonal, trace, widest } from '../math/mat3.ts'
import { distance, dot, sub, type Vec3, ZERO } from '../math/vec3.ts'
import type { Bearing, Echo, Glimpse, PulseEcho, Sighting } from '../sensors/readings.ts'
import type { TeamId } from '../ship.ts'
import type { Market } from '../trade/market.ts'
import { Chart } from './chart.ts'
import { classify, guessOf, isMoving } from './classify.ts'
import {
  advance,
  allowForHiddenBurn,
  directionTo,
  type Estimate,
  HARDEST_BURN_MPS2,
  measureDirection,
  measurePosition,
  measureSpeedAlong,
  startEstimate,
  triangulate,
} from './estimate.ts'
import { average, type Course, measureCourse, type SpeedAway, startCourse } from './course.ts'
import { advanceLock, isSteady, type LockEstimate } from './lock.ts'
import {
  cannotBeOne,
  DRIFT_RAD_PER_S,
  fitDirections,
  fitPosition,
  fitSighting,
  fitSpeed,
  LAG_M,
  matchEchoes,
  matchSightings,
  pointsAt,
  sinceMeasured,
  whereabouts,
} from './matching.ts'

/** Where something is thought to be. */
export interface Fix {
  /** The moment that the position and velocity are for. */
  at: number
  position: Vec3
  velocity: Vec3
  /** Only a radar lock measures this. */
  acceleration: Vec3 | null
  /** Typical error along the direction it is least sure about. */
  errorM: number
  errorAxis: Vec3
  /** Typical error in the other directions. */
  errorAcrossM: number
  velocityErrorMps: number
  /** The last time a radar echo or two crossing directions pinned it down. */
  time: number
}

/** A signal: something the computer thinks is one thing, and everything that was measured about it. */
export interface Track {
  id: string
  /** What the player sees, such as 'S04'. Only what looks like a ship gets one, because there are hundreds of rocks. */
  name: string | null
  firstSeen: number
  /** Since when it has been taken for a ship. */
  shipSince: number | null
  /** The last time any sensor noticed it, and where it was then. */
  lastSeen: number
  seenAt: Vec3 | null
  bearings: Bearing[]
  fix: Fix | null
  estimate: Estimate | null
  /** What lock radars pointing at it have measured. Every ship on the team can use it. */
  lock: Lock | null
  /** The ways it may be moving, for as long as a lock radar or somebody's eyes measure it. Guns are aimed by this. */
  course: Course | null
  /** Seen to be a dead ship. */
  wrecked: boolean
  /** It has moved at some time, or been seen from near by. */
  moved: boolean
  seen: boolean
  /** Seen to be a station, which never moves. */
  station: boolean
  /** The bulletin that it sends out, if one was heard. */
  bulletinId: number | null
  /** The size of its echo, and the typical error of that. */
  echo: { crossSectionM2: number; errorM2: number; speedAway: number; time: number } | null
  /** The ship whose radar found it last, and how many sweeps of that radar have come back without it since. */
  sweeps: { shipId: number; missed: number } | null
  radio: { strengthW: number; time: number } | null
  infrared: { strengthWPerM2: number; time: number } | null
  /** The patterns of its radars, as far as they have been heard. */
  patterns: Set<string>
  /** While only its direction is known: the dots that it may be, and how much speaks for each. */
  suspects: Map<string, number>
  /** Signals that were noticed at the same moment as this one, so that they can't be the same thing. */
  apart: Set<Track>
}

export interface Lock {
  estimate: LockEstimate
  /** It has been good enough to shoot by. A target that dodges makes it worse for a while, but the guns keep following. */
  settled: boolean
  /** When each ship's lock radar last got an echo from it. */
  echoes: Map<number, number>
}

/** What a station, or a ship, tells everyone who can hear it. */
export interface Bulletin {
  /** The number of the ship. For one that was heard before the server started, it is below zero. */
  id: number
  name: string
  station: boolean
  position: Vec3
  radiusM: number
  /** What it buys and sells. */
  market: Market | null
  /** When it was sent. */
  time: number
}

/** Everything one team knows. All its ships share it. */
export interface TeamPicture {
  team: TeamId
  /** The signals that are being followed, by their id. */
  tracks: Map<string, Track>
  /** Every radar pattern heard so far, and the signal it belongs to, even if that has been forgotten since. */
  patterns: Map<string, Pick<Track, 'id' | 'name'>>
  /** Signals that turned out to be the same thing as another: the old id, and the id to use from now on. */
  joined: Map<string, string>
  /** Rocks a ship has been close enough to see clearly. */
  chart: Chart
  /** The signal of each enemy ship that somebody can see right now, by the ship's own id. It never leaves the server. */
  inSight: Map<number, string>
  /** The ids of other stations that somebody has seen or heard from, so that the autopilot can keep clear of them. */
  stations: Set<number>
  /** The latest bulletin of everyone who was ever heard, by its id. */
  bulletins: Map<number, Bulletin>
  signalCount: number
  nameCount: number
}

/** How much one echo is off from the usual size, as a share of that, squared: the same for ships and rocks. */
const ECHO_WAVERS = 0.5
/**
 * How much the usual size can change from one echo to the next, by the same measure. Ships turn, and show another side. This makes
 * the newest echo count for a fifth, and for a rock about a twentieth.
 */
const SHIP_TURNS = 0.025
const ROCK_TURNS = 0.0015
/** A direction is forgotten after this long. */
const BEARING_LASTS_S = 8
/** Directions this close in time are treated as simultaneous when crossing them. */
const CROSS_WITHIN_S = 2.5
const FIX_LASTS_S = 90
/** A lock is broken after this long without an echo. */
const LOCK_LASTS_S = 1.5
/** A ship that nobody has noticed for this long is lost. */
const LOST_AFTER_S = 5
/** A target that isn't being pinned down could be speeding up by about this much. */
const POSSIBLE_THRUST_MPS2 = 5
const WORST_USEFUL_ERROR_M = 12_000
/** A ship that gives off heat is probably burning about this hard. One that only sends radar may be. */
const BURNING_MPS2 = 8
const MAYBE_BURNING_MPS2 = 2
/** A new ship gets its name once it has been followed for this long. Until then it may turn out to be one that is known. */
const NAMED_AFTER_S = 3
/** A ship that a radar would have found again within this time, if it had been where it was thought to be. */
const MISSED_AFTER_S = 2.5
/** After a pause this long, a ship could be doing something else than it was. */
const PAUSE_S = 3
/** A dot that a radar misses this many times in a row isn't there any more. */
const GONE_AFTER_SWEEPS = 3
/** A signal that wasn't noticed for this long has gone quiet: it missed at least one look round. */
const QUIET_AFTER_S = 1.5
/** Two ships in one place would be noticed together within this time. */
const TOGETHER_FOR_S = 6
/** How far off a direction may be to count as the same, squared, in units of its error. */
const SAME_DIRECTION = 5
/** Two signals this near each other may be one thing, if one of them has just gone quiet. */
const SAME_PLACE_M = 600

export const createPicture = (team: TeamId): TeamPicture => ({
  team,
  tracks: new Map(),
  patterns: new Map(),
  joined: new Map(),
  chart: new Chart(),
  inSight: new Map(),
  stations: new Set(),
  bulletins: new Map(),
  signalCount: 0,
  nameCount: 0,
})

/** Finds a signal by its id, also if it has been joined to another since. */
export function findTrack(picture: TeamPicture, id: string | null): Track | null {
  return id === null ? null : (picture.tracks.get(currentId(picture, id)) ?? null)
}

export function currentId(picture: TeamPicture, id: string): string {
  let current = id
  for (let next = picture.joined.get(current); next; next = picture.joined.get(current)) current = next
  return current
}

/** Whether a ship has gone out of sight. The computer can only guess where it is by now. */
export const isLost = (track: Track, time: number): boolean =>
  track.fix !== null && !track.station && time - track.lastSeen > LOST_AFTER_S && guessOf(track) === 'ship'

const isRock = (track: Track): boolean => guessOf(track) === 'rock'
/** What stays where it is doesn't get lost while nobody looks. */
const staysPut = (track: Track): boolean => track.station || isRock(track)

function addTrack(picture: TeamPicture, time: number, known?: Pick<Track, 'id' | 'name'>): Track {
  const track: Track = {
    id: known?.id ?? `t${++picture.signalCount}`,
    name: known?.name ?? null,
    firstSeen: time,
    shipSince: null,
    lastSeen: time,
    seenAt: null,
    bearings: [],
    fix: null,
    estimate: null,
    lock: null,
    course: null,
    wrecked: false,
    moved: false,
    seen: false,
    station: false,
    bulletinId: null,
    echo: null,
    sweeps: null,
    radio: null,
    infrared: null,
    patterns: new Set(),
    suspects: new Map(),
    apart: new Set(),
  }
  picture.tracks.set(track.id, track)
  return track
}

/**
 * Takes in every echo of one sweep of a ship's radar. `reaches` says whether that radar is good enough to find something of a
 * certain size in a certain place. A dot that is out of its reach stays where it was.
 */
export function takeSweep(
  picture: TeamPicture,
  shipId: number,
  echoes: readonly Echo[],
  time: number,
  reaches: (place: Vec3, crossSectionM2: number) => boolean = () => true,
): void {
  const tracks = moveOnTo(picture, time, true)
  const found = matchEchoes(tracks, echoes, time)
  const measured = echoes.map((echo, i) => {
    const track = found[i] ?? addTrack(picture, time)
    const since = sinceMeasured(track, time)
    // However slowly this radar turns: if it found this on its last turn too, then nobody has lost sight of it.
    const isFollowed = track.sweeps?.shipId === shipId && track.sweeps.missed === 0
    if (!isRock(track) && !isFollowed) allowForPause(track, time)
    if (track.estimate) measurePosition(track.estimate, echo.position, echo.uncertainty, since)
    else track.estimate = startEstimate(echo.position, echo.uncertainty, time)
    measureSpeedAlong(track.estimate, echo.direction, echo.speedAway, 1, since)
    noteEcho(track, echo, time)
    track.sweeps = { shipId, missed: 0 }
    settle(track, time, true)
    return track
  })
  identify(picture, measured, time)
  for (const track of tracks) {
    if (track.sweeps?.shipId !== shipId || !track.echo || track.echo.time === time) continue
    if (track.seenAt && !reaches(track.seenAt, track.echo.crossSectionM2)) continue
    track.sweeps.missed++
    if (track.sweeps.missed >= GONE_AFTER_SWEEPS && guessOf(track) !== 'ship') picture.tracks.delete(track.id)
  }
}

/** Nobody knows what a ship did while nothing noticed it. */
function allowForPause(track: Track, time: number): void {
  const pause = time - track.lastSeen
  if (track.estimate && pause > PAUSE_S) allowForHiddenBurn(track.estimate, pause)
}

function noteEcho(track: Track, { crossSectionM2, speedAway, breakingUp }: Echo | PulseEcho, time: number): void {
  const before = track.echo?.crossSectionM2 ?? crossSectionM2
  // All shares of the size itself, squared.
  const spread = track.echo ? (track.echo.errorM2 / before) ** 2 + (isRock(track) ? ROCK_TURNS : SHIP_TURNS) : Infinity
  const weight = track.echo ? spread / (spread + ECHO_WAVERS) : 1
  const size = before + (crossSectionM2 - before) * weight
  track.echo = { crossSectionM2: size, errorM2: size * Math.sqrt(weight * ECHO_WAVERS), speedAway, time }
  track.wrecked ||= breakingUp
}

/** Takes in what was heard, or seen as heat, at one moment. */
export function takeSightings(picture: TeamPicture, sightings: readonly Sighting[], time: number): void {
  if (sightings.length === 0) return
  const tracks = moveOnTo(picture, time)
  for (const sighting of sightings) unlinkIfWrong(picture, sighting, time)
  const known = sightings.map(({ pattern }) => (pattern && picture.patterns.get(pattern)) || null)
  const guesses = matchSightings(
    tracks,
    sightings.map((sighting, i) => (known[i] ? { ...sighting, bearings: [] } : sighting)),
    time,
  )
  const measured = sightings.map((sighting, i) => {
    const { pattern } = sighting
    const by = known[i]
    const track = (by ? picture.tracks.get(by.id) : guesses[i]) ?? addTrack(picture, time, by ?? undefined)
    if (pattern) {
      track.patterns.add(pattern)
      picture.patterns.set(pattern, track)
    }
    takeSighting(track, sighting, time)
    return findOnRadar(picture, track, time)
  })
  identify(picture, measured, time)
}

/** A ship that keeps still looks like a rock on radar. Its heat gives it away, once it is clear which of the dots that comes from. */
function findOnRadar(picture: TeamPicture, track: Track, time: number): Track {
  if (track.estimate || track.infrared?.time !== time) return track
  const hot = track.bearings.filter((bearing) => bearing.sensor === 'infrared' && bearing.time === time)
  const dot = pointsAt(track, hot, picture.tracks.values())
  if (!dot) return track
  dot.shipSince = track.shipSince
  join(picture, dot, track)
  return dot
}

/** Without any heat for this long, what gave off some was something else, further away in the same direction. */
const COLD_AFTER_S = 6

/** Goes back to taking a dot for a rock if all that spoke against it was some heat, which has gone while the dot is still there. */
function dropIfCold(track: Track, time: number): void {
  const { evidence } = classify(track)
  if (!track.infrared || evidence.radar || evidence.moved || evidence.seen || track.lock || track.wrecked) return
  if (!track.echo || track.echo.time - track.infrared.time < COLD_AFTER_S || time - track.echo.time > PAUSE_S) return
  track.infrared = null
  track.name = null
  track.shipSince = null
}

/**
 * A radar may have been put down to the wrong ship, when two were close together or badly known. If it is heard from somewhere
 * else while that ship is being followed by other means, then it isn't on that ship.
 */
function unlinkIfWrong(picture: TeamPicture, sighting: Sighting, time: number): void {
  const { pattern } = sighting
  const track = pattern && picture.tracks.get(picture.patterns.get(pattern)?.id ?? '')
  if (!track || !track.fix || time - track.lastSeen > LOST_AFTER_S) return
  const followed = track.lastSeen > (track.radio?.time ?? -Infinity)
  if (!followed || fitSighting(track, sighting, time) !== null) return
  picture.patterns.delete(pattern)
  track.patterns.delete(pattern)
  if (track.patterns.size === 0) track.radio = null
}

function takeSighting(track: Track, { bearings, pattern, breakingUp }: Sighting, time: number): void {
  const since = time - track.lastSeen
  allowForPause(track, time)
  const old = track.bearings
  track.bearings = [
    ...old.filter((a) => !bearings.some((b) => a.shipId === b.shipId && a.sensor === b.sensor)),
    ...bearings,
  ]
  for (const { sensor, strength } of bearings) {
    if (sensor === 'radio') track.radio = { strengthW: strength, time }
    else track.infrared = { strengthWPerM2: strength, time }
  }
  track.wrecked ||= breakingUp

  // Its radar pattern says for certain who this is. If it isn't where it was thought to be, then that was wrong.
  if (pattern && track.estimate && fitSighting(track, { bearings, pattern, breakingUp }, time) === null) {
    track.estimate = null
    track.lock = track.course = null
    track.bearings = bearings
  }
  const recent = track.bearings.filter((bearing) => time - bearing.time <= CROSS_WITHIN_S)
  const crossed = triangulate(sharpestPerShip(recent).map((bearing) => allowForDrift(bearing, time)))
  if (track.estimate) for (const bearing of bearings) measureDirection(track.estimate, bearing, since)
  else if (crossed) track.estimate = startEstimate(crossed.position, crossed.uncertainty, time)
  if (track.estimate) {
    const burning = track.infrared && time - track.infrared.time < PAUSE_S ? BURNING_MPS2 : MAYBE_BURNING_MPS2
    track.estimate.burning = Math.max(track.estimate.burning, burning)
  }
  settle(track, time, crossed !== null && track.estimate !== null)
}

/** A direction that was measured a moment ago is a little off by now. */
const allowForDrift = (bearing: Bearing, time: number): Bearing => ({
  ...bearing,
  errorRad: Math.hypot(bearing.errorRad, DRIFT_RAD_PER_S * (time - bearing.time)),
})

/** One line of sight per ship: whichever of its sensors is most exact. */
function sharpestPerShip(bearings: Bearing[]): Bearing[] {
  const best = new Map<number, Bearing>()
  for (const bearing of bearings) {
    const other = best.get(bearing.shipId)
    if (!other || bearing.errorRad < other.errorRad) best.set(bearing.shipId, bearing)
  }
  return [...best.values()]
}

/** Takes in what a ship can see with its own eyes, and gives the signal that it belongs to. */
export function takeGlimpse(
  picture: TeamPicture,
  { position, errorM, breakingUp, station = false }: Glimpse,
  time: number,
): Track {
  const tracks = moveOnTo(picture, time)
  const uncertainty = diagonal(errorM ** 2)
  let best: Track | null = null
  let lowest = Infinity
  for (const track of tracks) {
    // Prefer one that is already known to be a ship over a dot that happens to lie as near.
    const isShip = guessOf(track) === 'ship' ? 0 : 6
    const cost = whereabouts(track)
      ? fitPosition(track, position, uncertainty, time)
      : (fitDirections(track, position, time) ?? Infinity) + 40
    if (cost !== null && cost + isShip < lowest) [best, lowest] = [track, cost + isShip]
  }
  const track = best ?? addTrack(picture, time)
  allowForPause(track, time)
  if (track.estimate) measurePosition(track.estimate, position, uncertainty, sinceMeasured(track, time))
  else track.estimate = startEstimate(position, uncertainty, time)
  follow(track, position, errorM, time)
  if (track.lock) track.lock.estimate = average(track.course!.guesses)
  track.seen = true
  track.station = station
  track.wrecked ||= breakingUp
  settle(track, time, true)
  identify(picture, [track], time)
  return track
}

/** Takes in an exact position, from a lock radar or from somebody's eyes. */
function follow(track: Track, position: Vec3, errorM: number, time: number, speed: SpeedAway | null = null): void {
  if (track.course) return measureCourse(track.course, position, errorM, time, speed)
  const { fix } = track
  track.course = startCourse(position, errorM, time, fix && { velocity: fix.velocity, errorMps: fix.velocityErrorMps })
}

/** Two stations are never this near each other. */
const ONE_STATION_M = 500

/** Writes down what somebody broadcasts. It also tells for certain where they are. */
export function takeBulletin(picture: TeamPicture, bulletin: Bulletin, time: number): void {
  const { id, station, position } = bulletin
  for (const other of picture.bulletins.values())
    if (other.id !== id && other.station && distance(other.position, position) < ONE_STATION_M)
      picture.bulletins.delete(other.id)
  picture.bulletins.set(id, bulletin)
  if (station) picture.stations.add(id)
  takeGlimpse(picture, { position, station, errorM: 5, breakingUp: false }, time).bulletinId = id
}

/**
 * Takes in the echoes of one pulse of a lock radar that points at a signal. The radar can't tell which of them is its target,
 * so the computer picks the one that fits best. Returns whether there was one.
 */
export function takePulse(
  picture: TeamPicture,
  track: Track,
  echoes: readonly PulseEcho[],
  observer: { shipId: number; origin: Vec3; aim: Vec3 },
  time: number,
): boolean {
  moveOnTo(picture, time)
  const echo = pickTarget(track, echoes, observer, time)
  if (!echo) return false
  const { direction } = directionTo(observer.origin, echo.position)
  follow(track, echo.position, echo.errorM, time, { direction, speedAway: echo.speedAway })
  const estimate = average(track.course!.guesses)
  if (track.lock) track.lock.estimate = estimate
  else track.lock = { estimate, settled: false, echoes: new Map() }
  track.lock.settled ||= isSteady(estimate)
  track.lock.echoes.set(observer.shipId, time)
  noteEcho(track, echo, time)
  settle(track, time, true)
  identify(picture, [track], time)
  return true
}

function pickTarget(
  track: Track,
  echoes: readonly PulseEcho[],
  { origin, aim }: { origin: Vec3; aim: Vec3 },
  time: number,
): PulseEcho | null {
  let best: PulseEcho | null = null
  let lowest = Infinity
  for (const echo of echoes) {
    const { direction } = directionTo(origin, echo.position)
    // Where it should be, or if only its direction is known, how near to that direction it is.
    const place = whereabouts(track)
      ? fitPosition(track, echo.position, diagonal(echo.errorM ** 2), time)
      : 30 * distance(direction, aim)
    const speed = whereabouts(track) ? fitSpeed(track, { ...echo, direction }, time) : 0
    const cost = place === null || speed === null ? null : place + speed
    // A ship that moves is a better guess than something that keeps still, and might be a rock.
    const still = Math.abs(echo.speedAway) < 4 && !track.lock && !isRock(track) ? 4 : 0
    if (cost !== null && cost + still < lowest) [best, lowest] = [echo, cost + still]
  }
  return best
}

/** Ends a lock that has gone too long without an echo. The slower tracking carries on from what the lock knew. */
function dropOldLock(track: Track, time: number): void {
  if (!track.lock) return
  const { estimate, echoes } = track.lock
  for (const [shipId, heardAt] of echoes) if (time - heardAt > LOCK_LASTS_S) echoes.delete(shipId)
  if (echoes.size > 0) return
  track.lock = null
  const { position, velocity, spread } = estimate
  track.estimate = {
    ...startEstimate(position, diagonal(spread.pp), estimate.time),
    velocity,
    pv: diagonal(spread.pv),
    vv: diagonal(spread.vv),
  }
}

/** Works out where every signal should be by now. Rocks stay where they are, so they can wait until a radar finds them again. */
function moveOnTo(picture: TeamPicture, time: number, rocksToo = false): Track[] {
  const tracks = [...picture.tracks.values()]
  for (const track of tracks) {
    if (!track.lock && (track.station || (!rocksToo && isRock(track)))) continue
    if (track.estimate) advance(track.estimate, time)
    if (track.lock) advanceLock(track.lock.estimate, time)
  }
  return tracks
}

/** What always has to be done after a signal has been measured. */
function settle(track: Track, time: number, pinnedDown: boolean): void {
  if (track.estimate && !track.moved) track.moved = isMoving(track.estimate, track.lock ? null : track.echo)
  track.lastSeen = time
  refreshFix(track, time, pinnedDown ? time : (track.fix?.time ?? -Infinity))
  track.seenAt = track.fix?.position ?? null
}

/** Works out which ships were noticed at one moment: whether they are ones that are known already, and what to call them. */
function identify(picture: TeamPicture, noticed: readonly Track[], time: number): void {
  const ships = noticed.filter((track) => guessOf(track) === 'ship')
  for (const track of ships) for (const other of ships) if (other !== track) track.apart.add(other)
  for (const track of ships) {
    joinTwins(picture, track, time)
    if (!picture.tracks.has(track.id)) continue
    track.shipSince ??= time
    if (track.name || time - track.shipSince < NAMED_AFTER_S) continue
    const known = findKnown(picture, track, time)
    if (known) join(picture, track, known)
    track.name ??= `S${String(++picture.nameCount).padStart(2, '0')}`
  }
}

/**
 * A ship that nobody knew of may be one that has gone quiet, if that could have come here by now, or one of which only the
 * direction was known, if this is where it points. If another ship fits that one better, it isn't this one.
 */
function findKnown(picture: TeamPicture, track: Track, time: number): Track | null {
  const ships = [...picture.tracks.values()].filter((other) => guessOf(other) === 'ship')
  let best: Track | null = null
  let least = 1
  for (const before of ships) {
    if (before === track || before.lock || (before.fix && time - before.lastSeen < MISSED_AFTER_S)) continue
    const share = shareOfReach(track, before, time)
    if (share >= least) continue
    if (ships.some((other) => other !== before && other !== track && shareOfReach(other, before, time) < share))
      continue
    best = before
    least = share
  }
  return best
}

/** How far a ship is from where another was known to be, as a share of how far that one could be from there by now. */
function shareOfReach(track: Track, before: Track, time: number): number {
  if (!track.fix || mustBeTwo(track, before)) return Infinity
  const { position } = track.fix
  if (!before.fix) return (fitDirections(before, position, time) ?? Infinity) / SAME_DIRECTION
  const { errorM, errorAcrossM, errorAxis } = before.fix
  const offset = sub(position, before.fix.position)
  const along = dot(offset, errorAxis)
  const across = Math.sqrt(Math.max(0, dot(offset, offset) - along ** 2))
  const moved = 0.5 * HARDEST_BURN_MPS2 * (time - before.lastSeen) ** 2
  return Math.hypot(along / (3 * errorM + moved), across / (3 * errorAcrossM + moved))
}

/**
 * One ship may have been noticed as two signals: first by its heat, from one direction, and then by radar. They are taken to be
 * the same as soon as one of them goes quiet just where the other one is, or when both have been in the same place for a while
 * and were never noticed at the same moment. The older name stays.
 */
function joinTwins(picture: TeamPicture, track: Track, time: number): void {
  if (!track.fix) return
  const { position } = track.fix
  for (const other of picture.tracks.values()) {
    if (other === track || mustBeTwo(track, other) || guessOf(other) !== 'ship') continue
    const isQuiet = !other.lock && !other.seen && time - other.lastSeen >= QUIET_AFTER_S
    if (!isQuiet && !areTogether(track, other, time)) continue
    const fits = other.fix
      ? distance(other.fix.position, position) < Math.min(SAME_PLACE_M, 3 * other.fix.errorM + 100)
      : (fitDirections(other, position, time) ?? Infinity) < SAME_DIRECTION
    if (!fits) continue
    // Go on with the one that is known best.
    if (other.lock && !track.lock) {
      join(picture, other, track)
      return
    }
    join(picture, track, other)
  }
}

/** Whether two ships have been in one place for so long that they would have been noticed together, if there were two. */
function areTogether(a: Track, b: Track, time: number): boolean {
  const since = Math.max(a.shipSince ?? time, b.shipSince ?? time)
  if (!a.fix || time - since < TOGETHER_FOR_S || a.wrecked !== b.wrecked) return false
  if (!b.fix) return (fitDirections(b, a.fix.position, time) ?? Infinity) < SAME_DIRECTION
  return distance(a.fix.position, b.fix.position) < 2 * (a.fix.errorM + b.fix.errorM) + LAG_M
}

/** Whether a signal can't be another that was known before. A wreck never flies again. */
const mustBeTwo = (track: Track, before: Track): boolean =>
  track.apart.has(before) || cannotBeOne(track.patterns, before.patterns) || (before.wrecked && !track.wrecked)

/** Makes one signal of two. It goes on as the newer measurements say, under the older name. */
function join(picture: TeamPicture, track: Track, other: Track): void {
  picture.tracks.delete(other.id)
  for (const pattern of other.patterns) track.patterns.add(pattern)
  for (const third of other.apart) {
    track.apart.add(third)
    third.apart.add(track)
    third.apart.delete(other)
  }
  track.radio ??= other.radio
  track.infrared ??= other.infrared
  track.station ||= other.station
  track.bulletinId ??= other.bulletinId
  if (other.firstSeen < track.firstSeen) {
    picture.tracks.delete(track.id)
    picture.joined.set(track.id, other.id)
    track.id = other.id
    track.name = other.name ?? track.name
    track.firstSeen = other.firstSeen
    picture.tracks.set(track.id, track)
  } else {
    picture.joined.set(other.id, track.id)
    track.name ??= other.name
  }
  for (const pattern of track.patterns) picture.patterns.set(pattern, track)
}

function refreshFix(track: Track, time: number, pinnedDownAt: number): void {
  const { estimate, lock } = track
  if (lock) {
    const { position, velocity, acceleration, spread } = lock.estimate
    const errorM = Math.sqrt(spread.pp)
    track.fix = {
      at: time,
      position,
      velocity,
      acceleration,
      errorM,
      errorAxis: { x: 1, y: 0, z: 0 },
      errorAcrossM: errorM,
      velocityErrorMps: Math.sqrt(spread.vv),
      time: pinnedDownAt,
    }
    return
  }
  if (!estimate) {
    track.fix = null
    return
  }
  const { axis, along, across } = widest(estimate.pp)
  const unseenFor = Math.max(0, time - pinnedDownAt - 3)
  const mayHaveMoved = staysPut(track) ? 0 : 0.5 * POSSIBLE_THRUST_MPS2 * unseenFor ** 2
  track.fix = {
    at: estimate.time,
    position: estimate.position,
    velocity: track.station ? ZERO : estimate.velocity,
    acceleration: null,
    errorM: along + mayHaveMoved,
    errorAxis: axis,
    errorAcrossM: across + mayHaveMoved,
    velocityErrorMps: Math.sqrt(trace(estimate.vv) / 3),
    time: pinnedDownAt,
  }
}

/** Lets old news fade: positions spread out, directions expire, and signals nobody has noticed for a while are dropped. */
export function agePicture(picture: TeamPicture, time: number): void {
  moveOnTo(picture, time)
  for (const [id, track] of picture.tracks) {
    track.bearings = track.bearings.filter((bearing) => time - bearing.time <= BEARING_LASTS_S)
    dropOldLock(track, time)
    if (track.course && time - track.course.guesses[0].estimate.time > LOCK_LASTS_S) track.course = null
    dropIfCold(track, time)
    if (track.lock) {
      refreshFix(track, time, track.fix?.time ?? time)
    } else if (track.estimate && !staysPut(track)) {
      refreshFix(track, time, track.fix?.time ?? time)
      if (track.fix && (track.fix.errorM > WORST_USEFUL_ERROR_M || time - track.fix.time > FIX_LASTS_S)) {
        track.estimate = null
        track.fix = null
      }
    }
    if (!track.fix && track.bearings.length === 0) picture.tracks.delete(id)
  }
}

/** Every radar has had several turns to find something again within this time. */
const STILL_FOUND_S = 30

/** Drops the signal of a rock that a ship can now see for what it is. */
export function forgetRock(picture: TeamPicture, position: Vec3, radiusM: number): void {
  for (const [id, track] of picture.tracks) {
    if (
      track.fix &&
      guessOf(track) !== 'ship' &&
      distance(track.fix.position, position) < radiusM + 2 * track.fix.errorM + 50
    ) {
      picture.tracks.delete(id)
    }
  }
}

/**
 * Drops every signal that is too far from all of these places, unless it is a ship or says itself where it is. How far that is
 * depends on the size of its echo.
 */
export function forgetFar(
  picture: TeamPicture,
  places: readonly Vec3[],
  lastsWithinM: (crossSectionM2: number) => number,
  time: number,
): void {
  for (const [id, { fix, echo, wrecked, name, bulletinId }] of picture.tracks) {
    if (!fix || ((name || bulletinId !== null) && !wrecked)) continue
    // A weak echo often looks smaller than it is. As long as a radar finds it, it isn't too far away for that.
    if (echo && time - echo.time < STILL_FOUND_S) continue
    const fartherThanM = lastsWithinM(echo?.crossSectionM2 ?? 0)
    if (places.every((place) => distance(place, fix.position) > fartherThanM)) picture.tracks.delete(id)
  }
}
