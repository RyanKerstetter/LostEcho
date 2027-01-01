import type { Classification, Evidence } from '../../sim/computer/classify.ts'
import type { Contact } from '../../sim/computer/contact.ts'
import { rockRadiusFor } from '../../sim/sensors/radar.ts'
import { COLORS } from './colors.ts'

/** The colour of each way of noticing something, the same on every panel. */
export const SIGNAL_COLOR: Record<Classification['signal'], string> = {
  echo: COLORS.white,
  radio: COLORS.yellow,
  infrared: COLORS.red,
}

/** How far across a signal is if it is a rock, going by its echo, and the typical error of that. Null for anything else. */
export function rockSizeOf({
  guess,
  crossSectionM2,
  crossSectionErrorM2,
}: Pick<Contact, 'guess' | 'crossSectionM2' | 'crossSectionErrorM2'>): { acrossM: number; errorM: number } | null {
  if (guess === 'ship' || !crossSectionM2 || crossSectionErrorM2 === null) return null
  const acrossM = 2 * rockRadiusFor(crossSectionM2)
  // Twice as wide gives four times the echo, so the width is off by half as much.
  return { acrossM, errorM: (acrossM * crossSectionErrorM2) / crossSectionM2 / 2 }
}

/** What can give a ship away, in the words of the checklist. */
export const EVIDENCE: [keyof Evidence, string][] = [
  ['radar', 'SENT RADAR'],
  ['heat', 'EMITTED HEAT'],
  ['moved', 'MOVED'],
  ['seen', 'SEEN'],
]

/** What to call a signal. Only ships have names of their own, once they have been followed for a few seconds. */
export const nameOf = ({ name, guess }: Pick<Contact, 'name' | 'guess'>): string =>
  name ?? { ship: 'SHIP', rock: 'ROCK', unknown: 'UNKNOWN' }[guess]
