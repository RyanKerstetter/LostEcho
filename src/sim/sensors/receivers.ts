import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { componentsOf, type Ship } from '../ship.ts'

/** Whatever hears best on a ship: a passive radar, or the listening half of a search radar. Null if nothing does. */
export function bestReceiver(ship: Ship): Component<'passiveRadar'> | Component<'radar'> | null {
  const receivers = [...componentsOf(ship, 'passiveRadar'), ...componentsOf(ship, 'radar')]
  const deafness = (receiver: (typeof receivers)[number]) =>
    receiver.spec.sensitivityW / performance(receiver as Component)
  const best = receivers.sort((a, b) => deafness(a) - deafness(b))[0]
  return best && deafness(best) < Infinity ? best : null
}
