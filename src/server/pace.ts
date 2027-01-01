import { TICK_S } from '../sim/settings.ts'

/** If the server falls this far behind, it skips the missing time instead of trying to catch up. */
const MOST_CATCH_UP_MS = 500

/** Moves something forward to the present, tick by tick. `steppedTo` is how far it had got, in milliseconds. */
export function catchUp(pace: { steppedTo: number }, now: number, step: () => void): void {
  pace.steppedTo = Math.max(pace.steppedTo, now - MOST_CATCH_UP_MS)
  while (now - pace.steppedTo >= TICK_S * 1000) {
    pace.steppedTo += TICK_S * 1000
    step()
  }
}

/** Players are sent what is new every so many ticks. */
export const TICKS_PER_SNAPSHOT = 2
export const SAVE_EVERY_MS = 30_000
