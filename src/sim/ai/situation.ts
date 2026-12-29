import type { Rock } from '../belt.ts'
import { classify } from '../computer/classify.ts'
import { motionNow } from '../computer/target.ts'
import type { Motion } from '../math/motion.ts'
import { type Ship, type TeamId } from '../ship.ts'
import { chartedRocks, type World } from '../world.ts'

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
  ships: Ship[]
  enemies: Enemy[]
  rocks: Rock[]
  /** How many points it is ahead. */
  lead: number
}

/** A position worse than this is no use for an attack. */
const WORST_ERROR_M = 2500
/** An enemy that nobody has noticed for this long could be anywhere. */
const FORGET_AFTER_S = 60

export function assess(world: World, team: TeamId): Situation {
  const { time, score, pictures } = world
  return {
    time,
    ships: world.ships.filter((ship) => ship.team === team && !ship.destroyed),
    enemies: [...pictures[team].tracks.values()].flatMap((track): Enemy[] => {
      const { id, fix, wrecked, lastSeen } = track
      if (!fix || wrecked || fix.errorM > WORST_ERROR_M || time - lastSeen > FORGET_AFTER_S) return []
      return classify(track).guess === 'ship' ? [{ id, ...motionNow(fix, time), silentS: time - lastSeen }] : []
    }),
    rocks: chartedRocks(world, team),
    lead: score[team] - score[team === 0 ? 1 : 0],
  }
}
