import type { SeatState } from '../net/protocol.ts'
import { type HitView, type SeenShip, type ShellView, type Snapshot, unpackShip } from '../net/snapshot.ts'
import type { Rock } from '../sim/belt.ts'
import type { Command } from '../sim/commands.ts'
import type { Contact } from '../sim/computer/contact.ts'
import type { DamageEntry } from '../sim/damage/integrity.ts'
import { isOnHill, type Score } from '../sim/hill.ts'
import { distance, lerp, type Vec3 } from '../sim/math/vec3.ts'
import { componentsOf, createShip, intactShare, type Ship, type TeamId } from '../sim/ship.ts'
import { isGun } from '../sim/weapons/guns.ts'
import { nameOf } from './ui/signals.ts'
import { createMotion, type Motion, type Pose } from './motion.ts'

/** A command without the ship it is for. TypeScript needs the detour to keep the kinds of command apart. */
type Order = Command extends infer C ? (C extends Command ? Omit<C, 'shipId'> : never) : never

/** Hits and blasts are remembered this long: enough to draw them. */
const HITS_LAST_S = 6
/** The reports kept about hits on the enemy. */
const MOST_REPORTS = 40
/** Hits of the CIWS that come within this time of the first go on one line. */
const BURST_LASTS_S = 8
/** Less damage than this, as a share of a component, isn't worth a mention. */
export const WORTH_NAMING = 0.02
/** The course of a signal is measured again and again, each time a little differently. This is how fast the line follows. */
const COURSE_FOLLOWS = 0.15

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
  damaged: DamageEntry[]
}

/** Everything this player knows about the match, kept up to date from the server. All panels read from here. */
export class Game {
  readonly team: TeamId
  readonly sun: Vec3
  ships: Ship[] = []
  readonly rocks = new Map<number, Rock>()
  readonly contacts = new Map<string, Contact>()
  /** Shells in flight: all of this team's, and enemy shells that are close. */
  readonly shells = new Map<number, ShellView>()
  /** The latest hits, when this page heard about them, and how fast the ship that was hit is moving, as far as is known. */
  hits: { hit: HitView; seenAt: number; velocity: Vec3 }[] = []
  /** Ships that blew up lately. */
  blasts: Blast[] = []
  /** Enemy ships that are near enough to see, by their signal. Only what shows on the outside is real. */
  readonly seen = new Map<string, Ship>()
  /** The share of each component that this team's shells have destroyed, for every enemy that was hit. */
  readonly damageDone = new Map<string, Map<string, number>>()
  /** What the latest hits did, newest first. */
  reports: Report[] = []
  /** Points for holding the hill: this team's, and the enemy's. */
  score: Score = [0, 0]
  /** The team that has more ships on the hill. */
  holder: TeamId | null = null
  /** When each signal was seen to become a wreck. */
  readonly destroyedAt = new Map<string, number>()
  winner: TeamId | null = null
  /** Whether the other player is still connected. Their seat is empty when you play alone. */
  otherPlayer: SeatState = 'empty'

  /** The ship on the displays. Ids never change during a match. */
  pilotedId = 0
  /** The signal picked on the map. */
  selectedContact: string | null = null
  /** The rock picked on the map. */
  selectedRock: number | null = null
  /** Something that the view outside should turn to. */
  lookAt: Vec3 | null = null
  /** The component picked on the damage panel. */
  selectedSlot: string | null = null

  private readonly motions = new Map<number, Motion>()
  private readonly courses = new Map<string, Vec3>()
  /** The page numbers the enemy ships it sees itself, downwards from zero, so that they never clash with its own ships. */
  private lowestSeenId = 0
  private readonly sendCommand: (command: Command) => void
  /** Match time minus this computer's clock. */
  private clockGap = -Infinity

  constructor(team: TeamId, sun: Vec3, sendCommand: (command: Command) => void) {
    this.team = team
    this.sun = sun
    this.sendCommand = sendCommand
  }

  receive(snapshot: Snapshot): void {
    // The update that took the least time to arrive shows the server's clock best. Let the guess drift slowly in case
    // the connection gets slower for good.
    this.clockGap = Math.max(this.clockGap - 0.002, snapshot.time - performance.now() / 1000)
    const before = this.ships
    this.ships = snapshot.ships.map(unpackShip)
    const now = this.time
    this.blasts = this.blasts.filter(({ seenAt }) => now - seenAt < HITS_LAST_S)
    for (const ship of this.ships) {
      if (ship.destroyed && before.some(({ id, destroyed }) => id === ship.id && !destroyed)) this.blowUp(ship)
    }
    this.showSeen(snapshot.seen)
    for (const ship of [...this.ships, ...this.seen.values()]) {
      let motion = this.motions.get(ship.id)
      if (!motion) this.motions.set(ship.id, (motion = createMotion()))
      motion.update({ ...ship, time: snapshot.time }, now)
    }
    for (const rock of snapshot.rocks) this.rocks.set(rock.id, rock)
    for (const contact of snapshot.contacts) {
      if (contact.wrecked && this.contacts.get(contact.id)?.wrecked === false) {
        this.destroyedAt.set(contact.id, now)
        const at = this.seen.get(contact.id) ?? contact.fix
        if (at) this.blowUp(at)
      }
      this.contacts.set(contact.id, contact)
      if (!contact.fix) continue
      const course = this.courses.get(contact.id)
      const { velocity } = contact.fix
      this.courses.set(contact.id, course ? lerp(course, velocity, COURSE_FOLLOWS) : velocity)
    }
    for (const id of snapshot.lostContacts) {
      this.contacts.delete(id)
      this.courses.delete(id)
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
    if (!this.ships.some((ship) => ship.id === this.pilotedId)) this.pilotedId = this.ships[0].id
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
      this.motions.delete(ship.id)
    }
    for (const view of views) {
      const { contactId, number, design, position, velocity, acceleration, orientation, angularVelocity } = view
      let ship = this.seen.get(contactId)
      if (!ship) {
        const id = --this.lowestSeenId
        ship = createShip({ id, team: this.team === 0 ? 1 : 0, number, design, position })
        this.seen.set(contactId, ship)
      }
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
  private report({ contactId, weapon, time, damaged }: HitView): void {
    const contact = contactId === null ? undefined : this.contacts.get(contactId)
    if (contactId !== null) {
      let done = this.damageDone.get(contactId)
      if (!done) this.damageDone.set(contactId, (done = new Map()))
      for (const { slot, lost } of damaged) done.set(slot, Math.min(1, (done.get(slot) ?? 0) + lost))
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
    this.reports.unshift({ contactId, name, weapon, time, rounds: 1, damaged: damaged.map((entry) => ({ ...entry })) })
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

  /** The points a ship earns each second, or null if it isn't on the hill. */
  earns(ship: Ship): number | null {
    if (ship.destroyed || !isOnHill(ship)) return null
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

  /** Which way a signal is going, without the small jumps of the measurements. */
  courseOf(contactId: string): Vec3 | null {
    return this.courses.get(contactId) ?? null
  }

  /** Gives an order to the piloted ship. The server decides whether it is obeyed. */
  order(order: Order): void {
    this.sendCommand({ ...order, shipId: this.piloted.id } as Command)
  }
}
