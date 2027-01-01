import { performance } from '../components/condition.ts'
import type { Component } from '../components/kinds.ts'
import { takeBulletin } from '../computer/picture.ts'
import { addScaled, distance, length, sub } from '../math/vec3.ts'
import { BROADCAST_EVERY_S, bulletinOf } from '../sensors/broadcast.ts'
import { componentsOf, isStation, type Ship } from '../ship.ts'
import { type Corporation, marketAt, offerFor, orePrice } from '../trade/market.ts'
import { isTrader } from '../trade/tradePost.ts'
import type { World } from '../world.ts'
import {
  cartridge,
  type CargoItem,
  contentsOf,
  itemKey,
  itemMassKg,
  lotOf,
  type Material,
  roomForItemKg,
  store,
  take,
} from './cargo.ts'
import { fuelLeftKg, roomForFuelKg, storeFuel, takeFuel } from './fuel.ts'

/**
 * Cables. One ship can be tied to another one or to a station. Electricity goes through by itself, to whoever lacks it. Cargo
 * and fuel are moved when the player says so, which takes a while. At a trader everything that is moved is bought or sold.
 */

export interface Docking {
  /** What it is tied to. */
  shipId: number
  name: string
  /** It belongs to somebody who buys and sells. */
  trades: boolean
  /** What goes through the cable at most. */
  kgPerS: number
  /** What is being moved, in this order. */
  transfers: Transfer[]
}

export interface Transfer {
  /** The key of something in the holds (see cargo.ts), or 'fuel'. */
  item: string
  /** From this ship to the other one, or the other way. */
  give: boolean
  /** How much is left to move. Null for all there is. */
  leftKg: number | null
}

export const FUEL = 'fuel'

/** Faster than this there is no catching hold of it. */
const DOCKS_BELOW_MPS = 20
/** How hard the cable pulls a ship to rest. */
const PULLS_MPS2 = 4
/** The cable gives a little before it lets go. */
const STRETCHES_M = 50
const MOVES_EVERY_S = 0.5
/** Less than this is as good as nothing. */
const NOTHING_KG = 0.01

type Cable = Component<'dock'>['spec']

/** The better of the docks that two ships have between them. Null if neither has one that works. */
export function cableBetween(a: Ship, b: Ship): Cable | null {
  const working = [...componentsOf(a, 'dock'), ...componentsOf(b, 'dock')].filter((dock) => performance(dock) > 0)
  return working.length > 0 ? working.reduce((x, y) => (y.spec.kgPerS > x.spec.kgPerS ? y : x)).spec : null
}

/** From one hull to the other. */
export const gapBetween = (a: Ship, b: Ship): number =>
  Math.max(0, distance(a.position, b.position) - a.design.radiusM - b.design.radiusM)

/** Whether two ships go slowly enough past each other for a cable. */
export const canCatch = (a: Pick<Ship, 'velocity'>, b: Pick<Ship, 'velocity'>): boolean =>
  distance(a.velocity, b.velocity) <= DOCKS_BELOW_MPS

/** Ties a ship to another one, or to a station. Returns false if that can't be done. */
export function dock(ship: Ship, host: Ship | undefined): boolean {
  if (!host || host === ship || host.destroyed || isStation(ship)) return false
  if (host.docked?.shipId === ship.id || (host.team !== ship.team && !isTrader(host))) return false
  const cable = cableBetween(ship, host)
  if (!cable || gapBetween(ship, host) > cable.reachM) return false
  if (!canCatch(ship, host)) return false
  if (ship.docked?.shipId === host.id) return true
  const { kgPerS } = cable
  ship.docked = { shipId: host.id, name: host.design.label, trades: isTrader(host), kgPerS, transfers: [] }
  return true
}

/** Starts to move something, or changes how much of it. With `kg` at 0 no more of it is moved. */
export function transfer(world: World, ship: Ship, item: string, give: boolean, kg: number | null): boolean {
  const { docked } = ship
  const host = hostOf(world, ship)
  if (!docked || !host) return false
  const others = docked.transfers.filter((other) => other.item !== item)
  if (kg === 0) docked.transfers = others
  else if (!canMove(world, ship, host, item, give)) return false
  else docked.transfers = [...others, { item, give, leftKg: kg }]
  return true
}

const hostOf = ({ ships }: Pick<World, 'ships'>, { docked }: Ship): Ship | undefined =>
  docked ? ships.find(({ id }) => id === docked.shipId) : undefined

const isAboard = (ship: Ship, item: string): boolean =>
  item === FUEL ? fuelLeftKg(ship) > 0 : contentsOf(ship).some((each) => itemKey(each) === item)

function canMove(world: World, ship: Ship, host: Ship, item: string, give: boolean): boolean {
  if (!isTrader(host)) return isAboard(give ? ship : host, item)
  if (!give) return typeof offerFor(marketAt(world.seed, world.time), item)?.sellsAt === 'number'
  return item !== FUEL && isAboard(ship, item)
}

/** Everything that happens through cables in one tick. This comes before the ships use their electricity. */
export function runDocking(world: World, dt: number): void {
  const { ships, time } = world
  const isTimeFor = (everyS: number) => Math.floor(time / everyS) !== Math.floor((time - dt) / everyS)
  for (const ship of ships) ship.power.cableW = 0
  const tied: { ship: Ship; host: Ship; cable: Cable }[] = []
  for (const ship of ships) {
    if (!ship.docked) continue
    const host = hostOf(world, ship)
    const cable = host && !host.destroyed ? cableBetween(ship, host) : null
    if (!host || !cable || gapBetween(ship, host) > cable.reachM + STRETCHES_M) {
      ship.docked = null
      continue
    }
    ship.docked.kgPerS = cable.kgPerS
    holdStill(ship, host, dt)
    tied.push({ ship, host, cable })
  }
  if (tied.length === 0) return
  const spareW = new Map(ships.map((ship) => [ship, ship.power.ownW - ship.power.wantedW]))
  for (const { ship, host, cable } of tied) sharePower(ship, host, cable.maxFlowW, spareW)
  if (isTimeFor(MOVES_EVERY_S))
    for (const { ship, host, cable } of tied) moveAll(world, ship, host, cable.kgPerS * MOVES_EVERY_S)
  if (isTimeFor(BROADCAST_EVERY_S))
    for (const { ship, host } of tied) {
      const picture = world.pictures[ship.team]
      if (isTrader(host) && picture) takeBulletin(picture, bulletinOf(host, world), time)
    }
}

function holdStill(ship: Ship, host: Ship, dt: number): void {
  const drift = sub(ship.velocity, host.velocity)
  const speed = length(drift)
  if (speed > 0) ship.velocity = addScaled(host.velocity, drift, Math.max(0, 1 - (PULLS_MPS2 * dt) / speed))
}

/** Sends electricity from the one that can spare some to the one that lacks it. */
function sharePower(ship: Ship, host: Ship, maxFlowW: number, spareW: Map<Ship, number>): void {
  const [own, others] = [spareW.get(ship) ?? 0, spareW.get(host) ?? 0]
  if (own * others >= 0) return
  const flowW = Math.min(maxFlowW, Math.abs(own), Math.abs(others))
  const [from, to] = own > 0 ? [ship, host] : [host, ship]
  from.power.cableW -= flowW
  to.power.cableW += flowW
  spareW.set(from, (spareW.get(from) ?? 0) - flowW)
  spareW.set(to, (spareW.get(to) ?? 0) + flowW)
}

/** Moves as much as goes through the cable, one thing after the other. */
function moveAll(world: World, ship: Ship, host: Ship, mostKg: number): void {
  const { docked } = ship
  if (!docked) return
  let budgetKg = mostKg
  for (const order of [...docked.transfers]) {
    if (budgetKg < NOTHING_KG) return
    const wantedKg = Math.min(budgetKg, order.leftKg ?? Infinity)
    const movedKg = move(world, ship, host, order, wantedKg)
    budgetKg -= movedKg
    if (order.leftKg !== null) order.leftKg -= movedKg
    const isDone = order.leftKg !== null && order.leftKg < smallestKg(order.item)
    // If less could be moved than there was time for, there is no more of it, or no more room.
    if (isDone || movedKg < wantedKg - smallestKg(order.item))
      docked.transfers = docked.transfers.filter((other) => other !== order)
  }
}

/** Rounds can only be moved whole. */
const smallestKg = (item: string): number =>
  item.startsWith('ammo-') ? cartridge(Number(item.slice(5))).massKg : NOTHING_KG

function move(world: World, ship: Ship, host: Ship, { item, give }: Transfer, kg: number): number {
  if (isTrader(host)) return give ? sell(world, ship, item, kg) : buy(world, ship, item, kg)
  const [from, to] = give ? [ship, host] : [host, ship]
  if (item === FUEL) return storeFuel(to, takeFuel(from, Math.min(kg, roomForFuelKg(to))))
  const there = contentsOf(from).find((each) => itemKey(each) === item)
  const taken = there && take(from, item, Math.min(kg, roomForItemKg(to, there)))
  if (!taken) return 0
  const storedKg = store(to, taken)
  const backKg = itemMassKg(taken) - storedKg
  if (backKg > NOTHING_KG) store(from, lotOf(taken, backKg))
  return storedKg
}

function pay(corporation: Corporation, credits: number): void {
  corporation.credits += credits
  if (credits > 0) corporation.earned += credits
  else corporation.spent -= credits
}

function sell(world: World, ship: Ship, item: string, kg: number): number {
  const market = marketAt(world.seed, world.time)
  const there = contentsOf(ship).find((each) => itemKey(each) === item)
  const price = there?.type === 'ore' ? orePrice(market, there.mix) : offerFor(market, item)?.buysAt
  const sold = price ? take(ship, item, kg) : null
  if (!price || !sold) return 0
  pay(world.corporations[ship.team], (itemMassKg(sold) / 1000) * price)
  return itemMassKg(sold)
}

function buy(world: World, ship: Ship, item: string, kg: number): number {
  const corporation = world.corporations[ship.team]
  const price = offerFor(marketAt(world.seed, world.time), item)?.sellsAt
  if (!price) return 0
  const affordableKg = Math.min(kg, (corporation.credits / price) * 1000)
  const boughtKg = item === FUEL ? storeFuel(ship, affordableKg) : store(ship, lotOf(newItem(item), affordableKg))
  pay(corporation, (-boughtKg / 1000) * price)
  corporation.credits = Math.max(0, corporation.credits)
  return boughtKg
}

/** Something new to put in a hold, by its key. */
function newItem(key: string): CargoItem {
  const [type, what] = key.split('-')
  return type === 'ammo'
    ? { type, calibreMm: Number(what), rounds: 1 }
    : { type: 'material', material: what as Material, kg: 1 }
}
