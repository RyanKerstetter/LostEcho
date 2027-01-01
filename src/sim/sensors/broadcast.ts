import { blockingRock } from '../belt.ts'
import { performance } from '../components/condition.ts'
import type { Component, TransmitterSpec } from '../components/kinds.ts'
import { type Bulletin, takeBulletin } from '../computer/picture.ts'
import { distance } from '../math/vec3.ts'
import { bestOf, isStation, type Ship } from '../ship.ts'
import { marketAt } from '../trade/market.ts'
import { isTrader } from '../trade/tradePost.ts'
import type { World } from '../world.ts'
import { heardWithinM } from './radar.ts'
import { bestReceiver } from './receivers.ts'

/** Radars that don't search, but tell everyone in range where their ship is, and what it buys and sells. */

export const BROADCAST_EVERY_S = 4
/** What an ordinary radar can still hear. */
const USUAL_SENSITIVITY_W = 2e-9

/**
 * How far away something with this sensitivity can still make out what a radar sends. It is the same transmitter and the same
 * antenna as when it searches, so it is heard from as far away.
 */
export const broadcastReachM = (radar: TransmitterSpec, sensitivityW = USUAL_SENSITIVITY_W): number =>
  heardWithinM(radar, sensitivityW)

type Air = Pick<World, 'ships' | 'pictures' | 'rocks' | 'time' | 'seed'>

export const bulletinOf = (ship: Ship, { time, seed }: Pick<World, 'time' | 'seed'>): Bulletin => ({
  id: ship.id,
  name: ship.design.label,
  station: isStation(ship),
  position: ship.position,
  radiusM: ship.design.radiusM,
  market: isTrader(ship) ? marketAt(seed, time) : null,
  time,
})

/** Sends one bulletin to everyone who can hear it. */
export function broadcast(air: Air, ship: Ship, radar: Component<'radar'>): void {
  const { ships, pictures, rocks, time } = air
  const bulletin = bulletinOf(ship, air)
  const isHeardBy = (listener: Ship): boolean => {
    if (listener.destroyed || !bestOf(listener, 'computer')) return false
    const receiver = bestReceiver(listener)
    if (!receiver) return false
    const reachM = broadcastReachM(radar.spec, receiver.spec.sensitivityW / performance(receiver as Component))
    const awayM = distance(listener.position, ship.position)
    return awayM < reachM * Math.sqrt(performance(radar)) && !blockingRock(rocks, listener.position, ship.position)
  }
  for (const picture of Object.values(pictures)) {
    if (picture.team === ship.team) continue
    if (ships.some((listener) => listener.team === picture.team && isHeardBy(listener)))
      takeBulletin(picture, bulletin, time)
  }
}
