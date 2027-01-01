import type { ClientMessage, MatchMode, SandboxAction, SeatState, ServerMessage } from '../net/protocol.ts'
import {
  type DamagedPart,
  type HitView,
  type RosterEntry,
  type SeenShip,
  type ShellView,
  type Snapshot,
  unpackShip,
} from '../net/snapshot.ts'
import type { Command } from '../sim/commands.ts'
import { Chart } from '../sim/computer/chart.ts'
import type { Contact } from '../sim/computer/contact.ts'
import type { Bulletin } from '../sim/computer/picture.ts'
import type { DamageEntry } from '../sim/damage/integrity.ts'
import { isOnHill, type Score } from '../sim/hill.ts'
import type { Motion as FreeMotion } from '../sim/math/motion.ts'
import { distance, type Vec3 } from '../sim/math/vec3.ts'
import { assembleShip, componentsOf, intactShare, isStation, type Ship, type TeamId } from '../sim/ship.ts'
import type { ShipDesign } from '../sim/ships/designs.ts'
import { type Corporation, newCorporation } from '../sim/trade/market.ts'
import { FIGHT_LASTS_S, isInFight } from '../sim/weapons/fight.ts'
import { isGun } from '../sim/components/kinds.ts'
import type { Account } from './account.ts'
import { nameOf } from './ui/signals.ts'
import { createGlide, createMotion, type Glide, type Motion, type Pose } from './motion.ts'

/** A command without the ship it is for. TypeScript needs the detour to keep the kinds of command apart. */
export type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never

/** Hits and blasts are remembered this long: enough to draw them. */
const HITS_LAST_S = 6
/** The reports kept about hits on the enemy. */
const MOST_REPORTS = 40
/** Hits of the CIWS that come within this time of the first go on one line. */
const BURST_LASTS_S = 8
/** Less damage than this, as a share of a component, isn't worth a mention. */
export const WORTH_NAMING = 0.02

/** The team of every ship that isn't the player's. The page isn't told more than that. */
const NOT_OURS = -1

/** What the page is told as it goes into a match. */
type MatchStart = Omit<Extract<ServerMessage, { type: 'match' }>, 'type'>

/** A ship blowing up. The wreckage keeps going the way the ship did. */
export interface Blast {
  position: Vec3
  velocity: Vec3
  seenAt: number
}

/** What one shell did to an enemy, or a burst of the CIWS. */
export interface Report {
  contactId: string | null
  name: string
  weapon: HitView['weapon']
  time: number
  rounds: number
  damaged: DamageNote[]
}

/** What a hit did to one component, with the name of that component. */
export type DamageNote = DamageEntry & { label: string }

/** Everything this team's shells have done to one enemy. */
export interface Damage {
  /** What the enemy looks like from outside. */
  design: ShipDesign | null
  /** The share of each component that is gone. */
  lost: Map<string, number>
  /** Where the components are that were hit. */
  parts: Map<string, DamagedPart>
}

/** Everything this player knows about the match, kept up to date from the server. All panels read from here. */
export class Game {
  readonly account: Account
  readonly mode: MatchMode
  readonly sun: Vec3
  /** How many ships there can be on each side. */
  readonly shipsPerTeam: number
  readonly stationsPerTeam: number
  /** The side the player is on. A developer in the sandbox can change it. */
  team: TeamId
  ships: Ship[] = []
  readonly rocks = new Chart()
  readonly contacts = new Map<string, Contact>()
  /** What stations tell everyone in range, by their number. */
  readonly bulletins = new Map<number, Bulletin>()
  corporation: Corporation = newCorporation()
  /** Shells in flight: all of this team's, and enemy shells that are close. */
  readonly shells = new Map<number, ShellView>()
  /** The latest hits, when this page heard about them, and how fast the ship that was hit is moving, as far as is known. */
  hits: { hit: HitView; seenAt: number; velocity: Vec3 }[] = []
  /** Ships that blew up lately. */
  blasts: Blast[] = []
  /** Enemy ships that are near enough to see, by their signal. Only what shows on the outside is real. */
  readonly seen = new Map<string, Ship>()
  /** Where the mining lasers of those ships are cutting. */
  readonly beams = new Map<string, readonly (Vec3 | null)[]>()
  /** What this team's shells have done, for every enemy that was hit. */
  readonly damageDone = new Map<string, Damage>()
  /** What the latest hits did, newest first. */
  reports: Report[] = []
  /** Points for holding the hill: this team's, and the enemy's. Null in the sandbox, where there is no hill. */
  score: Score | null = null
  /** The team that has more ships on the hill. */
  holder: TeamId | null = null
  /** When each signal was seen to become a wreck. */
  readonly destroyedAt = new Map<string, number>()
  winner: TeamId | null = null
  /** Every ship on both sides, if the player is a developer in the sandbox. */
  roster: RosterEntry[] | null = null
  /** Whether the other player is still connected. Their seat is empty when you play alone. */
  otherPlayer: SeatState = 'empty'

  /** The ship on the displays. Ids never change during a match. */
  pilotedId = 0
  /** A ship to switch to as soon as it is there: the one with this id, or whichever is new. */
  private awaited: number | 'new' | null = null
  /** The signal picked on the map. */
  selectedContact: string | null = null
  /** The rock picked on the map. */
  selectedRock: string | null = null
  /** The station picked on the list of stations (see stations.ts). */
  selectedStation: string | null = null
  /** Something that the view outside should turn to. */
  lookAt: Vec3 | null = null
  /** The component picked on the damage panel. */
  selectedSlot: string | null = null

  /** Ship designs, by the number that the server refers to them by. */
  private readonly designs = new Map<number, ShipDesign>()
  private readonly motions = new Map<number, Motion>()
  private readonly glides = new Map<string, Glide>()
  /** The last time that one of this team's ships shot or was shot at. */
  private foughtAt = -Infinity
  /** The page numbers the enemy ships it sees itself, downwards from zero, so that they never clash with its own ships. */
  private lowestSeenId = 0
  private readonly send: (message: ClientMessage) => void
  /** Match time minus this computer's clock. */
  private clockGap = -Infinity

  constructor(
    { mode, team, sun, shipsPerTeam, stationsPerTeam }: MatchStart,
    account: Account,
    send: (message: ClientMessage) => void,
  ) {
    this.mode = mode
    this.team = team
    this.sun = sun
    this.shipsPerTeam = shipsPerTeam
    this.stationsPerTeam = stationsPerTeam
    this.account = account
    this.send = send
  }

  /** Forgets everything, because the server is about to send it all again: for the other side, or after a lost connection. */
  startOver(team: TeamId): void {
    this.team = team
    this.ships = []
    this.hits = []
    this.blasts = []
    this.reports = []
    this.clockGap = this.foughtAt = -Infinity
    this.selectedContact = this.selectedRock = this.selectedStation = this.lookAt = null
    this.bulletins.clear()
    const { rocks, contacts, shells, seen, beams, damageDone, destroyedAt, designs, motions, glides } = this
    for (const known of [rocks, contacts, shells, seen, beams, damageDone, destroyedAt, designs, motions, glides])
      known.clear()
  }

  receive(snapshot: Snapshot): void {
    if (snapshot.team !== this.team) this.startOver(snapshot.team)
    for (const [number, design] of Object.entries(snapshot.designs)) this.designs.set(Number(number), design)
    // The update that took the least time to arrive shows the server's clock best. Let the guess drift slowly in case
    // the connection gets slower for good.
    this.clockGap = Math.max(this.clockGap - 0.002, snapshot.time - performance.now() / 1000)
    const before = this.ships
    this.ships = snapshot.ships.map((ship) => unpackShip(ship, this.designs))
    const now = this.time
    this.blasts = this.blasts.filter(({ seenAt }) => now - seenAt < HITS_LAST_S)
    for (const ship of this.ships) {
      if (ship.destroyed && before.some(({ id, destroyed }) => id === ship.id && !destroyed)) this.blowUp(ship)
    }
    if (this.ships.some((ship) => isInFight(ship, snapshot.time))) this.foughtAt = snapshot.time
    this.showSeen(snapshot.seen)
    for (const ship of [...this.ships, ...this.seen.values()]) {
      let motion = this.motions.get(ship.id)
      if (!motion) this.motions.set(ship.id, (motion = createMotion()))
      motion.update({ ...ship, time: snapshot.time }, now)
    }
    for (const rock of snapshot.rocks) this.rocks.put(rock)
    for (const id of snapshot.lostRocks) this.rocks.delete(id)
    if (this.selectedRock && !this.rocks.has(this.selectedRock)) this.selectedRock = null
    this.corporation = snapshot.corporation
    for (const bulletin of snapshot.bulletins) this.bulletins.set(bulletin.id, bulletin)
    for (const id of snapshot.lostBulletins) this.bulletins.delete(id)
    for (const contact of [...this.contacts.values(), ...snapshot.contacts]) {
      // Something that says what it is called needs no other name.
      const says = contact.bulletinId === null ? undefined : this.bulletins.get(contact.bulletinId)
      if (says) contact.name = says.name
    }
    for (const contact of snapshot.contacts) {
      if (contact.wrecked && this.contacts.get(contact.id)?.wrecked === false) {
        this.destroyedAt.set(contact.id, now)
        const at = this.seen.get(contact.id) ?? contact.fix
        if (at) this.blowUp(at)
      }
      this.contacts.set(contact.id, contact)
      if (!contact.fix) continue
      let glide = this.glides.get(contact.id)
      if (!glide) this.glides.set(contact.id, (glide = createGlide()))
      glide.update(contact.fix, contact.lock !== null, now)
    }
    for (const id of snapshot.lostContacts) {
      this.contacts.delete(id)
      this.glides.delete(id)
    }
    if (this.selectedContact && !this.contacts.has(this.selectedContact)) this.selectedContact = null
    for (const shell of snapshot.shells) this.shells.set(shell.id, shell)
    for (const [id, shell] of this.shells) if (now > shell.endsAt) this.shells.delete(id)
    this.hits = this.hits.filter(({ seenAt }) => now - seenAt < HITS_LAST_S)
    for (const hit of snapshot.hits) {
      this.hits.push({ hit, seenAt: now, velocity: this.velocityOfVictim(hit) })
      if (hit.shellId !== null) this.shells.delete(hit.shellId)
      if (hit.victim === null) this.report(hit)
    }
    this.score = snapshot.score
    this.holder = snapshot.holder
    this.winner = snapshot.winner
    this.roster = snapshot.roster
    this.choosePiloted(before)
  }

  private choosePiloted(before: readonly Ship[]): void {
    const isHere = (id: number | null) => this.ships.some((ship) => ship.id === id)
    const added = before.length > 0 ? this.ships.find(({ id }) => !before.some((ship) => ship.id === id)) : undefined
    const awaited = this.awaited === 'new' ? (added?.id ?? null) : this.awaited
    if (awaited !== null && isHere(awaited)) {
      this.pilotedId = awaited
      this.awaited = null
    }
    if (!isHere(this.pilotedId)) this.pilotedId = this.ships[0].id
  }

  private blowUp({ position, velocity }: Pick<Blast, 'position' | 'velocity'>): void {
    this.blasts.push({ position, velocity, seenAt: this.time })
  }

  /** Builds whole ships from what can be seen of them, so that they can be drawn like any other. */
  private showSeen(views: readonly SeenShip[]): void {
    const now = new Set(views.map(({ contactId }) => contactId))
    for (const [id, ship] of this.seen) {
      if (now.has(id)) continue
      this.seen.delete(id)
      this.beams.delete(id)
      this.motions.delete(ship.id)
    }
    for (const view of views) {
      const { contactId, number, position, velocity, acceleration, orientation, angularVelocity } = view
      let ship = this.seen.get(contactId)
      if (!ship) {
        const design = this.designs.get(view.design)
        if (!design) continue
        const id = --this.lowestSeenId
        ship = assembleShip({ id, team: NOT_OURS, number, design, position })
        this.seen.set(contactId, ship)
      }
      this.beams.set(contactId, view.beams)
      Object.assign(ship, { position, velocity, acceleration, orientation, angularVelocity, destroyed: view.destroyed })
      for (const component of ship.components) component.integrity = view.broken.includes(component.slot) ? 0 : 1
      componentsOf(ship, 'thruster').forEach(({ state, spec }, i) => (state.thrustN = view.thrust[i] * spec.maxThrustN))
      for (const radiator of componentsOf(ship, 'radiator')) radiator.state.deployed = view.radiatorsOut
      ship.components.filter(isGun).forEach(({ state }, i) => {
        state.aim = view.aims[i]
        state.roundsPerS = view.firing[i]
      })
    }
  }

  /** Writes down what a hit on an enemy did. The CIWS hits so often that its hits are added together. */
  private report({ contactId, weapon, time, parts, design, ...hit }: HitView): void {
    const contact = contactId === null ? undefined : this.contacts.get(contactId)
    const damaged = hit.damaged.map((entry): DamageNote => {
      const label = parts.find(({ slot }) => slot === entry.slot)?.label ?? entry.slot.toUpperCase()
      return { ...entry, label }
    })
    if (contactId !== null) {
      let done = this.damageDone.get(contactId)
      if (!done) this.damageDone.set(contactId, (done = { design: null, lost: new Map(), parts: new Map() }))
      if (design !== null) done.design = this.designs.get(design) ?? null
      for (const { slot, lost } of damaged) done.lost.set(slot, Math.min(1, (done.lost.get(slot) ?? 0) + lost))
      for (const part of parts) done.parts.set(part.slot, part)
    }
    const latest = this.reports.find((report) => report.weapon === weapon && report.contactId === contactId)
    const harmless = damaged.every(({ lost, destroyed }) => !destroyed && lost < WORTH_NAMING)
    if (weapon === 'ciws' && latest && time - latest.time < BURST_LASTS_S) {
      latest.rounds++
      for (const entry of damaged) {
        const known = latest.damaged.find(({ slot }) => slot === entry.slot)
        if (!known) latest.damaged.push({ ...entry })
        else {
          known.lost += entry.lost
          known.destroyed ||= entry.destroyed
        }
      }
      return
    }
    if (weapon === 'ciws' && harmless) return
    const name = contact ? nameOf(contact) : 'UNKNOWN'
    this.reports.unshift({ contactId, name, weapon, time, rounds: 1, damaged })
    this.reports.length = Math.min(this.reports.length, MOST_REPORTS)
  }

  private velocityOfVictim({ victim, position, contactId }: HitView): Vec3 {
    if (victim !== null) return this.ships.find((ship) => ship.number === victim)?.velocity ?? this.piloted.velocity
    const seen = contactId === null ? undefined : this.seen.get(contactId)
    if (seen) return seen.velocity
    let nearest = Infinity
    let velocity = this.piloted.velocity
    for (const { fix } of this.contacts.values()) {
      const away = fix ? distance(fix.position, position) : Infinity
      if (fix && away < Math.min(nearest, 2000)) [nearest, velocity] = [away, fix.velocity]
    }
    return velocity
  }

  /** The match clock right now, in seconds. */
  get time(): number {
    return performance.now() / 1000 + this.clockGap
  }

  get piloted(): Ship {
    return this.ships.find((ship) => ship.id === this.pilotedId) ?? this.ships[0]
  }

  /** In the shared belt, ships don't come or go during a fight. */
  get isStuck(): boolean {
    return this.mode === 'belt' && this.time - this.foughtAt < FIGHT_LASTS_S
  }

  /** Whether the player can have another ship, or another station. In the shared belt a new one takes the place of a wreck. */
  hasRoomFor(station: boolean): boolean {
    const takesRoom = (ship: Ship) => isStation(ship) === station && (this.mode === 'sandbox' || !ship.destroyed)
    return this.ships.filter(takesRoom).length < (station ? this.stationsPerTeam : this.shipsPerTeam)
  }

  /** The points a ship earns each second, or null if it isn't on the hill, or there is no hill. */
  earns(ship: Ship): number | null {
    if (!this.score || ship.destroyed || !isOnHill(ship)) return null
    return this.holder === this.team ? intactShare(ship) : 0
  }

  /** Where a ship is at this moment, smoothly between updates. */
  poseOf(ship: Ship): Pose {
    return this.motions.get(ship.id)!.at(this.time)
  }

  pilot(number: number): void {
    const ship = this.ships.find((candidate) => candidate.number === number)
    if (!ship || ship.id === this.pilotedId) return
    this.pilotedId = ship.id
  }

  /** Where a signal is at this moment and how it moves, if its position is known, without the jumps of the measurements. */
  motionOf({ id, fix }: Contact): FreeMotion | null {
    return fix && (this.glides.get(id)?.at(this.time) ?? null)
  }

  /** Puts a ship on the displays. A developer can take over one of the other side like this. */
  fly(shipId: number): void {
    if (this.ships.some(({ id }) => id === shipId)) {
      this.pilotedId = shipId
      return
    }
    this.awaited = shipId
    this.act({ type: 'pilot', shipId })
  }

  /** Adds a ship to the sandbox, near the one on the displays. One of the player's own is put on the displays. */
  spawn(designId: string, enemy = false): void {
    if (!enemy) this.awaited = 'new'
    this.act({ type: 'spawn', designId, enemy, nearId: this.piloted.id })
  }

  /** Gives an order to the piloted ship. The server decides whether it is obeyed. */
  order(order: Order): void {
    this.send({ type: 'command', command: { ...order, shipId: this.piloted.id } as Command })
  }

  /** Changes something about the sandbox itself. */
  act(action: SandboxAction): void {
    this.send({ type: 'sandbox', action })
  }
}
