import type { Command } from '../sim/commands.ts'
import { GUN_KINDS } from '../sim/components/kinds.ts'
import type { Quat } from '../sim/math/quat.ts'
import type { Vec3 } from '../sim/math/vec3.ts'
import {
  attempt,
  byType,
  flag,
  id,
  name,
  nullable,
  number,
  object,
  oneOf,
  type Reader,
  refuse,
  text,
  whole,
} from '../sim/reading.ts'
import type { AutopilotSettings, TeamId } from '../sim/ship.ts'
import type { Blueprint } from '../sim/ships/blueprint.ts'
import { blueprint, fireFrom } from '../sim/ships/read.ts'
import type { Snapshot } from './snapshot.ts'

/** Messages between the player's page and the server, as JSON over one WebSocket at SOCKET_PATH. */
export const SOCKET_PATH = '/ws'

export type ClientMessage =
  /** The first thing a page says. `token` is the one this browser was given when its player registered. */
  | { type: 'hello'; token: string | null }
  | { type: 'register'; name: string }
  /** Saves a ship in the player's account, in place of the one with the same id. */
  | { type: 'save'; ship: Blueprint }
  | { type: 'delete'; id: string }
  /** Goes to the belt that everyone is in together. */
  | { type: 'belt' }
  | { type: 'create' }
  | { type: 'mode'; mode: Mode }
  /** Whether both sides of a battle get the same ships. */
  | { type: 'sameShips'; same: boolean }
  /** Gives one side of a battle one more or one less of a ship. While both get the same ships, it is for both. */
  | { type: 'fleet'; side: Side; designId: string; add: boolean }
  /** `token` is the one from an earlier 'lobby' message, to get the same seat back after reloading the page. */
  | { type: 'join'; code: string; token: string | null }
  /** `fresh` starts a new sandbox instead of carrying on with the saved one. */
  | { type: 'start'; fresh: boolean }
  | { type: 'leave' }
  | { type: 'command'; command: Command }
  | { type: 'sandbox'; action: SandboxAction }

/** The sandbox is a place to fly around in and try out ships. The battle is a fight for the hill. */
export type Mode = 'sandbox' | 'battle'

/** Where somebody is flying: in the belt that everyone shares, or in a lobby. */
export type MatchMode = 'belt' | Mode

/**
 * What players can do besides flying. All but adding and removing their own ships is for developers only, and there are none of
 * those in the shared belt.
 */
export type SandboxAction =
  /** Adds a ship near another one, on the same side or on the other. */
  | { type: 'spawn'; designId: string; enemy: boolean; nearId: number | null }
  | { type: 'remove'; shipId: number }
  | { type: 'developer'; on: boolean }
  | { type: 'changeTeam'; shipId: number }
  /** Takes over a ship of either team. */
  | { type: 'pilot'; shipId: number }
  /** Fills up everything that a ship uses up. */
  | { type: 'refill'; shipId: number }

/** The two sides of a battle. The computer plays for a guest who isn't there. */
export const SIDES = ['host', 'guest'] as const
export type Side = (typeof SIDES)[number]

export type SeatState = 'empty' | 'connected' | 'away'

export interface LobbyView {
  code: string
  mode: Mode
  /** Your seat. Seat 0 is the host. */
  you: 0 | 1
  token: string
  players: [SeatView, SeatView]
  started: boolean
  /** The host has a sandbox to carry on with. */
  hasSaved: boolean
  /** The ships that each side gets in a battle, and whether they are the same. */
  fleets: Record<Side, FleetEntry[]>
  sameShips: boolean
}

/** Some ships that are all alike. */
export interface FleetEntry {
  designId: string
  name: string
  count: number
}

export interface SeatView {
  state: SeatState
  name: string | null
}

export interface AccountView {
  token: string
  name: string
  /** The player's own ships, and those that everyone has. */
  mine: Blueprint[]
  shared: Blueprint[]
  lastShip: string | null
}

/** 'elsewhere' means that the player has gone to the belt or opened their sandbox in another window. */
export type RefusedReason = 'not-found' | 'full' | 'closed' | 'elsewhere'

/** Why a ship couldn't be saved: it would replace a public one, there are too many already, or the disk is full. */
export type SaveProblem = 'public' | 'full' | 'disk'

export type ServerMessage =
  /** The server doesn't know this browser. Its player has to register. */
  | { type: 'nameless' }
  | { type: 'account'; account: AccountView }
  /** To every page that the player has open. */
  | { type: 'saved'; ship: Blueprint }
  | { type: 'deleted'; id: string }
  | { type: 'notSaved'; id: string; reason: SaveProblem }
  | { type: 'lobby'; lobby: LobbyView }
  /** The match has started, or the player has come back to it. */
  | { type: 'match'; mode: MatchMode; team: TeamId; sun: Vec3; shipsPerTeam: number; stationsPerTeam: number }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'refused'; reason: RefusedReason }

/** Further out than this, a position is a mistake or an attack. */
const FARTHEST_M = 1e12

const shortText = text(64)
const shipId = number()
const gun = oneOf(GUN_KINDS)
/** Kilograms of something, or null for all there is. */
const amount = nullable(number(0, 1e12))

const position: Reader<Vec3> = (value) => {
  const { x, y, z } = object<Vec3>({ x: number(), y: number(), z: number() })(value)
  return Math.hypot(x, y, z) <= FARTHEST_M ? { x, y, z } : refuse()
}

const orientation: Reader<Quat> = (value) => {
  const { x, y, z, w } = object<Quat>({ x: number(), y: number(), z: number(), w: number() })(value)
  const size = Math.hypot(x, y, z, w)
  return size > 0.5 && size < 2 ? { x, y, z, w } : refuse()
}

const autopilotSettings = object<AutopilotSettings>({
  topSpeedMps: nullable(number(10, 10_000)),
  stopAtWaypoint: flag,
  flybySpeedMps: number(50, 2000),
  flybyDistanceM: number(200, 5000),
  standoffM: number(700, 10_000),
})

const command = byType<Command>({
  attitude: { shipId, orientation },
  pointing: { shipId, mode: oneOf(['manual', 'prograde', 'retrograde', 'waypoint', 'target', 'rock', 'sun']) },
  thruster: { shipId, slot: shortText, on: flag },
  allThrusters: { shipId, on: flag },
  waypoint: { shipId, position: nullable(position) },
  autopilot: { shipId, mode: oneOf(['off', 'go', 'stop', 'intercept', 'flyby', 'evade']) },
  autopilotSettings: { shipId, settings: autopilotSettings },
  radar: { shipId, on: flag },
  broadcast: { shipId, on: flag },
  target: { shipId, contactId: nullable(shortText) },
  lock: { shipId, on: flag },
  weapon: { shipId, weapon: gun, on: flag },
  fireFrom: { shipId, weapon: gun, rangeM: fireFrom },
  noseOn: { shipId, on: flag },
  power: { shipId, slot: shortText, on: flag },
  valve: { shipId, line: shortText, open: flag },
  radiators: { shipId, deployed: flag },
  mine: { shipId, rockId: nullable(shortText) },
  laser: { shipId, on: flag },
  scan: { shipId, rockId: shortText },
  saveRock: { shipId, rockId: shortText, saved: flag },
  dump: { shipId, item: shortText },
  dock: { shipId, hostId: shipId },
  dockAt: { shipId, contactId: shortText },
  undock: { shipId },
  transfer: { shipId, item: text(80), give: flag, kg: amount },
  job: { shipId, recipe: oneOf(['refine', 'fuel']), input: text(80), lanes: whole(1, 1000), kg: amount },
  jobLanes: { shipId, jobId: whole(1, 1e9), lanes: whole(0, 1000) },
  testHit: { shipId },
})

const sandboxAction = byType<SandboxAction>({
  spawn: { designId: id, enemy: flag, nearId: nullable(shipId) },
  remove: { shipId },
  developer: { on: flag },
  changeTeam: { shipId },
  pilot: { shipId },
  refill: { shipId },
})

const message = byType<ClientMessage>({
  hello: { token: nullable(shortText) },
  register: { name },
  save: { ship: blueprint },
  delete: { id },
  belt: {},
  create: {},
  mode: { mode: oneOf<Mode>(['sandbox', 'battle']) },
  sameShips: { same: flag },
  fleet: { side: oneOf<Side>(SIDES), designId: id, add: flag },
  join: { code: shortText, token: nullable(shortText) },
  start: { fresh: flag },
  leave: {},
  command: { command },
  sandbox: { action: sandboxAction },
})

const readMessage = attempt<ClientMessage>(message)

/** Reads a message from a browser. Nothing in it can be trusted, so anything that isn't exactly right gives null. */
export function readClientMessage(json: string): ClientMessage | null {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return null
  }
  return readMessage(value)
}
