import type { SightLine } from '../computer/estimate.ts'
import type { Mat3 } from '../math/mat3.ts'
import type { Vec3 } from '../math/vec3.ts'

/**
 * What the sensors hand over to the computer: numbers that were measured, and nothing about what they were measured from.
 * Working that out is the computer's job. See computer/matching.ts and computer/classify.ts.
 */

/** One echo in a radar sweep. */
export interface Echo {
  position: Vec3
  uncertainty: Mat3
  direction: Vec3
  /** Speed away from the radar, from the change in pitch. It is measured to about 1 m/s. */
  speedAway: number
  crossSectionM2: number
  /** It tumbles and sheds pieces, as only a dead ship does. */
  breakingUp: boolean
}

/** One echo of a lock radar's pulse. */
export interface PulseEcho {
  position: Vec3
  errorM: number
  speedAway: number
  crossSectionM2: number
  breakingUp: boolean
}

export type PassiveSensor = 'radio' | 'infrared'

/** One ship heard or saw something in one direction. */
export interface Bearing extends SightLine {
  shipId: number
  sensor: PassiveSensor
  time: number
  /** Watts for radio, watts per square metre for infrared. */
  strength: number
}

/**
 * Something that one or more ships noticed at the same moment. They can tell that it is the same thing by the timing of its
 * radar pulses, or by the way its heat flickers.
 */
export interface Sighting {
  bearings: Bearing[]
  /** The pattern of its pulses. No two radars have the same. */
  pattern: string | null
  breakingUp: boolean
}

/** Something near enough to see that it is a ship or a station. */
export interface Glimpse {
  position: Vec3
  station?: boolean
  errorM: number
  breakingUp: boolean
}
