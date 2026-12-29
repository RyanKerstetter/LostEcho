import type { Rock } from '../sim/belt.ts'
import type { Component, GunKind } from '../sim/components/kinds.ts'
import { getPart } from '../sim/components/parts.ts'
import { FORWARD, type Quat } from '../sim/math/quat.ts'
import { distance, type Vec3 } from '../sim/math/vec3.ts'
import { type Contact, toContact } from '../sim/computer/contact.ts'
import { currentId, findTrack } from '../sim/computer/picture.ts'
import { motionNow } from '../sim/computer/target.ts'
import { type DamageEntry, isInsideArmour } from '../sim/damage/integrity.ts'
import { holderOf, type Score } from '../sim/hill.ts'
import { componentsOf, designOf, type Ship, type TeamId } from '../sim/ship.ts'
import type { DesignId } from '../sim/ships/designs.ts'
import { isGun } from '../sim/weapons/guns.ts'
import { type ShellHit, shellPosition } from '../sim/weapons/shells.ts'
import type { World } from '../sim/world.ts'

/** The changing part of a component. The rest is in the ship's design, which the player's page already has. */
type PackedComponent = Pick<
  Component,
  'integrity' | 'temperatureK' | 'enabled' | 'tripped' | 'energized' | 'powerUsedW' | 'faults' | 'state'
>

export interface PackedShip extends Omit<Ship, 'components'> {
  components: PackedComponent[]
}

/** What one player is sent, ten times a second. */
export interface Snapshot {
  time: number
  ships: PackedShip[]
  /** Rocks seen since the last snapshot. */
  rocks: Rock[]
  /** Signals that are new or have changed since the last snapshot. */
  contacts: Contact[]
  /** Enemy ships that are near enough to see. */
  seen: SeenShip[]
  /** Signals that are gone since the last snapshot. */
  lostContacts: string[]
  /** The player's own shells as they are fired, and enemy shells as they come close. */
  shells: ShellView[]
  /** Hits since the last snapshot, by this team's shells or on its ships. */
  hits: HitView[]
  /** Points for holding the hill: the player's own, and the enemy's. */
  score: Score
  /** The team that has more ships on the hill, and so earns points. */
  holder: TeamId | null
  winner: TeamId | null
}

/** An enemy ship as it looks from outside. */
export interface SeenShip {
  /** The signal it goes with. */
  contactId: string
  design: DesignId
  /** Painted on its side. */
  number: number
  position: Vec3
  velocity: Vec3
  acceleration: Vec3
  orientation: Quat
  angularVelocity: Vec3
  /** The thrust of each thruster, from 0 to 1. */
  thrust: number[]
  radiatorsOut: boolean
  /** Where each gun points, and how many rounds a second it fires. */
  aims: Vec3[]
  firing: number[]
  /** Slots on the outside where nothing works any more. */
  broken: string[]
  destroyed: boolean
}

/** A shell a player can see. It flies straight on from here, so it only needs to be sent once. */
export interface ShellView {
  id: number
  own: boolean
  weapon: GunKind
  position: Vec3
  velocity: Vec3
  /** The moment it was at that position. */
  at: number
  /** When it is gone, if it hits nothing. */
  endsAt: number
}

/** The flash of a shell striking a ship. */
export interface HitView {
  /** The shell, if the player was told about it. */
  shellId: number | null
  weapon: GunKind
  /** Where and when it struck. */
  position: Vec3
  time: number
  outcome: ShellHit['outcome']
  /** The number of the player's own ship that was hit, or null if it was an enemy. */
  victim: number | null
  /** The enemy signal that was hit, if the computer can tell. */
  contactId: string | null
  /** What it did to each component. */
  damaged: DamageEntry[]
}

/** What a player has already been sent, so that it isn't sent again. Make a new one when a player reconnects. */
export interface Cursor {
  rocks: Set<number>
  contacts: Map<string, { text: string; guess: Contact['guess']; sentAt: number }>
  /** The number each shell was given for this player. The real numbers would give away how much the enemy is firing. */
  shells: Map<number, number>
  shellCount: number
  lastHit: number
}

export const createCursor = (): Cursor => ({
  rocks: new Set(),
  contacts: new Map(),
  shells: new Map(),
  shellCount: 0,
  lastHit: 0,
})

/** Most signals are rocks that never change, so news about those can wait this long, unless one is somebody's target. */
const ROCK_NEWS_EVERY_S = 4
/** An enemy shell is bright enough to see from this far. */
const SHELL_SEEN_WITHIN_M = 5000

/**
 * Builds what one team is allowed to know. Everything a player receives about a match comes through here, so this is where
 * cheating is prevented: the page can't show, or be made to show, anything that isn't in a snapshot.
 */
export function takeSnapshot(world: World, team: TeamId, cursor: Cursor): Snapshot {
  const picture = world.pictures[team]
  const rocks = world.rocks.filter((rock) => picture.chartedRocks.has(rock.id) && !cursor.rocks.has(rock.id))
  for (const rock of rocks) cursor.rocks.add(rock.id)

  const targets = new Set(world.ships.filter((ship) => ship.team === team).map((ship) => ship.targetId))
  const contacts: Contact[] = []
  const current = new Set<string>()
  for (const track of picture.tracks.values()) {
    const contact = tidy(toContact(track, world.ships, world.time))
    current.add(contact.id)
    const { guess } = contact
    const before = cursor.contacts.get(contact.id)
    const isDull = guess !== 'ship' && !targets.has(contact.id) && !contact.wrecked
    if (isDull && before?.guess === guess && world.time - before.sentAt < ROCK_NEWS_EVERY_S) continue
    const text = JSON.stringify(contact)
    if (before?.text === text) continue
    cursor.contacts.set(contact.id, { text, guess, sentAt: world.time })
    contacts.push(contact)
  }
  const lostContacts = [...cursor.contacts.keys()].filter((id) => !current.has(id))
  for (const id of lostContacts) cursor.contacts.delete(id)

  return {
    time: world.time,
    ships: world.ships.filter((ship) => ship.team === team).map((ship) => tidy(packShip(ship))),
    rocks,
    contacts,
    seen: seenShips(world, team),
    lostContacts,
    // Hits first, because they need the numbers of shells that are forgotten next.
    hits: newHits(world, team, cursor),
    shells: newShells(world, team, cursor),
    score: tidy([world.score[team], world.score[team === 0 ? 1 : 0]]),
    holder: holderOf(world.ships),
    winner: world.winner,
  }
}

/** Builds each field by name, so that nothing about the inside of an enemy ship can get out by accident. */
function seenShips({ ships, pictures }: World, team: TeamId): SeenShip[] {
  return [...pictures[team].inSight].flatMap(([shipId, contactId]): SeenShip[] => {
    const ship = ships.find((candidate) => candidate.id === shipId)
    if (!ship) return []
    const guns = ship.components.filter(isGun)
    const view: SeenShip = {
      contactId: currentId(pictures[team], contactId),
      design: ship.design,
      number: ship.number,
      position: ship.position,
      velocity: ship.velocity,
      acceleration: ship.acceleration,
      orientation: ship.orientation,
      angularVelocity: ship.angularVelocity,
      thrust: componentsOf(ship, 'thruster').map(({ state, spec }) => state.thrustN / spec.maxThrustN),
      radiatorsOut: componentsOf(ship, 'radiator').some((radiator) => radiator.state.deployed),
      aims: guns.map((gun) => gun.state.aim),
      firing: guns.map((gun) => gun.state.roundsPerS),
      broken: ship.components.flatMap((component) =>
        component.integrity <= 0 && !isInsideArmour(ship, component) ? [component.slot] : [],
      ),
      destroyed: ship.destroyed,
    }
    return [tidy(view)]
  })
}

/** The signal that a hit ship goes with: the one it is seen as, or else what the shooter was shooting at. */
function hitSignal({ ships, pictures, time }: World, team: TeamId, hit: ShellHit): string | null {
  const picture = pictures[team]
  const seenAs = picture.inSight.get(hit.victimId)
  if (seenAs) return currentId(picture, seenAs)
  const shooter = ships.find((ship) => ship.id === hit.shipId)
  const target = shooter && findTrack(picture, shooter.targetId)
  if (!target?.fix) return null
  const near = distance(motionNow(target.fix, time).position, hit.position) < 500
  return near ? target.id : null
}

function newHits(world: World, team: TeamId, cursor: Cursor): HitView[] {
  const { gunfire, ships } = world
  const hits = gunfire.hits.flatMap((hit): HitView[] => {
    if (hit.id <= cursor.lastHit) return []
    const victim = ships.find((ship) => ship.id === hit.victimId)
    const ours = victim?.team === team
    if (hit.team !== team && !ours) return []
    const { weapon, position, time, outcome } = hit
    const shellId = cursor.shells.get(hit.shellId) ?? null
    const contactId = ours ? null : hitSignal(world, team, hit)
    const { damaged } = hit
    return [tidy({ shellId, weapon, position, time, outcome, damaged, contactId, victim: ours ? victim.number : null })]
  })
  cursor.lastHit = gunfire.hitCount
  return hits
}

function newShells({ gunfire, ships, time }: World, team: TeamId, cursor: Cursor): ShellView[] {
  const crew = ships.filter((ship) => ship.team === team && !ship.destroyed)
  const inFlight = new Set(gunfire.shells.map((shell) => shell.id))
  for (const id of cursor.shells.keys()) if (!inFlight.has(id)) cursor.shells.delete(id)
  return gunfire.shells.flatMap((shell): ShellView[] => {
    if (cursor.shells.has(shell.id)) return []
    const own = shell.team === team
    const position = shellPosition(shell, time)
    if (!own && !crew.some((ship) => distance(ship.position, position) < SHELL_SEEN_WITHIN_M)) return []
    const id = ++cursor.shellCount
    cursor.shells.set(shell.id, id)
    const { weapon, velocity, endsAt } = shell
    return [tidy({ id, own, weapon, position, velocity, at: time, endsAt })]
  })
}

function packShip(ship: Ship): PackedShip {
  return {
    ...ship,
    components: ship.components.map(
      ({ integrity, temperatureK, enabled, tripped, energized, powerUsedW, faults, state }) =>
        ({ integrity, temperatureK, enabled, tripped, energized, powerUsedW, faults, state }) as PackedComponent,
    ),
  }
}

/** Puts a ship back together from its design and the changing parts, so the page can use the same functions as the server. */
export function unpackShip(packed: PackedShip): Ship {
  const { slots } = designOf(packed)
  return {
    ...packed,
    components: packed.components.map((component, i) => {
      const slot = slots[i]
      const spec = getPart(slot.part)
      return {
        ...component,
        kind: spec.kind,
        spec,
        slot: slot.id,
        label: slot.label,
        position: slot.position,
        size: slot.size,
        feedSlot: slot.feedSlot ?? null,
        coolantSlots: slot.coolant ?? [],
        facing: slot.facing ?? FORWARD,
      } as Component
    }),
  }
}

/** Shortens numbers to seven significant digits, which is centimetres across the whole belt, to keep messages small. */
function tidy<T>(value: T): T {
  if (typeof value === 'number') return (Number.isFinite(value) ? Number(value.toPrecision(7)) : value) as T
  if (Array.isArray(value)) return value.map(tidy) as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, tidy(inner)])) as T
  }
  return value
}
