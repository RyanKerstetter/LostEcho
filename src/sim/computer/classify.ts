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

/** The computer's best guess alone. This is asked for so often that it has to be quick. */
export function guessOf({ echo, radio, infrared, moved, seen, estimate }: Known): Classification['guess'] {
  if (radio !== null || infrared !== null || moved || seen) return 'ship'
  if (!echo || !estimate) return 'unknown'
  const isKnown = Math.sqrt(trace(estimate.vv) / 3) < SPEED_KNOWN_MPS
  return isKnown || isFarAndStill(estimate, echo) ? 'rock' : 'unknown'
}

export function classify(track: Known): Classification {
  const { echo, radio, infrared, moved, seen } = track
  const newest = [
    { signal: 'echo' as const, time: echo?.time ?? -Infinity },
    { signal: 'radio' as const, time: radio?.time ?? -Infinity },
    { signal: 'infrared' as const, time: infrared?.time ?? -Infinity },
  ].reduce((a, b) => (b.time > a.time ? b : a))
  return {
    guess: guessOf(track),
    signal: newest.signal,
    evidence: { radar: radio !== null, heat: infrared !== null, moved, seen },
  }
}

/** Slower than this counts as not moving. */
const HARDLY_MOVING_MPS = 8
/** How sure the computer must be, in units of its own error, squared. With hundreds of rocks about, it has to be very sure. */
const SURE = 30

/** With a position no better known than this, one rock can be taken for the next, which then seems to have moved. */
const ROUGHLY_KNOWN_M = 300

/** Whether something so far away that its place is only roughly known stands still, going by the pitch of its echo. */
const isFarAndStill = ({ pp }: Pick<Estimate, 'pp'>, echo: { speedAway: number }): boolean =>
  Math.abs(echo.speedAway) < HARDLY_MOVING_MPS && trace(pp) > ROUGHLY_KNOWN_M ** 2

/**
 * Whether a measured speed is more than just measuring error. Far away, only the change in pitch of the echo counts: the speed
 * towards the radar or away from it is always measured exactly.
 */
export function isMoving(
  { velocity, pp, vv }: Pick<Estimate, 'velocity' | 'pp' | 'vv'>,
  echo: { speedAway: number } | null,
): boolean {
  if (length(velocity) < HARDLY_MOVING_MPS) return false
  if (echo && isFarAndStill({ pp }, echo)) return false
  const inverse = invert(vv)
  return inverse !== null && dot(velocity, mulVec(inverse, velocity)) > SURE
}
