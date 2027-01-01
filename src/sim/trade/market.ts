import { MINERALS, type Mix } from '../minerals.ts'
import { type Material, refined } from '../systems/cargo.ts'

/** What things cost, and what a player has earned. Every price is in credits for a tonne. */

export interface Offer {
  /** What it is about: something for the holds by its key (see cargo.ts), or 'fuel'. */
  item: string
  /** What the station pays for it, and what it asks for it. Null if it doesn't. */
  buysAt: number | null
  sellsAt: number | null
}

export interface Market {
  offers: readonly Offer[]
  /** Ore is worth this share of what would come out of it. The station has to refine it first. */
  oreShare: number
}

/** The money of one player. */
export interface Corporation {
  credits: number
  /** Everything that ever came in and went out. */
  earned: number
  spent: number
}

/** Enough for a few loads of fuel. */
export const STARTS_WITH = 25_000
export const newCorporation = (): Corporation => ({ credits: STARTS_WITH, earned: 0, spent: 0 })

const ORE_SHARE = 0.6
/** What a station asks for something that it also buys, compared with what it pays. */
const MARKUP = 1.3

const PAYS: Record<Exclude<Material, 'uranium'>, number> = {
  iron: 100,
  nickel: 900,
  cobalt: 3000,
  silicon: 150,
  carbon: 200,
  magnesium: 250,
  aluminum: 300,
  titanium: 1200,
  tungsten: 4000,
  silver: 20_000,
  gold: 300_000,
  platinum: 350_000,
  ice: 120,
  slag: 30,
}
/** What a ship uses up. Nobody buys any of it back. */
const ASKS: Record<string, number> = {
  fuel: 250,
  'material-uranium': 500_000,
  'ammo-20': 10_000,
  'ammo-40': 10_000,
  'ammo-100': 10_000,
  'ammo-30': 200_000,
  'ammo-60': 200_000,
}

/** A price is at most this much above or below what is usual, and takes this long to get from one level to another. */
const SWING = 0.2
const SWING_S = 5400
/** Prices stay the same for this long. */
const NEW_PRICES_S = 10

const bought = new Map<Market, Map<string, number>>()
let latest: { seed: number; moment: number; market: Market } | null = null

/** The prices at some moment. They wander about, but always the same way in the same belt. */
export function marketAt(seed: number, time: number): Market {
  const moment = Math.floor(time / NEW_PRICES_S)
  if (latest?.seed === seed && latest.moment === moment) return latest.market
  const now = (item: string, usual: number) => usual * (1 + SWING * wander(seed, item, moment * NEW_PRICES_S))
  const market: Market = {
    oreShare: ORE_SHARE,
    offers: [
      ...Object.entries(ASKS).map(([item, usual]) => ({ item, buysAt: null, sellsAt: now(item, usual) })),
      ...Object.entries(PAYS).map(([material, usual]) => {
        const item = `material-${material}`
        const buysAt = now(item, usual)
        return { item, buysAt, sellsAt: buysAt * MARKUP }
      }),
    ],
  }
  latest = { seed, moment, market }
  return market
}

export const offerFor = ({ offers }: Market, item: string): Offer | undefined =>
  offers.find((offer) => offer.item === item)

/** What a tonne of ore brings. */
export function orePrice(market: Market, mix: Mix): number {
  let pays = bought.get(market)
  if (!pays) {
    pays = new Map(market.offers.map(({ item, buysAt }) => [item, buysAt ?? 0]))
    bought.clear()
    bought.set(market, pays)
  }
  return (
    market.oreShare *
    MINERALS.reduce((sum, mineral) => sum + mix[mineral] * (pays.get(`material-${refined(mineral)}`) ?? 0), 0)
  )
}

/** Goes smoothly from one random level between -1 and 1 to the next. */
function wander(seed: number, item: string, time: number): number {
  const step = Math.floor(time / SWING_S)
  const share = time / SWING_S - step
  const level = (at: number) => 2 * random(seed, item, at) - 1
  return level(step) + (level(step + 1) - level(step)) * share * share * (3 - 2 * share)
}

function random(seed: number, item: string, step: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 374761393) ^ Math.imul(step + 1, 668265263)
  for (let i = 0; i < item.length; i++) h = Math.imul(h ^ item.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}
