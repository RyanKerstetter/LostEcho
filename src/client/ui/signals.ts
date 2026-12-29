import type { Classification, Evidence } from '../../sim/computer/classify.ts'
import type { Contact } from '../../sim/computer/contact.ts'
import { COLORS } from './colors.ts'

/** The colour of each way of noticing something, the same on every panel. */
export const SIGNAL_COLOR: Record<Classification['signal'], string> = {
  echo: COLORS.white,
  radio: COLORS.yellow,
  infrared: COLORS.red,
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
