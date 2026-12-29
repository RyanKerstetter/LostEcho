import { blockingRock, type Rock } from '../belt.ts'
import { faultMultiplier, performance } from '../components/condition.ts'
import type { Component, TransmitterSpec } from '../components/kinds.ts'
import { directionTo } from '../computer/estimate.ts'
import {
  agePicture,
  currentId,
  findTrack,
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
import { bestOf, componentsOf, dropTarget, type Ship } from '../ship.ts'
import { infraredSignature } from '../systems/heat.ts'
import {
  beamWidth,
  blendsWithRock,
  echoStrength,
  edgesWithinM,
  flicker,
  heardPowerW,
  lockEchoStrength,
  rockCrossSection,
  shipCrossSection,
} from './radar.ts'
import type { Bearing, Echo, PulseEcho, Sighting } from './readings.ts'
import { canSeeShip, rockVisibleWithin } from './sight.ts'

export interface Battlefield {
  time: number
  rng: Rng
  ships: Ship[]
  rocks: Rock[]
  pictures: [TeamPicture, TeamPicture]
}

/** How often every ship's infrared camera sweeps the sky. */
const LOOK_EVERY_S = 1
/** How often a ship measures where the ships are that it can see. */
const GLIMPSE_EVERY_S = 0.2

/**
 * Runs every sensor on every ship. Only this file and the ones beside it know what is really out there. All they pass on to the
 * computers is what was measured.
 */
export function runSensors(battlefield: Battlefield, dt: number): void {
  const { time } = battlefield
  for (const ship of battlefield.ships) {
    if (ship.destroyed) continue
    for (const radar of componentsOf(ship, 'radar')) {
      if (!radar.state.transmitting || performance(radar) === 0 || time < radar.state.nextScanS) continue
      radar.state.nextScanS = time + radar.spec.scanSeconds
      if (hasComputer(ship)) sweep(battlefield, ship, radar)
      hearRadar(battlefield, ship, radar)
    }
    for (const radar of componentsOf(ship, 'lockRadar')) followTarget(battlefield, ship, radar)
  }
  const isTimeFor = (everyS: number) => Math.floor(time / everyS) !== Math.floor((time - dt) / everyS)
  if (isTimeFor(GLIMPSE_EVERY_S)) for (const picture of battlefield.pictures) lookAround(battlefield, picture)
  if (!isTimeFor(LOOK_EVERY_S)) return
  for (const picture of battlefield.pictures) {
    lookForHeat(battlefield, picture)
    chartRocks(battlefield, picture)
    agePicture(picture, time)
    for (const ship of battlefield.ships) {
      if (ship.team !== picture.team || ship.destroyed || ship.targetId === null) continue
      if (findTrack(picture, ship.targetId)) ship.targetId = currentId(picture, ship.targetId)
      else dropTarget(ship)
    }
  }
}

const enemiesOf = (battlefield: Battlefield, team: number): Ship[] =>
  battlefield.ships.filter((ship) => ship.team !== team)

/** Without a working computer, whatever a ship's sensors measure goes to waste. */
const hasComputer = (ship: Ship): boolean => bestOf(ship, 'computer') !== null
const watchersOf = (battlefield: Battlefield, team: number): Ship[] =>
  battlefield.ships.filter((ship) => ship.team === team && !ship.destroyed && hasComputer(ship))

/** One sweep of an active radar: works out the echo from every ship and rock that isn't hidden. */
function sweep(battlefield: Battlefield, ship: Ship, radar: Component<'radar'>): void {
  const { rng, rocks, time } = battlefield
  const { spec } = radar
  const picture = battlefield.pictures[ship.team]
  const from = ship.position
  const health = performance(radar)
  const echoes: Echo[] = []
  const add = (thing: Reflector, hidden: () => boolean) => {
    const { direction, range } = directionTo(from, thing.position)
    const strength = echoStrength(spec, range, thing.crossSectionM2) * health
    if (strength < spec.threshold || hidden()) return
    const sharpness = Math.sqrt(2 * strength)
    const rangeError = Math.hypot(5, spec.rangeResolutionM / sharpness, thing.sizeM)
    const sideError = range * Math.max(0.0007, beamWidth(spec) / (1.6 * sharpness)) + thing.sizeM
    echoes.push({
      position: addScaled(blur(rng, thing.position, sideError), direction, rng.normal() * rangeError),
      uncertainty: cigar(direction, Math.hypot(rangeError, sideError), sideError),
      direction,
      speedAway: dot(thing.velocity, direction) + rng.normal(),
      crossSectionM2: thing.crossSectionM2,
      breakingUp: thing.breakingUp,
    })
  }
  for (const enemy of enemiesOf(battlefield, ship.team)) {
    const crossSectionM2 = shipCrossSection(enemy, from)
    add({ ...reflect(enemy), crossSectionM2: crossSectionM2 * flicker(rng) }, () =>
      isHidden(battlefield, from, enemy, radar, crossSectionM2),
    )
  }
  for (const rock of rocks) {
    // The computer knows where the rocks on its chart are, and leaves their echoes out.
    if (picture.chartedRocks.has(rock.id)) continue
    add(reflectRock(rock), () => blockingRock(rocks, from, rock.position, rock) !== null)
  }
  // In a random order, so that nothing gives away what each one is.
  takeSweep(picture, ship.id, shuffle(echoes, rng), time)
}

/** Something that radar bounces off. */
interface Reflector {
  position: Vec3
  velocity: Vec3
  /** How far its echo wanders over it from one look to the next. */
  sizeM: number
  crossSectionM2: number
  breakingUp: boolean
}

const reflect = ({ position, velocity, destroyed }: Ship): Omit<Reflector, 'crossSectionM2'> => ({
  position,
  velocity,
  sizeM: 5,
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
  for (const rock of rocks) {
    if (picture.chartedRocks.has(rock.id)) continue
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
  const team = source.team === 0 ? 1 : 0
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

const blur = (rng: Rng, position: Vec3, errorM: number): Vec3 => ({
  x: position.x + rng.normal() * errorM,
  y: position.y + rng.normal() * errorM,
  z: position.z + rng.normal() * errorM,
})

/** Every enemy of a transmitting ship that has a clear line to it hears the sweep, however weak its echo would be. */
function hearRadar(battlefield: Battlefield, source: Ship, radar: Component<'radar'>): void {
  const team = source.team === 0 ? 1 : 0
  const bearings = listenTo(battlefield, source, radar.spec, watchersOf(battlefield, team))
  report(battlefield, team, { bearings, pattern: patternOf(source, radar), breakingUp: false })
}

/** Every radar has its own rhythm of pulses. Anyone who has heard it before knows it again. */
const patternOf = (ship: Ship, { kind, slot }: Component<'radar'> | Component<'lockRadar'>): string =>
  `${kind}:${ship.id}.${slot}`

function report({ pictures, time }: Battlefield, team: number, sighting: Sighting): void {
  if (sighting.bearings.length > 0) takeSightings(pictures[team], [sighting], time)
}

/** The direction to a transmitter from each of the listeners that can hear it. */
function listenTo(battlefield: Battlefield, source: Ship, transmitter: TransmitterSpec, listeners: Ship[]): Bearing[] {
  const bearings: Bearing[] = []
  for (const listener of listeners) {
    const receiver = bestOf(listener, 'passiveRadar')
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
    const glimpse = { position: blur(rng, enemy.position, errorM), errorM, breakingUp: enemy.destroyed }
    picture.inSight.set(enemy.id, takeGlimpse(picture, glimpse, time).id)
  }
}

function chartRocks(battlefield: Battlefield, picture: TeamPicture): void {
  const watchers = watchersOf(battlefield, picture.team)
  for (const rock of battlefield.rocks) {
    if (picture.chartedRocks.has(rock.id)) continue
    const seen = watchers.some(
      (ship) =>
        distance(ship.position, rock.position) < rockVisibleWithin(rock) &&
        !blockingRock(battlefield.rocks, ship.position, rock.position, rock),
    )
    if (!seen) continue
    picture.chartedRocks.add(rock.id)
    forgetRock(picture, rock.position, rock.radiusM)
  }
}
