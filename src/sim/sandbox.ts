import { type KnownRock, type Survey } from './computer/chart.ts'
import { type Bulletin, createPicture } from './computer/picture.ts'
import { anything, chartRock, freeNumber, mix, reviveShip, type SavedShip, saveShip, vector } from './fleet.ts'
import { createRng } from './math/rng.ts'
import { ASTEROID_CLASSES } from './minerals.ts'
import { OpenBelt } from './openBelt.ts'
import {
  attempt,
  fields,
  flag,
  list,
  nullable,
  number,
  object,
  oneOf,
  optional,
  type Reader,
  refuse,
  text,
} from './reading.ts'
import { TICK_S } from './settings.ts'
import { dropTarget, type TeamId } from './ship.ts'
import { disengageAutopilot } from './systems/navigation.ts'
import type { Corporation, Market, Offer } from './trade/market.ts'
import { emptyWorld, type World } from './world.ts'

/**
 * The sandbox: a belt of the player's own to try things out in. Ships of any design come and go as they like, on two sides that
 * fight each other, and nobody wins.
 */

/** More ships than this on a side would slow down the server for everyone. */
export const SHIPS_PER_TEAM = 6
export const STATIONS_PER_TEAM = 2

/** A world in the endless belt. `mined` is what was taken from the rocks that somebody has been at. */
export const createSandbox = (seed: number, mined: Record<string, number> = {}): World => ({
  ...emptyWorld(seed, createRng(seed + 1), new OpenBelt(seed, mined)),
  shipsPerTeam: SHIPS_PER_TEAM,
  stationsPerTeam: STATIONS_PER_TEAM,
})

/** Moves a ship to the other team. Everyone forgets what they knew about signals, because friend and foe have changed. */
export function changeTeam(world: World, shipId: number, team: TeamId): boolean {
  const ship = world.ships.find(({ id }) => id === shipId)
  if (!ship || ship.team === team) return false
  ship.number = freeNumber(world, team)
  ship.team = team
  for (const { team, chart, bulletins } of Object.values(world.pictures))
    world.pictures[team] = { ...createPicture(team), chart, bulletins }
  for (const each of world.ships) {
    if (each === ship || each.docked?.shipId === ship.id) each.docked = null
    if (each.targetId === null) continue
    dropTarget(each)
    if (each.nav.autopilot === 'intercept' || each.nav.autopilot === 'flyby' || each.nav.pointing === 'target')
      disengageAutopilot(each)
  }
  return true
}

/** A sandbox as it is saved. */
export interface SavedSandbox {
  version: 3
  seed: number
  tick: number
  /** What was taken from every rock that was mined, by its id. */
  mined: Record<string, number>
  /** The rocks that each team knows, what it heard on the radio, and its money. */
  charts: KnownRock[][]
  bulletins?: Bulletin[][]
  corporations?: Corporation[]
  ships: (SavedShip & { team: TeamId })[]
}

export function saveSandbox(world: World): SavedSandbox {
  const { seed, tick, rocks, pictures, ships } = world
  return {
    version: 3,
    seed,
    tick,
    mined: rocks instanceof OpenBelt ? rocks.mined() : {},
    charts: Object.values(pictures).map(({ chart }) => [...chart]),
    bulletins: Object.values(pictures).map(({ bulletins }) => [...bulletins.values()]),
    corporations: [world.corporations[0], world.corporations[1]],
    ships: ships.flatMap((ship) => {
      const saved = saveShip(world, ship)
      return saved ? [{ ...saved, team: ship.team }] : []
    }),
  }
}

/** What was found out before asteroids had classes no longer holds, so they have to be scanned again. */
const survey = object<Survey>({ mix, massKg: number(0), takenKg: number(0) })

const knownRock = attempt(
  object<KnownRock>({
    id: text(64),
    position: vector,
    radiusM: number(0, 1e5),
    seed: number(0, 2 ** 32),
    class: optional(oneOf(ASTEROID_CLASSES)),
    survey: attempt(survey),
    saved: flag,
  }),
)

/** The most rocks on a saved chart. Nobody has seen this many. */
const MOST_ROCKS = 200_000
export const savedChart: Reader<KnownRock[]> = (value) =>
  list(knownRock, MOST_ROCKS)(value).filter((rock) => rock !== null)

const price = nullable(number(0, 1e12))
const offer = object<Offer>({ item: text(80), buysAt: price, sellsAt: price })
const bulletin = object<Bulletin>({
  id: number(),
  name: text(64),
  station: flag,
  position: vector,
  radiusM: number(0, 1e4),
  market: nullable(object<Market>({ oreShare: number(0, 1), offers: list(offer, 100) })),
  time: number(),
})
/** Ships have other numbers every time, so the old ones of the bulletins no longer mean anything. */
export const savedBulletins: Reader<Bulletin[]> = (value) =>
  list(
    attempt(bulletin),
    1000,
  )(value)
    .filter((each) => each !== null)
    .map((each, i) => ({ ...each, id: -1 - i }))

const credits = number(0, 1e15)
export const savedCorporation = object<Corporation>({ credits, earned: credits, spent: credits })

export const savedMined: Reader<Record<string, number>> = (value) => {
  const entries = Object.entries(fields(value)).filter(([, kg]) => Number.isFinite(kg) && (kg as number) >= 0)
  return Object.fromEntries(entries) as Record<string, number>
}

const savedShips = list(anything, 1000)
const team = number(0, 1)
const savedWorld = attempt(
  object<Omit<SavedSandbox, 'version' | 'ships'> & { ships: unknown[] }>({
    seed: number(0, 2 ** 32),
    tick: number(0, Number.MAX_SAFE_INTEGER),
    mined: savedMined,
    charts: list(savedChart, 2),
    bulletins: optional(list(savedBulletins, 2)),
    corporations: optional(list(savedCorporation, 2)),
    ships: savedShips,
  }),
)

/**
 * Up to version 1 a sandbox had a small belt of its own. Its ships move to the endless one, where nobody has seen a rock yet. In
 * version 2 rocks got smaller as they were mined. Since then they don't, and all of them are as new again.
 */
function upgrade(data: unknown): unknown {
  const saved = fields(data)
  if (saved.version === 3) return saved
  if (saved.version === 2) return { ...saved, mined: {} }
  return saved.version === 1 ? { ...saved, mined: {}, charts: [] } : refuse()
}

/** Opens a saved sandbox. Whatever in it can't be read, because it is damaged or from another version, is left out. */
export function loadSandbox(data: unknown): World | null {
  const saved = savedWorld(attempt(upgrade)(data))
  if (!saved) return null
  const world = createSandbox(saved.seed, saved.mined)
  world.tick = saved.tick
  world.time = saved.tick * TICK_S
  saved.charts.forEach((rocks, i) => rocks.forEach((rock) => chartRock(world, world.pictures[i].chart, rock)))
  saved.bulletins?.forEach((heard, i) => heard.forEach((each) => world.pictures[i].bulletins.set(each.id, each)))
  saved.corporations?.forEach((corporation, i) => (world.corporations[i] = corporation))
  for (const ship of saved.ships) {
    const side = attempt(team)((ship as { team?: unknown } | null)?.team)
    if (side !== null) reviveShip(world, side, ship)
  }
  return world
}
