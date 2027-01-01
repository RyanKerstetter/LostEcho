import { randomBytes, randomInt } from 'node:crypto'
import type {
  ClientMessage,
  LobbyView,
  Mode,
  RefusedReason,
  SandboxAction,
  SeatView,
  ServerMessage,
  Side,
} from '../net/protocol.ts'
import { createCursor, type Cursor, takeSnapshot } from '../net/snapshot.ts'
import { createCommander } from '../sim/ai/commander.ts'
import { applyCommand, type Command } from '../sim/commands.ts'
import { attempt, flag, object } from '../sim/reading.ts'
import { refillShip, removeShip, spawnShip } from '../sim/fleet.ts'
import { changeTeam, createSandbox, loadSandbox, saveSandbox } from '../sim/sandbox.ts'
import { isStation, type Ship, type TeamId } from '../sim/ship.ts'
import { SETTINGS } from '../sim/settings.ts'
import type { Blueprint } from '../sim/ships/blueprint.ts'
import { BRAWLER_PLANS } from '../sim/ships/brawler.ts'
import { shipProblems } from '../sim/ships/checks.ts'
import { isTrader, openTradePost } from '../sim/trade/tradePost.ts'
import { createWorld, stepWorld, type World } from '../sim/world.ts'
import { catchUp, SAVE_EVERY_MS, TICKS_PER_SNAPSHOT } from './pace.ts'

/** One player's connection. The real one is a WebSocket; tests use a stand-in. */
export interface Client {
  send(message: ServerMessage): void
  /** Null until they have logged in. */
  player: Player | null
}

/** What the lobbies need to know about someone, and what they keep for them. */
export interface Player {
  id: string
  name: string
  /** The ship they spawned last. */
  lastShip: string | null
  setLastShip(designId: string): void
  /** Finds a ship that they may use. */
  findShip(designId: string): Blueprint | null
  hasSandbox(): boolean
  loadSandbox(): unknown
  keepSandbox(sandbox: unknown): void
  /** The same for what they have in the shared belt. */
  loadBelt(): unknown
  keepBelt(fleet: unknown): void
}

interface Seat {
  token: string
  player: Player
  client: Client | null
  leftAt: number
  cursor: Cursor
  team: TeamId
  /** In the sandbox: sees and controls the ships of both teams. */
  developer: boolean
}

/** Some ships that are all alike, for a side of a battle. */
interface Picked {
  designId: string
  plans: Blueprint
  count: number
}

interface Lobby {
  code: string
  mode: Mode
  /** The host's ships, which are also the guest's while both get the same. */
  fleet: Picked[]
  /** What was picked for the guest alone. Null until the host first wants different ships. */
  guestFleet: Picked[] | null
  sameShips: boolean
  seats: [Seat | null, Seat | null]
  world: World | null
  /** When the match was last moved forward, in milliseconds. */
  steppedTo: number
  /** When the sandbox was last saved, and how far it had got by then. */
  savedAt: number
  savedTick: number
}

/** Someone in a match that has started. */
interface Playing {
  lobby: Lobby
  seat: Seat
  world: World
}

interface Options {
  now(): number
  /** Picks the belt for a new match. */
  seed(): number
}

export type Lobbies = ReturnType<typeof createLobbies>

/** No letters or digits that look alike: no I, O, 0 or 1. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 5
/** A player who drops out keeps their seat for this long. After that, someone else with the code may take it. */
const HOLD_SEAT_MS = 15_000
const FORGET_EMPTY_MS = 5 * 60_000

/** What both sides get in a battle until the host picks something else. */
const usualFleet = (): Picked[] => [{ designId: BRAWLER_PLANS.id, plans: BRAWLER_PLANS, count: SETTINGS.shipsPerTeam }]
const fleetOf = ({ fleet, guestFleet, sameShips }: Lobby, side: Side): Picked[] =>
  side === 'guest' && !sameShips && guestFleet ? guestFleet : fleet
const isBattleShip = (plans: Blueprint): boolean => !plans.hull.station && shipProblems(plans).length === 0

const otherTeam = (team: TeamId): TeamId => (team === 0 ? 1 : 0)
/** The ships of a team that can fly, without its stations. */
const crew = ({ ships }: World, team: TeamId): Ship[] => ships.filter((ship) => ship.team === team && !isStation(ship))

/** All lobbies and running matches on this server, kept in memory. */
export function createLobbies({ now, seed }: Options) {
  const lobbies = new Map<string, Lobby>()

  const find = (client: Client): { lobby: Lobby; seat: Seat; isHost: boolean } | null => {
    for (const lobby of lobbies.values())
      for (const seat of lobby.seats)
        if (seat?.client === client) return { lobby, seat, isHost: seat === lobby.seats[0] }
    return null
  }

  const findPlaying = (client: Client): Playing | null => {
    const { lobby, seat } = find(client) ?? {}
    return lobby?.world && seat ? { lobby, seat, world: lobby.world } : null
  }

  const viewSeat = (seat: Seat | null): SeatView =>
    seat ? { state: seat.client ? 'connected' : 'away', name: seat.player.name } : { state: 'empty', name: null }

  const tellPlayers = (of: Lobby) => {
    const { code, mode, sameShips, seats, world } = of
    const [host, guest] = seats
    const picked = (side: Side) =>
      fleetOf(of, side).map(({ designId, plans, count }) => ({ designId, name: plans.name, count }))
    seats.forEach((seat, i) => {
      const lobby = (token: string): LobbyView => ({
        code,
        mode,
        you: i as LobbyView['you'],
        token,
        players: [viewSeat(host), viewSeat(guest)],
        started: world !== null,
        hasSaved: host?.player.hasSandbox() ?? false,
        fleets: { host: picked('host'), guest: picked('guest') },
        sameShips,
      })
      seat?.client?.send({ type: 'lobby', lobby: lobby(seat.token) })
    })
  }

  /** The sandbox belongs to the host, and is kept in their account. */
  const save = (lobby: Lobby) => {
    const { mode, world, seats } = lobby
    const [host] = seats
    lobby.savedAt = now()
    if (mode !== 'sandbox' || !world || !host || world.tick === lobby.savedTick) return
    lobby.savedTick = world.tick
    host.player.keepSandbox({ ...saveSandbox(world), developer: host.developer })
  }

  const close = (lobby: Lobby, reason: RefusedReason) => {
    save(lobby)
    lobbies.delete(lobby.code)
    const [host, guest] = lobby.seats
    host?.client?.send({ type: 'refused', reason })
    guest?.client?.send({ type: 'refused', reason: 'closed' })
  }

  const newCode = (): string => {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    return lobbies.has(code) ? newCode() : code
  }

  const sendMatch = ({ mode }: Lobby, seat: Seat | null, world: World) => {
    if (!seat) return
    const { sun, stationsPerTeam } = world
    // Nobody gets more ships in a battle, and one side may have fewer than the other.
    const shipsPerTeam = mode === 'battle' ? crew(world, seat.team).length : world.shipsPerTeam
    seat.client?.send({ type: 'match', mode, team: seat.team, sun, shipsPerTeam, stationsPerTeam })
  }

  const sit = (lobby: Lobby, place: 0 | 1, client: Client, player: Player) => {
    const { world, mode, seats } = lobby
    const before = seats[place]
    const other = seats[place === 0 ? 1 : 0]
    const seat: Seat = {
      token: before?.token ?? randomBytes(16).toString('hex'),
      player,
      client,
      leftAt: 0,
      cursor: createCursor(),
      team: before?.team ?? (mode === 'sandbox' && other ? otherTeam(other.team) : place),
      developer: before?.developer ?? false,
    }
    seats[place] = seat
    if (world) {
      if (mode === 'sandbox') giveShip(lobby, world, seat)
      else if (place === 1) world.commanders = []
    }
    tellPlayers(lobby)
    if (world) sendMatch(lobby, seat, world)
  }

  const join = (client: Client, player: Player, typedCode: string, token: string | null) => {
    const lobby = lobbies.get(typedCode.trim().toUpperCase())
    if (!lobby) return client.send({ type: 'refused', reason: 'not-found' })
    const { seats, mode } = lobby
    const own = seats.findIndex(
      (seat) => seat && (seat.token === token || (!seat.client && seat.player.id === player.id)),
    )
    if (own >= 0) return sit(lobby, own as 0 | 1, client, player)
    const isFree = (seat: Seat | null, i: number) => {
      if (!seat) return true
      // A sandbox is its host's own, so nobody else ever gets that seat.
      return !seat.client && now() - seat.leftAt > HOLD_SEAT_MS && !(mode === 'sandbox' && i === 0)
    }
    const free = seats.findIndex(isFree)
    if (free < 0) return client.send({ type: 'refused', reason: 'full' })
    // A stranger taking over an abandoned seat must not inherit its token.
    if (seats[free]) seats[free] = null
    sit(lobby, free as 0 | 1, client, player)
  }

  const disconnect = (client: Client) => {
    const place = find(client)
    if (!place) return
    const { lobby, seat, isHost } = place
    seat.client = null
    seat.leftAt = now()
    if (isHost) save(lobby)
    tellPlayers(lobby)
  }

  const leave = (client: Client) => {
    const place = find(client)
    if (!place) return
    const { lobby, isHost } = place
    if (lobby.world) return disconnect(client)
    lobby.seats[isHost ? 0 : 1] = null
    if (isHost) close(lobby, 'closed')
    else tellPlayers(lobby)
  }

  const start = (client: Client, fresh: boolean) => {
    const place = find(client)
    if (!place?.isHost || place.lobby.world) return
    const { lobby, seat } = place
    if (lobby.mode === 'sandbox') openSandbox(lobby, seat, fresh)
    else {
      // The host may have changed a design since they picked it.
      const plansFor = (side: Side) =>
        fleetOf(lobby, side).flatMap(({ designId, plans, count }): Blueprint[] => {
          const newest = seat.player.findShip(designId)
          return Array.from({ length: count }, () => (newest && isBattleShip(newest) ? newest : plans))
        })
      const [own, others] = [plansFor('host'), plansFor('guest')]
      if (own.length === 0 || others.length === 0) return
      lobby.world = createWorld(seed(), own, others)
      if (!lobby.seats[1]) lobby.world.commanders = [createCommander(1)]
    }
    lobby.steppedTo = lobby.savedAt = now()
    tellPlayers(lobby)
    for (const each of lobby.seats) if (lobby.world) sendMatch(lobby, each, lobby.world)
  }

  const setSameShips = (client: Client, same: boolean) => {
    const place = find(client)
    if (!place?.isHost || place.lobby.world) return
    const { lobby } = place
    lobby.sameShips = same
    if (!same) lobby.guestFleet ??= lobby.fleet.map((picked) => ({ ...picked }))
    tellPlayers(lobby)
  }

  const changeFleet = (client: Client, side: Side, designId: string, add: boolean) => {
    const place = find(client)
    if (!place?.isHost || place.lobby.world) return
    const { lobby, seat } = place
    const fleet = fleetOf(lobby, side)
    const known = fleet.find((picked) => picked.designId === designId)
    if (add) {
      const plans = seat.player.findShip(designId)
      const total = fleet.reduce((sum, { count }) => sum + count, 0)
      if (!plans || !isBattleShip(plans) || total >= SETTINGS.mostShipsPerTeam) return
      if (known) Object.assign(known, { plans, count: known.count + 1 })
      else fleet.push({ designId, plans, count: 1 })
    } else if (known) {
      known.count--
      if (known.count === 0) fleet.splice(fleet.indexOf(known), 1)
    }
    tellPlayers(lobby)
  }

  const openSandbox = (lobby: Lobby, host: Seat, fresh: boolean) => {
    // The same sandbox can't be open twice, or one would be saved over the other.
    for (const other of lobbies.values())
      if (other !== lobby && other.mode === 'sandbox' && other.world && other.seats[0]?.player.id === host.player.id)
        close(other, 'elsewhere')
    const saved = fresh ? null : host.player.loadSandbox()
    const world = loadSandbox(saved) ?? createSandbox(seed())
    openTradePost(world)
    host.developer = readDeveloper(saved)?.developer ?? false
    if (crew(world, host.team).length === 0 && crew(world, otherTeam(host.team)).length > 0)
      host.team = otherTeam(host.team)
    lobby.world = world
    lobby.savedTick = -1
    for (const seat of lobby.seats) {
      if (!seat) continue
      if (seat !== host) seat.team = otherTeam(host.team)
      giveShip(lobby, world, seat)
    }
  }

  /** Makes sure that a player in the sandbox has something to fly: the ship they used last, if nothing is there. */
  const giveShip = (lobby: Lobby, world: World, seat: Seat) => {
    if (crew(world, seat.team).length > 0) return
    const { lastShip } = seat.player
    const own = lastShip === null ? null : seat.player.findShip(lastShip)
    const near = world.ships.find((ship) => !isTrader(ship)) ?? null
    for (const plans of [own, BRAWLER_PLANS]) if (plans && spawnShip(world, { plans, team: seat.team, near })) return
    followShips(lobby, world)
  }

  /** Moves players whose team has no ships left over to the other one. */
  const followShips = ({ seats }: Lobby, world: World) => {
    for (const seat of seats) if (seat && crew(world, seat.team).length === 0) switchTeam(seat, otherTeam(seat.team))
  }

  const switchTeam = (seat: Seat, team: TeamId) => {
    seat.team = team
    seat.cursor = createCursor()
  }

  const command = (client: Client, order: Command) => {
    const playing = findPlaying(client)
    if (playing) applyCommand(playing.world, playing.seat.team, order)
  }

  const act = (client: Client, action: SandboxAction) => {
    const playing = findPlaying(client)
    if (playing?.lobby.mode !== 'sandbox') return
    const { lobby, seat, world } = playing
    if (action.type === 'developer') {
      seat.developer = action.on
      return
    }
    if (action.type === 'spawn') {
      const plans = seat.player.findShip(action.designId)
      if (!plans || (action.enemy && !seat.developer)) return
      const own = crew(world, seat.team)
      const near = own.find(({ id }) => id === action.nearId) ?? own[0] ?? null
      const added = spawnShip(world, { plans, team: action.enemy ? otherTeam(seat.team) : seat.team, near })
      if (added && !action.enemy && !isStation(added)) seat.player.setLastShip(action.designId)
      return
    }

    const ship = world.ships.find(({ id }) => id === action.shipId)
    if (!ship || isTrader(ship) || (ship.team !== seat.team && !seat.developer)) return
    if (action.type === 'remove') {
      const inUse = lobby.seats.some((each) => each?.client && each.team === ship.team)
      if (!inUse || isStation(ship) || crew(world, ship.team).length > 1) removeShip(world, ship.id)
      return
    }
    if (!seat.developer) return
    switch (action.type) {
      case 'changeTeam':
        if (changeTeam(world, ship.id, otherTeam(ship.team))) followShips(lobby, world)
        return
      case 'pilot':
        if (ship.team !== seat.team) switchTeam(seat, ship.team)
        return
      case 'refill':
        refillShip(ship)
    }
  }

  const step = (lobby: Lobby, world: World) => {
    // Nobody misses anything in the sandbox: it waits until someone is back.
    if (lobby.mode === 'sandbox' && !lobby.seats.some((seat) => seat?.client)) lobby.steppedTo = now()
    catchUp(lobby, now(), () => {
      stepWorld(world)
      if (world.tick % TICKS_PER_SNAPSHOT !== 0) return
      for (const seat of lobby.seats) {
        if (!seat?.client) continue
        const { client, team, cursor, developer } = seat
        client.send({ type: 'snapshot', snapshot: takeSnapshot(world, team, cursor, developer) })
      }
    })
    if (now() - lobby.savedAt >= SAVE_EVERY_MS) save(lobby)
  }

  return {
    count: () => lobbies.size,

    receive(client: Client, message: ClientMessage): void {
      const { player } = client
      if (!player) return
      switch (message.type) {
        case 'create': {
          leave(client)
          const lobby: Lobby = {
            code: newCode(),
            mode: 'sandbox',
            fleet: usualFleet(),
            guestFleet: null,
            sameShips: true,
            seats: [null, null],
            world: null,
            steppedTo: 0,
            savedAt: 0,
            savedTick: -1,
          }
          lobbies.set(lobby.code, lobby)
          return sit(lobby, 0, client, player)
        }
        case 'mode': {
          const place = find(client)
          if (!place?.isHost || place.lobby.world) return
          place.lobby.mode = message.mode
          return tellPlayers(place.lobby)
        }
        case 'fleet':
          return changeFleet(client, message.side, message.designId, message.add)
        case 'sameShips':
          return setSameShips(client, message.same)
        case 'join':
          leave(client)
          return join(client, player, message.code, message.token)
        case 'start':
          return start(client, message.fresh)
        case 'leave':
          return leave(client)
        case 'command':
          return command(client, message.command)
        case 'sandbox':
          return act(client, message.action)
      }
    },

    disconnect,

    /** Moves every match forward to the present. Call this often. */
    update(): void {
      for (const lobby of lobbies.values()) {
        const taken = lobby.seats.filter((seat) => seat !== null)
        const emptyFor = taken.some((seat) => seat.client) ? 0 : now() - Math.max(...taken.map((seat) => seat.leftAt))
        const host = lobby.seats[0]
        if (emptyFor > FORGET_EMPTY_MS) close(lobby, 'closed')
        else if (lobby.world) step(lobby, lobby.world)
        else if (host && !host.client && now() - host.leftAt > HOLD_SEAT_MS) close(lobby, 'closed')
      }
    },

    /** Saves every sandbox, because the server is about to stop. */
    saveAll(): void {
      for (const lobby of lobbies.values()) save(lobby)
    },
  }
}

const readDeveloper = attempt(object<{ developer: boolean }>({ developer: flag }))
