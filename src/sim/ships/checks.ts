import type { ComponentKind } from '../components/kinds.ts'
import { getPart } from '../components/parts.ts'
import {
  type Blueprint,
  fitsOn,
  frameOf,
  type Hardpoint,
  hardpointBoxes,
  type Hull,
  largestOf,
  type Layout,
  type Mount,
  mountedBox,
  partBox,
  type PlacedPart,
  rootsOf,
  slagOf,
  type Thruster,
  thrusterBox,
  tilesOf,
} from './blueprint.ts'
import { add, allTouch, type Box, boxTiles, overlap, SIDES, type Side, type TileAt, tileKey, TILE_M } from './tiles.ts'

/** What is wrong with a design. A ship can only be built from one without any problems. */
export interface Problem {
  /** What is wrong, in as few words as possible. */
  text: string
  /** The hardpoints, thrusters or components it is about. Empty if it is about the whole ship. */
  ids: string[]
}

const about = (id: string, text: string | null): Problem[] => (text ? [{ text, ids: [id] }] : [])
const aboutAll = (text: string): Problem => ({ text, ids: [] })

export function hullProblems(hull: Hull): Problem[] {
  if (frameOf(hull).size === 0) return [aboutAll('EMPTY')]
  return [
    ...(allTouch(tilesOf(hull)) ? [] : [aboutAll('IN PIECES')]),
    ...hull.hardpoints.flatMap((hardpoint) => about(hardpoint.id, hardpointProblem(hull, hardpoint))),
    ...hull.thrusters.flatMap((thruster) =>
      about(thruster.id, hull.station ? 'NOT ON A STATION' : thrusterProblem(hull, thruster)),
    ),
  ]
}

/** What keeps a hardpoint from being where it is. It need not be part of the hull yet. */
export function hardpointProblem(hull: Hull, hardpoint: Hardpoint): string | null {
  const frame = frameOf(hull)
  const { base, space } = hardpointBoxes(hardpoint)
  if (!boxTiles(base).every((at) => frame.has(tileKey(at)))) return 'NOT ON HULL'
  return isFree(hull, space, hardpoint.id) ? null : 'BLOCKED'
}

export function thrusterProblem(hull: Hull, thruster: Thruster): string | null {
  const box = thrusterBox(thruster)
  const frame = frameOf(hull)
  if (!isFree(hull, box, thruster.id)) return 'BLOCKED'
  // Nothing may stand in its exhaust.
  const { min, size } = box
  const back = min[2] + size[2]
  if (!isFree(hull, { min: [min[0], min[1], back], size: [size[0], size[1], 2 * largestOf(hull).along] }, thruster.id))
    return 'BLOCKED'
  // It is held by its front or by one of its sides, and at least half of that has to be against the hull.
  const heldBy = (side: Side) => {
    const face = boxTiles(box).filter((at) => !contains(box, add(at, SIDES[side])))
    return 2 * face.filter((at) => frame.has(tileKey(add(at, SIDES[side])))).length >= face.length
  }
  return (['front', 'left', 'right', 'bottom', 'top'] as const).some(heldBy) ? null : 'LOOSE'
}

const contains = ({ min, size }: Box, at: TileAt): boolean =>
  at.every((value, axis) => value >= min[axis] && value < min[axis] + size[axis])

/** Whether nothing of the hull is in a box, apart from the hardpoint or thruster that it is for. */
function isFree(hull: Hull, box: Box, exceptId: string): boolean {
  const tiles = tilesOf(hull)
  return (
    !boxTiles(clipped(hull, box)).some((at) => tiles.has(tileKey(at))) &&
    !hull.hardpoints.some((other) => other.id !== exceptId && overlap(hardpointBoxes(other).space, box)) &&
    !hull.thrusters.some((other) => other.id !== exceptId && overlap(thrusterBox(other), box))
  )
}

/** The part of a box where there can be any tiles. */
function clipped(hull: Hull, { min, size }: Box): Box {
  const { across, along } = largestOf(hull)
  const most = [across, across, along]
  const low = min.map((value, axis) => Math.max(value, -most[axis] - 1))
  const high = min.map((value, axis) => Math.min(value + size[axis], most[axis] + 2))
  return {
    min: [low[0], low[1], low[2]],
    size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
  }
}

export function layoutProblems(hull: Hull, layout: Layout): Problem[] {
  return [
    ...layout.parts.flatMap((part) => about(part.id, partProblem(hull, layout, part))),
    ...layout.mounts.flatMap((mount) => about(mount.id, mountProblem(hull, layout, mount))),
  ]
}

type Fittings = Pick<Layout, 'parts' | 'mounts'>

/** What keeps a component from being where it is inside the hull. It need not be part of the layout yet. */
export function partProblem(hull: Hull, layout: Fittings, placed: PlacedPart): string | null {
  if (getPart(placed.part).goes !== 'inside') return 'NOT INSIDE'
  const tiles = tilesOf(hull)
  const box = partBox(placed)
  if (!boxTiles(box).every((at) => tiles.has(tileKey(at)))) return 'OUTSIDE'
  if (boxTiles(box).some((at) => slagOf(hull).has(tileKey(at)))) return 'IN SLAG'
  const isTaken =
    layout.parts.some((other) => other.id !== placed.id && overlap(partBox(other), box)) ||
    layout.mounts.some((mount) => rootsOf(hull, mount).some((root) => overlap(root, box)))
  return isTaken ? 'OVERLAP' : null
}

/** What keeps a component from being on its hardpoint. */
export function mountProblem(hull: Hull, layout: Fittings, mount: Mount): string | null {
  const hardpoint = hull.hardpoints.find(({ id }) => id === mount.hardpoint)
  if (!hardpoint) return 'NO HARDPOINT'
  const part = getPart(mount.part)
  if (!fitsOn(part, hardpoint.size)) return 'TOO BIG'
  const others = layout.mounts.filter(({ id }) => id !== mount.id)
  if (others.some((other) => other.hardpoint === mount.hardpoint)) return 'OVERLAP'
  const roots = rootsOf(hull, mount)
  const frame = frameOf(hull)
  if (!roots.flatMap(boxTiles).every((at) => frame.has(tileKey(at)))) return 'TOO SHALLOW'
  const inside = [...layout.parts.map(partBox), ...others.flatMap((other) => rootsOf(hull, other))]
  if (inside.some((box) => roots.some((root) => overlap(root, box)))) return 'OVERLAP'

  const own = edges(mountedBox(hardpoint, part, mount.turned, TILE_M))
  const needed: Edges[] = part.reachesM ? [own] : []
  // A gun that fires forward needs a clear view.
  if ('faces' in part && part.faces === 'forward')
    needed.push({ low: [own.low[0], own.low[1], -Infinity], high: [own.high[0], own.high[1], own.low[2]] })
  if (needed.length === 0) return null

  const inTheWay: Edges[] = hull.thrusters.map((thruster) => boxEdges(thrusterBox(thruster)))
  for (const other of others) {
    const under = hull.hardpoints.find(({ id }) => id === other.hardpoint)
    if (under) inTheWay.push(edges(mountedBox(under, getPart(other.part), other.turned, TILE_M)))
  }
  const blocked = needed.some(
    (space) => inTheWay.some((other) => cross(space, other)) || hull.tiles.some((row) => cross(space, rowEdges(row))),
  )
  return blocked ? 'BLOCKED' : null
}

/** A box by its two ends, which need not be whole tiles. */
interface Edges {
  low: readonly number[]
  high: readonly number[]
}
const edges = ({ centre, size }: { centre: TileAt; size: TileAt }): Edges => ({
  low: centre.map((value, axis) => value - size[axis] / 2),
  high: centre.map((value, axis) => value + size[axis] / 2),
})
const boxEdges = ({ min, size }: Box): Edges => ({ low: min, high: min.map((value, axis) => value + size[axis]) })
const rowEdges = ([x, y, z, count]: Hull['tiles'][number]): Edges => ({
  low: [x, y, z],
  high: [x + 1, y + 1, z + count],
})
const cross = (a: Edges, b: Edges): boolean =>
  [0, 1, 2].every((axis) => a.low[axis] < b.high[axis] - 0.001 && b.low[axis] < a.high[axis] - 0.001)

/** What every ship needs: one of these kinds of component for each. */
const NEEDED: { label: string; kinds: ComponentKind[] }[] = [
  { label: 'REACTOR', kinds: ['reactor'] },
  { label: 'COMPUTER', kinds: ['computer'] },
  { label: 'GYROS', kinds: ['gyro'] },
  { label: 'THRUSTER', kinds: ['thruster'] },
  { label: 'TANK', kinds: ['tank'] },
]
const STATION_NEEDS: typeof NEEDED = [
  { label: 'COMPUTER', kinds: ['computer'] },
  { label: 'POWER', kinds: ['reactor', 'solarPanel'] },
  { label: 'DOCK', kinds: ['dock'] },
]
/** What a ship or station can't do without, and whether this one has it. */
export function checklist(
  hull: Pick<Hull, 'thrusters' | 'station'>,
  layout: Pick<Layout, 'parts' | 'mounts'>,
): { label: string; done: boolean }[] {
  const kinds = new Set([...hull.thrusters, ...layout.parts, ...layout.mounts].map(({ part }) => getPart(part).kind))
  return (hull.station ? STATION_NEEDS : NEEDED).map(({ label, kinds: any }) => ({
    label,
    done: any.some((kind) => kinds.has(kind)),
  }))
}

/** Whether a ship that was built before can go on flying, although it might not pass the checks for new ones any more. */
export const canStillFly = ({ hull }: Blueprint): boolean => tilesOf(hull).size > 0

/** Everything that keeps a ship from being built. */
export function shipProblems({ hull, layout }: Blueprint): Problem[] {
  return [
    ...hullProblems(hull),
    ...layoutProblems(hull, layout),
    ...checklist(hull, layout).flatMap(({ label, done }) => (done ? [] : [aboutAll(`NO ${label}`)])),
  ]
}
