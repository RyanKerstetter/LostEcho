import type { PassiveSensor } from '../sensors/readings.ts'
import { invert, mulVec, trace } from '../math/mat3.ts'
import { dot, length } from '../math/vec3.ts'
import type { Estimate } from './estimate.ts'
import type { Track } from './picture.ts'

/** What a signal has done that a rock never does. */
export interface Evidence {
  /** It sent out radar. */
  radar: boolean
  /** It gave off heat. */
  heat: boolean
  /** It moved. */
  moved: boolean
  /** A ship came near enough to see what it is. */
  seen: boolean
}

export interface Classification {
  /** The computer's best guess. Anything cold, quiet and still is taken for a rock, so a ship that lies low is too. */
  guess: 'ship' | 'rock' | 'unknown'
  /** What kind of reading the newest one was. */
  signal: 'echo' | PassiveSensor
  evidence: Evidence
}

type Known = Pick<Track, 'echo' | 'radio' | 'infrared' | 'moved' | 'seen' | 'estimate'>

/** The speed must be known at least this well before something is called a rock. */
const SPEED_KNOWN_MPS = 60

export function classify(track: Known): Classification {
  const { echo, radio, infrared, moved, seen, estimate } = track
  const evidence = { radar: radio !== null, heat: infrared !== null, moved, seen }
  const speedKnown = estimate !== null && Math.sqrt(trace(estimate.vv) / 3) < SPEED_KNOWN_MPS
  const newest = [
    { signal: 'echo' as const, time: echo?.time ?? -Infinity },
    { signal: 'radio' as const, time: radio?.time ?? -Infinity },
    { signal: 'infrared' as const, time: infrared?.time ?? -Infinity },
  ].reduce((a, b) => (b.time > a.time ? b : a))
  return {
    guess: Object.values(evidence).includes(true) ? 'ship' : echo && speedKnown ? 'rock' : 'unknown',
    signal: newest.signal,
    evidence,
  }
}

/** Slower than this counts as not moving. */
const HARDLY_MOVING_MPS = 8
/** How sure the computer must be, in units of its own error, squared. With hundreds of rocks about, it has to be very sure. */
const SURE = 30

/** Whether a measured speed is more than just measuring error. */
export function isMoving({ velocity, vv }: Pick<Estimate, 'velocity' | 'vv'>): boolean {
  if (length(velocity) < HARDLY_MOVING_MPS) return false
  const inverse = invert(vv)
  return inverse !== null && dot(velocity, mulVec(inverse, velocity)) > SURE
}
