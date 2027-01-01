import type { Part, TransmitterSpec } from '../components/kinds.ts'
import { LARGEST_ROCK_M, type Rock, type Rocks, rocksNear } from '../belt.ts'
import type { Rng } from '../math/rng.ts'
import { unrotate } from '../math/quat.ts'
import { addScaled, distance, dot, normalize, sub, type Vec3 } from '../math/vec3.ts'
import { BOLTZMANN, SPEED_OF_LIGHT } from '../physics.ts'
import type { Ship } from '../ship.ts'

type RadarSpec = Part<'radar'>

/** The share of radar energy a rock sends back, compared with a perfect mirror ball of its size. */
const ROCK_REFLECTS = 0.12
const RECEIVER_K = 290

const wavelength = (radar: TransmitterSpec): number => SPEED_OF_LIGHT / radar.frequencyHz

/** How much the antenna concentrates its beam, compared with sending equally in all directions. */
export const antennaGain = (radar: TransmitterSpec): number => (4 * Math.PI * radar.apertureM2) / wavelength(radar) ** 2

/** Width of the beam, in radians. */
export const beamWidth = (radar: TransmitterSpec): number => Math.sqrt((4 * Math.PI) / antennaGain(radar))

/**
 * Strength of an echo compared with the receiver's own noise. This is the radar range equation for a beam that sweeps the whole
 * sky once per scan. The signal has to spread out on the way there and again on the way back, so it falls with the fourth
 * power of the distance.
 */
export const echoStrength = (radar: RadarSpec, rangeM: number, crossSectionM2: number): number =>
  echoFrom(radar, energyOnTarget(radar), rangeM, crossSectionM2)

/** The same for a lock radar. All its energy goes to one target instead of round the whole sky, so it needs far less. */
export const lockEchoStrength = (radar: Part<'lockRadar'>, rangeM: number, crossSectionM2: number): number =>
  echoFrom(radar, energyOnTarget(radar), rangeM, crossSectionM2)

/** The energy that goes into one look at a target, as if it had been sent equally in all directions. */
const energyOnTarget = (radar: RadarSpec | Part<'lockRadar'>): number =>
  radar.kind === 'radar'
    ? radar.averagePowerW * radar.scanSeconds
    : radar.averagePowerW * radar.pulseSeconds * antennaGain(radar)

const echoFrom = (radar: TransmitterSpec, energyJ: number, rangeM: number, crossSectionM2: number): number =>
  (energyJ * radar.apertureM2 * crossSectionM2) /
  ((4 * Math.PI) ** 2 * rangeM ** 4 * BOLTZMANN * RECEIVER_K * radar.losses)

/** Distance at which a target of a given size is typically just found. For a lock radar it has to be in the beam. */
export const radarRange = (radar: RadarSpec | Part<'lockRadar'>, crossSectionM2: number): number =>
  (echoFrom(radar, energyOnTarget(radar), 1, crossSectionM2) / radar.threshold) ** 0.25

/** How far off an echo of this strength is: in its distance, and to the side. `sizeM` is how far the echo wanders over the target. */
export function echoErrors(
  radar: RadarSpec,
  rangeM: number,
  strength: number,
  sizeM: number,
): { rangeM: number; sideM: number } {
  const sharpness = Math.sqrt(2 * strength)
  return {
    rangeM: Math.hypot(5, radar.rangeResolutionM / sharpness, sizeM),
    sideM: rangeM * Math.max(0.0007, beamWidth(radar) / (1.6 * sharpness)) + sizeM,
  }
}

/** How far away something with this sensitivity still hears a radar that is pointed at it. */
export const heardWithinM = (radar: TransmitterSpec, sensitivityW: number): number =>
  Math.sqrt(heardPowerW(radar, 1) / sensitivityW)

/** Power a listener picks up when the beam sweeps over it. It only spreads out once, so it falls with the distance squared. */
export function heardPowerW(radar: TransmitterSpec, rangeM: number): number {
  const area = wavelength(radar) ** 2 / (4 * Math.PI)
  return (radar.peakPowerW * antennaGain(radar) * area) / (4 * Math.PI * rangeM ** 2)
}

/** How big a ship looks to a radar in some direction from it: something between the three sides that can be seen from there. */
export function shipCrossSection(ship: Ship, viewer: Vec3): number {
  const { left, right, bottom, top, front, back } = ship.design.radarCrossSectionM2
  const { x, y, z } = normalize(unrotate(ship.orientation, sub(viewer, ship.position)))
  return (x < 0 ? left : right) ** (x * x) * (y < 0 ? bottom : top) ** (y * y) * (z < 0 ? front : back) ** (z * z)
}

export const rockCrossSection = (rock: Pick<Rock, 'radiusM'>): number => Math.PI * rock.radiusM ** 2 * ROCK_REFLECTS
/** The size, from its middle outwards, that a rock would have to be to give this echo. */
export const rockRadiusFor = (crossSectionM2: number): number => Math.sqrt(crossSectionM2 / (Math.PI * ROCK_REFLECTS))

/** The smallest rock that a search radar finds from some distance. `health` is how well the radar works, from 0 to 1. */
export const smallestRockM = (radar: RadarSpec, rangeM: number, health: number): number =>
  rockRadiusFor(radar.threshold / (echoStrength(radar, rangeM, 1) * health))

/** A ship's echo flickers from scan to scan as its many surfaces line up or don't. Averages 1. */
export const flicker = (rng: Rng): number => -0.5 * (Math.log(1 - rng.next()) + Math.log(1 - rng.next()))

/** A search radar at full power makes out the sharp edges of a ship in front of a rock from this far. */
const EDGES_WITHIN_M = 2000
const FULL_POWER_J = 20_000

/**
 * How near a radar has to be to tell a ship from the rock behind it by its sharp edges. An echo falls off with the fourth power
 * of the distance, so sixteen times the power doubles this. `health` is how well the radar works, from 0 to 1.
 */
export const edgesWithinM = (radar: RadarSpec | Part<'lockRadar'>, health = 1): number =>
  EDGES_WITHIN_M * ((energyOnTarget(radar) * health) / FULL_POWER_J) ** 0.25

/** A ship that comes closer or goes away faster than this changes the pitch of its echo enough to stand out. */
const STANDS_OUT_MPS = 25

/**
 * Whether a ship blends in with a rock, as seen from somewhere. It does when the rock is at its back or right beside it, in the
 * same beam and at about the same distance, unless the ship moves quickly towards the viewer or away.
 */
export function blendsWithRock(
  viewer: Vec3,
  ship: Pick<Ship, 'position' | 'velocity'>,
  rocks: Rocks,
  { crossSectionM2, beamRad, resolutionM }: { crossSectionM2: number; beamRad: number; resolutionM: number },
): boolean {
  const offset = sub(ship.position, viewer)
  const range = Math.hypot(offset.x, offset.y, offset.z)
  const direction = { x: offset.x / range, y: offset.y / range, z: offset.z / range }
  if (Math.abs(dot(ship.velocity, direction)) > STANDS_OUT_MPS) return false
  const beamM = (range * beamRad) / 2
  for (const rock of rocksNear(rocks, ship.position, 3 * LARGEST_ROCK_M + resolutionM + beamM)) {
    if (rockCrossSection(rock) < crossSectionM2) continue
    const along = dot(sub(rock.position, viewer), direction)
    // The echo of a rough rock is smeared out over about its own size, in front of its near face too.
    if (range < along - 2 * rock.radiusM - resolutionM || range > along + rock.radiusM) continue
    if (distance(rock.position, addScaled(viewer, direction, along)) < rock.radiusM + beamM) return true
  }
  return false
}
