import { findRock } from '../sim/belt.ts'
import { type Component, forGuns, type GunKind, isGun } from '../sim/components/kinds.ts'
import type { Quat } from '../sim/math/quat.ts'
import { distance, type Vec3 } from '../sim/math/vec3.ts'
import type { KnownRock } from '../sim/computer/chart.ts'
import { guessOf } from '../sim/computer/classify.ts'
import { type Contact, toContact } from '../sim/computer/contact.ts'
import { type Bulletin, currentId, findTrack, type Track } from '../sim/computer/picture.ts'
import { motionNow } from '../sim/computer/solution.ts'
import type { DamageEntry } from '../sim/damage/integrity.ts'
import { holderOf, type Score } from '../sim/hill.ts'
import { assembleShip, componentsOf, isStation, type Ship, type TeamId } from '../sim/ship.ts'
import { tilesOf } from '../sim/ships/blueprint.ts'
import type { ShipDesign, Slot } from '../sim/ships/designs.ts'
import { ALL_SIDES, STEP, type Tiles, toRows } from '../sim/ships/tiles.ts'
import { lensOf, surfaceFrom } from '../sim/systems/mining.ts'
import type { Corporation } from '../sim/trade/market.ts'
import { isTrader } from '../sim/trade/tradePost.ts'
import { type ShellHit, shellPosition } from '../sim/weapons/shells.ts'
import type { World } from '../sim/world.ts'

/** The changing part of a component. The rest is in the ship's design, which the player's page already has. */
type PackedComponent = Pick<
  Component,
  'integrity' | 'temperatureK' | 'enabled' | 'tripped' | 'energized' | 'powerUsedW' | 'faults' | 'leaksFrom' | 'state'
>

export interface PackedShip extends Omit<Ship, 'components' | 'design'> {
  /** The number of its design. */
  design: number
  components: PackedComponent[]
}

/** What one player is sent, ten times a second. */
export interface Snapshot {
  time: number
  /** The team the player is on. In the sandbox it can change. */
  team: TeamId
  /** Ship designs that are new to this player, each with the number that ships refer to it by. */
  designs: Record<number, ShipDesign>
  ships: PackedShip[]
  /** Rocks that were seen, or that something new is known about, since the last snapshot. */
  rocks: KnownRock[]
  /** Rocks that turned out to be gone. */
  lostRocks: string[]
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
  /** Points for holding the hill: the player's own, and the enemy's. Null where there is no hill. */
  score: Score | null
  /** The team that has more ships on the hill, and so earns points. */
  holder: TeamId | null
  winner: TeamId | null
  /** The player's own money. */
  corporation: Corporation
  /** Bulletins that are new since the last snapshot, and the numbers of those that are out of date. */
  bulletins: Bulletin[]
  lostBulletins: number[]
  /** Every ship there is, for a developer in the sandbox. */
  roster: RosterEntry[] | null
}

export type RosterEntry = Pick<Ship, 'id' | 'team' | 'number' | 'destroyed'> & { label: string; station: boolean }

/** An enemy ship as it looks from outside. */
export interface SeenShip {
  /** The signal it goes with. */
  contactId: string
  /** The number of its design, which only has in it what can be seen from outside. */
  design: number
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
  /** Where the beam of each mining laser ends, if it is cutting. */
  beams: (Vec3 | null)[]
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
  /** For an enemy: its design as seen from outside, and where in it the damaged components are. */
  design: number | null
  parts: DamagedPart[]
}

export type DamagedPart = Pick<Component, 'slot' | 'label' | 'position' | 'size'>

/** What a player has already been sent, so that it isn't sent again. Make a new one when a player reconnects. */
export interface Cursor {
  /** The number each design was given for this player: whole for their own ships, and from outside for enemies. */
  designs: Map<ShipDesign, number>
  outsides: Map<ShipDesign, number>
  rocks: Map<string, KnownRock>
  contacts: Map<string, { text: string; sent: Known }>
  bulletins: Map<number, Bulletin>
  /** The number each shell was given for this player. The real numbers would give away how much the enemy is firing. */
  shells: Map<number, number>
  shellCount: number
  lastHit: number
}

export const createCursor = (): Cursor => ({
  designs: new Map(),
  outsides: new Map(),
  rocks: new Map(),
  contacts: new Map(),
  bulletins: new Map(),
  shells: new Map(),
  shellCount: 0,
  lastHit: 0,
})

/** The things about a rock's signal that matter to a player. */
interface Known {
  guess: Contact['guess']
  position: Vec3 | null
  errorM: number
  crossSectionM2: number
  crossSectionErrorM2: number
}

/** Hundreds of signals are rocks that never change. News about one can wait until it is this far from what the player has. */
const MOVED_M = 25
const MOVED_ERRORS = 2
const MUCH_BETTER = 0.5
const MUCH_BIGGER = 1.4
/** An enemy shell is bright enough to see from this far. */
const SHELL_SEEN_WITHIN_M = 5000

/** Gives the number of a design, and adds the design to what is sent if the player doesn't have it yet. */
type Introduce = (design: ShipDesign) => number

/**
 * Builds what one team is allowed to know. Everything a player receives about a match comes through here, so this is where
 * cheating is prevented: the page can't show, or be made to show, anything that isn't in a snapshot. Only a developer in the
 * sandbox is told more: which ships there are on both sides.
 */
export function takeSnapshot(world: World, team: TeamId, cursor: Cursor, developer = false): Snapshot {
  const picture = world.pictures[team]
  const designs: Record<number, ShipDesign> = {}
  const introduce =
    (known: Map<ShipDesign, number>, view: (design: ShipDesign) => ShipDesign): Introduce =>
    (design) => {
      let number = known.get(design)
      if (number === undefined) {
        known.set(design, (number = cursor.designs.size + cursor.outsides.size + 1))
        designs[number] = tidy(view(design))
      }
      return number
    }
  const introduceOwn = introduce(cursor.designs, (design) => design)
  const introduceEnemy = introduce(cursor.outsides, outsideOf)
  const rocks = [...picture.chart].filter((rock) => cursor.rocks.get(rock.id) !== rock)
  for (const rock of rocks) cursor.rocks.set(rock.id, rock)
  const lostRocks = [...cursor.rocks.keys()].filter((id) => !picture.chart.has(id))
  for (const id of lostRocks) cursor.rocks.delete(id)

  const targets = new Set(world.ships.filter((ship) => ship.team === team).map((ship) => ship.targetId))
  const contacts: Contact[] = []
  for (const track of picture.tracks.values()) {
    const before = cursor.contacts.get(track.id)
    const known = knownOf(track)
    const isDull = known.guess !== 'ship' && !targets.has(track.id) && !track.wrecked
    if (isDull && before && !isNews(known, before.sent)) continue
    const view = toContact(track, world.ships, world.time)
    const contact = isDull ? roughly(view) : tidy(view)
    const text = JSON.stringify(contact)
    if (before?.text === text) continue
    cursor.contacts.set(contact.id, { text, sent: known })
    contacts.push(contact)
  }
  const lostContacts = [...cursor.contacts.keys()].filter((id) => !picture.tracks.has(id))
  for (const id of lostContacts) cursor.contacts.delete(id)
  const bulletins = [...picture.bulletins.values()].filter((bulletin) => cursor.bulletins.get(bulletin.id) !== bulletin)
  for (const bulletin of bulletins) cursor.bulletins.set(bulletin.id, bulletin)
  const lostBulletins = [...cursor.bulletins.keys()].filter((id) => !picture.bulletins.has(id))
  for (const id of lostBulletins) cursor.bulletins.delete(id)

  return {
    time: world.time,
    team,
    ships: world.ships.filter((ship) => ship.team === team).map((ship) => packShip(ship, introduceOwn)),
    rocks: tidy(rocks),
    lostRocks,
    contacts,
    seen: seenShips(world, team, introduceEnemy),
    lostContacts,
    // Hits first, because they need the numbers of shells that are forgotten next.
    hits: newHits(world, team, cursor, introduceEnemy),
    shells: newShells(world, team, cursor),
    score: world.score && tidy([world.score[team], world.score[team === 0 ? 1 : 0]]),
    holder: world.score && holderOf(world.ships),
    winner: world.winner,
    corporation: tidy(world.corporations[team]),
    bulletins: tidy(bulletins),
    lostBulletins,
    roster: developer
      ? world.ships
          .filter((ship) => !isTrader(ship))
          .map((ship) => {
            const { id, team, number, destroyed, design } = ship
            return { id, team, number, destroyed, label: design.label, station: isStation(ship) }
          })
      : null,
    // Last, because everything above adds to it.
    designs,
  }
}

const knownOf = (track: Track): Known => ({
  guess: guessOf(track),
  position: track.fix?.position ?? null,
  errorM: track.fix?.errorM ?? Infinity,
  crossSectionM2: track.echo?.crossSectionM2 ?? 0,
  crossSectionErrorM2: track.echo?.errorM2 ?? 0,
})

/** Whether what is known about a rock's signal is different enough from what the player was told. */
function isNews(now: Known, before: Known): boolean {
  if (now.guess !== before.guess || !now.position || !before.position) return true
  if (distance(now.position, before.position) > Math.max(MOVED_M, MOVED_ERRORS * now.errorM)) return true
  if (now.errorM < MUCH_BETTER * before.errorM) return true
  if (now.crossSectionErrorM2 < MUCH_BETTER * before.crossSectionErrorM2) return true
  const bigger = now.crossSectionM2 / before.crossSectionM2
  return bigger > MUCH_BIGGER || bigger < 1 / MUCH_BIGGER
}

/** A design with nothing in it but what can be seen: the shape of the hull, the slag on it, and what is mounted outside. */
function outsideOf({ label, station, hull, radiusM, slots }: ShipDesign): ShipDesign {
  const tiles = tilesOf(hull)
  const shows = (tile: number) => ALL_SIDES.some((side) => !tiles.has(tile + STEP[side]))
  const shape: Tiles = new Map(
    [...tiles].map(([tile, walls]) => [tile, walls === 'slag' && shows(tile) ? walls : null]),
  )
  const heat = { ...hull.spec.heat, capacityJPerK: 0, exposedAreaM2: 0 }
  return {
    id: '',
    label,
    station,
    radiusM,
    hull: {
      tiles: toRows(shape),
      wallMm: 0,
      originM: hull.originM,
      centreM: hull.originM,
      spec: { ...hull.spec, massKg: 0, toughnessJ: 0, heat },
    },
    radarCrossSectionM2: { left: 0, right: 0, bottom: 0, top: 0, front: 0, back: 0 },
    slots: slots.flatMap(({ id, label, part, position, size, inside, outwards, facing }): Slot[] =>
      inside
        ? []
        : [
            {
              id,
              label,
              part,
              position,
              size,
              inside,
              outwards,
              facing,
              roots: [],
              feedSlot: null,
              priority: 0,
              startsOn: true,
            },
          ],
    ),
    lines: [],
    start: {
      radiatorsOut: true,
      weaponsFree: forGuns(true),
      fireFromM: forGuns(null),
    },
  }
}

/** Builds each field by name, so that nothing about the inside of an enemy ship can get out by accident. */
function seenShips(world: World, team: TeamId, introduce: Introduce): SeenShip[] {
  const { ships, pictures } = world
  return [...pictures[team].inSight].flatMap(([shipId, contactId]): SeenShip[] => {
    const ship = ships.find((candidate) => candidate.id === shipId)
    if (!ship) return []
    const guns = ship.components.filter(isGun)
    const view: SeenShip = {
      contactId: currentId(pictures[team], contactId),
      design: introduce(ship.design),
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
      beams: componentsOf(ship, 'miningLaser').map((laser) => beamEnd(world, ship, laser)),
      broken: ship.components.flatMap(({ integrity, inside, slot }) => (integrity <= 0 && !inside ? [slot] : [])),
      destroyed: ship.destroyed,
    }
    return [tidy(view)]
  })
}

function beamEnd({ rocks }: World, ship: Ship, laser: Component<'miningLaser'>): Vec3 | null {
  const rock = laser.state.rockId === null ? undefined : findRock(rocks, laser.state.rockId)
  return rock ? surfaceFrom(rock, lensOf(ship, laser)) : null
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

function newHits(world: World, team: TeamId, cursor: Cursor, introduce: Introduce): HitView[] {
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
    const known = ours || !victim ? null : introduce(victim.design)
    const parts = ours || !victim ? [] : damaged.flatMap(({ slot }) => partOf(victim, slot))
    return [
      tidy({
        ...{ shellId, weapon, position, time, outcome, damaged, contactId, parts },
        design: known,
        victim: ours ? victim.number : null,
      }),
    ]
  })
  cursor.lastHit = gunfire.hitCount
  return hits
}

function partOf(ship: Ship, slot: string): DamagedPart[] {
  const component = ship.components.find((candidate) => candidate.slot === slot)
  if (!component || component.kind === 'hull') return []
  const { label, position, size } = component
  return [{ slot, label, position, size }]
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

function packShip({ design, components, ...ship }: Ship, introduce: Introduce): PackedShip {
  return {
    ...tidy(ship),
    design: introduce(design),
    components: components.map(
      ({ integrity, temperatureK, enabled, tripped, energized, powerUsedW, faults, leaksFrom, state }) =>
        tidy({
          integrity,
          temperatureK,
          enabled,
          tripped,
          energized,
          powerUsedW,
          faults,
          leaksFrom,
          state,
        }) as PackedComponent,
    ),
  }
}

/** Puts a ship back together from its design and the changing parts, so the page can use the same functions as the server. */
export function unpackShip(packed: PackedShip, designs: ReadonlyMap<number, ShipDesign>): Ship {
  const design = designs.get(packed.design)
  if (!design) throw new Error(`No design ${packed.design}`)
  const { components } = assembleShip({ ...packed, design })
  return {
    ...packed,
    design,
    components: components.map((component, i) => ({ ...component, ...packed.components[i] }) as Component),
  }
}

/**
 * Shortens numbers to keep messages small: to seven significant digits, but always at least to thousandths, because places can be
 * millions of kilometres from the middle of the belt, and moments can be years after it began.
 */
export const tidy = <T>(value: T): T =>
  shorten(value, (n) => (Math.abs(n) < 1e4 ? Number(n.toPrecision(7)) : Math.round(n * 1000) / 1000))

/** The same for rocks that are far away: to metres, or four digits. */
const roughly = <T>(value: T): T =>
  shorten(value, (n) => (Math.abs(n) < 1e4 ? Number(n.toPrecision(4)) : Math.round(n)))

function shorten<T>(value: T, round: (n: number) => number): T {
  if (typeof value === 'number') return (Number.isFinite(value) ? round(value) : value) as T
  if (Array.isArray(value)) return value.map((item) => shorten(item, round)) as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shorten(inner, round)])) as T
  }
  return value
}
