import { randomBytes, randomInt } from 'node:crypto'
import type { ClientMessage, RefusedReason, SeatState, ServerMessage } from '../net/protocol.ts'
import { createCursor, type Cursor, takeSnapshot } from '../net/snapshot.ts'
import { createCommander } from '../sim/ai/commander.ts'
import { applyCommand } from '../sim/commands.ts'
import { TICK_S } from '../sim/settings.ts'
import type { TeamId } from '../sim/ship.ts'
import { createWorld, stepWorld, type World } from '../sim/world.ts'

/** One player's connection. The real one is a WebSocket; tests use a stand-in. */
export interface Client {
  send(message: ServerMessage): void
}

interface Seat {
  token: string
  client: Client | null
  leftAt: number
  cursor: Cursor
}

interface Lobby {
  code: string
  seats: [Seat | null, Seat | null]
  world: World | null
  /** Plays the second side for as long as nobody has ever sat there. */
  ai: ReturnType<typeof createCommander>
  /** When the match was last moved forward, in milliseconds. */
  steppedTo: number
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
const TICKS_PER_SNAPSHOT = 2
/** If the server falls this far behind, it skips the missing time instead of trying to catch up. */
const MOST_CATCH_UP_MS = 500

/** All lobbies and running matches on this server, kept in memory. */
export function createLobbies({ now, seed }: Options) {
  const lobbies = new Map<string, Lobby>()

  const find = (client: Client): { lobby: Lobby; team: TeamId } | null => {
    for (const lobby of lobbies.values()) {
      for (const team of [0, 1] as const) if (lobby.seats[team]?.client === client) return { lobby, team }
    }
    return null
  }

  const stateOf = (seat: Seat | null): SeatState => (seat ? (seat.client ? 'connected' : 'away') : 'empty')

  const tellPlayers = (lobby: Lobby) => {
    lobby.seats.forEach((seat, i) =>
      seat?.client?.send({
        type: 'lobby',
        lobby: {
          code: lobby.code,
          you: i as TeamId,
          token: seat.token,
          players: [stateOf(lobby.seats[0]), stateOf(lobby.seats[1])],
          started: lobby.world !== null,
        },
      }),
    )
  }

  const close = (lobby: Lobby, reason: RefusedReason) => {
    lobbies.delete(lobby.code)
    for (const seat of lobby.seats) seat?.client?.send({ type: 'refused', reason })
  }

  const newCode = (): string => {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    return lobbies.has(code) ? newCode() : code
  }

  const sit = (lobby: Lobby, team: TeamId, client: Client) => {
    const token = lobby.seats[team]?.token ?? randomBytes(16).toString('hex')
    lobby.seats[team] = { token, client, leftAt: 0, cursor: createCursor() }
    tellPlayers(lobby)
    if (lobby.world) client.send({ type: 'match', team, sun: lobby.world.sun })
  }

  const join = (client: Client, typedCode: string, token: string | null) => {
    const lobby = lobbies.get(typedCode.trim().toUpperCase())
    if (!lobby) return client.send({ type: 'refused', reason: 'not-found' })
    const own = token ? lobby.seats.findIndex((seat) => seat?.token === token) : -1
    if (own >= 0) return sit(lobby, own as TeamId, client)
    const free = lobby.seats.findIndex((seat) => !seat || (!seat.client && now() - seat.leftAt > HOLD_SEAT_MS))
    if (free < 0) return client.send({ type: 'refused', reason: 'full' })
    // A stranger taking over an abandoned seat must not inherit its token.
    lobby.seats[free as TeamId] = null
    sit(lobby, free as TeamId, client)
  }

  const disconnect = (client: Client) => {
    const place = find(client)
    const seat = place?.lobby.seats[place.team]
    if (!place || !seat) return
    seat.client = null
    seat.leftAt = now()
    tellPlayers(place.lobby)
  }

  const leave = (client: Client) => {
    const place = find(client)
    if (!place) return
    const { lobby, team } = place
    if (lobby.world) return disconnect(client)
    lobby.seats[team] = null
    if (team === 0) close(lobby, 'closed')
    else tellPlayers(lobby)
  }

  const start = (client: Client) => {
    const place = find(client)
    if (!place || place.team !== 0 || place.lobby.world) return
    const { lobby } = place
    lobby.world = createWorld(seed())
    lobby.steppedTo = now()
    tellPlayers(lobby)
    const { sun } = lobby.world
    lobby.seats.forEach((seat, i) => seat?.client?.send({ type: 'match', team: i as TeamId, sun }))
  }

  const step = (lobby: Lobby, world: World) => {
    lobby.steppedTo = Math.max(lobby.steppedTo, now() - MOST_CATCH_UP_MS)
    while (now() - lobby.steppedTo >= TICK_S * 1000) {
      lobby.steppedTo += TICK_S * 1000
      if (!lobby.seats[1]) lobby.ai.think(world)
      stepWorld(world)
      if (world.tick % TICKS_PER_SNAPSHOT !== 0) continue
      lobby.seats.forEach((seat, i) => {
        if (seat?.client)
          seat.client.send({ type: 'snapshot', snapshot: takeSnapshot(world, i as TeamId, seat.cursor) })
      })
    }
  }

  return {
    count: () => lobbies.size,

    receive(client: Client, message: ClientMessage): void {
      switch (message.type) {
        case 'create': {
          leave(client)
          const lobby: Lobby = {
            code: newCode(),
            seats: [null, null],
            world: null,
            ai: createCommander(1),
            steppedTo: 0,
          }
          lobbies.set(lobby.code, lobby)
          return sit(lobby, 0, client)
        }
        case 'join':
          leave(client)
          return join(client, message.code, message.token)
        case 'start':
          return start(client)
        case 'leave':
          return leave(client)
        case 'command': {
          const place = find(client)
          if (place?.lobby.world) applyCommand(place.lobby.world, place.team, message.command)
        }
      }
    },

    disconnect,

    /** Moves every match forward to the present. Call this often. */
    update(): void {
      for (const lobby of lobbies.values()) {
        const taken = lobby.seats.filter((seat) => seat !== null)
        const emptyFor = taken.some((seat) => seat.client) ? 0 : now() - Math.max(...taken.map((seat) => seat.leftAt))
        const host = lobby.seats[0]
        if (emptyFor > FORGET_EMPTY_MS) lobbies.delete(lobby.code)
        else if (lobby.world) step(lobby, lobby.world)
        else if (host && !host.client && now() - host.leftAt > HOLD_SEAT_MS) close(lobby, 'closed')
      }
    },
  }
}
