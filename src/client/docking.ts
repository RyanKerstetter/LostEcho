import { rotate } from '../sim/math/quat.ts'
import { add, addScaled, distance, normalize, sub, type Vec3 } from '../sim/math/vec3.ts'
import { componentsOf, isStation, type Ship } from '../sim/ship.ts'
import { type CargoItem, contentsOf, itemKey, itemMassKg, MATERIALS } from '../sim/systems/cargo.ts'
import { cableBetween, canCatch, FUEL, gapBetween, type Transfer } from '../sim/systems/docking.ts'
import { fuelLeftKg } from '../sim/systems/fuel.ts'
import { type Market, offerFor, orePrice } from '../sim/trade/market.ts'
import type { Game, Order } from './game.ts'

/** What the piloted ship can be tied to, and what can go through the cable. */

/** Something with room for a cable. */
export interface Dockable {
  key: string
  name: string
  /** It belongs to somebody who buys and sells. */
  trades: boolean
  position: Vec3
  radiusM: number
  /** From one hull to the other. */
  rangeM: number
  /** Whether the cable is long enough, and whether they go slowly enough past each other. */
  isNear: boolean
  isSlow: boolean
  order: Order
}

/** Every station and ship that the piloted ship may dock with, the nearest first. */
export function dockables(game: Game): Dockable[] {
  const ship = game.piloted
  if (isStation(ship)) return []
  const describe = (key: string, other: Ship, order: Order, trades: boolean): Dockable => {
    const rangeM = gapBetween(ship, other)
    const cable = cableBetween(ship, other)
    const { position, design } = other
    return {
      key,
      name: design.label,
      trades,
      position,
      radiusM: design.radiusM,
      rangeM,
      order,
      isSlow: canCatch(ship, other),
      isNear: rangeM <= reachOf(cable),
    }
  }
  const own = game.ships
    .filter((other) => other !== ship && !other.destroyed && cableBetween(ship, other) !== null)
    .map((other) => describe(`ship-${other.id}`, other, { type: 'dock', hostId: other.id }, false))
  const traders = [...game.contacts.values()].flatMap((contact): Dockable[] => {
    const { id, bulletinId, fix } = contact
    const bulletin = bulletinId === null ? undefined : game.bulletins.get(bulletinId)
    if (!bulletin?.market) return []
    const order: Order = { type: 'dockAt', contactId: id }
    const seen = game.seen.get(id)
    if (seen) return [{ ...describe(id, seen, order, true), name: bulletin.name }]
    const { name, position, radiusM } = bulletin
    const rangeM = Math.max(0, distance(ship.position, position) - radiusM - ship.design.radiusM)
    const isSlow = fix !== null && canCatch(ship, fix)
    return [{ key: id, name, trades: true, position, radiusM, rangeM, order, isSlow, isNear: false }]
  })
  return [...own, ...traders].sort((a, b) => a.rangeM - b.rangeM)
}

/** The player's ships that are tied to the piloted one, which is a station most of the time. */
export const guestsOf = ({ ships, piloted }: Pick<Game, 'ships' | 'piloted'>): Ship[] =>
  ships.filter(({ docked }) => docked?.shipId === piloted.id)

const reachOf = (cable: { reachM: number } | null): number => cable?.reachM ?? -1

/** One kind of thing that can go through the cable. */
export interface Good {
  /** Its key in the holds, or 'fuel'. */
  item: string
  /** One of it, or null for fuel. */
  sample: CargoItem | null
  oursKg: number
  /** What the other side has. Null at a trader, who never runs out. */
  theirsKg: number | null
  /** Credits for a tonne, or null if it is given away or not wanted. */
  buysAt: number | null
  sellsAt: number | null
  moving: Transfer | null
}

/** The prices where the piloted ship is docked, or null if it isn't at a trader. */
export function pricesHere(game: Game): Market | null {
  const { docked } = game.piloted
  return docked?.trades ? (game.bulletins.get(docked.shipId)?.market ?? null) : null
}

/** Everything that can go through the cable of the piloted ship: what is aboard first, and fuel before all else. */
export function goodsAt(game: Game): Good[] {
  const { piloted } = game
  const { docked } = piloted
  if (!docked) return []
  const market = pricesHere(game)
  const host = docked.trades ? null : (game.ships.find(({ id }) => id === docked.shipId) ?? null)
  const samples = new Map<string, CargoItem | null>([[FUEL, null]])
  const ours = amounts(piloted, samples)
  const theirs = host && amounts(host, samples)
  for (const { item } of market?.offers ?? []) if (!samples.has(item)) samples.set(item, newSample(item))
  const inOrder = [...samples].sort(([, a], [, b]) => placeInList(a) - placeInList(b))
  return inOrder.map(([item, sample]): Good => {
    const offer = market && offerFor(market, item)
    return {
      item,
      sample,
      oursKg: ours.get(item) ?? 0,
      theirsKg: docked.trades ? null : (theirs?.get(item) ?? 0),
      buysAt: market && sample?.type === 'ore' ? orePrice(market, sample.mix) : (offer?.buysAt ?? null),
      sellsAt: offer?.sellsAt ?? null,
      moving: docked.transfers.find((order) => order.item === item) ?? null,
    }
  })
}

/** Fuel, ore, rounds and then materials. The order never depends on how much there is, so keys stay where they are. */
function placeInList(sample: CargoItem | null): number {
  if (!sample) return 0
  if (sample.type === 'ore') return 1
  return sample.type === 'ammo' ? 2 + sample.calibreMm : 10_000 + MATERIALS.indexOf(sample.material)
}

function amounts(ship: Ship, samples: Map<string, CargoItem | null>): Map<string, number> {
  const kg = new Map([[FUEL, fuelLeftKg(ship)]])
  for (const item of contentsOf(ship)) {
    kg.set(itemKey(item), itemMassKg(item))
    if (!samples.has(itemKey(item))) samples.set(itemKey(item), item)
  }
  return kg
}

/** Something that isn't aboard, by its key. */
export function newSample(key: string): CargoItem | null {
  const [type, what] = key.split('-')
  if (type === 'ammo') return { type, calibreMm: Number(what), rounds: 0 }
  return type === 'material' ? ({ type, material: what, kg: 0 } as CargoItem) : null
}

export interface Cable {
  from: Vec3
  to: Vec3
}

/** Where the cables of the player's ships start and end. */
export function cablesOf(game: Game): Cable[] {
  return game.ships.flatMap((ship): Cable[] => {
    const { docked } = ship
    if (!docked) return []
    const host = docked.trades
      ? [...game.contacts.values()].find(({ bulletinId }) => bulletinId === docked.shipId)
      : undefined
    const other = host ? game.seen.get(host.id) : game.ships.find(({ id }) => id === docked.shipId)
    if (!other) return []
    const [from, to] = [ship, other].map((one) => ({ ...one, ...game.poseOf(one) }))
    return [{ from: endAt(from, to.position), to: endAt(to, from.position) }]
  })
}

/** A cable starts at the dock that is nearest to the other side, or else at the hull. */
function endAt(ship: Ship, other: Vec3): Vec3 {
  const docks = componentsOf(ship, 'dock').map((dock) => {
    const { position, size } = dock
    const outwards = dock.outwards ?? { x: 0, y: 0, z: 0 }
    const out = Math.abs(outwards.x * size.x + outwards.y * size.y + outwards.z * size.z) / 2
    return add(ship.position, rotate(ship.orientation, addScaled(position, outwards, out)))
  })
  if (docks.length > 0) return docks.reduce((a, b) => (distance(b, other) < distance(a, other) ? b : a))
  return addScaled(ship.position, normalize(sub(other, ship.position)), ship.design.radiusM * 0.4)
}
