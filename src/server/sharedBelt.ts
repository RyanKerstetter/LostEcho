import type { ClientMessage, SandboxAction } from '../net/protocol.ts'
import { createCursor, type Cursor, takeSnapshot } from '../net/snapshot.ts'
import { applyCommand } from '../sim/commands.ts'
import type { KnownRock } from '../sim/computer/chart.ts'
import { type Bulletin, createPicture } from '../sim/computer/picture.ts'
import { anything, chartRock, removeShip, reviveShip, type SavedShip, saveShip, spawnShip } from '../sim/fleet.ts'
import type { Vec3 } from '../sim/math/vec3.ts'
import { OpenBelt } from '../sim/openBelt.ts'
import { attempt, fields, list, number, object, optional, text } from '../sim/reading.ts'
import { createSandbox, savedBulletins, savedChart, savedCorporation, savedMined } from '../sim/sandbox.ts'
import { TICK_S } from '../sim/settings.ts'
import { dropTarget, isStation, type Ship, type TeamId } from '../sim/ship.ts'
import { BRAWLER_PLANS } from '../sim/ships/brawler.ts'
import { type Corporation, newCorporation } from '../sim/trade/market.ts'
import { openTradePost } from '../sim/trade/tradePost.ts'
import { FIGHT_LASTS_S, isInFight } from '../sim/weapons/fight.ts'
import { stepWorld, type World } from '../sim/world.ts'
import type { Client, Player } from './lobbies.ts'
import { catchUp, SAVE_EVERY_MS, TICKS_PER_SNAPSHOT } from './pace.ts'

/**
 * The asteroid belt that all players of this server are in together. It has no end and nobody wins. Everyone is on a team of
 * their own. The ships of somebody who has left are taken out of it, so that nothing can happen to them. Their station stays
 * where it is and goes on working, but nothing can damage it. While nobody is there at all, time stands still.
 */

/** Someone whose ships are in the belt. */
interface Member {
  player: Player
  team: TeamId
  /** Null once they have left. Their ships stay a little longer. */
  client: Client | null
  leftAt: number
  cursor: Cursor
  /** The last time that one of their ships shot or was shot at, in the time of the belt. */
  foughtAt: number
}

/** The belt as it is saved. Everything else about it follows from its seed. */
interface SavedBelt {
  version: 3
  seed: number
  tick: number
  mined: Record<string, number>
  /** Everybody's stations, with the id of the account that each belongs to. */
  stations: SavedStation[]
}
interface SavedStation {
  owner: string
  ship: SavedShip
}

/** What a player has in the belt, as it is saved in their account. */
interface SavedFleet {
  version: 1
  ships: SavedShip[]
  chart: KnownRock[]
  /** Fleets from before there was any trade don't have these. */
  bulletins?: Bulletin[]
  corporation?: Corporation
}

interface Options {
  now(): number
  /** Picks the belt, the first time that anyone goes there. */
  seed(): number
  file: { load(): unknown; keep(belt: SavedBelt): void }
}

export type SharedBelt = ReturnType<typeof createSharedBelt>

const SHIPS_PER_PLAYER = 3
const STATIONS_PER_PLAYER = 1
/** The ship of somebody who has never been here: one that can mine. */
const FIRST_SHIP = 'prospector'
/** New players start within this distance of the middle, and this far from anyone else. */
const STARTS_WITHIN_M = 120_000
const STARTS_AWAY_M = 20_000
/** Ships stay this long after their player has left, or until a fight is over. */
const STAYS_MS = 60_000

type ReadBelt = Omit<SavedBelt, 'version' | 'stations'> & { stations: { owner: string; ship: unknown }[] }
const readBelt = object<ReadBelt>({
  seed: number(0, 2 ** 32),
  tick: number(0, Number.MAX_SAFE_INTEGER),
  mined: savedMined,
  stations: list(object({ owner: text(64), ship: anything }), 100_000),
})
/** In version 1 rocks got smaller as they were mined. Since then they don't, and all of them are as new again. */
const savedBelt = attempt((value) => {
  const saved = fields(value)
  return readBelt(saved.version === 3 ? saved : { ...saved, mined: {}, stations: [] })
})
const savedFleet = attempt(
  object<Omit<SavedFleet, 'version' | 'ships'> & { ships: unknown[] }>({
    ships: list(anything, 100),
    chart: savedChart,
    bulletins: optional(savedBulletins),
    corporation: optional(savedCorporation),
  }),
)

export function createSharedBelt({ now, seed, file }: Options) {
  const saved = savedBelt(file.load())
  const world = openBelt(saved, seed)
  const members = new Set<Member>()
  const pace = { steppedTo: now() }
  let savedAt = now()
  /** The team of everyone who has been here since the server started, or has a station here, by the id of their account. */
  const teams = new Map<string, TeamId>()

  const teamOf = (accountId: string): TeamId => {
    const team = teams.get(accountId) ?? teams.size + 1
    teams.set(accountId, team)
    return team
  }
  const memberAt = (client: Client): Member | null => [...members].find((member) => member.client === client) ?? null
  const stationsOf = (team: TeamId): Ship[] => world.ships.filter((ship) => ship.team === team && isStation(ship))
  /** The ships of a player, without their station. */
  const crew = ({ team }: Member): Ship[] => world.ships.filter((ship) => ship.team === team && !isStation(ship))
  const isFighting = ({ foughtAt }: Member): boolean => world.time - foughtAt < FIGHT_LASTS_S
  const isEmpty = (): boolean => ![...members].some(({ client }) => client)

  const keepFleet = (member: Member) => {
    const ships = crew(member)
      .filter(({ destroyed }) => !destroyed)
      .flatMap((ship) => saveShip(world, ship) ?? [])
    const { chart, bulletins } = world.pictures[member.team]
    const fleet: SavedFleet = {
      version: 1,
      ships,
      chart: [...chart],
      bulletins: [...bulletins.values()],
      corporation: world.corporations[member.team],
    }
    member.player.keepBelt(fleet)
  }

  const savedStations = (): SavedStation[] =>
    [...teams].flatMap(([owner, team]) =>
      stationsOf(team)
        .filter(({ destroyed }) => !destroyed)
        .flatMap((station) => {
          const ship = saveShip(world, station)
          return ship ? [{ owner, ship }] : []
        }),
    )

  /** Ships and ore are saved together with the rocks they came from, so that nothing is ever there twice. */
  const saveAll = () => {
    savedAt = now()
    for (const member of members) keepFleet(member)
    const { rocks, tick } = world
    const mined = (rocks as OpenBelt).mined()
    file.keep({ version: 3, seed: world.seed, tick, mined, stations: savedStations() })
  }

  /** From now on nothing happens to a station, and it takes orders from nobody. */
  const leaveAlone = (station: Ship) => {
    station.safe = true
    dropTarget(station)
  }

  /** Takes someone's ships out of the belt. They will be back in the same place. */
  const stow = (member: Member) => {
    const { team } = member
    keepFleet(member)
    for (const ship of crew(member)) removeShip(world, ship.id)
    for (const station of stationsOf(team)) {
      if (station.destroyed) removeShip(world, station.id)
      else leaveAlone(station)
    }
    delete world.pictures[team]
    delete world.corporations[team]
    members.delete(member)
  }

  for (const { owner, ship } of saved?.stations ?? []) {
    const station = reviveShip(world, teamOf(owner), ship)
    if (station) leaveAlone(station)
  }
  openTradePost(world)

  const somewhere = (): Vec3 => {
    const around = world.rng.range(0, 2 * Math.PI)
    const out = STARTS_WITHIN_M * Math.sqrt(world.rng.next())
    return { x: out * Math.cos(around), y: 0, z: out * Math.sin(around) }
  }

  /** Gives a player a new ship: beside those they have, or somewhere near the start of the belt if they have none left. */
  const addShip = (member: Member, choices: (string | null)[], nearId: number | null = null): string | null => {
    const { team, player } = member
    const own = [...crew(member), ...stationsOf(team)].filter(({ destroyed }) => !destroyed)
    const near = own.find(({ id }) => id === nearId) ?? own[0] ?? null
    const place = { team, near, around: somewhere(), awayFromOthersM: STARTS_AWAY_M }
    for (const id of choices) {
      const plans = id === null ? null : player.findShip(id)
      if (plans && spawnShip(world, { ...place, plans })) return id
    }
    return null
  }

  const board = (client: Client, player: Player): Member => {
    const team = teamOf(player.id)
    const member: Member = { player, team, client, leftAt: 0, cursor: createCursor(), foughtAt: -Infinity }
    members.add(member)
    const picture = (world.pictures[team] = createPicture(team))
    const fleet = savedFleet(player.loadBelt())
    world.corporations[team] = fleet?.corporation ?? newCorporation()
    for (const station of stationsOf(team)) station.safe = false
    for (const rock of fleet?.chart ?? []) chartRock(world, picture.chart, rock)
    for (const bulletin of fleet?.bulletins ?? []) picture.bulletins.set(bulletin.id, bulletin)
    for (const ship of fleet?.ships ?? []) if (crew(member).length < SHIPS_PER_PLAYER) reviveShip(world, team, ship)
    const choices = fleet ? [player.lastShip, FIRST_SHIP] : [FIRST_SHIP]
    if (crew(member).length === 0 && !addShip(member, choices)) {
      // Somebody's own ship may no longer fit together, but this one always does.
      spawnShip(world, { plans: BRAWLER_PLANS, team, near: null, around: somewhere(), awayFromOthersM: STARTS_AWAY_M })
    }
    return member
  }

  const leave = (client: Client) => {
    const member = memberAt(client)
    if (!member) return
    member.client = null
    member.leftAt = now()
    if (isEmpty()) saveAll()
  }

  const act = (member: Member, action: SandboxAction) => {
    if ((action.type !== 'spawn' && action.type !== 'remove') || isFighting(member)) return
    const ships = crew(member)
    const stations = stationsOf(member.team)
    if (action.type === 'remove') {
      const mayGo = [...(ships.length > 1 ? ships : []), ...stations]
      if (mayGo.some(({ id }) => id === action.shipId)) removeShip(world, action.shipId)
      return
    }
    if (action.enemy) return
    const station = member.player.findShip(action.designId)?.hull.station === true
    const [alike, most] = station ? [stations, STATIONS_PER_PLAYER] : [ships, SHIPS_PER_PLAYER]
    const wreck = alike.find(({ destroyed }) => destroyed)
    if (alike.length >= most && wreck) removeShip(world, wreck.id)
    const added = addShip(member, [action.designId], action.nearId)
    if (added && !station) member.player.setLastShip(added)
  }

  const noteFights = () => {
    for (const member of members)
      if (crew(member).some((ship) => isInFight(ship, world.time))) member.foughtAt = world.time
  }

  const step = () => {
    stepWorld(world)
    noteFights()
    if (world.tick % TICKS_PER_SNAPSHOT !== 0) return
    for (const { client, team, cursor } of members)
      client?.send({ type: 'snapshot', snapshot: takeSnapshot(world, team, cursor) })
  }

  return {
    world: world as Readonly<World>,

    count: () => members.size,
    has: (client: Client): boolean => memberAt(client) !== null,

    /** Brings a player into the belt, or back to their ships if those are still there. */
    enter(client: Client, player: Player): void {
      // Time didn't pass while nobody was here.
      if (isEmpty()) pace.steppedTo = now()
      let member = [...members].find((each) => each.player.id === player.id)
      if (member) {
        member.client?.send({ type: 'refused', reason: 'elsewhere' })
        Object.assign(member, { client, player, cursor: createCursor() })
      } else member = board(client, player)
      const { sun, shipsPerTeam, stationsPerTeam } = world
      client.send({ type: 'match', mode: 'belt', team: member.team, sun, shipsPerTeam, stationsPerTeam })
    },

    receive(client: Client, message: ClientMessage): void {
      const member = memberAt(client)
      if (!member) return
      if (message.type === 'command') applyCommand(world, member.team, message.command)
      if (message.type === 'sandbox') act(member, message.action)
      if (message.type === 'leave') leave(client)
    },

    leave,

    /** Moves the belt forward to the present. Call this often. */
    update(): void {
      if (isEmpty()) pace.steppedTo = now()
      catchUp(pace, now(), step)
      for (const member of members) {
        if (member.client || now() - member.leftAt < STAYS_MS) continue
        // With nobody there, a fight can't go on.
        if (isEmpty() || !isFighting(member)) stow(member)
      }
      if (members.size > 0 && now() - savedAt >= SAVE_EVERY_MS) saveAll()
    },

    saveAll,
  }
}

function openBelt(saved: ReadBelt | null, seed: () => number): World {
  const world = createSandbox(saved?.seed ?? seed(), saved?.mined)
  const tick = saved?.tick ?? 0
  return {
    ...{ ...world, tick, time: tick * TICK_S, pictures: {}, corporations: {} },
    ...{ shipsPerTeam: SHIPS_PER_PLAYER, stationsPerTeam: STATIONS_PER_PLAYER },
  }
}
