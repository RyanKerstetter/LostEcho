import type { Part, TransmitterSpec } from '../components/kinds.ts'
import type { Rock } from '../belt.ts'
import type { Rng } from '../math/rng.ts'
import { unrotate } from '../math/quat.ts'
import { addScaled, distance, dot, sub, type Vec3 } from '../math/vec3.ts'
import { BOLTZMANN, SPEED_OF_LIGHT } from '../physics.ts'
import { designOf, type Ship } from '../ship.ts'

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

/** Distance at which a target of a given size is typically just found. */
export const radarRange = (radar: RadarSpec, crossSectionM2: number): number =>
  (echoStrength(radar, 1, crossSectionM2) / radar.threshold) ** 0.25

/** Power a listener picks up when the beam sweeps over it. It only spreads out once, so it falls with the distance squared. */
export function heardPowerW(radar: TransmitterSpec, rangeM: number): number {
  const area = wavelength(radar) ** 2 / (4 * Math.PI)
  return (radar.peakPowerW * antennaGain(radar) * area) / (4 * Math.PI * rangeM ** 2)
}

/** How big a ship looks to a radar in some direction from it. Narrowest from the front, widest from the side. */
export function shipCrossSection(ship: Ship, viewer: Vec3): number {
  const { front, side, rear } = designOf(ship).radarCrossSectionM2
  const offset = sub(viewer, ship.position)
  const range = Math.hypot(offset.x, offset.y, offset.z)
  const ahead = -unrotate(ship.orientation, offset).z / range
  const end = ahead > 0 ? front : rear
  return end ** (ahead ** 2) * side ** (1 - ahead ** 2)
}

export const rockCrossSection = (rock: Rock): number => Math.PI * rock.radiusM ** 2 * ROCK_REFLECTS
/** The size a rock would have to be to give this echo. */
export const rockRadiusFor = (crossSectionM2: number): number => Math.sqrt(crossSectionM2 / (Math.PI * ROCK_REFLECTS))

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
  rocks: readonly Rock[],
  { crossSectionM2, beamRad, resolutionM }: { crossSectionM2: number; beamRad: number; resolutionM: number },
): boolean {
  const offset = sub(ship.position, viewer)
  const range = Math.hypot(offset.x, offset.y, offset.z)
  const direction = { x: offset.x / range, y: offset.y / range, z: offset.z / range }
  if (Math.abs(dot(ship.velocity, direction)) > STANDS_OUT_MPS) return false
  return rocks.some((rock) => {
    if (rockCrossSection(rock) < crossSectionM2) return false
    const along = dot(sub(rock.position, viewer), direction)
    // The echo of a rough rock is smeared out over about its own size, in front of its near face too.
    if (range < along - 2 * rock.radiusM - resolutionM || range > along + rock.radiusM) return false
    return distance(rock.position, addScaled(viewer, direction, along)) < rock.radiusM + (range * beamRad) / 2
  })
}
