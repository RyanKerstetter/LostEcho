import type { Command } from '../sim/commands.ts'
import type { Quat } from '../sim/math/quat.ts'
import type { Vec3 } from '../sim/math/vec3.ts'
import type { AutopilotSettings, TeamId } from '../sim/ship.ts'
import type { Snapshot } from './snapshot.ts'

/** Messages between the player's page and the server, as JSON over one WebSocket at SOCKET_PATH. */
export const SOCKET_PATH = '/ws'

export type ClientMessage =
  | { type: 'create' }
  /** `token` is the one from an earlier 'lobby' message, to get the same seat back after reloading the page. */
  | { type: 'join'; code: string; token: string | null }
  | { type: 'start' }
  | { type: 'leave' }
  | { type: 'command'; command: Command }

export type SeatState = 'empty' | 'connected' | 'away'

export interface LobbyView {
  code: string
  /** Your seat. Seat 0 is the host. */
  you: TeamId
  token: string
  players: [SeatState, SeatState]
  started: boolean
}

export type RefusedReason = 'not-found' | 'full' | 'closed'

export type ServerMessage =
  | { type: 'lobby'; lobby: LobbyView }
  | { type: 'match'; team: TeamId; sun: Vec3 }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'refused'; reason: RefusedReason }

/** Further out than this, a position is a mistake or an attack. */
const FARTHEST_M = 1_000_000

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
const isShortText = (value: unknown): value is string => typeof value === 'string' && value.length <= 64
const isOneOf =
  <T extends string>(...options: T[]) =>
  (value: unknown): value is T =>
    options.includes(value as T)

function readPosition(value: unknown): Vec3 | null {
  if (!isObject(value)) return null
  const { x, y, z } = value
  if (!isNumber(x) || !isNumber(y) || !isNumber(z)) return null
  return Math.hypot(x, y, z) <= FARTHEST_M ? { x, y, z } : null
}

function readOrientation(value: unknown): Quat | null {
  if (!isObject(value)) return null
  const { x, y, z, w } = value
  if (!isNumber(x) || !isNumber(y) || !isNumber(z) || !isNumber(w)) return null
  const size = Math.hypot(x, y, z, w)
  return size > 0.5 && size < 2 ? { x, y, z, w } : null
}

function readAutopilotSettings(value: unknown): AutopilotSettings | null {
  if (!isObject(value)) return null
  const { topSpeedMps, stopAtWaypoint, flybySpeedMps, flybyDistanceM, standoffM } = value
  const within = (number: unknown, least: number, most: number): number is number =>
    isNumber(number) && number >= least && number <= most
  if (!(topSpeedMps === null || within(topSpeedMps, 10, 10_000)) || !isBoolean(stopAtWaypoint)) return null
  if (!within(flybySpeedMps, 50, 2000) || !within(flybyDistanceM, 200, 5000)) return null
  if (!within(standoffM, 700, 10_000)) return null
  return { topSpeedMps, stopAtWaypoint, flybySpeedMps, flybyDistanceM, standoffM }
}

/** Reads a message from a browser. Nothing in it can be trusted, so anything that isn't exactly right gives null. */
export function readClientMessage(text: string): ClientMessage | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(value)) return null
  switch (value.type) {
    case 'create':
    case 'start':
    case 'leave':
      return { type: value.type }
    case 'join': {
      const { code, token } = value
      if (!isShortText(code) || !(token === null || isShortText(token))) return null
      return { type: 'join', code, token }
    }
    case 'command': {
      const command = readCommand(value.command)
      return command && { type: 'command', command }
    }
    default:
      return null
  }
}

function readCommand(value: unknown): Command | null {
  if (!isObject(value) || !isNumber(value.shipId)) return null
  const { shipId, on, slot, mode } = value
  switch (value.type) {
    case 'attitude': {
      const orientation = readOrientation(value.orientation)
      return orientation && { type: 'attitude', shipId, orientation }
    }
    case 'pointing':
      return isOneOf('manual', 'prograde', 'retrograde', 'waypoint', 'target')(mode)
        ? { type: 'pointing', shipId, mode }
        : null
    case 'thruster':
      return isShortText(slot) && isBoolean(on) ? { type: 'thruster', shipId, slot, on } : null
    case 'allThrusters':
      return isBoolean(on) ? { type: 'allThrusters', shipId, on } : null
    case 'waypoint': {
      if (value.position === null) return { type: 'waypoint', shipId, position: null }
      const position = readPosition(value.position)
      return position && { type: 'waypoint', shipId, position }
    }
    case 'autopilot':
      return isOneOf('off', 'go', 'stop', 'intercept', 'flyby', 'evade')(mode)
        ? { type: 'autopilot', shipId, mode }
        : null
    case 'autopilotSettings': {
      const settings = readAutopilotSettings(value.settings)
      return settings && { type: 'autopilotSettings', shipId, settings }
    }
    case 'radar':
      return isBoolean(on) ? { type: 'radar', shipId, on } : null
    case 'target': {
      const { contactId } = value
      return contactId === null || isShortText(contactId) ? { type: 'target', shipId, contactId } : null
    }
    case 'lock':
      return isBoolean(on) ? { type: 'lock', shipId, on } : null
    case 'weapon': {
      const { weapon } = value
      return isOneOf('autocannon', 'ciws')(weapon) && isBoolean(on) ? { type: 'weapon', shipId, weapon, on } : null
    }
    case 'fireFrom': {
      const { weapon, rangeM } = value
      if (!isOneOf('autocannon', 'ciws')(weapon)) return null
      if (!(rangeM === null || (isNumber(rangeM) && rangeM >= 100 && rangeM <= 50_000))) return null
      return { type: 'fireFrom', shipId, weapon, rangeM }
    }
    case 'noseOn':
      return isBoolean(on) ? { type: 'noseOn', shipId, on } : null
    case 'power':
      return isShortText(slot) && isBoolean(on) ? { type: 'power', shipId, slot, on } : null
    case 'radiators':
      return isBoolean(value.deployed) ? { type: 'radiators', shipId, deployed: value.deployed } : null
    case 'testHit':
      return { type: 'testHit', shipId }
    default:
      return null
  }
}
