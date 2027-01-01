import { blockingRock, LARGEST_ROCK_M, LARGEST_SURFACE, type Rock, type Rocks, rocksNear } from '../belt.ts'
import { faultMultiplier, performance } from '../components/condition.ts'
import type { Component, TransmitterSpec } from '../components/kinds.ts'
import { directionTo } from '../computer/estimate.ts'
import {
  agePicture,
  currentId,
  findTrack,
  forgetFar,
  forgetRock,
  takeGlimpse,
  takePulse,
  takeSightings,
  takeSweep,
  type TeamPicture,
} from '../computer/picture.ts'
import { viewTrack } from '../computer/target.ts'
import { cigar } from '../math/mat3.ts'
import { unrotate } from '../math/quat.ts'
import { type Rng, shuffle } from '../math/rng.ts'
import { addScaled, distance, dot, normalize, scale, type Vec3 } from '../math/vec3.ts'
import { LOADED_WITHIN_M, OpenBelt, type Slice, turnTo } from '../openBelt.ts'
import { bestOf, componentsOf, dropTarget, isStation, type Ship, type TeamId } from '../ship.ts'
import { infraredSignature } from '../systems/heat.ts'
import { broadcast, BROADCAST_EVERY_S } from './broadcast.ts'
import { bestReceiver } from './receivers.ts'
import {
  beamWidth,
  blendsWithRock,
  echoErrors,
  echoStrength,
  edgesWithinM,
  flicker,
  heardPowerW,
  lockEchoStrength,
  radarRange,
  rockCrossSection,
  rockRadiusFor,
  shipCrossSection,
  smallestRockM,
} from './radar.ts'
import type { Bearing, Echo, PulseEcho, Sighting } from './readings.ts'
import { canSeeRock, canSeeShip, rockVisibleWithin } from './sight.ts'
import { runScans, watchRocks } from './spectrometer.ts'

export interface Battlefield {
  /** The rocks and the prices follow from this number. */
  seed: number
  time: number
  rng: Rng
  ships: Ship[]
  rocks: Rocks
  /** What each team knows, by its number. */
  pictures: Record<TeamId, TeamPicture>
}

/** A radar turns to another part of the far sky this often. */
const SLICE_S = 0.5
/** How often every ship's infrared camera sweeps the sky. */
const LOOK_EVERY_S = 1
/** How often a ship measures where the ships are that it can see. */
const GLIMPSE_EVERY_S = 0.2
/** No rock can be seen from further away than this. */
const ROCKS_SEEN_WITHIN_M = rockVisibleWithin({ radiusM: LARGEST_ROCK_M })
/** Dots are forgotten when every ship of a team is further away than this, and than this many times what its radar reaches. */
const DOTS_LAST_WITHIN_M = 1.2 * LOADED_WITHIN_M
const DOTS_LAST_REACHES = 1.2

/**
 * Runs every sensor on every ship. Only this file and the ones beside it know what is really out there. All they pass on to the
 * computers is what was measured.
 */
export function runSensors(battlefield: Battlefield, dt: number): void {
  const { time } = battlefield
  for (const ship of battlefield.ships) {
    if (ship.destroyed) continue
    for (const radar of componentsOf(ship, 'radar')) {
      if (!radar.state.broadcasting || performance(radar) === 0 || time < radar.state.nextScanS) continue
      radar.state.nextScanS = time + BROADCAST_EVERY_S
      broadcast(battlefield, ship, radar)
    }
    if (!isCrewed(battlefield, ship)) continue
    for (const radar of componentsOf(ship, 'radar')) {
      const { state, spec } = radar
      if (!state.transmitting || performance(radar) === 0) continue
      if (time >= state.nextScanS) {
        state.nextScanS = time + spec.scanSeconds
        if (hasComputer(ship)) sweepNearby(battlefield, ship, radar)
        hearRadar(battlefield, ship, radar)
      }
      const slices = Math.ceil(spec.scanSeconds / SLICE_S)
      const sliceAt = (at: number) => Math.floor(slices * (1 - (state.nextScanS - at) / spec.scanSeconds) + 1e-6)
      const slice = sliceAt(time)
      if (slice !== sliceAt(time - dt) && hasComputer(ship))
        sweepFarAway(battlefield, ship, radar, { from: slice / slices, to: (slice + 1) / slices })
    }
    for (const radar of componentsOf(ship, 'lockRadar')) followTarget(battlefield, ship, radar)
  }
  runScans(battlefield, dt)
  const pictures = Object.values(battlefield.pictures)
  const isTimeFor = (everyS: number) => Math.floor(time / everyS) !== Math.floor((time - dt) / everyS)
  if (isTimeFor(GLIMPSE_EVERY_S)) for (const picture of pictures) lookAround(battlefield, picture)
  if (!isTimeFor(LOOK_EVERY_S)) return
  watchRocks(battlefield)
  for (const picture of pictures) {
    lookForHeat(battlefield, picture)
    chartRocks(battlefield, picture)
    agePicture(picture, time)
    const own = battlefield.ships.filter((ship) => ship.team === picture.team)
    forgetFar(
      picture,
      own.map(({ position }) => position),
      dotsLastWithin(own),
      time,
    )
    for (const ship of battlefield.ships) {
      if (ship.team !== picture.team || ship.destroyed || ship.targetId === null) continue
      if (findTrack(picture, ship.targetId)) ship.targetId = currentId(picture, ship.targetId)
      else dropTarget(ship)
    }
  }
}

/** Whether there is a player for this ship. Without one it does nothing by itself. */
export const isCrewed = ({ pictures }: Pick<Battlefield, 'pictures'>, { team }: Pick<Ship, 'team'>): boolean =>
  team in pictures
/** How far away dots with some echo are still worth remembering, given the radars that these ships have. */
const dotsLastWithin = (ships: readonly Ship[]) => {
  const radars = new Set(ships.flatMap((ship) => componentsOf(ship, 'radar').map(({ spec }) => spec)))
  // How far a radar reaches goes with the fourth root of the echo.
  const farthestM = Math.max(0, ...[...radars].map((radar) => radarRange(radar, 1)))
  return (crossSectionM2: number) =>
    Math.max(DOTS_LAST_WITHIN_M, DOTS_LAST_REACHES * farthestM * crossSectionM2 ** 0.25)
}

/** Everyone who isn't on the same team. */
const enemiesOf = (battlefield: Battlefield, team: TeamId): Ship[] =>
  battlefield.ships.filter((ship) => ship.team !== team)
const othersThan = (team: TeamId, { pictures }: Battlefield): TeamId[] =>
  Object.values(pictures).flatMap((picture) => (picture.team === team ? [] : [picture.team]))

/** Without a working computer, whatever a ship's sensors measure goes to waste. */
const hasComputer = (ship: Ship): boolean => bestOf(ship, 'computer') !== null
const watchersOf = (battlefield: Battlefield, team: TeamId): Ship[] =>
  battlefield.ships.filter((ship) => ship.team === team && !ship.destroyed && hasComputer(ship))

/** One sweep of an active radar: works out the echo from every ship, and from the rocks nearby, if they aren't hidden. */
function sweepNearby(battlefield: Battlefield, ship: Ship, radar: Component<'radar'>): void {
  const { rng, rocks } = battlefield
  const from = ship.position
  const covers = (place: Vec3) => distance(from, place) <= LOADED_WITHIN_M
  sweep(battlefield, ship, radar, covers, (add, addRock) => {
    for (const enemy of enemiesOf(battlefield, ship.team)) {
      const crossSectionM2 = shipCrossSection(enemy, from)
      add({ ...reflect(enemy), crossSectionM2: crossSectionM2 * flicker(rng) }, () =>
        isHidden(battlefield, from, enemy, radar, crossSectionM2),
      )
    }
    // Further away than this there may or may not be rocks, depending on where other players are, so what is there must not show.
    for (const rock of rocksNear(rocks, from, LOADED_WITHIN_M)) if (covers(rock.position)) addRock(rock, rock.position)
  })
}

/**
 * The rocks beyond that, one slice of the sky at a time. There can be thousands, so doing them all at once would hold everyone up.
 * Only the endless belt goes on that far.
 */
function sweepFarAway(battlefield: Battlefield, ship: Ship, radar: Component<'radar'>, slice: Slice): void {
  const { rocks } = battlefield
  if (!(rocks instanceof OpenBelt)) return
  const from = ship.position
  const covers = (place: Vec3) => {
    const turn = turnTo(place.x - from.x, place.z - from.z)
    return turn >= slice.from && turn < slice.to && distance(from, place) > LOADED_WITHIN_M
  }
  const least = (rangeM: number) => smallestRockM(radar.spec, rangeM, performance(radar))
  const reachM = radarRange(radar.spec, rockCrossSection({ radiusM: LARGEST_ROCK_M }))
  sweep(battlefield, ship, radar, covers, (_, addRock) => {
    for (const rock of rocks.distant(from, least, reachM, slice)) {
      // Only what is near enough to be loaded for certain can be in the way.
      addRock(rock, addScaled(from, directionTo(from, rock.position).direction, LOADED_WITHIN_M))
    }
  })
}

/** Adds something to a sweep. `seems` is how many times larger than usual its echo is this time. */
type AddEcho = (thing: Reflector, hidden: () => boolean, seems?: number) => void
/** The same for a rock, which can be seen if nothing is in the way to `clearTo`. */
type AddRock = (rock: Rock, clearTo: Vec3) => void

/** Measures everything that `look` adds, in the part of the sky that this sweep covers, and hands it to the computer. */
function sweep(
  battlefield: Battlefield,
  ship: Ship,
  radar: Component<'radar'>,
  covers: (place: Vec3) => boolean,
  look: (add: AddEcho, addRock: AddRock) => void,
): void {
  const { rng, rocks, time } = battlefield
  const { spec } = radar
  const picture = battlefield.pictures[ship.team]
  const from = ship.position
  const health = performance(radar)
  const echoes: Echo[] = []
  const add: AddEcho = (thing, hidden, seems = 1) => {
    const { direction, range } = directionTo(from, thing.position)
    const strength = echoStrength(spec, range, thing.crossSectionM2) * health
    if (strength < spec.threshold || hidden()) return
    const error = echoErrors(spec, range, strength, thing.sizeM)
    echoes.push({
      position: addScaled(blur(rng, thing.position, error.sideM), direction, rng.normal() * error.rangeM),
      uncertainty: cigar(direction, Math.hypot(error.rangeM, error.sideM), error.sideM),
      direction,
      speedAway: dot(thing.velocity, direction) + rng.normal(),
      crossSectionM2: thing.crossSectionM2 * seems,
      breakingUp: thing.breakingUp,
    })
  }
  const addRock: AddRock = (rock, clearTo) => {
    // The computer knows where the rocks on its chart are, and leaves their echoes out.
    if (picture.chart.has(rock.id)) return
    // The echo of a rock wavers just like that of a ship. If it didn't, a ship that lies still would give itself away.
    add(reflectRock(rock), () => blockingRock(rocks, from, clearTo, rock) !== null, flicker(rng))
  }
  look(add, addRock)
  // In a random order, so that nothing gives away what each one is.
  const reaches = (place: Vec3, crossSectionM2: number) =>
    covers(place) &&
    echoStrength(spec, distance(from, place), crossSectionM2) * health > SURELY_FOUND * spec.threshold &&
    isInView(rocks, from, place, rockRadiusFor(crossSectionM2))
  takeSweep(picture, ship.id, shuffle(echoes, rng), time, reaches)
}

/** The line to a rock ends this far in front of its middle, in times its own size and besides that, so that it isn't in its own way. */
const ENDS_BEFORE = 2 * LARGEST_SURFACE
const ENDS_BEFORE_M = 500

/** Whether nothing is in the way to a place where a rock of some size should be. */
function isInView(rocks: Rocks, from: Vec3, place: Vec3, radiusM: number): boolean {
  const { direction, range } = directionTo(from, place)
  const clearM = Math.min(LOADED_WITHIN_M, range - ENDS_BEFORE * radiusM - ENDS_BEFORE_M)
  return clearM <= 0 || blockingRock(rocks, from, addScaled(from, direction, clearM)) === null
}

/** An echo that should be this many times stronger than it has to be can't have been missed. */
const SURELY_FOUND = 1.5

/** Something that radar bounces off. */
interface Reflector {
  position: Vec3
  velocity: Vec3
  /** How far its echo wanders over it from one look to the next. */
  sizeM: number
  crossSectionM2: number
  breakingUp: boolean
}

const reflect = ({ position, velocity, destroyed, design }: Ship): Omit<Reflector, 'crossSectionM2'> => ({
  position,
  velocity,
  sizeM: design.radiusM / 3,
  breakingUp: destroyed,
})

const reflectRock = (rock: Rock): Reflector => ({
  position: rock.position,
  velocity: { x: 0, y: 0, z: 0 },
  // Its echo always comes from the same face, so it hardly shifts.
  sizeM: rock.radiusM * 0.02,
  crossSectionM2: rockCrossSection(rock),
  breakingUp: false,
})

/** Whether a radar can't make out a ship, because there is a rock in the way or because it blends in with one. */
function isHidden(
  { rocks }: Battlefield,
  from: Vec3,
  target: Ship,
  { spec, ...radar }: Component<'radar'> | Component<'lockRadar'>,
  crossSectionM2: number,
): boolean {
  if (blockingRock(rocks, from, target.position)) return true
  if (distance(from, target.position) < edgesWithinM(spec, performance({ spec, ...radar } as Component))) return false
  const beam = { crossSectionM2, beamRad: beamWidth(spec), resolutionM: spec.rangeResolutionM }
  return blendsWithRock(from, target, rocks, beam)
}

/** Rocks further away than this are left out when a lock radar looks for something in its way. Only the largest one reaches further. */
const LOCKS_WITHIN_M = 300_000

/** One pulse of a lock radar: points its beam at where the ship's target should be, and measures what is in it. */
function followTarget(battlefield: Battlefield, ship: Ship, radar: Component<'lockRadar'>): void {
  const { rng, rocks, time } = battlefield
  const { spec, state } = radar
  if (!state.on || performance(radar) === 0 || time < state.nextPulseS) return
  state.nextPulseS = time + spec.pulseSeconds
  const picture = battlefield.pictures[ship.team]
  const track = findTrack(picture, ship.targetId)
  const aim = track && viewTrack(track, ship, time)?.direction
  if (!track || !aim) return
  const inBeam = Math.cos(track.lock ? spec.beamRad : spec.searchRad)
  hearLockRadar(battlefield, ship, radar, aim, inBeam)
  if (!hasComputer(ship)) return

  const from = ship.position
  const echoes: PulseEcho[] = []
  const add = (thing: Reflector, hidden: () => boolean) => {
    const { direction, range } = directionTo(from, thing.position)
    const strength = lockEchoStrength(spec, range, thing.crossSectionM2) * performance(radar)
    if (dot(aim, direction) < inBeam || strength < spec.threshold || hidden()) return
    const errorM = Math.hypot(spec.rangeErrorM, range * spec.bearingErrorRad * faultMultiplier(radar, 'bearingError'))
    echoes.push({
      position: blur(rng, thing.position, errorM),
      errorM,
      speedAway: dot(thing.velocity, direction) + rng.normal(),
      crossSectionM2: thing.crossSectionM2,
      breakingUp: thing.breakingUp,
    })
  }
  for (const enemy of enemiesOf(battlefield, ship.team)) {
    const crossSectionM2 = shipCrossSection(enemy, from)
    add({ ...reflect(enemy), crossSectionM2 }, () => isHidden(battlefield, from, enemy, radar, crossSectionM2))
  }
  for (const rock of rocksNear(rocks, from, LOCKS_WITHIN_M)) {
    if (picture.chart.has(rock.id)) continue
    add(reflectRock(rock), () => blockingRock(rocks, from, rock.position, rock) !== null)
  }
  if (takePulse(picture, track, echoes, { shipId: ship.id, origin: from, aim }, time)) state.lastEchoS = time
}

/** Only enemies inside the narrow beam of a lock radar hear it. They know then that somebody is aiming at them. */
function hearLockRadar(
  battlefield: Battlefield,
  source: Ship,
  radar: Component<'lockRadar'>,
  aim: Vec3,
  inBeam: number,
): void {
  for (const team of othersThan(source.team, battlefield)) {
    const inside = watchersOf(battlefield, team).filter(
      (enemy) => dot(aim, directionTo(source.position, enemy.position).direction) >= inBeam,
    )
    const bearings = listenTo(battlefield, source, radar.spec, inside)
    for (const { shipId } of bearings) {
      const listener = inside.find((enemy) => enemy.id === shipId)
      if (listener) listener.lockWarningS = battlefield.time
    }
    report(battlefield, team, { bearings, pattern: patternOf(source, radar), breakingUp: false })
  }
}

const blur = (rng: Rng, position: Vec3, errorM: number): Vec3 => ({
  x: position.x + rng.normal() * errorM,
  y: position.y + rng.normal() * errorM,
  z: position.z + rng.normal() * errorM,
})

/** Every enemy of a transmitting ship that has a clear line to it hears the sweep, however weak its echo would be. */
function hearRadar(battlefield: Battlefield, source: Ship, radar: Component<'radar'>): void {
  for (const team of othersThan(source.team, battlefield)) {
    const bearings = listenTo(battlefield, source, radar.spec, watchersOf(battlefield, team))
    report(battlefield, team, { bearings, pattern: patternOf(source, radar), breakingUp: false })
  }
}

/** Every radar has its own rhythm of pulses. Anyone who has heard it before knows it again. */
const patternOf = (ship: Ship, { kind, slot }: Component<'radar'> | Component<'lockRadar'>): string =>
  `${kind}:${ship.id}.${slot}`

function report({ pictures, time }: Battlefield, team: TeamId, sighting: Sighting): void {
  if (sighting.bearings.length > 0) takeSightings(pictures[team], [sighting], time)
}

/** The direction to a transmitter from each of the listeners that can hear it. */
function listenTo(battlefield: Battlefield, source: Ship, transmitter: TransmitterSpec, listeners: Ship[]): Bearing[] {
  const bearings: Bearing[] = []
  for (const listener of listeners) {
    const receiver = bestReceiver(listener)
    if (!receiver) continue
    const { direction, range } = directionTo(listener.position, source.position)
    const strength = heardPowerW(transmitter, range) * performance(receiver)
    if (strength < receiver.spec.sensitivityW) continue
    if (blockingRock(battlefield.rocks, listener.position, source.position)) continue
    const errorRad =
      receiver.spec.bearingErrorRad *
      faultMultiplier(receiver, 'bearingError') *
      (1 + receiver.spec.sensitivityW / strength)
    bearings.push(takeBearing(battlefield, listener, 'radio', direction, errorRad, strength))
  }
  return bearings
}

function lookForHeat(battlefield: Battlefield, picture: TeamPicture): void {
  const watchers = watchersOf(battlefield, picture.team)
  const sightings: Sighting[] = []
  for (const target of enemiesOf(battlefield, picture.team)) {
    const bearings: Bearing[] = []
    for (const watcher of watchers) {
      const camera = bestOf(watcher, 'infrared')
      if (!camera) continue
      const { direction, range } = directionTo(watcher.position, target.position)
      const fromTarget = unrotate(target.orientation, scale(direction, -1))
      const strength = infraredSignature(target, fromTarget) / (4 * Math.PI * range ** 2)
      const threshold = camera.spec.thresholdWPerM2 / performance(camera)
      if (strength < threshold) continue
      if (blockingRock(battlefield.rocks, watcher.position, target.position)) continue
      const errorRad =
        camera.spec.bearingErrorRad * faultMultiplier(camera, 'bearingError') * (1 + (2 * threshold) / strength)
      bearings.push(takeBearing(battlefield, watcher, 'infrared', direction, errorRad, strength))
    }
    if (bearings.length > 0) sightings.push({ bearings, pattern: null, breakingUp: target.destroyed })
  }
  takeSightings(picture, shuffle(sightings, battlefield.rng), battlefield.time)
}

function takeBearing(
  { rng, time }: Battlefield,
  observer: Ship,
  sensor: Bearing['sensor'],
  direction: Vec3,
  errorRad: number,
  strength: number,
): Bearing {
  return {
    shipId: observer.id,
    sensor,
    time,
    origin: observer.position,
    direction: normalize(blur(rng, direction, errorRad)),
    errorRad,
    strength,
  }
}

/** Measures where each enemy ship is that somebody can see. */
function lookAround(battlefield: Battlefield, picture: TeamPicture): void {
  const { rng, rocks, time } = battlefield
  const watchers = watchersOf(battlefield, picture.team)
  picture.inSight.clear()
  for (const enemy of enemiesOf(battlefield, picture.team)) {
    const ranges = watchers
      .filter((watcher) => canSeeShip(watcher.position, enemy, rocks))
      .map((watcher) => distance(watcher.position, enemy.position))
    if (ranges.length === 0) continue
    const errorM = Math.max(0.5, Math.min(...ranges) * 0.0005)
    const station = isStation(enemy)
    const glimpse = { position: blur(rng, enemy.position, errorM), errorM, station, breakingUp: enemy.destroyed }
    if (station) picture.stations.add(enemy.id)
    picture.inSight.set(enemy.id, takeGlimpse(picture, glimpse, time).id)
  }
}

/** Writes down every rock that a ship is near enough to see. */
function chartRocks(battlefield: Battlefield, picture: TeamPicture): void {
  const { rocks } = battlefield
  const { chart } = picture
  for (const { position } of watchersOf(battlefield, picture.team)) {
    for (const rock of rocksNear(rocks, position, ROCKS_SEEN_WITHIN_M)) {
      const known = chart.get(rock.id)
      if ((known && looksTheSame(rock, known)) || !canSeeRock(position, rock, rocks)) continue
      chart.see(rock)
      if (!known) forgetRock(picture, rock.position, rock.radiusM)
    }
  }
}

/** Charts from older versions of the game may have a rock down as smaller than it is, or not say what class it is. */
const looksTheSame = (rock: Rock, known: Rock): boolean =>
  rock.class === known.class && Math.abs(rock.radiusM - known.radiusM) < 0.001 * rock.radiusM
