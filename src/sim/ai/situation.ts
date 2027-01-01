import type { Rock } from '../belt.ts'
import { guessOf } from '../computer/classify.ts'
import type { Track } from '../computer/picture.ts'
import { motionNow } from '../computer/solution.ts'
import type { Motion } from '../math/motion.ts'
import { type Ship, type TeamId } from '../ship.ts'
import type { World } from '../world.ts'

/** An enemy ship, as far as the computers of the AI's own ships know. */
export interface Enemy extends Motion {
  /** Its signal. */
  id: string
  /** Seconds since any sensor noticed it. */
  silentS: number
}

/** All that the AI has to go by. It is no more than a player in its place would see. */
export interface Situation {
  time: number
  /** Its own ships that can still do something. */
  ships: Ship[]
  enemies: Enemy[]
  /** Signals of ships that it only knows the direction to, the loudest first. */
  signals: string[]
  rocks: Rock[]
}

/** A position worse than this is no use for an attack. */
const WORST_ERROR_M = 2500
/** An enemy that nobody has noticed for this long could be anywhere. */
const FORGET_AFTER_S = 60
/** A direction older than this is no use for pointing a lock radar. */
const FRESH_S = 3

/** The ships of a team that can still do something. */
export const shipsOf = ({ ships }: World, team: TeamId): Ship[] =>
  ships.filter((ship) => ship.team === team && !ship.destroyed)

export function assess(world: World, team: TeamId): Situation {
  const { time, pictures } = world
  return {
    time,
    ships: shipsOf(world, team),
    enemies: [...pictures[team].tracks.values()].flatMap((track): Enemy[] => {
      const { id, fix, wrecked, lastSeen } = track
      if (!fix || wrecked || fix.errorM > WORST_ERROR_M || time - lastSeen > FORGET_AFTER_S) return []
      return guessOf(track) === 'ship' ? [{ id, ...motionNow(fix, time), silentS: time - lastSeen }] : []
    }),
    signals: [...pictures[team].tracks.values()]
      .filter((track) => !track.fix && !track.wrecked && guessOf(track) === 'ship' && time - track.lastSeen < FRESH_S)
      .sort((a, b) => loudness(b) - loudness(a))
      .map(({ id }) => id),
    rocks: [...pictures[team].chart],
  }
}

/** How warm a ship looks. It has to be seen, because a radar that was heard could be hundreds of kilometres away. */
const loudness = ({ infrared }: Track): number => infrared?.strengthWPerM2 ?? 0
