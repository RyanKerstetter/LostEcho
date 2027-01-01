import { LONGEST_NAME } from '../../sim/reading.ts'
import type { Blueprint, Config, Hull, Layout } from '../../sim/ships/blueprint.ts'
import { defaultConfig, fitConfig } from '../../sim/ships/config.ts'
import { freeName, readBlueprint, readConfig, readDesigns, readHull, readLayout } from '../../sim/ships/read.ts'
import { type Account, isSame } from '../account.ts'
import { emptyHull } from './hullEdit.ts'
import { EMPTY_LAYOUT } from './layoutEdit.ts'

/** The tabs of the editor. Each shows the same ship, and changes one part of it. */
export type Stage = 'hull' | 'layout' | 'config'
export const STAGES: readonly Stage[] = ['hull', 'layout', 'config']

interface Moment {
  stage: Stage
  ship: Blueprint
}

/** Where a draft is kept between visits. The browser's localStorage is one. */
type Memory = Pick<Storage, 'getItem' | 'setItem'>
const DRAFT = 'design'
const MOST_STEPS = 200

/** The server saves this many ships at once, and no more. */
const MOST_TAKEN = 20

const PROBLEM_TEXT = { public: 'NOT YOURS', full: 'TOO MANY', disk: 'DISK FULL' }

/** The ship that is being worked on, what was done to it, and whether that is saved. */
export class Workspace {
  /** Goes up with every change, so that whatever shows the ship knows when to draw it again. */
  version = 0

  private now: Moment
  private past: Moment[] = []
  private future: Moment[] = []
  /** Ships as the editor made them by itself. Nobody would miss those. */
  private readonly untouched = new WeakSet<Blueprint>()

  private readonly account: Account
  private readonly memory: Memory | null
  private readonly newId: () => string

  constructor(account: Account, memory: Memory | null, newId: () => string = randomId) {
    this.account = account
    this.memory = memory
    this.newId = newId
    this.now = this.readDraft() ?? { stage: 'hull', ship: this.newShip(false) }
  }

  get stage(): Stage {
    return this.now.stage
  }
  get ship(): Blueprint {
    return this.now.ship
  }
  get hull(): Hull {
    return this.ship.hull
  }
  get layout(): Layout {
    return this.ship.layout
  }
  get config(): Config {
    return this.ship.config
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }
  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** Why the ship couldn't be saved. */
  get problem(): string | null {
    return this.account.problem && PROBLEM_TEXT[this.account.problem]
  }

  /**
   * Changes a part of the ship. This is the only way to do so, and it can be undone. The configuration keeps up with the rest: one
   * that the player never touched always suits the ship as it is now, and any other loses what is gone and gets what is new.
   */
  change(parts: Partial<Pick<Blueprint, Stage>>): void {
    const { hull, layout, config } = this.ship
    const next = { ...this.ship, ...parts }
    if (!parts.config) {
      const isUsual = isSame(config, defaultConfig(hull, layout))
      next.config = isUsual ? defaultConfig(next.hull, next.layout) : fitConfig(next.hull, next.layout, config)
    }
    this.goTo({ stage: this.stage, ship: next })
  }

  rename(name: string): void {
    this.goTo({ stage: this.stage, ship: { ...this.ship, name: shortened(name) } })
  }

  undo(): void {
    const before = this.past.pop()
    if (before) this.show(before, () => this.future.push(this.now))
  }

  redo(): void {
    const after = this.future.pop()
    if (after) this.show(after, () => this.past.push(this.now))
  }

  get isSaved(): boolean {
    return this.account.isSaved(this.ship)
  }

  /** Whether opening something else would lose what the player did. */
  get isAtRisk(): boolean {
    return !this.untouched.has(this.ship) && !this.isSaved
  }

  enter(stage: Stage): void {
    if (stage !== this.stage) this.show({ stage, ship: this.ship })
  }

  open(id: string): void {
    const saved = this.account.find(id)
    if (saved) this.goTo({ stage: this.stage, ship: this.fitted(saved) })
  }

  /** Starts a new ship, or a new station. */
  startNew({ station = false } = {}): void {
    this.goTo({ stage: 'hull', ship: this.newShip(station) })
  }

  /**
   * Saves the ship, or a copy of it. A public one can't be changed, so the player gets a copy of that in any case. Returns 'NAME' if
   * it needs a name first.
   */
  save({ asNew = false, name = this.ship.name } = {}): 'NAME' | null {
    if (!name.trim()) return 'NAME'
    if (asNew || this.account.isPublic(this.ship.id)) this.copy(shortened(name))
    this.account.save(this.ship)
    this.version++
    return null
  }

  /**
   * Saves the ships of a file as the player's own. They get new ids, so that they never take the place of others. A single one opens
   * too, unless that would lose something. Returns what went wrong, or null.
   */
  take(text: string): string | null {
    const { ships, unread } = readDesigns(parsed(text), this.account.shared)
    if (ships.length === 0) return 'CAN’T READ'
    if (ships.length > MOST_TAKEN) return 'TOO MANY'
    const names = this.takenNames()
    const taken = ships.map((ship) => {
      const name = freeName([ship.name], names)
      names.add(name.toUpperCase())
      return { ...this.fitted(ship), id: this.newId(), name }
    })
    const { isAtRisk } = this
    for (const ship of taken) this.account.save(ship)
    this.version++
    if (Object.values(unread).some((items) => items.length > 0)) return 'NOT ALL READ'
    if (taken.length === 1 && !isAtRisk) this.goTo({ stage: this.stage, ship: taken[0] })
    return null
  }

  private takenNames(): Set<string> {
    const { mine, shared } = this.account
    return new Set([...mine, ...shared].map((ship) => ship.name.toUpperCase()))
  }

  /** Makes this a new ship. What was done before was done to the copy too, or undoing it would bring the original back. */
  private copy(wanted: string): void {
    const old = this.ship
    const id = this.newId()
    const name = freeName([wanted], this.takenNames())
    const renew = ({ stage, ship }: Moment): Moment => ({
      stage,
      ship: ship.id === old.id ? { ...ship, id, name: ship.name === old.name ? name : ship.name } : ship,
    })
    this.past = this.past.map(renew)
    this.future = this.future.map(renew)
    this.show(renew(this.now))
  }

  private newShip(station: boolean): Blueprint {
    const hull = emptyHull(station)
    const config = defaultConfig(hull, EMPTY_LAYOUT)
    return this.fresh({ id: this.newId(), name: '', hull, layout: EMPTY_LAYOUT, config })
  }

  private fresh(ship: Blueprint): Blueprint {
    this.untouched.add(ship)
    return ship
  }

  /** A saved ship, with a configuration that fits it. An old one may name components that are gone, or miss new ones. */
  private fitted(ship: Blueprint): Blueprint {
    const config = fitConfig(ship.hull, ship.layout, ship.config)
    return isSame(config, ship.config) ? ship : this.fresh({ ...ship, config })
  }

  private goTo(next: Moment): void {
    this.past.push(this.now)
    this.past.splice(0, this.past.length - MOST_STEPS)
    this.future = []
    this.show(next)
  }

  private show(next: Moment, before?: () => void): void {
    before?.()
    this.now = next
    this.version++
    this.writeDraft()
  }

  private writeDraft(): void {
    try {
      this.memory?.setItem(DRAFT, JSON.stringify(this.now))
    } catch {
      // The browser's storage is full or switched off. Then a draft only lasts as long as the page.
    }
  }

  private readDraft(): Moment | null {
    try {
      const saved = JSON.parse(this.memory?.getItem(DRAFT) ?? 'null') as (Partial<Moment> & OldDraft) | null
      if (!saved) return null
      const from = saved.ship ?? shipOf(saved)
      // A draft may still be without a name, which a saved ship can't be.
      const ship = from && readBlueprint({ ...from, name: from.name || NAMELESS })
      if (!ship) return null
      const stage = STAGES.find((known) => known === saved.stage) ?? 'hull'
      return { stage, ship: from.name ? ship : { ...ship, name: '' } }
    } catch {
      return null
    }
  }
}
const NAMELESS = '-'
const shortened = (name: string): string => name.trim().slice(0, LONGEST_NAME)

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** A draft from when the three parts of a ship were saved one by one. */
type OldDraft = { [K in Stage]?: { id: string; name: string } | null }

/** That draft as one ship, which has the same id and name as the server gives it. */
function shipOf({ hull: oldHull, layout: oldLayout, config: oldConfig }: OldDraft): Blueprint | null {
  const hull = readHull(oldHull)
  if (!oldHull || !hull) return null
  const layout = readLayout(oldLayout) ?? EMPTY_LAYOUT
  const config = readConfig(oldConfig) ?? defaultConfig(hull, layout)
  return { id: (oldConfig ?? oldLayout ?? oldHull).id, name: oldHull.name, hull, layout, config }
}

/** An id that nobody else has. Pages without encryption don't have crypto.randomUUID. */
function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return `ship-${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

const workspaces = new WeakMap<Account, Workspace>()

/** The player's workspace. It outlasts the panel, so that closing that loses nothing. */
export function workspaceOf(account: Account): Workspace {
  let workspace = workspaces.get(account)
  if (!workspace) workspaces.set(account, (workspace = new Workspace(account, localStorage)))
  return workspace
}
