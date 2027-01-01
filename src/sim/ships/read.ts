import type { GunKind } from '../components/kinds.ts'
import { getPart, hasPart } from '../components/parts.ts'
import {
  attempt,
  byId,
  fields,
  flag,
  id,
  list,
  LONGEST_NAME,
  name,
  nullable,
  number,
  object,
  oneOf,
  optional,
  type Reader,
  refuse,
  whole,
} from '../reading.ts'
import {
  ALL_AXES,
  type Blueprint,
  type Config,
  type CoolantLine,
  HARDPOINT_SIZES,
  type Hardpoint,
  type Hull,
  LARGEST_STATION,
  largestOf,
  type Layout,
  type Mount,
  type PlacedPart,
  type Thruster,
  WALLS_MM,
} from './blueprint.ts'
import { defaultConfig } from './config.ts'
import { ALL_SIDES, fromRows, type TileAt, type TileRow, type Wall } from './tiles.ts'

/**
 * Reads saved designs. They come from files and from other people's browsers, so nothing in them can be trusted: whatever isn't
 * exactly right is refused. This only makes sure that a design makes sense. Whether it makes a ship is up to checks.ts.
 */

const allDifferent = (ids: string[]): void => {
  if (new Set(ids).size < ids.length) refuse()
}

const MOST_FITTED = 400
const MOST_LINES = 100
const MOST_ROUNDS = 1_000_000

const { across, along } = LARGEST_STATION
/** Things outside the hull can be a little further out than its tiles. */
const place: Reader<TileAt> = (value) => {
  const [x, y, z] = list(whole(-along - 8, along + 8), 3)(value)
  return z === undefined ? refuse() : [x, y, z]
}

const wall = number(WALLS_MM[0], WALLS_MM[WALLS_MM.length - 1])

/** One number for all sides, or one for each. Or it is a block of slag. */
const walls: Reader<number | Wall[] | 'slag'> = (value) => {
  if (value === 'slag') return value
  if (!Array.isArray(value)) return wall(value)
  const each = list(nullable(wall), ALL_SIDES.length)(value)
  return each.length === ALL_SIDES.length ? each : refuse()
}

const row: Reader<TileRow> = (value) => {
  if (!Array.isArray(value) || value.length < 4 || value.length > 5) return refuse()
  const [x, y] = [value[0], value[1]].map(whole(-across, across))
  const z = whole(-along, along)(value[2])
  const count = whole(1, along - z + 1)(value[3])
  return value.length === 5 ? [x, y, z, count, walls(value[4])] : [x, y, z, count]
}

const tileRows: Reader<TileRow[]> = (value) => {
  const rows = list(row, LARGEST_STATION.tiles)(value)
  const count = rows.reduce((sum, [, , , tiles]) => sum + tiles, 0)
  return count <= LARGEST_STATION.tiles && fromRows(rows).size === count ? rows : refuse()
}

const isTrue: Reader<true> = (value) => (value === true ? value : refuse())

const part: Reader<string> = (value) => (typeof value === 'string' && hasPart(value) ? value : refuse())

const hardpoint = object<Hardpoint>({ id, size: oneOf(HARDPOINT_SIZES), at: place, side: oneOf(ALL_SIDES) })
const thruster = object<Thruster>({
  id,
  part: (value) => (getPart(part(value)).goes === 'thruster' ? part(value) : refuse()),
  at: place,
})
const hull: Reader<Hull> = (value) => {
  const read = object<Hull>({
    station: optional(isTrue),
    wallMm: wall,
    tiles: tileRows,
    hardpoints: list(hardpoint, MOST_FITTED),
    thrusters: list(thruster, MOST_FITTED),
  })(value)
  allDifferent(['hull', ...read.hardpoints.map((item) => item.id), ...read.thrusters.map((item) => item.id)])
  const most = largestOf(read)
  if (read.tiles.some(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) > most.across)) return refuse()
  if (read.tiles.reduce((sum, [, , , count]) => sum + count, 0) > most.tiles) return refuse()
  return read
}

/** Parts that there were once. A layout that was saved with one of them loses that, and nothing else. */
const GONE = ['fabricator-1', 'fabricator-2']
const isGone = (value: unknown): boolean => {
  const { part } = attempt(fields)(value) ?? {}
  return typeof part === 'string' && GONE.includes(part)
}

const placedPart = object<PlacedPart>({ id, part, at: place, axes: oneOf(ALL_AXES), label: optional(name) })
const mount = object<Mount>({ id, part, hardpoint: id, turned: flag, label: optional(name) })
const layout: Reader<Layout> = (value) => {
  const read = object<Layout>({
    parts: (parts) =>
      list(placedPart, MOST_FITTED)(Array.isArray(parts) ? parts.filter((part) => !isGone(part)) : parts),
    mounts: list(mount, MOST_FITTED),
  })(value)
  allDifferent(['hull', ...read.parts.map((item) => item.id), ...read.mounts.map((item) => item.id)])
  return read
}

const line = object<CoolantLine>({
  id,
  name,
  tank: id,
  valve: nullable(object<NonNullable<CoolantLine['valve']>>({ block: id, number: whole(1, 100) })),
  open: flag,
  shuts: object({ onLeak: flag, onLowWater: flag, onHotWater: flag }),
  parts: list(id, 2 * MOST_FITTED),
})
/** How near a target has to be before guns fire. */
export const fireFrom = nullable(number(100, 1_000_000))
/** A setting for every kind of gun. What was saved before there were railguns has none for them. */
const forEveryGun = <T>(setting: Reader<T>, usual: T): Reader<Record<GunKind, T>> =>
  object({
    autocannon: setting,
    ciws: setting,
    railgun: (value) => (value === undefined ? usual : setting(value)),
  })
export const weaponsFree = forEveryGun(flag, true)
export const fireFromM = forEveryGun(fireFrom, null)
const config: Reader<Config> = (value) => {
  const read = object<Config>({
    powerOrder: list(id, 3 * MOST_FITTED),
    off: list(id, 3 * MOST_FITTED),
    lines: list(line, MOST_LINES),
    feeds: byId(id, MOST_FITTED),
    start: object({
      radiatorsOut: flag,
      weaponsFree,
      fireFromM,
      ammo: optional(byId(whole(0, MOST_ROUNDS), 10)),
    }),
  })(value)
  allDifferent(read.lines.map((item) => item.id))
  return read
}

/**
 * A whole ship. In the first version, its three parts each had a name of their own, and the ship had none: then it is called what
 * its hull was called. It keeps the id of its configuration, because that is what everything went by.
 */
export const blueprint: Reader<Blueprint> = (value) => {
  const from = fields(value)
  const isOld = from.id === undefined && from.name === undefined
  const known = isOld ? { ...from, id: fields(from.config).id, name: fields(from.hull).name } : from
  return object<Blueprint>({ id, name, hull, layout, config })(known)
}

export const readHull = attempt(hull)
export const readLayout = attempt(layout)
export const readConfig = attempt(config)
export const readBlueprint = attempt(blueprint)

/** What is in a file of ships. */
export interface DesignFile {
  /** Goes up when the format changes, so that older files can still be read. */
  version: 2
  ships: Blueprint[]
}
export const designFile = (ships: readonly Blueprint[]): DesignFile => ({ version: 2, ships: [...ships] })

/** The parts of ships as the first version saved them, each on its own. The ones that couldn't be made into a ship are kept. */
const OLD_PARTS = ['hulls', 'layouts', 'configs'] as const

/** What is in a file of designs: the ships, and everything that this version of the game can't read, as it was. */
export interface ReadDesigns {
  ships: Blueprint[]
  unread: { ships: unknown[] } & Partial<Record<(typeof OLD_PARTS)[number], unknown[]>>
}

/**
 * Reads a file of designs. In one from the first version, designs may be based on public ones, which are looked up in `others`.
 */
export function readDesigns(data: unknown, others: readonly Blueprint[] = []): ReadDesigns {
  const from = attempt(fields)(data) ?? {}
  const all = (items: unknown): unknown[] => (Array.isArray(items) ? items : [])
  const old = joinParts({ hulls: all(from.hulls), layouts: all(from.layouts), configs: all(from.configs) }, others)
  const read = all(from.ships).map((item) => ({ item, ship: readBlueprint(item) }))
  return {
    ships: [...old.ships, ...read.flatMap(({ ship }) => ship ?? [])],
    unread: { ships: read.flatMap(({ item, ship }) => (ship ? [] : [item])), ...old.unread },
  }
}

/** The public ships that the parts of others could be based on, by what their own parts were called in the first version. */
const PUBLIC_PARTS: Readonly<Record<string, string>> = {
  'brawler-hull': 'brawler',
  'brawler-standard': 'brawler',
  'prospector-hull': 'prospector',
  'prospector-standard': 'prospector',
  'outpost-hull': 'outpost',
  'outpost-layout': 'outpost',
}

type OldParts = Record<(typeof OLD_PARTS)[number], unknown[]>
interface Named<T> {
  id: string
  name: string
  /** The id of the part that it is based on. */
  on: string
  item: unknown
  part: T
}

/**
 * Makes ships of the parts that the first version saved. One hull could be used by many layouts, and a layout by many
 * configurations: each of those becomes a ship. So does a hull or a layout that nothing was made of yet.
 */
function joinParts(from: OldParts, others: readonly Blueprint[]): { ships: Blueprint[]; unread: Partial<OldParts> } {
  const unread: OldParts = { hulls: [], layouts: [], configs: [] }
  const named = <T>(kind: keyof OldParts, read: (value: unknown) => T | null, onKey: string): Named<T>[] =>
    from[kind].flatMap((item) => {
      const label = attempt(object<{ id: string; name: string }>({ id, name }))(item)
      const part = read(item)
      const on = onKey ? attempt(id)((item as Record<string, unknown> | null)?.[onKey]) : ''
      if (label && part && on !== null) return [{ ...label, on, item, part }]
      unread[kind].push(item)
      return []
    })
  const hulls = named('hulls', readHull, '')
  const layouts = named('layouts', readLayout, 'hullId')
  const configs = named('configs', readConfig, 'layoutId')
  const publicOne = (part: string) => others.find((ship) => ship.id === PUBLIC_PARTS[part])

  const taken = new Set<string>()
  const ships: Blueprint[] = []
  const add = (hull: Hull, names: readonly string[], layout?: Named<Layout>['part'], own?: Named<Config>, id = '') => {
    const parts = layout ?? { parts: [], mounts: [] }
    const name = freeName(names, taken)
    taken.add(name.toUpperCase())
    ships.push({ id: own?.id ?? id, name, hull, layout: parts, config: own?.part ?? defaultConfig(hull, parts) })
  }
  for (const hull of hulls) {
    const onHull = layouts.filter(({ on }) => on === hull.id)
    if (onHull.length === 0) add(hull.part, [hull.name], undefined, undefined, hull.id)
    for (const layout of onHull) {
      const onLayout = configs.filter(({ on }) => on === layout.id)
      if (onLayout.length === 0) add(hull.part, [hull.name, layout.name], layout.part, undefined, layout.id)
      for (const config of onLayout) add(hull.part, [hull.name, config.name, layout.name], layout.part, config)
    }
  }
  // The rest is based on a public ship, or on something that is gone.
  for (const layout of layouts) {
    if (hulls.some((hull) => hull.id === layout.on)) continue
    const base = publicOne(layout.on)
    if (!base) {
      unread.layouts.push(layout.item)
      continue
    }
    const onLayout = configs.filter(({ on }) => on === layout.id)
    if (onLayout.length === 0) add(base.hull, [layout.name], layout.part, undefined, layout.id)
    for (const config of onLayout) add(base.hull, [config.name, layout.name], layout.part, config)
  }
  for (const config of configs) {
    const layout = layouts.find(({ id }) => id === config.on)
    if (layout && !unread.layouts.includes(layout.item)) continue
    const base = layout ? undefined : publicOne(config.on)
    if (base) add(base.hull, [config.name], base.layout, config)
    else unread.configs.push(config.item)
  }
  const left = OLD_PARTS.flatMap((kind) => (unread[kind].length > 0 ? [[kind, unread[kind]] as const] : []))
  return { ships, unread: Object.fromEntries(left) }
}

/** The first of these names that isn't taken, or else the first one with a number behind it. */
export function freeName(names: readonly string[], taken: ReadonlySet<string>): string {
  const free = names.find((name) => !taken.has(name.toUpperCase()))
  if (free) return free
  const base = names[0].replace(/ \d+$/, '')
  for (let number = 2; ; number++) {
    const name = `${base.slice(0, LONGEST_NAME - 1 - String(number).length)} ${number}`
    if (!taken.has(name.toUpperCase())) return name
  }
}
