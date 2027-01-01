import type { Part } from '../components/kinds.ts'
import { getPart } from '../components/parts.ts'
import { FORWARD } from '../math/quat.ts'
import { type Vec3, vec3 } from '../math/vec3.ts'
import {
  type Blueprint,
  type Config,
  type Hull,
  type Layout,
  mountedBox,
  partBox,
  rootsOf,
  SLAG,
  thrusterBox,
  tilesOf,
} from './blueprint.ts'
import { fitConfig } from './config.ts'
import type { HullShape, ShipDesign, Slot } from './designs.ts'
import { shipEcho } from './echo.ts'
import {
  ALL_SIDES,
  type Box,
  boxAround,
  placeOf,
  type Side,
  SIDES,
  STEP,
  type TileAt,
  TILE_M,
  type Tiles,
  wallOn,
} from './tiles.ts'

/** Turns a saved design into something ships can be built from. */

/** The frame of a hull weighs this much for each tile, and its walls this much for each square metre and millimetre. */
const FRAME_KG_PER_TILE = 15
const WALL_KG_PER_M2_MM = 1.3
/** Damage that a hull can take, for each tile and for each kilogram of wall. */
const FRAME_J_PER_TILE = 6000
const WALL_J_PER_KG = 180
const HULL_HEAT_J_PER_KG_K = 18

/** The sides of a tile that are on the outside of the hull. */
const openSides = (tiles: Tiles, key: number): Side[] => ALL_SIDES.filter((side) => !tiles.has(key + STEP[side]))

/** The hull as a component, and its centre of mass in tiles. */
export function hullPart(hull: Pick<Hull, 'tiles' | 'wallMm'>): { spec: Part<'hull'>; centre: TileAt } {
  const tiles = tilesOf(hull)
  let faces = 0
  let massKg = 0
  let toughnessJ = 0
  const balance = [0, 0, 0]
  for (const [key, walls] of tiles) {
    const open = openSides(tiles, key)
    const wallsMm = open.reduce((sum, side) => sum + wallOn(walls, side, hull.wallMm), 0)
    const wallsKg = wallsMm * TILE_M ** 2 * WALL_KG_PER_M2_MM
    const kg = walls === 'slag' ? SLAG.massKg : FRAME_KG_PER_TILE + wallsKg
    faces += open.length
    massKg += kg
    toughnessJ += walls === 'slag' ? SLAG.toughnessJ : FRAME_J_PER_TILE + wallsKg * WALL_J_PER_KG
    placeOf(key).forEach((value, axis) => (balance[axis] += kg * (value + 0.5)))
  }
  const [x, y, z] = balance.map((sum) => (massKg > 0 ? Math.round((sum / massKg) * 1e6) / 1e6 : 0))
  return {
    centre: [x, y, z],
    spec: {
      id: 'hull',
      kind: 'hull',
      label: 'HULL',
      model: '',
      goes: 'inside',
      tiles: boxAround(tiles).size,
      massKg,
      toughnessJ,
      power: { drawW: 0, priority: 0 },
      heat: {
        capacityJPerK: massKg * HULL_HEAT_J_PER_KG_K,
        coolantLinkWPerK: 0,
        hullLinkWPerK: 0,
        // The edges are cut off, so there is a little less of it than of a hull made of whole cubes.
        exposedAreaM2: faces * TILE_M ** 2 * 0.9,
        emissivity: 0.15,
        maxTempK: 900,
      },
    },
  }
}

/** A component where it was placed, in tiles. */
export interface Placed {
  id: string
  part: Part
  centre: TileAt
  size: TileAt
  /** The side of the hull it is on, or null if it is inside. */
  side: Side | null
  /** What of it reaches into the hull, if it is on a hardpoint. */
  roots: readonly Box[]
}

const centreOf = ({ min, size }: Box): TileAt => [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2]

/** Every component of a ship, where it was placed: the thrusters, what is inside, and what is on the hardpoints. */
export function placeAll(
  hull: Pick<Hull, 'thrusters' | 'hardpoints'>,
  layout: Pick<Layout, 'parts' | 'mounts'>,
): Placed[] {
  const boxed = (id: string, part: string, box: Box, side: Side | null): Placed => ({
    id,
    part: getPart(part),
    centre: centreOf(box),
    size: box.size,
    side,
    roots: [],
  })
  return [
    ...hull.thrusters.map((thruster) => boxed(thruster.id, thruster.part, thrusterBox(thruster), 'back')),
    ...layout.parts.map((placed) => boxed(placed.id, placed.part, partBox(placed), null)),
    ...layout.mounts.flatMap((mount) => {
      const { id, part: partId, hardpoint, turned } = mount
      const under = hull.hardpoints.find((candidate) => candidate.id === hardpoint)
      if (!under) return []
      const part = getPart(partId)
      return [{ id, part, side: under.side, ...mountedBox(under, part, turned, TILE_M), roots: rootsOf(hull, mount) }]
    }),
  ]
}

/** What every component is called: the player's own name for it, or what it is, with a number if there are more of those. */
export function labelsOf(hull: Pick<Hull, 'thrusters'>, layout: Pick<Layout, 'parts' | 'mounts'>): Map<string, string> {
  const labels = new Map<string, string>()
  const alike = new Map<string, string[]>()
  const all: { id: string; part: string; label?: string }[] = [...hull.thrusters, ...layout.parts, ...layout.mounts]
  for (const { id, part, label } of all) {
    if (label) labels.set(id, label)
    else alike.set(getPart(part).label, [...(alike.get(getPart(part).label) ?? []), id])
  }
  for (const [label, ids] of alike) ids.forEach((id, i) => labels.set(id, ids.length > 1 ? `${label} ${i + 1}` : label))
  return labels
}

const massWithFullTanks = (part: Part): number =>
  part.massKg + (part.kind === 'tank' || part.kind === 'coolant' ? part.capacityKg : 0)

const direction = (side: Side): Vec3 => vec3(...SIDES[side])
const sizeInMetres = ([x, y, z]: TileAt): Vec3 => vec3(x * TILE_M, y * TILE_M, z * TILE_M)

/** A component in its place, connected to nothing. `inMetres` gives the place in the ship's own axes. */
export function slotFor({ id, part, centre, size, side, roots }: Placed, inMetres: (at: TileAt) => Vec3): Slot {
  return {
    id,
    label: part.label,
    part: part.id,
    position: inMetres(centre),
    size: sizeInMetres(size),
    inside: side === null,
    outwards: side && direction(side),
    roots: roots.map((root) => ({ position: inMetres(centreOf(root)), size: sizeInMetres(root.size) })),
    facing: 'faces' in part && part.faces === 'outwards' && side ? direction(side) : FORWARD,
    feedSlot: null,
    priority: 0,
    startsOn: true,
  }
}

/** Works out a finished ship. The design must have been checked before (see checks.ts). */
export function buildDesign(plans: Blueprint): ShipDesign {
  const { hull, layout, config } = plans
  const fitted = fitConfig(hull, layout, config)
  const labels = labelsOf(hull, layout)
  const placed = placeAll(hull, layout)
  const { spec, centre } = hullPart(hull)

  let massKg = spec.massKg
  const balance = centre.map((value) => value * spec.massKg)
  for (const { part, centre: at } of placed) {
    massKg += massWithFullTanks(part)
    at.forEach((value, axis) => (balance[axis] += value * massWithFullTanks(part)))
  }
  const middle = balance.map((sum) => sum / massKg)
  const inMetres = (at: readonly number[]): Vec3 =>
    vec3((at[0] - middle[0]) * TILE_M, (at[1] - middle[1]) * TILE_M, (at[2] - middle[2]) * TILE_M)

  const slots = placed.map((item): Slot => {
    const slot = slotFor(item, inMetres)
    const { id } = item
    return {
      ...slot,
      label: labels.get(id) ?? slot.label,
      feedSlot: fitted.feeds[id] ?? null,
      priority: fitted.powerOrder.includes(id) ? fitted.powerOrder.length - fitted.powerOrder.indexOf(id) : 0,
      startsOn: !fitted.off.includes(id),
    }
  })
  const shape: HullShape = {
    tiles: hull.tiles,
    wallMm: hull.wallMm,
    originM: inMetres([0, 0, 0]),
    centreM: inMetres(centre),
    spec,
  }
  return {
    id: plans.id,
    label: plans.name,
    station: hull.station === true,
    hull: shape,
    radiusM: radiusOf(shape, slots),
    radarCrossSectionM2: shipEcho(hull, layout.mounts),
    slots,
    lines: fitted.lines,
    start: fitted.start,
  }
}

const built = new WeakMap<Config, { plans: Blueprint; design: ShipDesign }>()

/** The same, but ships built from the same plans share one design, which saves work and messages. */
export function designFor(plans: Blueprint): ShipDesign {
  const known = built.get(plans.config)
  const isSame = (['id', 'name', 'hull', 'layout'] as const).every((part) => known?.plans[part] === plans[part])
  if (known && isSame) return known.design
  const design = buildDesign(plans)
  built.set(plans.config, { plans, design })
  return design
}

/** The distance from the middle of a ship to its furthest corner. */
function radiusOf(hull: HullShape, slots: readonly Slot[]): number {
  let furthest = 0
  const reach = (x: number, y: number, z: number) => (furthest = Math.max(furthest, Math.hypot(x, y, z)))
  for (const [x, y, z, count] of hull.tiles) {
    for (const end of [z, z + count])
      for (const dx of [0, 1])
        for (const dy of [0, 1])
          reach(hull.originM.x + (x + dx) * TILE_M, hull.originM.y + (y + dy) * TILE_M, hull.originM.z + end * TILE_M)
  }
  for (const { position: p, size: s } of slots)
    reach(Math.abs(p.x) + s.x / 2, Math.abs(p.y) + s.y / 2, Math.abs(p.z) + s.z / 2)
  return furthest
}
