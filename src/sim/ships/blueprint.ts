import type { GunKind, HardpointSize, Part } from '../components/kinds.ts'
import { getPart } from '../components/parts.ts'
import type { Ammo } from '../systems/cargo.ts'
import {
  add,
  axisOf,
  type Box,
  fromRows,
  type Side,
  SIDES,
  type TileAt,
  type TileRow,
  type Tiles,
  wallOn,
} from './tiles.ts'

/**
 * How a ship is designed and saved. It is one thing with one name, and is described in three parts: its hull, the layout of the
 * components in and on that, and the configuration of how those work together. See docs/ship-editor.md.
 */
export interface Blueprint {
  id: string
  name: string
  hull: Hull
  layout: Layout
  config: Config
}

export interface Hull {
  /** It is for a station, which stays where it is. Left out for a ship. */
  station?: true
  /** Thickness of every wall that doesn't have its own, in millimetres of steel. */
  wallMm: number
  tiles: readonly TileRow[]
  hardpoints: readonly Hardpoint[]
  thrusters: readonly Thruster[]
}

/** A mount on the outside of the hull. */
export interface Hardpoint {
  id: string
  size: HardpointSize
  /** The tile of the hull under its middle, and the side of that tile it stands on. */
  at: TileAt
  side: Side
}

/** An engine against the hull. It always points straight back. */
export interface Thruster {
  id: string
  part: string
  /** Its lowest corner. */
  at: TileAt
}

export interface Layout {
  /** What is inside the hull. */
  parts: readonly PlacedPart[]
  /** What is on the hardpoints. */
  mounts: readonly Mount[]
}

export interface PlacedPart {
  id: string
  part: string
  at: TileAt
  /** Which way it is turned: the part's own axis that lies across the ship, the one that points up, and the one along it. */
  axes: Axes
  /** The player's own name for it. */
  label?: string
}

export type Axes = 'xyz' | 'xzy' | 'yxz' | 'yzx' | 'zxy' | 'zyx'
export const ALL_AXES: readonly Axes[] = ['xyz', 'zyx', 'xzy', 'yxz', 'yzx', 'zxy']

export interface Mount {
  id: string
  part: string
  /** The hardpoint it is on. */
  hardpoint: string
  /** Turned a quarter round on its hardpoint. */
  turned: boolean
  label?: string
}

export interface Config {
  /** Who gets electricity first when there isn't enough for everything. */
  powerOrder: readonly string[]
  /** What is switched off at the start. */
  off: readonly string[]
  /** The coolant lines. A component that is on more than one uses the first that works, so the others are its backups. */
  lines: readonly CoolantLine[]
  /** The tank that feeds each thruster. */
  feeds: Readonly<Record<string, string>>
  start: StartState
}

/** A pipe from a coolant tank to some components and back. */
export interface CoolantLine {
  id: string
  name: string
  /** The coolant tank. */
  tank: string
  /** The regulator it goes through: a block, and which of its valves. Without one, nothing can shut it. */
  valve: { block: string; number: number } | null
  /** Whether the regulator starts open. */
  open: boolean
  /** When the regulator shuts by itself. */
  shuts: Shuts
  /** The components on it. */
  parts: readonly string[]
}

export interface Shuts {
  /** When anything on the line springs a leak. */
  onLeak: boolean
  /** When its tank is nearly empty, which leaves the rest of the water to other lines. */
  onLowWater: boolean
  /** When the water in its tank is about to boil. */
  onHotWater: boolean
}

/** How a ship is set up when it arrives. */
export interface StartState {
  radiatorsOut: boolean
  weaponsFree: Readonly<Record<GunKind, boolean>>
  fireFromM: Readonly<Record<GunKind, number | null>>
  /** Rounds to take along for each calibre, for those where the player wants something else than usual. */
  ammo?: Ammo
}

/** Finds a ship by its id. Later collections win over earlier ones. */
export const findBlueprint = (id: string, ...collections: readonly (readonly Blueprint[])[]): Blueprint | null =>
  collections.flat().findLast((ship) => ship.id === id) ?? null

/** The largest hull: this far from the middle across and up, and along the ship, and this many tiles in all. */
export const LARGEST_HULL = { across: 12, along: 32, tiles: 6000 }
export const LARGEST_STATION = { across: 24, along: 32, tiles: 12_000 }
export const largestOf = ({ station }: Pick<Hull, 'station'>): typeof LARGEST_HULL =>
  station ? LARGEST_STATION : LARGEST_HULL

/** The walls a hull can have, from a single sheet of metal to the armour of a tank. */
export const WALLS_MM: readonly number[] = [1, 2, 5, 8, 12, 20, 30, 50, 80, 120, 200, 300, 500]

/**
 * How many tiles across a hardpoint is, how far what stands on it reaches out from the hull, and how many layers of tiles it takes
 * up behind the walls. The first of those is the one that it stands on.
 */
export const HARDPOINTS: Readonly<Record<HardpointSize, { across: number; out: number; deep: number }>> = {
  small: { across: 1, out: 1, deep: 1 },
  medium: { across: 3, out: 2, deep: 1 },
  large: { across: 5, out: 3, deep: 2 },
}
export const HARDPOINT_SIZES = Object.keys(HARDPOINTS) as HardpointSize[]

/** Whether a part can go on a hardpoint. A small one also fits on a bigger mount. */
export const fitsOn = ({ goes }: Pick<Part, 'goes'>, size: HardpointSize): boolean =>
  goes !== 'inside' && goes !== 'thruster' && HARDPOINT_SIZES.indexOf(goes) <= HARDPOINT_SIZES.indexOf(size)

/** The smallest hardpoint that a part fits on. */
export const goesOn = ({ goes }: Pick<Part, 'goes'>): HardpointSize =>
  goes === 'medium' || goes === 'large' ? goes : 'small'

const unpacked = new WeakMap<Hull['tiles'], Tiles>()

/** The tiles of a hull, ready to look things up in. */
export function tilesOf({ tiles }: Pick<Hull, 'tiles'>): Tiles {
  let map = unpacked.get(tiles)
  if (!map) unpacked.set(tiles, (map = fromRows(tiles)))
  return map
}

/** A block of cast slag as big as a tile, with hollows inside. What it weighs, what it adds to the damage a hull can take, and the steel it is as good as. */
export const SLAG = { massKg: 2000, toughnessJ: 300_000, stopsMm: 500 }

const sorted = new WeakMap<Tiles, { frame: Tiles; slag: Tiles }>()
function sortedOf(hull: Pick<Hull, 'tiles'>): { frame: Tiles; slag: Tiles } {
  const tiles = tilesOf(hull)
  let known = sorted.get(tiles)
  if (!known) {
    const slag = new Map([...tiles].filter(([, walls]) => walls === 'slag'))
    const frame = slag.size > 0 ? new Map([...tiles].filter(([, walls]) => walls !== 'slag')) : tiles
    sorted.set(tiles, (known = { frame, slag }))
  }
  return known
}
/** The tiles that things fit in and hold on to, and those that are blocks of slag. */
export const frameOf = (hull: Pick<Hull, 'tiles'>): Tiles => sortedOf(hull).frame
export const slagOf = (hull: Pick<Hull, 'tiles'>): Tiles => sortedOf(hull).slag

/** How thick the wall on one side of a tile is, in millimetres. */
export const wallAt = (hull: Pick<Hull, 'tiles' | 'wallMm'>, tile: number, side: Side): number =>
  wallOn(tilesOf(hull).get(tile) ?? null, side, hull.wallMm)

/** The tiles of the hull that a hardpoint stands on, and the space outside that it takes up. */
export function hardpointBoxes({ at, side, size }: Omit<Hardpoint, 'id'>): { base: Box; space: Box } {
  const { across, out } = HARDPOINTS[size]
  const axis = axisOf(side)
  const way = SIDES[side][axis]
  const half = (across - 1) / 2
  const spread = (thick: number, from: number): Box => ({
    min: [0, 1, 2].map((i) => (i === axis ? from : at[i] - half)) as unknown as TileAt,
    size: [0, 1, 2].map((i) => (i === axis ? thick : across)) as unknown as TileAt,
  })
  return { base: spread(1, at[axis]), space: spread(out, way > 0 ? at[axis] + 1 : at[axis] - out) }
}

/** What a part of this size takes up behind the walls under its hardpoint, as boxes that don't overlap. A large one has no corners. */
export function rootBoxes({ at, side }: Pick<Hardpoint, 'at' | 'side'>, size: HardpointSize): Box[] {
  const { across, deep } = HARDPOINTS[size]
  const axis = axisOf(side)
  const [first, second] = [0, 1, 2].filter((i) => i !== axis)
  const half = (across - 1) / 2
  const slab = (from: readonly [number, number], tiles: readonly [number, number]): Box => {
    const min = [...at]
    const count = [deep, deep, deep]
    min[axis] = SIDES[side][axis] > 0 ? at[axis] - deep + 1 : at[axis]
    ;[min[first], count[first]] = [at[first] + from[0], tiles[0]]
    ;[min[second], count[second]] = [at[second] + from[1], tiles[1]]
    return { min: [min[0], min[1], min[2]], size: [count[0], count[1], count[2]] }
  }
  if (size !== 'large') return [slab([-half, -half], [across, across])]
  return [
    slab([-half, 1 - half], [across, across - 2]),
    slab([1 - half, -half], [across - 2, 1]),
    slab([1 - half, half], [across - 2, 1]),
  ]
}

/** The same for something on a hardpoint of a hull. A small part on a big mount takes up no more than on a small one. */
export function rootsOf(hull: Pick<Hull, 'hardpoints'>, { part, hardpoint }: Pick<Mount, 'part' | 'hardpoint'>): Box[] {
  const under = hull.hardpoints.find(({ id }) => id === hardpoint)
  const spec = getPart(part)
  const { goes } = spec
  if (!under || goes === 'inside' || goes === 'thruster' || !fitsOn(spec, under.size)) return []
  const boxes = rootBoxes(under, goes)
  return spec.kind === 'railgun' ? [...boxes, railsBox(under, spec.rails, HARDPOINTS[goes].deep)] : boxes
}

/** The rails of a railgun, from under its mount on. The first few layers of tiles belong to the mount. */
function railsBox({ at, side }: Hardpoint, { across, deep }: Part<'railgun'>['rails'], mountDeep: number): Box {
  const axis = axisOf(side)
  const isUp = SIDES[side][axis] > 0
  const along = (i: number) => (isUp ? at[i] - deep + 1 : at[i] + mountDeep)
  const place = (of: (i: number) => number): TileAt => [of(0), of(1), of(2)]
  return {
    min: place((i) => (i === axis ? along(i) : at[i] - (across - 1) / 2)),
    size: place((i) => (i === axis ? deep - mountDeep : across)),
  }
}

export const thrusterBox = ({ part, at }: Pick<Thruster, 'part' | 'at'>): Box => ({
  min: at,
  size: getPart(part).tiles,
})

/** The size of a part after it has been turned, in tiles. */
export function turnedSize({ tiles }: Pick<Part, 'tiles'>, axes: Axes): TileAt {
  const sizeOf = (axis: number) => tiles['xyz'.indexOf(axes[axis])]
  return [sizeOf(0), sizeOf(1), sizeOf(2)]
}

export const partBox = ({ part, at, axes }: Pick<PlacedPart, 'part' | 'at' | 'axes'>): Box => ({
  min: at,
  size: turnedSize(getPart(part), axes),
})

/** Where a mounted part really is, in tiles, which may reach out of the space of its hardpoint: its middle and its size. */
export function mountedBox(
  { at, side }: Pick<Hardpoint, 'at' | 'side'>,
  { tiles, reachesM }: Pick<Part, 'tiles' | 'reachesM'>,
  turned: boolean,
  tileM: number,
): { centre: TileAt; size: TileAt } {
  const [across, out, along] = reachesM ? reachesM.map((metres) => metres / tileM) : tiles
  const axis = axisOf(side)
  // Its length lies along the ship, or upwards on a mount that looks forward or back.
  const lengthways = axis === 2 ? 1 : 2
  const isLong = (i: number) => (i === lengthways) !== turned
  const size = [0, 1, 2].map((i) => (i === axis ? out : isLong(i) ? along : across))
  const surface = add([at[0] + 0.5, at[1] + 0.5, at[2] + 0.5], SIDES[side], 0.5 + out / 2)
  return { centre: surface, size: [size[0], size[1], size[2]] }
}
